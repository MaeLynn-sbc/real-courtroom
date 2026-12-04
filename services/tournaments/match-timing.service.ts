import { dayBreakOf, parseMatchSettings } from "@/services/tournaments/match-settings";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  orderForTiming,
  planMatchTimes,
  type TimingOptions,
} from "@/services/tournaments/match-timing";

// Owner request (2026-12-02): "we will put a start to every match but can
// manually edit it." Estimated start times live in Match.scheduledAt —
// the column the public page, the umpire app and /tourtv already read.
// Setting a time never assigns a court and never triggers a TV
// announcement; calling a match to a court stays a separate desk action.

export interface MatchTimeRow {
  id: string;
  categoryId: string | null;
  categoryName: string;
  round: number | null;
  stage: string | null;
  poolLabel: string | null;
  team1: string;
  team2: string;
  courtName: string | null;
  status: string;
  scheduledAt: Date | null;
}

const playerSelect = { include: { user: { select: { name: true } } } } as const;
const teamSelect = { include: { player1: playerSelect, player2: playerSelect } } as const;

function teamLabel(team: {
  player1: { user: { name: string | null } };
  player2: { user: { name: string | null } } | null;
}): string {
  const first = team.player1.user.name ?? "Unknown player";
  return team.player2 ? `${first} / ${team.player2.user.name ?? "Unknown player"}` : first;
}

export class MatchTimingService {
  // Every match that still has to be played (byes excluded), in playing
  // order — timed matches by their time, then the untimed ones.
  async listUpcoming(tournamentId: string): Promise<MatchTimeRow[]> {
    const matches = await prisma.match.findMany({
      where: {
        tournamentCategory: { tournamentId, deletedAt: null },
        team2Id: { not: null },
        status: { in: ["SCHEDULED", "IN_PROGRESS"] },
      },
      include: {
        team1: teamSelect,
        team2: teamSelect,
        court: { select: { name: true } },
        tournamentCategory: { select: { name: true } },
      },
    });

    const ordered = orderForTiming(
      matches.map((match) => ({ ...match, categoryId: match.tournamentCategoryId })),
    );
    const rank = new Map(ordered.map((match, index) => [match.id, index]));

    return ordered
      .map((match) => ({
        id: match.id,
        categoryId: match.tournamentCategoryId,
        categoryName: match.tournamentCategory?.name ?? "Match",
        round: match.round,
        stage: match.stage,
        poolLabel: match.poolLabel,
        team1: teamLabel(match.team1),
        team2: match.team2 ? teamLabel(match.team2) : "BYE",
        courtName: match.court?.name ?? null,
        status: match.status,
        scheduledAt: match.scheduledAt,
      }))
      .sort((a, b) => {
        if (a.scheduledAt && b.scheduledAt) {
          return (
            a.scheduledAt.getTime() - b.scheduledAt.getTime() ||
            (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)
          );
        }
        if (a.scheduledAt || b.scheduledAt) {
          return a.scheduledAt ? -1 : 1;
        }
        return (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0);
      });
  }

  // Gives every match that hasn't started yet a time, replacing whatever
  // time it had. Matches already in progress or finished are left alone,
  // so this is safe to re-run mid-tournament when the day runs late
  // ("start the rest from 2:40 PM").
  async autoAssign(
    tournamentId: string,
    options: TimingOptions,
    actorUserId: string,
    // Only this category's matches (it must belong to the tournament —
    // the tournamentCategory filter below still applies). Undefined:
    // every category.
    categoryId?: string,
  ): Promise<{ count: number; lastStartAt: Date | null }> {
    const matches = await prisma.match.findMany({
      where: {
        ...(categoryId ? { tournamentCategoryId: categoryId } : {}),
        tournamentCategory: { tournamentId, deletedAt: null },
        team2Id: { not: null },
        status: "SCHEDULED",
      },
      select: {
        id: true,
        tournamentCategoryId: true,
        round: true,
        stage: true,
        bracketPosition: true,
        createdAt: true,
        team1Id: true,
        team2Id: true,
      },
    });

    // The tournament's daily break (lunch), unless the caller set one.
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { matchSettings: true },
    });
    const dayBreak =
      options.dayBreak === undefined
        ? dayBreakOf(parseMatchSettings(tournament?.matchSettings))
        : options.dayBreak;

    const plan = planMatchTimes(
      matches.map((match) => ({ ...match, categoryId: match.tournamentCategoryId })),
      { ...options, dayBreak },
    );

    await prisma.$transaction(
      plan.map((entry) =>
        // status in the WHERE: a match an umpire started in the moment
        // between the read above and this write keeps its time.
        prisma.match.updateMany({
          where: { id: entry.matchId, status: "SCHEDULED" },
          data: { scheduledAt: entry.scheduledAt },
        }),
      ),
    );

    await this.writeAuditLog(
      actorUserId,
      "tournament.match_times_assigned",
      "Tournament",
      tournamentId,
      {
        startAt: options.startAt,
        minutesPerMatch: options.minutesPerMatch,
        courtCount: options.courtCount,
        categoryId: categoryId ?? null,
        matches: plan.length,
      },
    );

    return {
      count: plan.length,
      lastStartAt: plan.length > 0 ? plan[plan.length - 1].scheduledAt : null,
    };
  }

  // One match's time, by hand. null clears it.
  async setTime(
    tournamentId: string,
    matchId: string,
    scheduledAt: Date | null,
    actorUserId: string,
  ): Promise<void> {
    const result = await prisma.match.updateMany({
      where: { id: matchId, tournamentCategory: { tournamentId } },
      data: { scheduledAt },
    });
    if (result.count === 0) {
      throw new Error("That match isn't part of this tournament.");
    }
    await this.writeAuditLog(actorUserId, "tournament.match_time_set", "Match", matchId, {
      scheduledAt,
    });
  }

  private async writeAuditLog(
    userId: string,
    action: string,
    entityType: string,
    entityId: string,
    newValues: Record<string, unknown>,
  ): Promise<void> {
    try {
      await prisma.auditLog.create({
        data: {
          userId,
          action,
          entityType,
          entityId,
          newValues: JSON.parse(JSON.stringify(newValues)),
        },
      });
    } catch (error) {
      logger.error({ err: error, action, userId }, "Failed to write audit log entry");
    }
  }
}

export const matchTimingService = new MatchTimingService();
