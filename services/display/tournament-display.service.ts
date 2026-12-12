import type { StagedGroupSlot } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { courtService } from "@/services/court/court.service";
import { STAGE_LABELS } from "@/lib/match-stage";
import { formatTeamPoolNumber } from "@/services/tournaments/bracket-generator";
import { categoryPodium, PODIUM_PLACES } from "@/services/tournaments/podium";
import { standingsService } from "@/services/tournaments/standings.service";
import { dayBreakOf, parseMatchSettings } from "@/services/tournaments/match-settings";
import {
  categoryRules,
  playoffPicture,
  playoffTimes,
  type PlayoffSeed,
} from "@/services/tournaments/playoff-picture";
import {
  calculateWildcardRace,
  eliminationRoundIsFinished,
} from "@/services/tournaments/wildcards";
import { readLiveState, serverDots } from "@/services/tournaments/umpire-scoring";

// Owner request (2026-08-09): a TV display for tournaments (/tourtv),
// same concept as the Open Play TV (services/display/display.service.ts)
// but for doubles matches instead of open-play foursomes. Deliberately a
// SEPARATE service/file, not a mode on displayService — the underlying
// data (Match, not GameAssignment/Booking) and shape (two teams, not a
// player list) are different enough that sharing one function would mean
// threading a discriminated branch through nearly every line. Small
// formatting helpers below are duplicated from display.service.ts rather
// than imported, same "small per-service formatting, not cross-imported"
// precedent already used throughout this codebase.

export interface TournamentDisplayTeam {
  // 1 name (singles) or 2 (doubles) — "First L." shortened, same
  // BUILD-SPEC.md §12 "no full names on a public display" rule the Open
  // Play TV already follows.
  names: string[];
  // Owner request (2026-08-12): "can the team has numbers. like what
  // number they are in the pool or bracket" — "1a"/"2a" style (services/
  // tournaments/bracket-generator.ts's formatTeamPoolNumber). Null for
  // an unassigned team or a match from a non-pooled category.
  number: string | null;
}

export interface TournamentDisplayMatch {
  id: string;
  // Null for a match in `unscheduled` below — no court to name yet.
  courtName: string | null;
  team1: TournamentDisplayTeam;
  team2: TournamentDisplayTeam;
  categoryLabel: string;
  // Owner request (2026-12-05): "indicate if the match is round robin
  // or elimination or qf or semis … so people will know what is the
  // match that is happening." "Round robin · Bracket A", "Quarterfinal",
  // "Semifinal", "Battle for bronze", "Battle for gold". Optional: a
  // screen still holding the previous version of the feed has none.
  stageLabel?: string;
  // Owner request (2026-12-06): "can the umpire name appear as well …
  // umpire only at the bottom not other details." Whoever is scoring the
  // match from the umpire app; null until someone has opened it there.
  umpireName?: string | null;
  // Owner report (2026-12-12): "in /ttv right now, the sched for mens is
  // appearing. it shouldnt be coz its for tomorrow and off on tv is the
  // settings … they are on next up and so on." True when the match's
  // category is switched off for the TV; the TV leaves such a match out
  // of the boxes it fills by itself. The phone page shows them all.
  hiddenOnTv?: boolean;
  status: "SCHEDULED" | "IN_PROGRESS";
  // Null until a court has ever been assigned — the TV watches this
  // value (paired with the match id) to decide when to (re-)speak, not
  // the courtId/status itself. See Match.announcementRequestedAt's own
  // schema comment.
  announcementRequestedAt: string | null;
  // Owner request (2026-08-15): staff manually stages a match into a
  // holding pen from the Scoresheet dropdown, ahead of assigning it a
  // real court — see Match.stagedSlot's own schema comment. Null for
  // every match on a real court or still fully unscheduled.
  stagedSlot: StagedGroupSlot | null;
  // Owner request (2026-12-02): "i also want to include the time" and
  // "also want a live score." Estimated start (ISO, null when the desk
  // gave none); one [team1, team2] pair per game, the last being the game
  // in progress; and which team is serving when an umpire is scoring the
  // match point by point (null otherwise).
  scheduledAt: string | null;
  scores: [number, number][];
  servingTeam: 0 | 1 | null;
  // "●" for the first server, "●●" for the second (owner request,
  // 2026-12-02: "2 dots if 2nd server"); null when nobody is serving.
  servingDots: string | null;
}

