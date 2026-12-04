import { afterBreak, planMatchTimes, type TimingMatch } from "@/services/tournaments/match-timing";

const START = new Date("2026-12-12T08:00:00+08:00");

function match(id: string, team1Id: string, team2Id: string, extra: Partial<TimingMatch> = {}) {
  return {
    id,
    categoryId: "cat",
    round: 1,
    stage: null,
    bracketPosition: null,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    team1Id,
    team2Id,
    ...extra,
  } satisfies TimingMatch;
}

function minutesAfterStart(date: Date): number {
  return (date.getTime() - START.getTime()) / 60_000;
}

describe("planMatchTimes", () => {
  it("runs as many matches at once as there are courts, 20 minutes apart", () => {
    const matches = ["a", "b", "c", "d", "e"].map((id, index) =>
      match(id, `t${index}x`, `t${index}y`, { bracketPosition: index }),
    );
    const plan = planMatchTimes(matches, { startAt: START, minutesPerMatch: 20, courtCount: 3 });
    expect(plan.map((entry) => [entry.matchId, minutesAfterStart(entry.scheduledAt)])).toEqual([
      ["a", 0],
      ["b", 0],
      ["c", 0],
      ["d", 20],
      ["e", 20],
    ]);
  });

  it("never gives a team two matches at the same time", () => {
    const matches = [
      match("a", "t1", "t2", { bracketPosition: 0 }),
      match("b", "t1", "t3", { bracketPosition: 1 }),
      match("c", "t4", "t5", { bracketPosition: 2 }),
    ];
    const plan = planMatchTimes(matches, { startAt: START, minutesPerMatch: 20, courtCount: 3 });
    const byId = Object.fromEntries(
      plan.map((entry) => [entry.matchId, minutesAfterStart(entry.scheduledAt)]),
    );
    expect(byId).toEqual({ a: 0, c: 0, b: 20 });
  });

  it("plays round 1 of every category before round 2, and playoffs last in bracket order", () => {
    const matches = [
      match("final", "t1", "t2", { stage: "FINAL" }),
      match("semi", "t3", "t4", { stage: "SEMIFINAL" }),
      match("b-r2", "t5", "t6", { categoryId: "b", round: 2 }),
      match("a-r2", "t7", "t8", { categoryId: "a", round: 2 }),
      match("b-r1", "t9", "t10", { categoryId: "b", round: 1 }),
      match("a-r1", "t11", "t12", { categoryId: "a", round: 1 }),
    ];
    const plan = planMatchTimes(matches, { startAt: START, minutesPerMatch: 20, courtCount: 1 });
    expect(plan.map((entry) => entry.matchId)).toEqual([
      "a-r1",
      "b-r1",
      "a-r2",
      "b-r2",
      "semi",
      "final",
    ]);
    expect(minutesAfterStart(plan[5].scheduledAt)).toBe(100);
  });

  it("returns nothing for no matches", () => {
    expect(planMatchTimes([], { startAt: START, minutesPerMatch: 20, courtCount: 3 })).toEqual([]);
  });
});

describe("a daily break", () => {
  // Local-time dates: the break is in the server's own (venue) time.
  const at = (hour: number, minute: number) => new Date(2026, 11, 5, hour, minute, 0, 0);
  const clock = (date: Date) =>
    `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  const lunch = { startMinutes: 12 * 60, endMinutes: 13 * 60 };
  const TWENTY = 20 * 60_000;

  it("moves a match that would be played during the break to its end", () => {
    expect(clock(afterBreak(at(11, 40), TWENTY, lunch))).toBe("11:40"); // ends as lunch starts
    expect(clock(afterBreak(at(11, 50), TWENTY, lunch))).toBe("13:00"); // would run into lunch
    expect(clock(afterBreak(at(12, 0), TWENTY, lunch))).toBe("13:00");
    expect(clock(afterBreak(at(12, 40), TWENTY, lunch))).toBe("13:00");
    expect(clock(afterBreak(at(13, 0), TWENTY, lunch))).toBe("13:00");
    expect(clock(afterBreak(at(12, 0), TWENTY, null))).toBe("12:00");
  });

  it("is skipped by the schedule, which carries on after it", () => {
    // 5 single-court matches from 11:20: two before lunch, three after.
    const matches = ["a", "b", "c", "d", "e"].map((id, index) =>
      match(id, `t${index}x`, `t${index}y`, { bracketPosition: index }),
    );
    const plan = planMatchTimes(matches, {
      startAt: at(11, 20),
      minutesPerMatch: 20,
      courtCount: 1,
      dayBreak: lunch,
    });
    expect(plan.map((entry) => clock(entry.scheduledAt))).toEqual([
      "11:20",
      "11:40",
      "13:00",
      "13:20",
      "13:40",
    ]);
  });
});
