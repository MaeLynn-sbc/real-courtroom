/**
 * Umpire app (owner request, 2026-11-30, Ill City tournament): "a web page
 * app where the umpire can log in. encode live scores."
 *
 * Proves, against real rows, the parts the pure scoring tests can't:
 *   1. The umpire code finds its tournament (case-insensitively), and a
 *      code already used by another tournament is refused.
 *   2. Starting a match marks it IN_PROGRESS and writes a 0-0 Score row,
 *      so the public page shows it live immediately.
 *   3. Every rally is mirrored into the Score row.
 *   4. A retried request (same opId) is applied ONCE.
 *   5. A request made against a stale rev is refused as a conflict and
 *      changes nothing — two phones can't double-score.
 *   6. Undo rolls the Score row back.
 *   7. Finishing is refused until the match is decided, then completes it
 *      with the right winner.
 *   8. In a knockout, an umpire-finished semifinal pair creates the final
 *      — the same advancement staff completion gets.
 *   9. Cancel scoring erases the record and puts the match back to
 *      SCHEDULED.
 *  10. A match from another tournament is invisible to this umpire.
 *
 * Run via `npm run test:integration`. Requires the dev database up.
 */
import "dotenv/config";

import { prisma } from "../../lib/prisma";
import { tournamentService } from "./tournament.service";
import type { UmpireConfig, UmpireEvent } from "./umpire-scoring";
import { umpireService, type UmpireOpResult } from "./umpire.service";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`FAIL: ${message}`);
  }
}

function pass(message: string): void {
  console.log(`PASS: ${message}`);
}

const CONFIG: UmpireConfig = {
  pointsToWin: 11,
  winBy: 2,
  bestOf: 1,
  timeoutsPerGame: 2,
  doubles: false,
};
const START: Extract<UmpireEvent, { type: "START_GAME" }> = {
  type: "START_GAME",
  servingTeam: 0,
  firstServers: [0, 0],
  leftTeam: 0,
};

let opCounter = 0;
function opId(): string {
  opCounter += 1;
  return `it-${Date.now()}-${opCounter}`;
}

async function makeTeam(name: string): Promise<string> {
  const memberRole = await prisma.role.findUniqueOrThrow({ where: { name: "MEMBER" } });
  const user = await prisma.user.create({ data: { name, roleId: memberRole.id } });
  const player = await prisma.player.create({ data: { userId: user.id } });
  const team = await prisma.team.create({ data: { player1Id: player.id, name } });
  return team.id;
}

function view(result: UmpireOpResult) {
  assert(result.ok, `expected ok, got ${JSON.stringify(result)}`);
  return result.view;
}