// Owner request (2026-12-02): "we only have 1 tv and small 1 … i want
// that it be alternate with the brackets and the points system." The one
// screen takes turns between the courts and these boards — the standings
// ("points system") and the matches of each category.
export interface TournamentDisplayStandingRow {
  team: string;
  number: string | null;
  played: number;
  wins: number;
  losses: number;
  pointDifferential: number;
}

export interface TournamentDisplayBoardMatch {
  id: string;
  team1: string;
  team2: string;
  scores: [number, number][];
  // 0 = team1 won, 1 = team2 won, null = not decided yet.
  winner: 0 | 1 | null;
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "WALKOVER";
  scheduledAt: string | null;
  courtName: string | null;
}

// Owner request (2026-12-02): "once the game is finished, it flashes in
// the screen. there's also a screen for the latest games and the scores.
// maybe 4-5 games history." A finished match, newest first.
export interface TournamentDisplayResult extends TournamentDisplayBoardMatch {
  // "Beginner's Battle — Men's · Semifinal"
  label: string;
  // Its category is switched off for the TV: left out of the TV's
  // Latest results list, still on the phone page.
  hiddenOnTv?: boolean;
  // Older than the overall last few — sent only so the TV's list stays
  // full when hidden categories hold the newest results. The phone page
  // leaves these out, and the TV never flashes them.
  beyondLatest?: boolean;
}

// Owner (2026-12-05): "only the last 3 or 4 matches" — four.
export const TV_RECENT_RESULTS = 4;

// Courts the knockout rounds are spread over when estimating their
// times — the venue's three.
const PLAYOFF_COURTS = 3;

// Owner request (2026-12-04): the wildcard race, for the TV and the
// phone page.
export interface TournamentDisplayWildcardRow {
  team: string;
  number: string | null;
  bracket: string;
  played: number;
  wins: number;
  losses: number;
  /** Whole percent, 0–100. */
  winPct: number;
  pointDifferentialPerMatch: number;
  qualifies: boolean;
  tiedAtCut: boolean;
}

export interface TournamentDisplayPlayoffTeam {
  seed: number;
  team: string;
  number: string | null;
  /** "1st in Bracket A", "Wildcard (3rd in Bracket B)". */
  via: string;
}

export interface TournamentDisplayPlayoff {
  /** False while bracket matches are still to be played. */
  complete: boolean;
  firstRound: string;
  pairings: {
    label: string;
    /** The slot in words: "Best bracket winner v a wildcard". */
    slot: string;
    /** Estimated start (ISO), carried on from the last bracket match. */
    time?: string | null;
    team1: TournamentDisplayPlayoffTeam;
    team2: TournamentDisplayPlayoffTeam;
  }[];
  later: string[];
  /** Estimated start (ISO) of each `later` line, same order. */
  laterTimes?: (string | null)[];
}

export interface TournamentDisplayPodium {
  // `club`: the team's own name ("A's Court Boracay"), when it has one —
  // owner request (2026-12-11): "the podium winners after their names
  // can we include their team names".
  places: { label: string; team: string | null; club?: string | null }[];
  // Whether the venue TV shows the winners. Always true now: the owner
  // settled on (2026-12-05) "once all matches are done … only show the
  // podium winners", so a finished category's winners stay on the TV
  // until that category is switched off with its "On TV" switch. The
  // field stays so a TV on an older version of the page keeps working.
  showOnTv: boolean;
}

export interface TournamentDisplayWildcards {
  spots: number;
  rows: TournamentDisplayWildcardRow[];
}

