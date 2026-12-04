import { buildTvSlides } from "@/features/display/lib/tournament-tv-slides";
import type {
  TournamentDisplayBoardMatch,
  TournamentDisplayCategoryBoard,
} from "@/services/display/tournament-display.service";

function matches(count: number, prefix: string): TournamentDisplayBoardMatch[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index}`,
    team1: "A",
    team2: "B",
    scores: [],
    winner: null,
    status: "SCHEDULED",
    scheduledAt: null,
    courtName: null,
  }));
}

const row = { team: "A / B", number: null, played: 0, wins: 0, losses: 0, pointDifferential: 0 };

const board: TournamentDisplayCategoryBoard = {
  id: "cat",
  name: "Mixed Doubles",
  wildcards: null,
  standings: [
    { label: "A", rows: [row] },
    { label: "B", rows: [row] },
    { label: "C", rows: [row] },
  ],
  groups: [
    { label: "Pool A", playoff: false, matches: matches(10, "a") },
    { label: "Semifinal", playoff: true, matches: matches(2, "sf") },
    { label: "Final", playoff: true, matches: matches(1, "f") },
  ],
};

describe("buildTvSlides", () => {
  it("is only the courts when there are no boards — nothing rotates", () => {
    expect(buildTvSlides([])).toEqual([{ kind: "courts" }]);
  });

  it("starts on the courts and brings them back after every two boards", () => {
    const kinds = buildTvSlides([board]).map((slide) => slide.kind);
    expect(kinds).toEqual([
      "courts",
      "standings", // pools A + B
      "standings", // pool C
      "courts",
      "matches", // Pool A 1/2
      "matches", // Pool A 2/2
      "courts",
      "bracket", // Semifinal | Final
    ]);
  });

  it("pages a long pool and puts the knockout rounds side by side", () => {
    const slides = buildTvSlides([board]);
    const pages = slides.filter((slide) => slide.kind === "matches");
    expect(pages.map((slide) => [slide.subtitle, slide.matches.length])).toEqual([
      ["Pool A (1/2)", 8],
      ["Pool A (2/2)", 2],
    ]);
    const bracket = slides.find((slide) => slide.kind === "bracket");
    expect(bracket?.columns.map((column) => column.label)).toEqual(["Semifinal", "Final"]);
  });

  it("puts the latest results right after the courts", () => {
    const results = matches(3, "done").map((match) => ({ ...match, label: "Mixed Doubles" }));
    const slides = buildTvSlides([board], results);
    expect(slides[0]).toEqual({ kind: "courts" });
    expect(slides[1]).toEqual({ kind: "results", results });
  });

  it("rotates courts and results even before any board exists", () => {
    const results = matches(1, "done").map((match) => ({ ...match, label: "Mixed Doubles" }));
    expect(buildTvSlides([], results).map((slide) => slide.kind)).toEqual(["courts", "results"]);
  });
});

describe("wildcard race", () => {
  it("gets its own screen straight after the standings", () => {
    const wildcards = {
      spots: 2,
      rows: [
        {
          team: "A / B",
          number: "3a",
          bracket: "A",
          played: 4,
          wins: 3,
          losses: 1,
          winPct: 75,
          pointDifferentialPerMatch: 1.5,
          qualifies: true,
          tiedAtCut: false,
        },
      ],
    };
    const kinds = buildTvSlides([{ ...board, wildcards }])
      .filter((slide) => slide.kind !== "courts")
      .map((slide) => slide.kind);
    const lastStandings = kinds.lastIndexOf("standings");
    expect(kinds[lastStandings + 1]).toBe("wildcards");
  });

  it("is left out when the category has none", () => {
    expect(buildTvSlides([board]).some((slide) => slide.kind === "wildcards")).toBe(false);
  });
});

describe("winners", () => {
  const places = [
    { label: "Champion", team: "A / B" },
    { label: "1st runner-up", team: "C / D" },
    { label: "2nd runner-up", team: "E / F" },
  ];

  it("lead a category's screens while the TV is still showing them", () => {
    const kinds = buildTvSlides([{ ...board, podium: { places, showOnTv: true } }])
      .filter((slide) => slide.kind !== "courts")
      .map((slide) => slide.kind);
    expect(kinds[0]).toBe("podium");
  });

  it("leave the TV once their time is up", () => {
    const slides = buildTvSlides([{ ...board, podium: { places, showOnTv: false } }]);
    expect(slides.some((slide) => slide.kind === "podium")).toBe(false);
  });
});

describe("a category switched off for the TV", () => {
  it("contributes no screens, while the others still do", () => {
    const hidden = buildTvSlides([{ ...board, hiddenOnTv: true }]);
    expect(hidden.map((slide) => slide.kind)).toEqual(["courts"]);
    const mixed = buildTvSlides([
      { ...board, hiddenOnTv: true },
      { ...board, id: "other" },
    ]);
    expect(mixed.length).toBe(buildTvSlides([board]).length);
  });
});