async function main(): Promise<void> {
  const owner = await prisma.user.findFirstOrThrow({ where: { username: "owner" } });
  const tournamentIds: string[] = [];
  const teamIds: string[] = [];
  const stamp = Date.now().toString(36).toUpperCase().slice(-6);
  const code = `UT${stamp}`;

  try {
    const makeTournament = async (label: string) => {
      const tournament = await tournamentService.createTournament(
        {
          name: `Umpire Test ${label} ${stamp}`,
          startDate: new Date(2026, 0, 1),
          endDate: new Date(2026, 0, 1),
          collectsPaymentOnSite: false,
        },
        owner.id,
      );
      tournamentIds.push(tournament.id);
      await prisma.tournament.update({
        where: { id: tournament.id },
        data: { status: "IN_PROGRESS" },
      });
      return tournament;
    };

    const tournament = await makeTournament("A");
    const other = await makeTournament("B");

    // 1 ─ the code
    await umpireService.setUmpireCode(tournament.id, code.toLowerCase(), owner.id);
    const found = await umpireService.findTournamentByCode(` ${code.toLowerCase()} `);
    assert(
      found?.id === tournament.id,
      "code should find its tournament, ignoring case and spaces",
    );
    let clashRefused = false;
    try {
      await umpireService.setUmpireCode(other.id, code, owner.id);
    } catch {
      clashRefused = true;
    }
    assert(clashRefused, "a code already in use by another tournament must be refused");
    assert(
      (await umpireService.findTournamentByCode("NOPE0000")) === null,
      "unknown code finds nothing",
    );
    pass("umpire code resolves its tournament; duplicate code refused");

    const session = {
      tournamentId: tournament.id,
      tournamentName: tournament.name,
      tournamentCreatedById: owner.id,
      umpireName: "Test Umpire",
    };

    const category = await tournamentService.createCategory(
      tournament.id,
      { name: "Knockout", format: "SINGLE_ELIMINATION", division: "OPEN" },
      owner.id,
    );
    for (const name of ["Ump A", "Ump B", "Ump C", "Ump D"]) {
      teamIds.push(await makeTeam(`${name} ${stamp}`));
    }
    const [semi1, semi2] = await Promise.all([
      prisma.match.create({
        data: {
          tournamentCategoryId: category.id,
          round: 1,
          bracketPosition: 0,
          team1Id: teamIds[0],
          team2Id: teamIds[1],
        },
      }),
      prisma.match.create({
        data: {
          tournamentCategoryId: category.id,
          round: 1,
          bracketPosition: 1,
          team1Id: teamIds[2],
          team2Id: teamIds[3],
        },
      }),
    ]);

    // 2 ─ start
    const startId = opId();
    let current = view(
      await umpireService.startScoring(session, semi1.id, {
        config: CONFIG,
        start: START,
        opId: startId,
      }),
    );
    assert(current.status === "IN_PROGRESS", "starting must mark the match IN_PROGRESS");
    assert(current.umpireName === "Test Umpire", "the umpire's name is recorded");
    assert(
      JSON.stringify(current.scores) === "[[0,0]]",
      "a 0-0 Score row exists the moment scoring starts",
    );
    const again = await umpireService.startScoring(session, semi1.id, {
      config: CONFIG,
      start: START,
      opId: startId,
    });
    assert(again.ok && again.view.rev === current.rev, "a retried start is a no-op");
    pass("starting a match marks it live with a 0-0 score");

    // 3 ─ rallies mirror into Score
    const rally = async (winner: 0 | 1) => {
      current = view(
        await umpireService.applyOp(session, semi1.id, {
          opId: opId(),
          baseRev: current.rev,
          op: { kind: "event", event: { type: "RALLY", winner } },
        }),
      );
    };
    await rally(0);
    await rally(0);
    assert(JSON.stringify(current.scores) === "[[2,0]]", "two points for the server show as 2-0");
    pass("rallies are mirrored into the Score row");

    // 4 ─ idempotent retry
    const retryId = opId();
    const first = view(
      await umpireService.applyOp(session, semi1.id, {
        opId: retryId,
        baseRev: current.rev,
        op: { kind: "event", event: { type: "RALLY", winner: 0 } },
      }),
    );
    const retried = view(
      await umpireService.applyOp(session, semi1.id, {
        opId: retryId,
        baseRev: current.rev,
        op: { kind: "event", event: { type: "RALLY", winner: 0 } },
      }),
    );
    assert(
      JSON.stringify(retried.scores) === "[[3,0]]" && retried.rev === first.rev,
      "a retried rally counts once",
    );
    pass("a retried request is applied once");

    // 5 ─ stale rev
    const stale = await umpireService.applyOp(session, semi1.id, {
      opId: opId(),
      baseRev: current.rev,
      op: { kind: "event", event: { type: "RALLY", winner: 0 } },
    });
    assert(!stale.ok && stale.conflict, "a stale rev must be refused as a conflict");
    assert(JSON.stringify(stale.view.scores) === "[[3,0]]", "a refused request changes nothing");
    current = stale.view;
    pass("a stale request is refused and changes nothing");

    // 6 ─ undo
    current = view(
      await umpireService.applyOp(session, semi1.id, {
        opId: opId(),
        baseRev: current.rev,
        op: { kind: "undo" },
      }),
    );
    assert(JSON.stringify(current.scores) === "[[2,0]]", "undo rolls the Score row back");
    pass("undo rolls the score back");

    // 7 ─ finish
    const early = await umpireService.finishMatch(session, semi1.id);
    assert(!early.ok && !early.conflict, "finishing an undecided match is refused");
    for (let point = 0; point < 9; point += 1) {
      await rally(0);
    }
    assert(JSON.stringify(current.scores) === "[[11,0]]", "the game reaches 11-0");
    const finished = view(await umpireService.finishMatch(session, semi1.id));
    assert(
      finished.status === "COMPLETED" && finished.winnerTeamIndex === 0,
      "finish completes with team 1 winning",
    );
    pass("finish is refused until decided, then completes with the right winner");

    // 8 ─ advancement
    await umpireService.forfeit(session, semi2.id, 1);
    const final = await prisma.match.findFirst({
      where: { tournamentCategoryId: category.id, round: 2, bracketPosition: 0 },
    });
    assert(final, "the final is created once both semifinals are decided");
    assert(
      final.team1Id === teamIds[0] && final.team2Id === teamIds[3],
      "the final holds the two winners",
    );
    pass("umpire-finished semifinals create the final");

    // 9 ─ cancel scoring
    const startedFinal = view(
      await umpireService.startScoring(session, final.id, {
        config: CONFIG,
        start: START,
        opId: opId(),
      }),
    );
    view(
      await umpireService.applyOp(session, final.id, {
        opId: opId(),
        baseRev: startedFinal.rev,
        op: { kind: "event", event: { type: "RALLY", winner: 0 } },
      }),
    );
    const cancelled = view(await umpireService.cancelScoring(session, final.id));
    assert(
      cancelled.status === "SCHEDULED" && cancelled.record === null,
      "cancel puts the match back to SCHEDULED",
    );
    assert(cancelled.scores.length === 0, "cancel erases the scores");
    pass("cancel scoring erases the record");

    // 10 ─ tournament scoping
    const otherSession = { ...session, tournamentId: other.id };
    assert(
      (await umpireService.getMatch(otherSession, final.id)) === null,
      "another tournament's umpire can't see this match",
    );
    const blocked = await umpireService.startScoring(otherSession, final.id, {
      config: CONFIG,
      start: START,
      opId: opId(),
    });
    assert(!blocked.ok, "another tournament's umpire can't score this match");
    pass("matches are scoped to the umpire's own tournament");
  } finally {
    const categories = await prisma.tournamentCategory.findMany({
      where: { tournamentId: { in: tournamentIds } },
      select: { id: true },
    });
    const categoryIds = categories.map((category) => category.id);
    const matches = await prisma.match.findMany({
      where: { tournamentCategoryId: { in: categoryIds } },
      select: { id: true },
    });
    const matchIds = matches.map((match) => match.id);
    await prisma.auditLog.deleteMany({
      where: { entityId: { in: [...matchIds, ...categoryIds, ...tournamentIds] } },
    });
    await prisma.match.deleteMany({ where: { id: { in: matchIds } } });
    await prisma.tournamentCategory.deleteMany({ where: { id: { in: categoryIds } } });
    await prisma.tournament.deleteMany({ where: { id: { in: tournamentIds } } });
    const teams = await prisma.team.findMany({
      where: { id: { in: teamIds } },
      select: { player1Id: true },
    });
    await prisma.team.deleteMany({ where: { id: { in: teamIds } } });
    const players = await prisma.player.findMany({
      where: { id: { in: teams.map((team) => team.player1Id) } },
      select: { id: true, userId: true },
    });
    await prisma.player.deleteMany({ where: { id: { in: players.map((player) => player.id) } } });
    await prisma.user.deleteMany({ where: { id: { in: players.map((player) => player.userId) } } });
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