export interface TournamentDisplayCategoryBoard {
  id: string;
  name: string;
  // One entry per pool (label null = the category has no pools). Empty
  // for a knockout category — its bracket IS its standing.
  standings: { label: string | null; rows: TournamentDisplayStandingRow[] }[];
  // The third-placed teams ranked for the wildcard places; null when
  // the category has none (see services/tournaments/wildcards.ts).
  wildcards: TournamentDisplayWildcards | null;
  // Owner request (2026-12-04): the short rules of the category, one
  // sentence each, and who meets whom in the playoff as the standings
  // stand. See services/tournaments/playoff-picture.ts. Both optional
  // for a screen still holding the previous version of the feed.
  // Switched off for the venue TV on the tournament page. The TV leaves
  // this category's screens out; the phone page ignores the flag.
  hiddenOnTv?: boolean;
  rules?: string[];
  playoff?: TournamentDisplayPlayoff | null;
  // Owner request (2026-12-05): the winners, once the medal matches are
  // finished — champion, 1st runner-up (lost the final), 2nd runner-up
  // (won the bronze match). A place still undecided is null.
  podium?: TournamentDisplayPodium | null;
  // "Pool A", "Round 1", "Semifinal" … in playing order.
  groups: { label: string; playoff: boolean; matches: TournamentDisplayBoardMatch[] }[];
}

export interface TournamentDisplayCourt {
  courtName: string;
  // [0] is playing now (IN_PROGRESS) or up first (earliest SCHEDULED) on
  // this court; anything after it is queued behind — "the next teams who
  // would play" (owner request, 2026-08-15), not just a single match per
  // court like before.
  matches: TournamentDisplayMatch[];
}

export interface TournamentDisplayData {
  generatedAt: string;
  courts: TournamentDisplayCourt[];
  // Every match that hasn't been assigned a court yet — owner request
  // (2026-08-15): "i want every match to be shown in /tourtv," not just
  // the ones already on a court. Excludes staged matches (see `staged`
  // below) — a match is either staged or truly unscheduled, never both.
  unscheduled: TournamentDisplayMatch[];
  // Owner request (2026-08-15): "add also in the dropdown the next up
  // after that and then... no voice announcements for next up after
  // that and then" — matches staff manually staged from the Scoresheet,
  // one array entry per staged match, in NEXT_UP/AFTER_THAT/THEN order.
  // NextUpRow reads this directly instead of auto-deriving overflow from
  // each court's own queue, now that staging is an explicit staff action.
  staged: TournamentDisplayMatch[];
  // Owner request (2026-08-15): "use their logo" — the organizer's own
  // branding (Tournament.logoUrl), shown alongside The Courtroom's own
  // logo in the header, emphasized. Null whenever this feed spans
  // matches from more than one tournament (or none) — showing one
  // tournament's logo while displaying another's matches would be
  // actively misleading, so this only ever resolves when every match on
  // screen belongs to the exact same tournament.
  tournamentName: string | null;
  tournamentLogoUrl: string | null;
  // Standings and matches per category, for the rotating boards. Empty
  // whenever no single tournament could be resolved (same rule as the
  // logo above) — one tournament's standings must never rotate in under
  // another's name.
  boards: TournamentDisplayCategoryBoard[];
  // The last few finished matches, newest first — the "Latest results"
  // screen, and what the TV watches to flash a result the moment a match
  // ends. Empty under the same rule as `boards`.
  recentResults: TournamentDisplayResult[];
}

// Owner request (2026-08-15): "i want u to maximize the space so u can
// input all the complete names" — full names now, not the "First L."
// shortened form display.service.ts's own shortDisplayName still uses
// (see that file's own comment on the general public-display privacy
// convention) — the owner explicitly wants full names on THIS screen
// specifically, for THIS tournament's own audience, overriding that
// default here only.
function shortDisplayName(fullName: string | null | undefined): string {
  const trimmed = (fullName ?? "").trim();
  if (!trimmed) {
    return "Guest";
  }
  if (trimmed.includes("@")) {
    return trimmed.split("@")[0] || "Guest";
  }
  return trimmed;
}

// Which team is serving, when an umpire is scoring the match rally by
// rally from /umpire. Null for a match scored the old way (set scores
// typed on the dashboard) or between games.
function servingOf(liveState: unknown): {
  servingTeam: 0 | 1 | null;
  servingDots: string | null;
} {
  const live = readLiveState(liveState);
  if (!live || live.state.phase !== "playing") {
    return { servingTeam: null, servingDots: null };
  }
  return {
    servingTeam: live.state.servingTeam,
    servingDots: serverDots(live.record.config.doubles, live.state.serverNumber),
  };
}

