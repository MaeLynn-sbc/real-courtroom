import { Prisma } from "@/lib/generated/prisma/client";
import type { MatchStage, MatchStatus } from "@/lib/generated/prisma/enums";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import type { UmpireSession } from "@/lib/umpire-session";
import { matchService } from "@/services/tournaments/match.service";
import { parseMatchSettings, settingsStageFor } from "@/services/tournaments/match-settings";
import {
  gameScores,
  parseLiveRecord,
  replay,
  type LiveMatchRecord,
  type LiveState,
  type TeamIndex,
  type UmpireConfig,
  type UmpireEvent,
} from "@/services/tournaments/umpire-scoring";

// Server side of the umpire app (/umpire) — owner request, 2026-11-30.
//
// Every write here is scoped to the umpire's OWN tournament (the session
// carries it; a match from any other tournament is "not found"), and
// every scoring write is a compare-and-swap on Match.liveRev, so two
// phones on the same match — or one phone retrying on bad venue wifi —
// can never apply the same rally twice.
//
// After each change the per-game scores are mirrored into Score rows.
// That is the whole integration with the rest of the tournament module:
// the public bracket, /tourtv, the standings and the staff dashboard all
// keep reading Score exactly as they always have, and finishing a match
// goes through the same matchService.completeMatch staff use, so bracket
// advancement and the bronze match behave identically.

const playerSelect = { select: { user: { select: { name: true } } } } as const;

const matchInclude = {
  team1: { include: { player1: playerSelect, player2: playerSelect } },
  team2: { include: { player1: playerSelect, player2: playerSelect } },
  court: { select: { name: true } },
  scores: { orderBy: { setNumber: "asc" } },
  tournamentCategory: {
    select: {
      id: true,
      name: true,
      tournamentId: true,
      tournament: { select: { matchSettings: true } },
    },
  },
} satisfies Prisma.MatchInclude;

type MatchRow = Prisma.MatchGetPayload<{ include: typeof matchInclude }>;

export interface UmpireTeamView {
  id: string;
  /** One name for singles, two for doubles. Index = PlayerIndex. */
  players: string[];
}

export interface UmpireMatchView {
  id: string;
  categoryId: string | null;
  categoryName: string;
  stage: MatchStage | null;
  round: number | null;
  poolLabel: string | null;
  courtName: string | null;
  /** Estimated start time (ISO), set by the desk. Null = no time given. */
  scheduledAt: string | null;
  status: MatchStatus;
  /** Null second team = a bye; nothing to score. */
  teams: [UmpireTeamView, UmpireTeamView | null];
  scores: [number, number][];
  winnerTeamIndex: TeamIndex | null;
  /**
   * The format the tournament's settings give a match at this stage
   * (pool to 11, semifinals to 15, …) — what the setup screen opens with.
   * The umpire can still change it before starting.
   */
  suggestedFormat: Omit<UmpireConfig, "doubles">;
  record: LiveMatchRecord | null;
  rev: number;
  umpireName: string | null;
}

export type UmpireOp = { kind: "event"; event: UmpireEvent } | { kind: "undo" };

export type UmpireOpResult =
  | { ok: true; view: UmpireMatchView }
  /** Someone else changed the match first — `view` is the truth to resync to. */
  | { ok: false; conflict: true; view: UmpireMatchView }
  | { ok: false; conflict: false; error: string };

export function normalizeUmpireCode(code: string): string {
  return code.trim().toUpperCase();
}

function teamView(team: MatchRow["team1"] | MatchRow["team2"]): UmpireTeamView | null {
  if (!team) {
    return null;
  }
  const players = [team.player1.user.name ?? "Player 1"];
  if (team.player2) {
    players.push(team.player2.user.name ?? "Player 2");
  }
  return { id: team.id, players };
}

