import type { RoundRobinStandingRow } from "@/services/tournaments/standings-calculator";
import type { StageFormat } from "@/services/tournaments/match-settings";
import { afterBreak, type DayBreak } from "@/services/tournaments/match-timing";
import { calculateWildcardRace, wildcardSpots } from "@/services/tournaments/wildcards";

// Owner request (2026-12-04): "indicate if its round robin or what do u
// call that elimination round, then after the 8 teams will be for the
// quarterfinals. then the semis will indicate the next up will be winner
// of bracket a and d or bracket b and c … so people will know who they
// will compete if they go to finals. some short rules in the system
// please so when people ask, we will have an answer."
//
// Two things, both pure (no database):
//   categoryRules()   — the short rules, as plain sentences.
//   playoffPicture()  — who is seeded where and who meets whom, worked
//                       out from the bracket standings as they stand.
//
// THE RULE, as proposed to the owner and accepted ("ok go ahead"):
//   3 brackets → top 2 of each + 2 wildcards = 8 → quarterfinals.
//     Owner (2026-12-04): "i think we only need seed 1 and 2. coz we
//     will only get 8 teams for the quarterfinals" — so no overall
//     seeding 1-8; the chart is fixed by bracket letter and place:
//       QF A: 1st A v Wildcard 1     QF C: 1st C v 2nd A
//       QF B: 1st B v Wildcard 2     QF D: 2nd B v 2nd C
//     (owner, 2026-12-05: "can it be wildcard 1 and wildcard 2?" — the
//     names say which quarterfinal a wildcard plays in, not which of
//     the two had the better record.)
//       SF 1: winner A v winner D  ·  SF 2: winner B v winner C
//     Which wildcard goes where: a wildcard never meets the winner of
//     its own bracket. The two wildcards come from two different
//     brackets, and that one rule always leaves exactly one way to
//     place them (worked through in wildcardPlacement below).
//   2 brackets → top 2 of each = 4 → semifinals, crossed over:
//     SF 1: 1st A v 2nd B · SF 2: 1st B v 2nd A
//   1 bracket (4 teams or more) → top 4 → semifinals:
//     SF 1: 1st v 4th · SF 2: 2nd v 3rd
// Any other bracket count: no picture (null) — the organizers pair the
// playoff by hand.

const DIRECT_PER_POOL = 2;
// One bracket only: the top four of it play the semifinals.
const SINGLE_BRACKET_SEMIFINALISTS = 4;
const PLACE_NAMES = ["1st", "2nd", "3rd", "4th"];

// Owner (2026-12-04): after the semifinals, "battle for bronze and
// finals … battle for gold".
const BRONZE_LINE = "Battle for bronze: loser of Semifinal 1 v loser of Semifinal 2";
const GOLD_LINE = "Battle for gold (final): winner of Semifinal 1 v winner of Semifinal 2";

export interface PlayoffSeed {
  seed: number;
  teamId: string;
  poolLabel: string;
  /** "1st in Bracket A", "Wildcard (3rd in Bracket B)". */
  via: string;
}

export interface PlayoffPairing {
  /** "Quarterfinal A", "Semifinal 1". */
  label: string;
  /**
   * The slot in words, true whoever fills it: "Best bracket winner v
   * 2nd wildcard" (owner request, 2026-12-04: "indicate the quarterfinals
   * for the sched … and how u compute it on whos gonna have a match with
   * the wildcard").
   */
  slot: string;
  team1: PlayoffSeed;
  team2: PlayoffSeed;
}

export interface PlayoffPicture {
  /** False while bracket matches are still to be played: provisional. */
  complete: boolean;
  /** "Quarterfinals" or "Semifinals" — the first knockout round. */
  firstRound: string;
  pairings: PlayoffPairing[];
  /** The rounds after it, e.g. "Semifinal 1: winner of Quarterfinal A v …". */
  later: string[];
  /**
   * Which two quarterfinals (by position in `pairings`) feed each
   * semifinal. Left out: Semifinal 1 is A v D and Semifinal 2 is B v C.
   */
  semifinalFeeds?: [[number, number], [number, number]];
}