const PLAYOFF_STAGE_NAMES: Record<string, string> = {
  ELIMINATION: "Knockout round",
  QUARTERFINAL: "Quarterfinal",
  SEMIFINAL: "Semifinal",
  BRONZE: "Battle for bronze",
  FINAL: "Battle for gold · Final",
};

// What kind of match this is, in the words the venue uses.
export function matchStageLabel(
  stage: string | null,
  format: string | null,
  poolLabel: string | null,
  round: number | null,
): string {
  if (stage) {
    return PLAYOFF_STAGE_NAMES[stage] ?? stage;
  }
  if (format === "ROUND_ROBIN") {
    // Owner (2026-12-05): "instead of round robin we will use
    // elimination" — "elimination round" is what players here call the
    // bracket stage. The rules text spells out that nobody is out after
    // one loss.
    return poolLabel ? `Elimination round · Bracket ${poolLabel}` : "Elimination round";
  }
  return round ? `Knockout · Round ${round}` : "Knockout";
}

type MatchTeam = {
  player1: { user: { name: string | null; email: string | null } };
  player2: { user: { name: string | null; email: string | null } } | null;
};

function toDisplayTeam(team: MatchTeam, number: string | null): TournamentDisplayTeam {
  const names = [shortDisplayName(team.player1.user.name ?? team.player1.user.email)];
  if (team.player2) {
    names.push(shortDisplayName(team.player2.user.name ?? team.player2.user.email));
  }
  return { names, number };
}