function toView(match: MatchRow): UmpireMatchView {
  const settings = parseMatchSettings(match.tournamentCategory?.tournament.matchSettings);
  const stageFormat = settings.formats[settingsStageFor(match.stage)];
  return {
    id: match.id,
    categoryId: match.tournamentCategoryId,
    categoryName: match.tournamentCategory?.name ?? "Match",
    stage: match.stage,
    round: match.round,
    poolLabel: match.poolLabel,
    courtName: match.court?.name ?? null,
    scheduledAt: match.scheduledAt?.toISOString() ?? null,
    status: match.status,
    teams: [teamView(match.team1) as UmpireTeamView, teamView(match.team2)],
    scores: match.scores.map((score) => [score.team1Score, score.team2Score]),
    winnerTeamIndex:
      match.winnerTeamId === null ? null : match.winnerTeamId === match.team1Id ? 0 : 1,
    suggestedFormat: {
      ...stageFormat,
      timeoutsPerGame: settings.timeoutsPerGame,
      timeoutSeconds: settings.timeoutSeconds,
    },
    record: parseLiveRecord(match.liveState),
    rev: match.liveRev,
    umpireName: match.umpireName,
  };
}

function toJson(record: LiveMatchRecord): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(record)) as Prisma.InputJsonValue;
}

async function syncScores(
  tx: Prisma.TransactionClient,
  matchId: string,
  state: LiveState,
): Promise<void> {
  const games = gameScores(state);
  for (const [index, [team1Score, team2Score]] of games.entries()) {
    const setNumber = index + 1;
    await tx.score.upsert({
      where: { matchId_setNumber: { matchId, setNumber } },
      update: { team1Score, team2Score },
      create: { matchId, setNumber, team1Score, team2Score },
    });
  }
  // Undo across a game boundary can leave a row for a game that no
  // longer exists.
  await tx.score.deleteMany({ where: { matchId, setNumber: { gt: games.length } } });
}

export class UmpireService {
  /** The tournament this code signs into, or null. Codes are compared case-insensitively. */
  async findTournamentByCode(code: string) {
    const normalized = normalizeUmpireCode(code);
    if (!normalized) {
      return null;
    }
    return prisma.tournament.findFirst({
      where: {
        umpireCode: normalized,
        deletedAt: null,
        status: { notIn: ["DRAFT", "CANCELLED"] },
      },
      select: { id: true, name: true, umpireCode: true },
    });
  }

  /**
   * Sets (or clears, with an empty string) the umpire code. Refuses a code
   * another live tournament is already using — the code alone decides
   * which tournament an umpire lands in.
   */
  async setUmpireCode(
    tournamentId: string,
    code: string,
    actorUserId: string,
  ): Promise<string | null> {
    const normalized = normalizeUmpireCode(code);
    if (normalized && !/^[A-Z0-9]{4,12}$/.test(normalized)) {
      throw new Error("Use 4 to 12 letters or numbers for the umpire code.");
    }
    if (normalized) {
      const clash = await prisma.tournament.findFirst({
        where: { umpireCode: normalized, deletedAt: null, id: { not: tournamentId } },
        select: { id: true },
      });
      if (clash) {
        throw new Error("Another tournament is already using that code — pick a different one.");
      }
    }
    const tournament = await prisma.tournament.update({
      where: { id: tournamentId },
      data: { umpireCode: normalized || null },
    });
    try {
      // The code itself is deliberately not written to the audit log.
      await prisma.auditLog.create({
        data: {
          userId: actorUserId,
          action: normalized ? "tournament.umpire_code_set" : "tournament.umpire_code_cleared",
          entityType: "Tournament",
          entityId: tournamentId,
        },
      });
    } catch (error) {
      logger.error({ err: error, tournamentId }, "Failed to write audit log entry");
    }
    return tournament.umpireCode;
  }

  async listMatches(session: UmpireSession): Promise<UmpireMatchView[]> {
    const matches = await prisma.match.findMany({
      where: {
        tournamentCategory: { tournamentId: session.tournamentId, deletedAt: null },
        status: { not: "CANCELLED" },
      },
      include: matchInclude,
      orderBy: [{ round: "asc" }, { bracketPosition: "asc" }, { createdAt: "asc" }],
    });
    return matches.map(toView);
  }

  async getMatch(session: UmpireSession, matchId: string): Promise<UmpireMatchView | null> {
    const match = await this.loadMatch(session, matchId);
    return match ? toView(match) : null;
  }

