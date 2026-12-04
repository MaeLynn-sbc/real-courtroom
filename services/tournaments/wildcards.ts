import type { RoundRobinStandingRow } from "@/services/tournaments/standings-calculator";

// Owner request (2026-12-04): "if there are 3 brackets there will be 2
// wildcards. you know how we count those right?" — and, asked which rule:
// "ok go ahead" on the one proposed:
//
//   The top 2 of every bracket go through. The remaining playoff places
//   are "wildcards", taken from the teams that finished THIRD in their
//   brackets, compared with each other on:
//     1. win percentage (wins ÷ matches played)
//     2. point differential per match
//     3. points scored per match
//
// Per match, not totals, because brackets are often unequal (16 teams in
// 3 brackets is 6-5-5): a team in the bigger bracket plays one more match
// and would otherwise have more chances to pile up wins and points. With
// equal brackets this gives exactly the same order as raw totals.
//
// Head-to-head cannot be used — teams from different brackets never
// played each other.
//
// Pure: no database. standings.service.ts hands in its rows, which are
// already ranked inside each bracket.

export const WILDCARD_RULE_DESCRIPTION =
  "Top 2 of each bracket advance. Wildcards are the best third-placed teams: win percentage, then point differential per match, then points scored per match.";

export interface WildcardRow {
  teamId: string;
  poolLabel: string;
  played: number;
  wins: number;
  losses: number;
  pointDifferential: number;
  /** 0–1. A team that has not played yet counts as 0. */
  winPct: number;
  pointDifferentialPerMatch: number;
  pointsForPerMatch: number;
  /** Currently inside the wildcard places. */
  qualifies: boolean;
  /**
   * Exactly level, on all three measures, with a team on the other side
   * of the cut — the organizers have to settle it (playoff game or toss).
   */
  tiedAtCut: boolean;
}

export interface WildcardRace {
  /** How many wildcard places there are. */
  spots: number;
  /** Teams that go through directly (2 per bracket). */
  directQualifiers: number;
  /** Size of the playoff the brackets feed (8 for 3 brackets). */
  playoffSize: number;
  rows: WildcardRow[];
}

const DIRECT_PER_POOL = 2;

function nextPowerOfTwo(value: number): number {
  let power = 1;
  while (power < value) {
    power *= 2;
  }
  return power;
}

// How many wildcards a number of brackets needs to fill a knockout:
// 3 brackets → 6 direct + 2 wildcards = 8. 2 or 4 brackets fill a
// knockout exactly (4, 8) → no wildcards.
export function wildcardSpots(poolCount: number): number {
  if (poolCount < 2) {
    return 0;
  }
  const direct = poolCount * DIRECT_PER_POOL;
  return nextPowerOfTwo(direct) - direct;
}

// Owner report (2026-12-05): "why there are names already in wildcard
// race. theres no finished match yet" — and the rule that settles it:
// "until all elimination are finished. thats the only time we have
// wildcards." While elimination matches are still to be played the
// third places keep changing, so there are no wildcards to show. True
// once every team has played every other team in its bracket.
export function eliminationRoundIsFinished(rows: RoundRobinStandingRow[]): boolean {
  const sizes = new Map<string | null, number>();
  for (const row of rows) {
    sizes.set(row.poolLabel, (sizes.get(row.poolLabel) ?? 0) + 1);
  }
  return rows.length > 0 && rows.every((row) => row.played >= (sizes.get(row.poolLabel) ?? 1) - 1);
}

function compare(a: WildcardRow, b: WildcardRow): number {
  return (
    b.winPct - a.winPct ||
    b.pointDifferentialPerMatch - a.pointDifferentialPerMatch ||
    b.pointsForPerMatch - a.pointsForPerMatch
  );
}

// `rows` as standings.service.ts returns them for a round robin: ranked
// inside each bracket, bracket by bracket. Null when the category has no
// wildcards (not split into brackets, or a bracket count that fills the
// playoff exactly).
export function calculateWildcardRace(rows: RoundRobinStandingRow[]): WildcardRace | null {
  const pools = new Map<string, RoundRobinStandingRow[]>();
  for (const row of rows) {
    if (row.poolLabel === null) {
      return null;
    }
    pools.set(row.poolLabel, [...(pools.get(row.poolLabel) ?? []), row]);
  }
  const spots = wildcardSpots(pools.size);
  if (spots === 0) {
    return null;
  }

  const candidates: WildcardRow[] = [];
  for (const [poolLabel, poolRows] of pools) {
    const third = poolRows[DIRECT_PER_POOL];
    if (!third) {
      continue;
    }
    const played = third.played;
    candidates.push({
      teamId: third.teamId,
      poolLabel,
      played,
      wins: third.wins,
      losses: third.losses,
      pointDifferential: third.pointDifferential,
      winPct: played > 0 ? third.wins / played : 0,
      pointDifferentialPerMatch: played > 0 ? third.pointDifferential / played : 0,
      pointsForPerMatch: played > 0 ? third.pointsFor / played : 0,
      qualifies: false,
      tiedAtCut: false,
    });
  }

  // Stable beyond the three measures: bracket letter, so the order never
  // flickers between two page loads.
  candidates.sort((a, b) => compare(a, b) || a.poolLabel.localeCompare(b.poolLabel));
  const cut = Math.min(spots, candidates.length);
  candidates.forEach((row, index) => {
    row.qualifies = index < cut;
  });
  const lastIn = candidates[cut - 1];
  const firstOut = candidates[cut];
  if (lastIn && firstOut && compare(lastIn, firstOut) === 0) {
    for (const row of candidates) {
      row.tiedAtCut = compare(row, lastIn) === 0;
    }
  }

  const directQualifiers = pools.size * DIRECT_PER_POOL;
  return { spots, directQualifiers, playoffSize: directQualifiers + spots, rows: candidates };
}