export class TournamentDisplayService {
  // Every not-yet-finished match with a real opponent — widened
  // 2026-08-15 from "only matches with a court assigned" (owner request:
  // "i want every match to be shown," plus a real per-court queue, not
  // just whichever single match happens to be on court right now). A
  // bye (team2Id null — Single Elimination odd-team-count slot) has
  // nothing to display against, so it's still excluded outright, not
  // shown half-empty; COMPLETED/CANCELLED/WALKOVER stay excluded too —
  // nothing left to queue or announce for those.
  async getDisplayData(): Promise<TournamentDisplayData> {
    const activeCourts = await courtService.listCourts();
    const matches = await prisma.match.findMany({
      where: {
        team2Id: { not: null },
        status: { in: ["SCHEDULED", "IN_PROGRESS"] },
      },
      include: {
        court: true,
        scores: { orderBy: { setNumber: "asc" } },
        team1: {
          include: {
            player1: { include: { user: { select: { name: true, email: true } } } },
            player2: { include: { user: { select: { name: true, email: true } } } },
          },
        },
        team2: {
          include: {
            player1: { include: { user: { select: { name: true, email: true } } } },
            player2: { include: { user: { select: { name: true, email: true } } } },
          },
        },
        tournamentCategory: {
          include: {
            tournament: { select: { id: true, name: true, logoUrl: true, matchSettings: true } },
          },
        },
      },
      // IN_PROGRESS first (already on court, most relevant), then
      // SCHEDULED ordered by whenever they were assigned — scheduledAt
      // can be null (staff can assign a court without a specific time,
      // since matches are typically walk-up-and-assign on the day), so
      // fall back to the assignment moment itself.
      orderBy: [{ status: "asc" }, { scheduledAt: "asc" }, { announcementRequestedAt: "asc" }],
    });

    const filtered = matches.filter(
      (match): match is typeof match & { team2: NonNullable<typeof match.team2> } =>
        Boolean(match.team2),
    );

    // Owner request (2026-08-12): team numbers — a Match has no direct
    // link to a registration (same reason Match.poolLabel is itself
    // denormalized, see that field's own schema comment), so each
    // team's poolLabel/poolPosition is looked up here, scoped by
    // (categoryId, teamId) since the same team could theoretically be
    // registered under different categories across the facility-wide
    // set of matches this display spans.
    const registrations = await prisma.tournamentRegistration.findMany({
      where: {
        teamId: {
          in: [...new Set(filtered.flatMap((match) => [match.team1Id, match.team2Id as string]))],
        },
      },
      select: { teamId: true, tournamentCategoryId: true, poolLabel: true, poolPosition: true },
    });
    const numberByCategoryAndTeam = new Map<string, string | null>();
    for (const registration of registrations) {
      numberByCategoryAndTeam.set(
        `${registration.tournamentCategoryId}:${registration.teamId}`,
        formatTeamPoolNumber(registration.poolLabel, registration.poolPosition),
      );
    }

    const toDisplayMatch = (match: (typeof filtered)[number]): TournamentDisplayMatch => ({
      id: match.id,
      courtName: match.court?.name ?? null,
      team1: toDisplayTeam(
        match.team1,
        numberByCategoryAndTeam.get(`${match.tournamentCategoryId}:${match.team1Id}`) ?? null,
      ),
      team2: toDisplayTeam(
        match.team2,
        numberByCategoryAndTeam.get(`${match.tournamentCategoryId}:${match.team2Id}`) ?? null,
      ),
      categoryLabel: match.tournamentCategory
        ? `${match.tournamentCategory.tournament.name} — ${match.tournamentCategory.name}`
        : "Tournament",
      stageLabel: matchStageLabel(
        match.stage,
        match.tournamentCategory?.format ?? null,
        match.poolLabel,
        match.round,
      ),
      umpireName: match.umpireName?.trim() || null,
      hiddenOnTv: match.tournamentCategory
        ? parseMatchSettings(
            match.tournamentCategory.tournament.matchSettings,
          ).tvHiddenCategoryIds.includes(match.tournamentCategory.id)
        : false,
      status: match.status === "IN_PROGRESS" ? "IN_PROGRESS" : "SCHEDULED",
      announcementRequestedAt: match.announcementRequestedAt?.toISOString() ?? null,
      stagedSlot: match.stagedSlot,
      scheduledAt: match.scheduledAt?.toISOString() ?? null,
      scores: match.scores.map((score) => [score.team1Score, score.team2Score]),
      ...servingOf(match.liveState),
    });

    // Grouped by court, not one flat list — "queue in every court the
    // next teams who would play" (owner request, 2026-08-15). The SQL
    // ORDER BY above (status, then scheduledAt, then
    // announcementRequestedAt) already puts each court's own matches in
    // the right queue order as they're encountered here, so no re-sort
    // is needed within a group.
    //
    // Seeded with EVERY real, active court up front (owner report,
    // 2026-08-15, live on the real screen: "where are the steady boxes
    // for courts 1 2 and 3" — a court with nothing assigned yet used to
    // not appear at all, since it was only ever added to this map when
    // a match referenced it). Matches an empty court to "no games
    // assigned," same as /tv's own AVAILABLE state for a court with no
    // bookings — the box itself is always there.
    const courtsByName = new Map<string, TournamentDisplayMatch[]>(
      activeCourts.map((court) => [court.name, []]),
    );
    const unscheduled: TournamentDisplayMatch[] = [];
    const staged: TournamentDisplayMatch[] = [];
    for (const match of filtered) {
      const displayMatch = toDisplayMatch(match);
      if (match.court) {
        const existing = courtsByName.get(match.court.name);
        if (existing) {
          existing.push(displayMatch);
        } else {
          courtsByName.set(match.court.name, [displayMatch]);
        }
      } else if (match.stagedSlot) {
        staged.push(displayMatch);
      } else {
        unscheduled.push(displayMatch);
      }
    }
    // Tournaments only ever use the first three; the rack values exist
    // for open play (lib/staged-slots.ts) and sort after them.
    const stagedSlotOrder: Record<StagedGroupSlot, number> = {
      NEXT_UP: 0,
      AFTER_THAT: 1,
      THEN: 2,
      RACK_4: 3,
      RACK_5: 4,
      RACK_6: 5,
      RACK_7: 6,
      RACK_8: 7,
      RACK_9: 8,
      RACK_10: 9,
      RACK_11: 10,
      RACK_12: 11,
      RACK_13: 12,
      RACK_14: 13,
      RACK_15: 14,
    };
    staged.sort((a, b) => stagedSlotOrder[a.stagedSlot!] - stagedSlotOrder[b.stagedSlot!]);

    const courts: TournamentDisplayCourt[] = Array.from(courtsByName.entries())
      .map(([courtName, courtMatches]) => ({ courtName, matches: courtMatches }))
      .sort((a, b) => a.courtName.localeCompare(b.courtName));

    const distinctTournaments = new Map(
      filtered
        .map((match) => match.tournamentCategory?.tournament)
        .filter((tournament): tournament is NonNullable<typeof tournament> => Boolean(tournament))
        .map((tournament) => [tournament.id, tournament]),
    );
    let soleTournament =
      distinctTournaments.size === 1 ? [...distinctTournaments.values()][0] : null;

    // Owner report (2026-08-15): "the sayans and friends logo and the
    // text... is gone" — happens during a genuine lull with zero
    // matches currently SCHEDULED/IN_PROGRESS anywhere (e.g. between
    // rounds, before the next round's matches exist yet), so there's no
    // match at all to derive a tournament from. Falls back to whichever
    // Tournament is still "live" — deliberately NOT narrowed to just the
    // IN_PROGRESS status: real usage confirmed a tournament can be
    // actively being played on real courts while the owner never
    // clicked the separate status control to flip it to IN_PROGRESS
    // (production had "Sayans and Friends" sitting at REGISTRATION_OPEN
    // the whole time). Anything that isn't DRAFT (not started) or a
    // finished/dead state (COMPLETED, CANCELLED) counts as "the one
    // currently happening." Only resolved when there's exactly one, same
    // "don't guess when ambiguous" precedent as the match-derived path
    // above.
    if (!soleTournament && distinctTournaments.size === 0) {
      const liveTournaments = await prisma.tournament.findMany({
        where: { status: { notIn: ["DRAFT", "COMPLETED", "CANCELLED"] } },
        select: { id: true, name: true, logoUrl: true, matchSettings: true },
      });
      if (liveTournaments.length === 1) {
        soleTournament = liveTournaments[0];
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      courts,
      unscheduled,
      staged,
      tournamentName: soleTournament?.name ?? null,
      tournamentLogoUrl: soleTournament?.logoUrl ?? null,
      boards: soleTournament ? await this.getBoards(soleTournament.id) : [],
      recentResults: soleTournament ? await this.getRecentResults(soleTournament.id) : [],
    };
  }

  private async getRecentResults(tournamentId: string): Promise<TournamentDisplayResult[]> {
    const player = { include: { user: { select: { name: true, email: true } } } } as const;
    const team = { include: { player1: player, player2: player } } as const;
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { matchSettings: true },
    });
    const hiddenCategoryIds = parseMatchSettings(tournament?.matchSettings).tvHiddenCategoryIds;
    const latest = (onlyShownOnTv: boolean) =>
      prisma.match.findMany({
        where: {
          tournamentCategory: { tournamentId, deletedAt: null },
          ...(onlyShownOnTv ? { tournamentCategoryId: { notIn: hiddenCategoryIds } } : {}),
          team2Id: { not: null },
          winnerTeamId: { not: null },
          status: { in: ["COMPLETED", "WALKOVER"] },
        },
        include: {
          team1: team,
          team2: team,
          scores: { orderBy: { setNumber: "asc" } },
          tournamentCategory: { select: { name: true } },
        },
        // completedAt is the moment the result was confirmed; updatedAt
        // covers a walkover recorded without one.
        orderBy: [{ completedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
        take: TV_RECENT_RESULTS,
      });

    // Owner request (2026-12-11): "in /ttv /tourtv the latest results
    // for beg is still there. can we remove it" — the TV lists only the
    // categories switched on for it, so its last few are fetched apart
    // from the overall last few (the phone page and the result flash).
    const overall = await latest(false);
    const shownOnTv = hiddenCategoryIds.length > 0 ? await latest(true) : [];
    const overallIds = new Set(overall.map((match) => match.id));
    const matches = [...overall, ...shownOnTv.filter((match) => !overallIds.has(match.id))];

    return matches.map((match) => {
      const round = match.stage
        ? (STAGE_LABELS[match.stage] ?? match.stage)
        : match.poolLabel
          ? `Bracket ${match.poolLabel}`
          : null;
      return {
        id: match.id,
        label: [match.tournamentCategory?.name, round].filter(Boolean).join(" · "),
        team1: toDisplayTeam(match.team1, null).names.join(" / "),
        team2: match.team2 ? toDisplayTeam(match.team2, null).names.join(" / ") : "BYE",
        scores: match.scores.map((score): [number, number] => [score.team1Score, score.team2Score]),
        winner: match.winnerTeamId === match.team1Id ? 0 : 1,
        status: match.status as TournamentDisplayBoardMatch["status"],
        scheduledAt: match.scheduledAt?.toISOString() ?? null,
        courtName: null,
        hiddenOnTv: hiddenCategoryIds.includes(match.tournamentCategoryId ?? ""),
        beyondLatest: !overallIds.has(match.id),
      };
    });
  }

  private async getBoards(tournamentId: string): Promise<TournamentDisplayCategoryBoard[]> {
    const categories = await prisma.tournamentCategory.findMany({
      where: { tournamentId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      include: {
        tournament: { select: { matchSettings: true } },
        registrations: {
          select: {
            teamId: true,
            poolLabel: true,
            poolPosition: true,
            team: {
              include: {
                player1: { include: { user: { select: { name: true, email: true } } } },
                player2: { include: { user: { select: { name: true, email: true } } } },
              },
            },
          },
        },
        matches: {
          where: { team2Id: { not: null }, status: { not: "CANCELLED" } },
          include: { court: { select: { name: true } }, scores: { orderBy: { setNumber: "asc" } } },
          orderBy: [{ round: "asc" }, { bracketPosition: "asc" }, { createdAt: "asc" }],
        },
      },
    });

    const boards: TournamentDisplayCategoryBoard[] = [];
    for (const category of categories) {
      // Same "bracketing is done" gate as the public page: a category
      // with no matches yet has nothing to put on a board.
      if (category.matches.length === 0) {
        continue;
      }
      const teamNames = new Map<string, string>();
      const teamClubs = new Map<string, string>();
      const teamNumbers = new Map<string, string | null>();
      for (const registration of category.registrations) {
        if (registration.team.name?.trim()) {
          teamClubs.set(registration.teamId, registration.team.name.trim());
        }
        teamNames.set(
          registration.teamId,
          toDisplayTeam(registration.team, null).names.join(" / "),
        );
        teamNumbers.set(
          registration.teamId,
          formatTeamPoolNumber(registration.poolLabel, registration.poolPosition),
        );
      }
      const nameOf = (teamId: string | null) => (teamId && teamNames.get(teamId)) || "TBD";

      const standings: TournamentDisplayCategoryBoard["standings"] = [];
      const result = await standingsService.getStandings(category.id);
      if (result.format === "ROUND_ROBIN") {
        for (const row of result.rows) {
          let pool = standings.find((entry) => entry.label === row.poolLabel);
          if (!pool) {
            pool = { label: row.poolLabel, rows: [] };
            standings.push(pool);
          }
          pool.rows.push({
            team: nameOf(row.teamId),
            number: teamNumbers.get(row.teamId) ?? null,
            played: row.played,
            wins: row.wins,
            losses: row.losses,
            pointDifferential: row.pointDifferential,
          });
        }
      }

      // Not before every team has played once — until then the "third
      // places" are only list order (see eliminationRoundIsFinished).
      const race =
        result.format === "ROUND_ROBIN" && eliminationRoundIsFinished(result.rows)
          ? calculateWildcardRace(result.rows)
          : null;
      const wildcards: TournamentDisplayWildcards | null = race
        ? {
            spots: race.spots,
            rows: race.rows.map((row) => ({
              team: nameOf(row.teamId),
              number: teamNumbers.get(row.teamId) ?? null,
              bracket: row.poolLabel,
              played: row.played,
              wins: row.wins,
              losses: row.losses,
              winPct: Math.round(row.winPct * 100),
              pointDifferentialPerMatch: Math.round(row.pointDifferentialPerMatch * 10) / 10,
              qualifies: row.qualifies,
              tiedAtCut: row.tiedAtCut,
            })),
          }
        : null;

      // Rules and playoff picture: round robin only (a knockout
      // category's bracket already is its road to the final).
      const poolCount = new Set(
        result.format === "ROUND_ROBIN"
          ? result.rows.map((row) => row.poolLabel).filter((label) => label !== null)
          : [],
      ).size;
      const rules =
        result.format === "ROUND_ROBIN"
          ? categoryRules({
              poolCount,
              formats: parseMatchSettings(category.tournament.matchSettings).formats,
            })
          : [];
      const picture = result.format === "ROUND_ROBIN" ? playoffPicture(result.rows) : null;
      const playoffTeam = (seed: PlayoffSeed): TournamentDisplayPlayoffTeam => ({
        seed: seed.seed,
        team: nameOf(seed.teamId),
        number: teamNumbers.get(seed.teamId) ?? null,
        via: seed.via,
      });
      // Once the real playoff matches exist they are the truth; the
      // worked-out picture steps aside.
      const hasPlayoffMatches = category.matches.some((match) => match.stage !== null);
      const lastBracketStart = category.matches
        .filter((match) => match.stage === null && match.scheduledAt !== null)
        .reduce<Date | null>(
          (latest, match) =>
            match.scheduledAt && (!latest || match.scheduledAt > latest)
              ? match.scheduledAt
              : latest,
          null,
        );
      const times = picture
        ? playoffTimes(
            picture,
            lastBracketStart,
            parseMatchSettings(category.tournament.matchSettings).minutesPerMatch,
            PLAYOFF_COURTS,
            dayBreakOf(parseMatchSettings(category.tournament.matchSettings)),
          )
        : null;
      const playoff: TournamentDisplayPlayoff | null =
        picture && !hasPlayoffMatches
          ? {
              laterTimes: times?.later.map((time) => time?.toISOString() ?? null),
              complete: picture.complete,
              firstRound: picture.firstRound,
              pairings: picture.pairings.map((pairing, pairingIndex) => ({
                time: times?.pairings[pairingIndex]?.toISOString() ?? null,
                label: pairing.label,
                slot: pairing.slot,
                team1: playoffTeam(pairing.team1),
                team2: playoffTeam(pairing.team2),
              })),
              later: picture.later,
            }
          : null;

      const medals = categoryPodium(category.matches);
      const podium: TournamentDisplayPodium | null = medals
        ? {
            showOnTv: true,
            // Only the places that exist: no bronze match played means
            // no 2nd runner-up line, not a "to be decided" one.
            places: PODIUM_PLACES.filter((place) => medals[place.key] !== null).map((place) => ({
              label: place.label,
              team: nameOf(medals[place.key]),
              club: teamClubs.get(medals[place.key] ?? "") ?? null,
            })),
          }
        : null;

      const isRoundRobin = category.format === "ROUND_ROBIN";
      const groups: TournamentDisplayCategoryBoard["groups"] = [];
      for (const match of category.matches) {
        const playoff = match.stage !== null;
        const label = match.stage
          ? (STAGE_LABELS[match.stage] ?? match.stage)
          : isRoundRobin
            ? match.poolLabel
              ? `Bracket ${match.poolLabel}`
              : "Matches"
            : `Round ${match.round ?? 1}`;
        let group = groups.find((entry) => entry.label === label);
        if (!group) {
          group = { label, playoff, matches: [] };
          groups.push(group);
        }
        group.matches.push({
          id: match.id,
          team1: nameOf(match.team1Id),
          team2: nameOf(match.team2Id),
          scores: match.scores.map((score) => [score.team1Score, score.team2Score]),
          winner: match.winnerTeamId === null ? null : match.winnerTeamId === match.team1Id ? 0 : 1,
          status: match.status as TournamentDisplayBoardMatch["status"],
          scheduledAt: match.scheduledAt?.toISOString() ?? null,
          courtName: match.court?.name ?? null,
        });
      }
      // Pools and rounds first, then the playoff stages in bracket order
      // (quarters, semis, bronze, final) however they were created.
      const stageRank = (label: string) => Object.values(STAGE_LABELS).indexOf(label);
      groups.sort(
        (a, b) =>
          Number(a.playoff) - Number(b.playoff) ||
          (a.playoff
            ? stageRank(a.label) - stageRank(b.label)
            : a.label.localeCompare(b.label, undefined, { numeric: true })),
      );

      boards.push({
        id: category.id,
        name: category.name,
        standings,
        wildcards,
        hiddenOnTv: parseMatchSettings(
          category.tournament.matchSettings,
        ).tvHiddenCategoryIds.includes(category.id),
        rules,
        playoff,
        podium,
        groups,
      });
    }
    return boards;
  }
}

export const tournamentDisplayService = new TournamentDisplayService();