function groupPools(rows: RoundRobinStandingRow[]): Map<string, RoundRobinStandingRow[]> | null {
  const pools = new Map<string, RoundRobinStandingRow[]>();
  for (const row of rows) {
    if (row.poolLabel === null) {
      return null;
    }
    pools.set(row.poolLabel, [...(pools.get(row.poolLabel) ?? []), row]);
  }
  return pools;
}

// `rows` as standings.service.ts returns them: ranked inside each bracket.
export function playoffPicture(rows: RoundRobinStandingRow[]): PlayoffPicture | null {
  const pools = groupPools(rows);
  if (!pools || pools.size < 1 || pools.size > 4) {
    return null;
  }
  const labels = Array.from(pools.keys()).sort();
  // Owner request (2026-12-05), Women's with 7 teams: "it will be round
  // robin for 7 teams and semis right after." One bracket: everyone
  // plays everyone, the top 4 go to the semifinals, 1st v 4th and
  // 2nd v 3rd.
  if (pools.size === 1) {
    const only = pools.get(labels[0]) ?? [];
    if (only.length < SINGLE_BRACKET_SEMIFINALISTS) {
      return null;
    }
    const place = (index: number): PlayoffSeed => ({
      seed: index + 1,
      teamId: only[index].teamId,
      poolLabel: only[index].poolLabel ?? "",
      via: `${PLACE_NAMES[index]} place`,
    });
    return {
      complete: only.every((row) => row.played >= only.length - 1),
      firstRound: "Semifinals",
      pairings: [
        { label: "Semifinal 1", slot: "1st place v 4th place", team1: place(0), team2: place(3) },
        { label: "Semifinal 2", slot: "2nd place v 3rd place", team1: place(1), team2: place(2) },
      ],
      later: [BRONZE_LINE, GOLD_LINE],
    };
  }
  if (labels.some((label) => (pools.get(label)?.length ?? 0) < DIRECT_PER_POOL)) {
    return null;
  }
  // Round robin: everyone has played everyone else in the bracket.
  const complete = labels.every((label) => {
    const poolRows = pools.get(label) ?? [];
    return poolRows.every((row) => row.played >= poolRows.length - 1);
  });
  const seedOf = (row: RoundRobinStandingRow, seed: number, via: string): PlayoffSeed => ({
    seed,
    teamId: row.teamId,
    poolLabel: row.poolLabel ?? "",
    via,
  });

  if (pools.size === 2) {
    const [a, b] = labels.map((label) => pools.get(label) ?? []);
    const first = (row: RoundRobinStandingRow, seed: number) =>
      seedOf(row, seed, `1st in Bracket ${row.poolLabel}`);
    const second = (row: RoundRobinStandingRow, seed: number) =>
      seedOf(row, seed, `2nd in Bracket ${row.poolLabel}`);
    return {
      complete,
      firstRound: "Semifinals",
      pairings: [
        {
          label: "Semifinal 1",
          slot: `1st in Bracket ${labels[0]} v 2nd in Bracket ${labels[1]}`,
          team1: first(a[0], 1),
          team2: second(b[1], 4),
        },
        {
          label: "Semifinal 2",
          slot: `1st in Bracket ${labels[1]} v 2nd in Bracket ${labels[0]}`,
          team1: first(b[0], 2),
          team2: second(a[1], 3),
        },
      ],
      later: [BRONZE_LINE, GOLD_LINE],
    };
  }

  // Owner request (2026-12-10), Novice Men's with 22 teams in four
  // brackets: the top 2 of each bracket make the quarterfinals — no
  // wildcards. Brackets A and B cross over, and so do C and D; the two
  // halves meet in the semifinals.
  if (pools.size === 4) {
    const [a, b, c, d] = labels.map((label) => pools.get(label) ?? []);
    const [la, lb, lc, ld] = labels;
    const first = (row: RoundRobinStandingRow, seed: number) =>
      seedOf(row, seed, `1st in Bracket ${row.poolLabel}`);
    const second = (row: RoundRobinStandingRow, seed: number) =>
      seedOf(row, seed, `2nd in Bracket ${row.poolLabel}`);
    return {
      complete,
      firstRound: "Quarterfinals",
      pairings: [
        {
          label: "Quarterfinal A",
          slot: `1st in Bracket ${la} v 2nd in Bracket ${lb}`,
          team1: first(a[0], 1),
          team2: second(b[1], 2),
        },
        {
          label: "Quarterfinal B",
          slot: `1st in Bracket ${lb} v 2nd in Bracket ${la}`,
          team1: first(b[0], 3),
          team2: second(a[1], 4),
        },
        {
          label: "Quarterfinal C",
          slot: `1st in Bracket ${lc} v 2nd in Bracket ${ld}`,
          team1: first(c[0], 5),
          team2: second(d[1], 6),
        },
        {
          label: "Quarterfinal D",
          slot: `1st in Bracket ${ld} v 2nd in Bracket ${lc}`,
          team1: first(d[0], 7),
          team2: second(c[1], 8),
        },
      ],
      later: [
        "Semifinal 1: winner of Quarterfinal A v winner of Quarterfinal C",
        "Semifinal 2: winner of Quarterfinal B v winner of Quarterfinal D",
        BRONZE_LINE,
        GOLD_LINE,
      ],
      semifinalFeeds: [
        [0, 2],
        [1, 3],
      ],
    };
  }

  const race = calculateWildcardRace(rows);
  const wildcardIds = (race?.rows ?? []).filter((row) => row.qualifies).map((row) => row.teamId);
  if (wildcardIds.length !== wildcardSpots(3)) {
    return null;
  }
  const [a, b, c] = labels.map((label) => pools.get(label) ?? []);
  const all = [...a, ...b, ...c];
  const wildcardRows = wildcardIds
    .map((teamId) => all.find((row) => row.teamId === teamId))
    .filter((row): row is RoundRobinStandingRow => row !== undefined);
  // wildcardPlacement: [the one that meets 1st A, the one that meets 1st B].
  // Neither may come from the bracket whose winner it meets. The two are
  // from different brackets (each is a bracket's third place), so:
  //   from A and B → A's must go to QF B, B's to QF A
  //   from A and C → A's must go to QF B, C's to QF A
  //   from B and C → B's must go to QF A, C's to QF B
  // i.e. whichever of the two is NOT from Bracket A's … put plainly: the
  // one from Bracket A (if any) meets 1st B; otherwise the one from
  // Bracket B meets 1st A.
  const fromA = wildcardRows.find((row) => row.poolLabel === labels[0]);
  const fromB = wildcardRows.find((row) => row.poolLabel === labels[1]);
  const meetsFirstB = fromA ?? wildcardRows.find((row) => row !== fromB);
  const meetsFirstA = wildcardRows.find((row) => row !== meetsFirstB);
  if (!meetsFirstA || !meetsFirstB) {
    return null;
  }

  const first = (row: RoundRobinStandingRow, seed: number) =>
    seedOf(row, seed, `1st in Bracket ${row.poolLabel}`);
  const second = (row: RoundRobinStandingRow, seed: number) =>
    seedOf(row, seed, `2nd in Bracket ${row.poolLabel}`);
  const wildcard = (row: RoundRobinStandingRow, seed: number) =>
    seedOf(row, seed, `Wildcard (3rd in Bracket ${row.poolLabel})`);
  const [la, lb, lc] = labels;
  return {
    complete,
    firstRound: "Quarterfinals",
    pairings: [
      {
        label: "Quarterfinal A",
        slot: `1st in Bracket ${la} v Wildcard 1`,
        team1: first(a[0], 1),
        team2: wildcard(meetsFirstA, 2),
      },
      {
        label: "Quarterfinal B",
        slot: `1st in Bracket ${lb} v Wildcard 2`,
        team1: first(b[0], 3),
        team2: wildcard(meetsFirstB, 4),
      },
      {
        label: "Quarterfinal C",
        slot: `1st in Bracket ${lc} v 2nd in Bracket ${la}`,
        team1: first(c[0], 5),
        team2: second(a[1], 6),
      },
      {
        label: "Quarterfinal D",
        slot: `2nd in Bracket ${lb} v 2nd in Bracket ${lc}`,
        team1: second(b[1], 7),
        team2: second(c[1], 8),
      },
    ],
    later: [
      "Semifinal 1: winner of Quarterfinal A v winner of Quarterfinal D",
      "Semifinal 2: winner of Quarterfinal B v winner of Quarterfinal C",
      BRONZE_LINE,
      GOLD_LINE,
    ],
  };
}

