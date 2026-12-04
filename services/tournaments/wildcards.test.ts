import type { RoundRobinStandingRow } from "@/services/tournaments/standings-calculator";
import {
  calculateWildcardRace,
  eliminationRoundIsFinished,
  wildcardSpots,
} from "@/services/tournaments/wildcards";

function row(
  teamId: string,
  poolLabel: string | null,
  wins: number,
  losses: number,
  pointsFor: number,
  pointsAgainst: number,
): RoundRobinStandingRow {
  return {
    teamId,
    poolLabel,
    played: wins + losses,
    wins,
    losses,
    setsWon: wins,
    setsLost: losses,
    setDifferential: wins - losses,
    pointsFor,
    pointsAgainst,
    pointDifferential: pointsFor - pointsAgainst,
    tiedAfterAllTiebreakers: false,
  };
}

// A bracket whose first two places are filler and whose third place is
// the team under test.
function pool(label: string, third: RoundRobinStandingRow, extra = 0): RoundRobinStandingRow[] {
  return [
    row(`${label}1`, label, 4, 0, 44, 20),
    row(`${label}2`, label, 3, 1, 40, 25),
    third,
    ...Array.from({ length: extra }, (_, index) =>
      row(`${label}${index + 4}`, label, 0, 4, 10, 44),
    ),
  ];
}

describe("wildcardSpots", () => {
  it("fills the knockout the brackets feed", () => {
    expect(wildcardSpots(1)).toBe(0);
    expect(wildcardSpots(2)).toBe(0);
    expect(wildcardSpots(3)).toBe(2);
    expect(wildcardSpots(4)).toBe(0);
    expect(wildcardSpots(5)).toBe(6);
    expect(wildcardSpots(6)).toBe(4);
  });
});

describe("calculateWildcardRace", () => {
  it("has no wildcards without brackets or when the brackets fill the playoff", () => {
    expect(calculateWildcardRace([row("a", null, 1, 0, 11, 5)])).toBeNull();
    expect(
      calculateWildcardRace([
        ...pool("A", row("A3", "A", 1, 2, 20, 25)),
        ...pool("B", row("B3", "B", 1, 2, 20, 25)),
      ]),
    ).toBeNull();
  });

  it("takes the two best third-placers of three brackets", () => {
    const race = calculateWildcardRace([
      ...pool("A", row("A3", "A", 1, 2, 25, 30)),
      ...pool("B", row("B3", "B", 2, 1, 30, 25)),
      ...pool("C", row("C3", "C", 1, 2, 28, 30)),
    ]);
    expect(race).not.toBeNull();
    expect(race!.spots).toBe(2);
    expect(race!.playoffSize).toBe(8);
    expect(race!.rows.map((entry) => [entry.teamId, entry.qualifies])).toEqual([
      ["B3", true],
      // Same wins as A3; -2 beats -5.
      ["C3", true],
      ["A3", false],
    ]);
  });

  it("compares per match, so a bigger bracket's extra match is no advantage", () => {
    // The owner's example: A is the 6-team bracket (5 matches), B and C
    // have 5 teams (4 matches).
    const race = calculateWildcardRace([
      ...pool("A", row("A3", "A", 3, 2, 50, 40), 3), // 60%, +2.0
      ...pool("B", row("B3", "B", 2, 2, 42, 30), 2), // 50%, +3.0
      ...pool("C", row("C3", "C", 3, 1, 38, 40), 2), // 75%, -0.5
    ]);
    expect(race!.rows.map((entry) => entry.teamId)).toEqual(["C3", "A3", "B3"]);
    expect(race!.rows.map((entry) => entry.qualifies)).toEqual([true, true, false]);
    // Raw totals would have put A3 (3 wins, +10) above C3 (3 wins, -2).
  });

  it("flags a dead heat across the cut for the organizers to settle", () => {
    const race = calculateWildcardRace([
      ...pool("A", row("A3", "A", 2, 1, 30, 25)),
      ...pool("B", row("B3", "B", 1, 2, 25, 30)),
      ...pool("C", row("C3", "C", 1, 2, 25, 30)),
    ]);
    expect(race!.rows.map((entry) => [entry.teamId, entry.tiedAtCut])).toEqual([
      ["A3", false],
      ["B3", true],
      ["C3", true],
    ]);
  });

  it("skips a bracket that has no third team and copes before any match", () => {
    const race = calculateWildcardRace([
      ...pool("A", row("A3", "A", 0, 0, 0, 0)),
      row("B1", "B", 0, 0, 0, 0),
      row("B2", "B", 0, 0, 0, 0),
      ...pool("C", row("C3", "C", 0, 0, 0, 0)),
    ]);
    expect(race!.rows.map((entry) => entry.teamId)).toEqual(["A3", "C3"]);
    expect(race!.rows.every((entry) => entry.winPct === 0 && entry.qualifies)).toBe(true);
  });
});

describe("eliminationRoundIsFinished", () => {
  it("is true only once every team has played everyone in its bracket", () => {
    expect(eliminationRoundIsFinished([])).toBe(false);
    // Nobody has played.
    expect(eliminationRoundIsFinished([row("a", "A", 0, 0, 0, 0), row("b", "A", 0, 0, 0, 0)])).toBe(
      false,
    );
    // A three-team bracket with one match still to play.
    expect(
      eliminationRoundIsFinished([
        row("a", "A", 2, 0, 22, 10),
        row("b", "A", 0, 1, 5, 11),
        row("c", "A", 0, 1, 5, 11),
      ]),
    ).toBe(false);
    // All three matches played; a second bracket of two also done.
    expect(
      eliminationRoundIsFinished([
        row("a", "A", 2, 0, 22, 10),
        row("b", "A", 1, 1, 16, 16),
        row("c", "A", 0, 2, 10, 22),
        row("d", "B", 1, 0, 11, 4),
        row("e", "B", 0, 1, 4, 11),
      ]),
    ).toBe(true);
  });
});