  async startScoring(
    session: UmpireSession,
    matchId: string,
    input: {
      config: UmpireConfig;
      start: Extract<UmpireEvent, { type: "START_GAME" }>;
      opId: string;
    },
  ): Promise<UmpireOpResult> {
    const match = await this.loadMatch(session, matchId);
    if (!match) {
      return { ok: false, conflict: false, error: "That match no longer exists." };
    }
    if (!match.team2) {
      return { ok: false, conflict: false, error: "This is a bye — there is nothing to score." };
    }
    const existing = parseLiveRecord(match.liveState);
    if (existing) {
      // Already started — by this umpire's own retry, or by another phone.
      // Either way the right move is to open what's there.
      return existing.lastOpId === input.opId
        ? { ok: true, view: toView(match) }
        : { ok: false, conflict: true, view: toView(match) };
    }
    if (match.status !== "SCHEDULED" && match.status !== "IN_PROGRESS") {
      return { ok: false, conflict: false, error: "This match is already finished." };
    }

    const config: UmpireConfig = { ...input.config, doubles: match.team1.player2 !== null };
    const record: LiveMatchRecord = { v: 1, config, events: [input.start], lastOpId: input.opId };
    const state = replay(config, record.events);

    const claimed = await prisma.$transaction(async (tx) => {
      const { count } = await tx.match.updateMany({
        where: {
          id: matchId,
          liveRev: match.liveRev,
          status: { in: ["SCHEDULED", "IN_PROGRESS"] },
        },
        data: {
          liveState: toJson(record),
          liveRev: { increment: 1 },
          status: "IN_PROGRESS",
          startedAt: match.startedAt ?? new Date(),
          umpireName: session.umpireName,
        },
      });
      if (count === 0) {
        return false;
      }
      await syncScores(tx, matchId, state);
      return true;
    });

    const fresh = await this.loadMatch(session, matchId);
    if (!fresh) {
      return { ok: false, conflict: false, error: "That match no longer exists." };
    }
    if (!claimed) {
      return { ok: false, conflict: true, view: toView(fresh) };
    }
    await this.audit(session, "tournament.umpire_scoring_started", matchId, { config });
    return { ok: true, view: toView(fresh) };
  }

  async applyOp(
    session: UmpireSession,
    matchId: string,
    input: { opId: string; baseRev: number; op: UmpireOp },
  ): Promise<UmpireOpResult> {
    const match = await this.loadMatch(session, matchId);
    if (!match) {
      return { ok: false, conflict: false, error: "That match no longer exists." };
    }
    const record = parseLiveRecord(match.liveState);
    if (!record) {
      return { ok: false, conflict: true, view: toView(match) };
    }
    if (record.lastOpId === input.opId) {
      return { ok: true, view: toView(match) };
    }
    if (match.status !== "IN_PROGRESS" || match.liveRev !== input.baseRev) {
      return { ok: false, conflict: true, view: toView(match) };
    }

    let events: UmpireEvent[];
    if (input.op.kind === "undo") {
      if (record.events.length <= 1) {
        return {
          ok: false,
          conflict: false,
          error: "Nothing to undo. To start over, use Cancel scoring.",
        };
      }
      events = record.events.slice(0, -1);
    } else {
      const event = input.op.event;
      // The clock that matters for a timeout is the server's, not the phone's.
      events = [...record.events, event.type === "TIMEOUT" ? { ...event, at: Date.now() } : event];
    }

    let state: LiveState;
    try {
      state = replay(record.config, events);
    } catch (error) {
      return {
        ok: false,
        conflict: false,
        error: error instanceof Error ? error.message : "That can't be done right now.",
      };
    }

    const next: LiveMatchRecord = { ...record, events, lastOpId: input.opId };
    const applied = await prisma.$transaction(async (tx) => {
      const { count } = await tx.match.updateMany({
        where: { id: matchId, liveRev: input.baseRev, status: "IN_PROGRESS" },
        data: { liveState: toJson(next), liveRev: { increment: 1 } },
      });
      if (count === 0) {
        return false;
      }
      await syncScores(tx, matchId, state);
      return true;
    });

    const fresh = await this.loadMatch(session, matchId);
    if (!fresh) {
      return { ok: false, conflict: false, error: "That match no longer exists." };
    }
    return applied
      ? { ok: true, view: toView(fresh) }
      : { ok: false, conflict: true, view: toView(fresh) };
  }