export interface PlayoffTimes {
  /** One per pairing of the first knockout round, same order. */
  pairings: (Date | null)[];
  /** One per `later` line, same order. */
  later: (Date | null)[];
}

// Owner request (2026-12-05): "in the sched can we continue until finals,
// battle for gold" — estimated times for the knockout rounds, carried on
// from the last bracket match: the first round fills the courts slot by
// slot, the semifinals (when the first round was the quarterfinals) take
// the next slot, then the battles for bronze and gold share the last.
// Estimates like every other time here; all null when the bracket
// matches have no times yet.
export function playoffTimes(
  picture: PlayoffPicture,
  lastBracketStart: Date | null,
  minutesPerMatch: number,
  courtCount: number,
  // The daily break (lunch): a round that would fall in it waits for
  // its end, and the later rounds follow.
  dayBreak?: DayBreak | null,
): PlayoffTimes {
  if (!lastBracketStart) {
    return {
      pairings: picture.pairings.map(() => null),
      later: picture.later.map(() => null),
    };
  }
  const slotMs = minutesPerMatch * 60_000;
  const courts = Math.max(1, courtCount);
  // One slot after another, each stepping over the break if it must.
  let cursor = lastBracketStart;
  const nextSlot = () => {
    cursor = afterBreak(new Date(cursor.getTime() + slotMs), slotMs, dayBreak);
    return cursor;
  };

  const pairings: Date[] = [];
  let slot = nextSlot();
  picture.pairings.forEach((_, index) => {
    if (index > 0 && index % courts === 0) {
      slot = nextSlot();
    }
    pairings.push(slot);
  });

  const semifinalLines = picture.later.filter((line) => line.startsWith("Semifinal"));
  const semifinalSlot = semifinalLines.length > 0 ? nextSlot() : null;
  const medalSlot = nextSlot();
  const later = picture.later.map((line) =>
    line.startsWith("Semifinal") && semifinalSlot ? semifinalSlot : medalSlot,
  );
  return { pairings, later };
}

