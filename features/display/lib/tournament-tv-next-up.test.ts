import { pickNextUp } from "@/features/display/lib/tournament-tv-next-up";

const match = (id: string, time: string | null) => ({
  id,
  scheduledAt: time ? `2026-12-05T${time}:00+08:00` : null,
});

describe("pickNextUp", () => {
  it("fills empty boxes with the earliest-timed matches", () => {
    const result = pickNextUp(
      [],
      [match("c", "09:00"), match("a", "08:00"), match("b", "08:20"), match("d", "09:20")],
      3,
    );
    expect(result.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps hand-staged matches first, in staff order", () => {
    const result = pickNextUp(
      [match("late", "11:00")],
      [match("a", "08:00"), match("b", "08:20"), match("c", "08:40")],
      3,
    );
    expect(result.map((entry) => entry.id)).toEqual(["late", "a", "b"]);
  });

  it("never guesses a match that has no time", () => {
    const result = pickNextUp([], [match("x", null), match("a", "08:00")], 3);
    expect(result.map((entry) => entry.id)).toEqual(["a"]);
  });

  it("keeps the server's order for matches at the same time", () => {
    const result = pickNextUp([], [match("a", "08:00"), match("b", "08:00")], 3);
    expect(result.map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("shows only staged matches when they fill every box", () => {
    const staged = [match("s1", null), match("s2", null), match("s3", null), match("s4", null)];
    const result = pickNextUp(staged, [match("a", "08:00")], 3);
    expect(result.map((entry) => entry.id)).toEqual(["s1", "s2", "s3"]);
  });
});
