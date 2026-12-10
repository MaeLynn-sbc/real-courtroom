import { DEFAULT_MATCH_SETTINGS } from "@/services/tournaments/match-settings";
import {
  categoryRules,
  playoffPicture,
  playoffTimes,
} from "@/services/tournaments/playoff-picture";
import type { RoundRobinStandingRow } from "@/services/tournaments/standings-calculator";

function row(
  teamId: string,
  poolLabel: string | null,
  wins: number,
  losses: number,
  pointDifferential: number,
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
    pointsFor: 40 + pointDifferential,
    pointsAgainst: 40,
    pointDifferential,
    tiedAfterAllTiebreakers: false,
  };
}

// A finished 4-team bracket: 3-0, 2-1, 1-2, 0-3, with the given margins.
function pool(label: string, margins: [number, number, number, number]): RoundRobinStandingRow[] {
  return [
    row(`${label}1`, label, 3, 0, margins[0]),
    row(`${label}2`, label, 2, 1, margins[1]),
    row(`${label}3`, label, 1, 2, margins[2]),
    row(`${label}4`, label, 0, 3, margins[3]),
  ];
}

const names = (picture: NonNullable<ReturnType<typeof playoffPicture>>) =>
  picture.pairings.map((pairing) => `${pairing.team1.teamId} v ${pairing.team2.teamId}`);

describe("playoffPicture", () => {
  it("is not drawn without brackets or for bracket counts it has no rule for", () => {
    expect(playoffPicture([row("a", null, 1, 0, 5)])).toBeNull();
    expect(
      playoffPicture(["A", "B", "C", "D", "E"].flatMap((label) => pool(label, [10, 5, -5, -10]))),
    ).toBeNull();
  });

  it("sends the top two of four brackets to the quarterfinals, A with B and C with D", () => {
    const picture = playoffPicture(
      ["A", "B", "C", "D"].flatMap((label) => pool(label, [10, 5, -5, -10])),
    );
    expect(picture?.firstRound).toBe("Quarterfinals");
    expect(picture?.complete).toBe(true);
    expect(names(picture!)).toEqual(["A1 v B2", "B1 v A2", "C1 v D2", "D1 v C2"]);
    expect(picture?.later.slice(0, 2)).toEqual([
      "Semifinal 1: winner of Quarterfinal A v winner of Quarterfinal C",
      "Semifinal 2: winner of Quarterfinal B v winner of Quarterfinal D",
    ]);
    expect(picture?.semifinalFeeds).toEqual([
      [0, 2],
      [1, 3],
    ]);
  });

  it("crosses two brackets over into the semifinals", () => {
    const picture = playoffPicture([
      ...pool("A", [10, 5, -5, -10]),
      ...pool("B", [12, 3, -3, -12]),
    ]);
    expect(picture!.firstRound).toBe("Semifinals");
    expect(names(picture!)).toEqual(["A1 v B2", "B1 v A2"]);
    expect(picture!.complete).toBe(true);
  });

  it("puts three brackets and two wildcards into the quarterfinals by bracket letter", () => {
    const picture = playoffPicture([
      ...pool("A", [20, 6, -2, -24]),
      ...pool("B", [15, 8, -9, -14]),
      ...pool("C", [10, 4, -5, -9]),
    ]);
    expect(picture!.firstRound).toBe("Quarterfinals");
    // Wildcards: A3 (-2) and C3 (-5). A3 cannot meet A1, so it goes to
    // Quarterfinal B and C3 to Quarterfinal A.
    expect(names(picture!)).toEqual(["A1 v C3", "B1 v A3", "C1 v A2", "B2 v C2"]);
    expect(picture!.pairings[0].team2.via).toBe("Wildcard (3rd in Bracket C)");
    expect(picture!.pairings[0].slot).toBe("1st in Bracket A v Wildcard 1");
    expect(picture!.pairings[2].slot).toBe("1st in Bracket C v 2nd in Bracket A");
    expect(picture!.later[0]).toBe(
      "Semifinal 1: winner of Quarterfinal A v winner of Quarterfinal D",
    );
  });

  it("never pairs a bracket winner with the wildcard of its own bracket", () => {
    const cases: [string, [number, number, number]][] = [
      // thirds' margins for A, B, C → wildcards are the two best
      ["A1 v B3|B1 v A3", [-1, -2, -9]],
      ["A1 v C3|B1 v A3", [-1, -9, -2]],
      ["A1 v B3|B1 v C3", [-9, -1, -2]],
    ];
    for (const [expected, [a, b, c]] of cases) {
      const picture = playoffPicture([
        ...pool("A", [20, 6, a, -25 - a]),
        ...pool("B", [15, 8, b, -23 - b]),
        ...pool("C", [10, 4, c, -14 - c]),
      ]);
      expect(names(picture!).slice(0, 2).join("|")).toBe(expected);
      for (const pairing of picture!.pairings) {
        expect(pairing.team1.poolLabel).not.toBe(pairing.team2.poolLabel);
      }
    }
  });

  it("is provisional until every bracket match is played", () => {
    const rows = [...pool("A", [10, 5, -5, -10]), ...pool("B", [12, 3, -3, -12])];
    rows[0] = row("A1", "A", 2, 0, 10);
    expect(playoffPicture(rows)!.complete).toBe(false);
  });
});