  /** Makes the result official. Same path staff use, so the bracket advances the same way. */
  async finishMatch(session: UmpireSession, matchId: string): Promise<UmpireOpResult> {
    const match = await this.loadMatch(session, matchId);
    if (!match) {
      return { ok: false, conflict: false, error: "That match no longer exists." };
    }
    if (match.status === "COMPLETED") {
      return { ok: true, view: toView(match) };
    }
    const record = parseLiveRecord(match.liveState);
    if (!record || match.status !== "IN_PROGRESS") {
      return { ok: false, conflict: true, view: toView(match) };
    }
    const state = replay(record.config, record.events);
    if (state.phase !== "match_over") {
      return { ok: false, conflict: false, error: "The match isn't decided yet." };
    }

    await matchService.completeMatch(matchId, session.tournamentCreatedById);
    await this.audit(session, "tournament.umpire_match_finished", matchId, {
      games: state.completedGames.map((game) => game.score),
    });
    const fresh = await this.loadMatch(session, matchId);
    return fresh
      ? { ok: true, view: toView(fresh) }
      : { ok: false, conflict: false, error: "That match no longer exists." };
  }

  /** A team forfeits or retires — the other team wins by walkover. */
  async forfeit(
    session: UmpireSession,
    matchId: string,
    winner: TeamIndex,
  ): Promise<UmpireOpResult> {
    const match = await this.loadMatch(session, matchId);
    if (!match) {
      return { ok: false, conflict: false, error: "That match no longer exists." };
    }
    if (!match.team2Id) {
      return { ok: false, conflict: false, error: "This is a bye — there is nothing to forfeit." };
    }
    if (match.status !== "SCHEDULED" && match.status !== "IN_PROGRESS") {
      return { ok: false, conflict: true, view: toView(match) };
    }
    const winnerTeamId = winner === 0 ? match.team1Id : match.team2Id;
    await matchService.markWalkover(matchId, winnerTeamId, session.tournamentCreatedById);
    await this.audit(session, "tournament.umpire_forfeit_recorded", matchId, { winnerTeamId });
    const fresh = await this.loadMatch(session, matchId);
    return fresh
      ? { ok: true, view: toView(fresh) }
      : { ok: false, conflict: false, error: "That match no longer exists." };
  }

  /**
   * Throws away the live record and puts the match back to "not started" —
   * for the wrong match opened, or the wrong format chosen. Only while the
   * match is still in progress; a finished match is corrected by staff.
   */
  async cancelScoring(session: UmpireSession, matchId: string): Promise<UmpireOpResult> {
    const match = await this.loadMatch(session, matchId);
    if (!match) {
      return { ok: false, conflict: false, error: "That match no longer exists." };
    }
    if (match.status !== "IN_PROGRESS" || !parseLiveRecord(match.liveState)) {
      return { ok: false, conflict: true, view: toView(match) };
    }

    await prisma.$transaction(async (tx) => {
      const { count } = await tx.match.updateMany({
        where: { id: matchId, liveRev: match.liveRev, status: "IN_PROGRESS" },
        data: {
          liveState: Prisma.DbNull,
          liveRev: { increment: 1 },
          status: "SCHEDULED",
          startedAt: null,
          umpireName: null,
        },
      });
      if (count > 0) {
        await tx.score.deleteMany({ where: { matchId } });
      }
    });
    await this.audit(session, "tournament.umpire_scoring_cancelled", matchId, {});
    const fresh = await this.loadMatch(session, matchId);
    return fresh
      ? { ok: true, view: toView(fresh) }
      : { ok: false, conflict: false, error: "That match no longer exists." };
  }

  private async loadMatch(session: UmpireSession, matchId: string): Promise<MatchRow | null> {
    const match = await prisma.match.findUnique({ where: { id: matchId }, include: matchInclude });
    if (!match || match.tournamentCategory?.tournamentId !== session.tournamentId) {
      return null;
    }
    return match;
  }

  // AuditLog needs a real User; an umpire isn't one. Rows are written
  // under the tournament's creator with the umpire's typed name in the
  // payload, so "who did this" is still answerable.
  private async audit(
    session: UmpireSession,
    action: string,
    matchId: string,
    values: Record<string, unknown>,
  ): Promise<void> {
    try {
      await prisma.auditLog.create({
        data: {
          userId: session.tournamentCreatedById,
          action,
          entityType: "Match",
          entityId: matchId,
          newValues: JSON.parse(
            JSON.stringify({ ...values, umpireName: session.umpireName }),
          ) as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      logger.error({ err: error, action, matchId }, "Failed to write audit log entry");
    }
  }
}

export const umpireService = new UmpireService();
