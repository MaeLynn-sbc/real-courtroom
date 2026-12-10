import { planKnockoutMatches, type KnockoutMatch } from "@/services/tournaments/knockout-plan";
import type { PlayoffPicture, PlayoffSeed } from "@/services/tournaments/playoff-picture";

const seed = (teamId: string, n: number): PlayoffSeed => ({
  seed: n,
  teamId,
  poolLabel: teamId[0],
  via: "",
});

const quarterPicture = (complete: boolean): PlayoffPicture => ({
  complete,
  firstRound: "Quarterfinals",
  pairings: [
    { label: "Quarterfinal A", slot: "", team1: seed("A1", 1), team2: seed("C3", 2) },
    { label: "Quarterfinal B", slot: "", team1: seed("B1", 3), team2: seed("A3", 4) },
    { label: "Quarterfinal C", slot: "", team1: seed("C1", 5), team2: seed("A2", 6) },
    { label: "Quarterfinal D", slot: "", team1: seed("B2", 7), team2: seed("C2", 8) },
  ],
  later: ["Semifinal 1: …", "Semifinal 2: …", "Battle for bronze: …", "Battle for gold (final): …"],
});

const semiPicture: PlayoffPicture = {
  complete: true,
  firstRound: "Semifinals",
  pairings: [
    { label: "Semifinal 1", slot: "", team1: seed("A1", 1), team2: seed("B2", 4) },
    { label: "Semifinal 2", slot: "", team1: seed("B1", 2), team2: seed("A2", 3) },
  ],
  later: ["Battle for bronze: …", "Battle for gold (final): …"],
};

const played = (
  stage: string | null,
  bracketPosition: number | null,
  team1Id: string,
  team2Id: string,
  winnerTeamId: string | null,
): KnockoutMatch => ({
  stage,
  bracketPosition,
  team1Id,
  team2Id,
  winnerTeamId,
  status: winnerTeamId ? "COMPLETED" : "SCHEDULED",
});

const pairs = (plan: ReturnType<typeof planKnockoutMatches>) =>
  plan.map((match) => `${match.stage}${match.bracketPosition}:${match.team1Id}v${match.team2Id}`);

describe("planKnockoutMatches", () => {
  it("creates nothing while the elimination round is unfinished or the wildcards are tied", () => {
    expect(planKnockoutMatches({ picture: null, wildcardsTied: false, matches: [] })).toEqual([]);
    expect(
      planKnockoutMatches({ picture: quarterPicture(false), wildcardsTied: false, matches: [] }),
    ).toEqual([]);
    expect(
      planKnockoutMatches({ picture: quarterPicture(true), wildcardsTied: true, matches: [] }),
    ).toEqual([]);
  });

  it("creates the four quarterfinals from the finished elimination round", () => {
    const plan = planKnockoutMatches({
      picture: quarterPicture(true),
      wildcardsTied: false,
      matches: [],
    });
    expect(pairs(plan)).toEqual([
      "QUARTERFINAL0:A1vC3",
      "QUARTERFINAL1:B1vA3",
      "QUARTERFINAL2:C1vA2",
      "QUARTERFINAL3:B2vC2",
    ]);
    expect(plan[3].timeFrom).toEqual({ kind: "pairing", index: 3 });
  });

  const quarters = (winners: (string | null)[]) => [
    played("QUARTERFINAL", 0, "A1", "C3", winners[0]),
    played("QUARTERFINAL", 1, "B1", "A3", winners[1]),
    played("QUARTERFINAL", 2, "C1", "A2", winners[2]),
    played("QUARTERFINAL", 3, "B2", "C2", winners[3]),
  ];

  it("waits for all four quarterfinals, then pairs A with D and B with C", () => {
    const base = { picture: quarterPicture(true), wildcardsTied: false };
    expect(planKnockoutMatches({ ...base, matches: quarters(["A1", "B1", "C1", null]) })).toEqual(
      [],
    );
    expect(
      pairs(planKnockoutMatches({ ...base, matches: quarters(["A1", "A3", "C1", "C2"]) })),
    ).toEqual(["SEMIFINAL0:A1vC2", "SEMIFINAL1:A3vC1"]);
  });

  it("pairs A with C and B with D when the picture says so (four brackets)", () => {
    const picture: PlayoffPicture = {
      ...quarterPicture(true),
      semifinalFeeds: [
        [0, 2],
        [1, 3],
      ],
    };
    expect(
      pairs(
        planKnockoutMatches({
          picture,
          wildcardsTied: false,
          matches: quarters(["A1", "A3", "C1", "C2"]),
        }),
      ),
    ).toEqual(["SEMIFINAL0:A1vC1", "SEMIFINAL1:A3vC2"]);
  });

  it("then sends the semifinal losers to bronze and the winners to gold", () => {
    const matches = [
      ...quarters(["A1", "A3", "C1", "C2"]),
      played("SEMIFINAL", 0, "A1", "C2", "C2"),
      played("SEMIFINAL", 1, "A3", "C1", null),
    ];
    const base = { picture: quarterPicture(true), wildcardsTied: false };
    expect(planKnockoutMatches({ ...base, matches })).toEqual([]);
    matches[5] = played("SEMIFINAL", 1, "A3", "C1", "A3");
    const plan = planKnockoutMatches({ ...base, matches });
    expect(pairs(plan)).toEqual(["BRONZE0:A1vC1", "FINAL0:C2vA3"]);
    expect(plan.map((match) => match.timeFrom.index)).toEqual([2, 3]);
    // And nothing more once they exist.
    expect(
      planKnockoutMatches({
        ...base,
        matches: [
          ...matches,
          played("BRONZE", 0, "A1", "C1", null),
          played("FINAL", 0, "C2", "A3", null),
        ],
      }),
    ).toEqual([]);
  });

  it("goes straight to semifinals for two brackets, then bronze and gold", () => {
    const base = { picture: semiPicture, wildcardsTied: false };
    expect(pairs(planKnockoutMatches({ ...base, matches: [] }))).toEqual([
      "SEMIFINAL0:A1vB2",
      "SEMIFINAL1:B1vA2",
    ]);
    const plan = planKnockoutMatches({
      ...base,
      matches: [played("SEMIFINAL", 0, "A1", "B2", "A1"), played("SEMIFINAL", 1, "B1", "A2", "A2")],
    });
    expect(pairs(plan)).toEqual(["BRONZE0:B2vB1", "FINAL0:A1vA2"]);
    expect(plan.map((match) => match.timeFrom.index)).toEqual([0, 1]);
  });

  it("stays out of a round somebody has already started by hand", () => {
    const base = { picture: quarterPicture(true), wildcardsTied: false };
    // One hand-made quarterfinal (no position): no more are added, and
    // no semifinals are ever built on it.
    const handMade = [played("QUARTERFINAL", null, "A1", "C3", "A1")];
    expect(planKnockoutMatches({ ...base, matches: handMade })).toEqual([]);
    // A hand-made final: nothing at all.
    expect(
      planKnockoutMatches({ ...base, matches: [played("FINAL", null, "A1", "B1", null)] }),
    ).toEqual([]);
  });
});