function gameText(format: StageFormat): string {
  const games = format.bestOf === 1 ? "1 game" : `best of ${format.bestOf} games`;
  return `${games} to ${format.pointsToWin}, win by ${format.winBy}`;
}

export interface CategoryRulesInput {
  /** Number of brackets (0 or 1 = one group, everyone plays everyone). */
  poolCount: number;
  formats: {
    pool: StageFormat;
    quarterfinal: StageFormat;
    semifinal: StageFormat;
    bronze: StageFormat;
    final: StageFormat;
  };
}

// The short rules of a round-robin category, one sentence per line —
// what the desk reads out when a player asks "how does this work?".
export function categoryRules({ poolCount, formats }: CategoryRulesInput): string[] {
  const lines: string[] = [];
  if (poolCount >= 2) {
    lines.push(
      `Elimination round: every team plays every other team in its bracket once — ${gameText(formats.pool)}. Nobody is out after one loss.`,
    );
    lines.push("Ranking in a bracket: most wins, then head-to-head, then point differential.");
    const direct = poolCount * DIRECT_PER_POOL;
    const spots = wildcardSpots(poolCount);
    const size = direct + spots;
    const round = size === 4 ? "semifinals" : size === 8 ? "quarterfinals" : `round of ${size}`;
    lines.push(
      spots > 0
        ? `Top 2 of each bracket (${direct} teams) plus ${spots} wildcard${spots === 1 ? "" : "s"} go to the ${round} — ${size} teams.`
        : `Top 2 of each bracket go to the ${round} — ${size} teams.`,
    );
    if (spots > 0) {
      lines.push(
        "Wildcards are the best third-placed teams: win percentage, then point differential per match, then points scored per match.",
      );
    }
    if (poolCount === 3) {
      lines.push(
        "Quarterfinal A: 1st in Bracket A v Wildcard 1. Quarterfinal B: 1st in Bracket B v Wildcard 2. Quarterfinal C: 1st in Bracket C v 2nd in Bracket A. Quarterfinal D: 2nd in Bracket B v 2nd in Bracket C.",
      );
      lines.push(
        "Which wildcard is 1 and which is 2: a wildcard never meets the winner of its own bracket. A wildcard from Bracket A is Wildcard 2 and one from Bracket B is Wildcard 1; the other wildcard takes the place that is left.",
      );
      lines.push(
        "Semifinal 1: winner of Quarterfinal A v winner of Quarterfinal D. Semifinal 2: winner of Quarterfinal B v winner of Quarterfinal C.",
      );
    } else if (poolCount === 4) {
      lines.push(
        "Quarterfinal A: 1st in Bracket A v 2nd in Bracket B. Quarterfinal B: 1st in Bracket B v 2nd in Bracket A. Quarterfinal C: 1st in Bracket C v 2nd in Bracket D. Quarterfinal D: 1st in Bracket D v 2nd in Bracket C.",
      );
      lines.push(
        "Semifinal 1: winner of Quarterfinal A v winner of Quarterfinal C. Semifinal 2: winner of Quarterfinal B v winner of Quarterfinal D.",
      );
    } else if (poolCount === 2) {
      lines.push(
        "Semifinals cross over: 1st of Bracket A v 2nd of Bracket B, and 1st of Bracket B v 2nd of Bracket A. There are no quarterfinals.",
      );
    }
    lines.push(
      "The semifinal winners play the battle for gold (final); the semifinal losers play the battle for bronze.",
    );
    lines.push(
      `From there it is knockout — the loser is out (semifinal losers still play for bronze).${
        size >= 8 ? ` Quarterfinals: ${gameText(formats.quarterfinal)}.` : ""
      } Semifinals: ${gameText(formats.semifinal)}. Bronze: ${gameText(formats.bronze)}. Gold: ${gameText(formats.final)}.`,
    );
  } else {
    lines.push(
      `Elimination round: every team plays every other team once — ${gameText(formats.pool)}.${
        poolCount === 1 ? " Nobody is out after one loss." : ""
      }`,
    );
    lines.push("Ranking: most wins, then head-to-head, then point differential.");
    if (poolCount === 1) {
      lines.push(
        "The top 4 go to the semifinals: 1st place v 4th place, and 2nd place v 3rd place. There are no quarterfinals.",
      );
      lines.push(
        "The semifinal winners play the battle for gold (final); the semifinal losers play the battle for bronze.",
      );
      lines.push(
        `Semifinals: ${gameText(formats.semifinal)}. Bronze: ${gameText(formats.bronze)}. Gold: ${gameText(formats.final)}.`,
      );
    }
  }
  return lines;
}