describe("categoryRules", () => {
  const formats = DEFAULT_MATCH_SETTINGS.formats;

  it("explains three brackets, the wildcards and the road to the final", () => {
    const text = categoryRules({ poolCount: 3, formats }).join("\n");
    expect(text).toContain(
      "Elimination round: every team plays every other team in its bracket once",
    );
    expect(text).toContain(
      "Top 2 of each bracket (6 teams) plus 2 wildcards go to the quarterfinals — 8 teams.",
    );
    expect(text).toContain("winner of Quarterfinal A v winner of Quarterfinal D");
    expect(text).toContain("Quarterfinal A: 1st in Bracket A v Wildcard 1");
    expect(text).toContain("a wildcard never meets the winner of its own bracket");
    expect(text).toContain("1 game to 11, win by 1");
  });

  it("explains two brackets without wildcards", () => {
    const text = categoryRules({ poolCount: 2, formats }).join("\n");
    expect(text).toContain("Top 2 of each bracket go to the semifinals — 4 teams.");
    expect(text).not.toContain("ildcard");
    expect(text).toContain("1st of Bracket A v 2nd of Bracket B");
  });

  it("keeps it short for a single group", () => {
    expect(categoryRules({ poolCount: 0, formats })).toHaveLength(2);
  });
});

describe("playoffTimes", () => {
  const last = new Date("2026-12-05T04:00:00.000Z"); // 12:00 PM venue time
  const at = (date: Date | null) => date?.toISOString().slice(11, 16) ?? null;

  it("carries three brackets on through quarterfinals, semifinals, bronze and gold", () => {
    const picture = playoffPicture([
      ...pool("A", [20, 6, -2, -24]),
      ...pool("B", [15, 8, -9, -14]),
      ...pool("C", [10, 4, -5, -9]),
    ])!;
    const times = playoffTimes(picture, last, 20, 3);
    // Three quarterfinals at once, the fourth in the next slot.
    expect(times.pairings.map(at)).toEqual(["04:20", "04:20", "04:20", "04:40"]);
    // Semifinals together, then bronze and gold together.
    expect(times.later.map(at)).toEqual(["05:00", "05:00", "05:20", "05:20"]);
  });

  it("goes straight to semifinals, then bronze and gold, for two brackets", () => {
    const picture = playoffPicture([
      ...pool("A", [10, 5, -5, -10]),
      ...pool("B", [12, 3, -3, -12]),
    ])!;
    const times = playoffTimes(picture, last, 20, 3);
    expect(times.pairings.map(at)).toEqual(["04:20", "04:20"]);
    expect(times.later.map(at)).toEqual(["04:40", "04:40"]);
  });

  it("waits for the end of the lunch break, and the later rounds follow", () => {
    const picture = playoffPicture([
      ...pool("A", [20, 6, -2, -24]),
      ...pool("B", [15, 8, -9, -14]),
      ...pool("C", [10, 4, -5, -9]),
    ])!;
    // Last bracket match 11:40; lunch 12:00-13:00 (local time).
    const lastLocal = new Date(2026, 11, 5, 11, 40);
    const clock = (date: Date | null) =>
      date ? `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}` : null;
    const times = playoffTimes(picture, lastLocal, 20, 3, {
      startMinutes: 12 * 60,
      endMinutes: 13 * 60,
    });
    expect(times.pairings.map(clock)).toEqual(["13:00", "13:00", "13:00", "13:20"]);
    expect(times.later.map(clock)).toEqual(["13:40", "13:40", "14:00", "14:00"]);
  });

  it("gives no times while the bracket matches have none", () => {
    const picture = playoffPicture([
      ...pool("A", [10, 5, -5, -10]),
      ...pool("B", [12, 3, -3, -12]),
    ])!;
    expect(playoffTimes(picture, null, 20, 3).pairings).toEqual([null, null]);
  });
});

describe("one bracket (owner request 2026-12-05: 7 teams, semis right after)", () => {
  it("sends the top four to the semifinals, 1st v 4th and 2nd v 3rd", () => {
    const picture = playoffPicture(pool("A", [20, 10, -10, -20]));
    expect(picture?.firstRound).toBe("Semifinals");
    expect(picture?.complete).toBe(true);
    expect(picture?.pairings.map((p) => [p.slot, p.team1.teamId, p.team2.teamId])).toEqual([
      ["1st place v 4th place", "A1", "A4"],
      ["2nd place v 3rd place", "A2", "A3"],
    ]);
    expect(picture?.later).toHaveLength(2);
  });

  it("has no playoff with fewer than four teams", () => {
    expect(playoffPicture(pool("A", [20, 10, -10, -20]).slice(0, 3))).toBeNull();
  });

  it("explains the top-4 rule", () => {
    const lines = categoryRules({ poolCount: 1, formats: DEFAULT_MATCH_SETTINGS.formats });
    expect(lines.join(" ")).toContain("1st place v 4th place");
    expect(categoryRules({ poolCount: 0, formats: DEFAULT_MATCH_SETTINGS.formats })).toHaveLength(
      2,
    );
  });
});
