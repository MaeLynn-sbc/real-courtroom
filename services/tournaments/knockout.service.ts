import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { planKnockoutMatches } from "@/services/tournaments/knockout-plan";
import { dayBreakOf, parseMatchSettings } from "@/services/tournaments/match-settings";
import { playoffPicture, playoffTimes } from "@/services/tournaments/playoff-picture";
import { standingsService } from "@/services/tournaments/standings.service";
import { calculateWildcardRace } from "@/services/tournaments/wildcards";

// Creates the knockout matches that are due (see knockout-plan.ts for the
// rules). Called when the Scoresheet is opened and whenever a match is
// completed, so the next round appears by itself — with the real team
// names — the moment the round before it is decided.
//
// Safe to call at any time and from two places at once: it creates
// nothing unless the plan says a round is due, and it re-checks inside a
// serializable transaction that the round is still empty before writing.
// It never throws to its caller: a failure here must not stop a score
// from being saved or a page from loading.

const KNOCKOUT_STAGES = ["QUARTERFINAL", "SEMIFINAL", "BRONZE", "FINAL"] as const;
// The venue's three courts — used only to spread the estimated times.
const COURTS = 3;

export class KnockoutService {
  async ensureKnockoutMatches(categoryId: string, actorUserId: string): Promise<number> {
    try {
      return await this.run(categoryId, actorUserId);
    } catch (error) {
      logger.error({ err: error, categoryId }, "Could not create the knockout matches");
      return 0;
    }
  }

  private async run(categoryId: string, actorUserId: string): Promise<number> {
    const category = await prisma.tournamentCategory.findUnique({
      where: { id: categoryId },
      include: { tournament: { select: { matchSettings: true } } },
    });
    if (!category || category.deletedAt || category.format !== "ROUND_ROBIN") {
      return 0;
    }

    const standings = await standingsService.getStandings(categoryId);
    if (standings.format !== "ROUND_ROBIN") {
      return 0;
    }
    const picture = playoffPicture(standings.rows);
    if (!picture) {
      return 0;
    }
    const race = calculateWildcardRace(standings.rows);
    const wildcardsTied = race?.rows.some((row) => row.tiedAtCut) ?? false;

    const load = (client: Pick<typeof prisma, "match">) =>
      client.match.findMany({
        where: { tournamentCategoryId: categoryId, status: { not: "CANCELLED" } },
        select: {
          stage: true,
          status: true,
          bracketPosition: true,
          team1Id: true,
          team2Id: true,
          winnerTeamId: true,
          scheduledAt: true,
        },
      });

    const before = await load(prisma);
    if (planKnockoutMatches({ picture, wildcardsTied, matches: before }).length === 0) {
      return 0;
    }

    const settings = parseMatchSettings(category.tournament.matchSettings);
    const lastBracketStart = before
      .filter((match) => match.stage === null && match.scheduledAt !== null)
      .reduce<Date | null>(
        (latest, match) =>
          match.scheduledAt && (!latest || match.scheduledAt > latest) ? match.scheduledAt : latest,
        null,
      );
    const times = playoffTimes(
      picture,
      lastBracketStart,
      settings.minutesPerMatch,
      COURTS,
      dayBreakOf(settings),
    );

    const created = await prisma.$transaction(
      async (tx) => {
        // Decide again on what is in the database NOW: another request
        // may have created the round a moment ago.
        const plan = planKnockoutMatches({ picture, wildcardsTied, matches: await load(tx) });
        const rows = [];
        for (const entry of plan) {
          const estimate =
            entry.timeFrom.kind === "pairing"
              ? times.pairings[entry.timeFrom.index]
              : times.later[entry.timeFrom.index];
          rows.push(
            await tx.match.create({
              data: {
                tournamentCategoryId: categoryId,
                stage: entry.stage,
                bracketPosition: entry.bracketPosition,
                team1Id: entry.team1Id,
                team2Id: entry.team2Id,
                status: "SCHEDULED",
                scheduledAt: estimate ?? null,
              },
            }),
          );
        }
        return rows;
      },
      { isolationLevel: "Serializable" },
    );

    if (created.length > 0) {
      await prisma.auditLog.create({
        data: {
          userId: actorUserId,
          action: "tournament.knockout_matches_created",
          entityType: "TournamentCategory",
          entityId: categoryId,
          newValues: {
            matches: created.map((match) => ({
              id: match.id,
              stage: match.stage,
              bracketPosition: match.bracketPosition,
              team1Id: match.team1Id,
              team2Id: match.team2Id,
            })),
          },
        },
      });
    }
    return created.length;
  }
}

export const knockoutService = new KnockoutService();
export { KNOCKOUT_STAGES };
