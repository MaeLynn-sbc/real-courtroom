import {
  DEFAULT_MATCH_SETTINGS,
  dayBreakOf,
  formatTimeoutLength,
  parseMatchSettings,
  settingsStageFor,
} from "@/services/tournaments/match-settings";

describe("parseMatchSettings", () => {
  it("gives the defaults for a tournament that was never configured", () => {
    expect(parseMatchSettings(null)).toEqual(DEFAULT_MATCH_SETTINGS);
    expect(parseMatchSettings("junk")).toEqual(DEFAULT_MATCH_SETTINGS);
  });

  it("defaults to one game to 11 in the pools and to 15 from the semifinals", () => {
    const { formats } = parseMatchSettings(null);
    expect(formats.pool).toEqual({ pointsToWin: 11, winBy: 1, bestOf: 1 });
    expect(formats.semifinal.pointsToWin).toBe(15);
    expect(formats.final.pointsToWin).toBe(15);
  });

  it("keeps valid saved values and replaces invalid ones with the default", () => {
    const parsed = parseMatchSettings({
      minutesPerMatch: 25,
      timeoutSeconds: 90,
      timeoutsPerGame: 99,
      formats: { final: { pointsToWin: 21, winBy: 1, bestOf: 3 }, pool: { pointsToWin: 12 } },
    });
    expect(parsed.minutesPerMatch).toBe(25);
    expect(parsed.timeoutSeconds).toBe(90);
    expect(parsed.timeoutsPerGame).toBe(2);
    expect(parsed.formats.final).toEqual({ pointsToWin: 21, winBy: 1, bestOf: 3 });
    expect(parsed.formats.pool.pointsToWin).toBe(11);
    expect(parsed.formats.semifinal).toEqual(DEFAULT_MATCH_SETTINGS.formats.semifinal);
  });
});

describe("settingsStageFor", () => {
  it("maps a match's stage to its settings row", () => {
    expect(settingsStageFor(null)).toBe("pool");
    expect(settingsStageFor("ELIMINATION")).toBe("pool");
    expect(settingsStageFor("QUARTERFINAL")).toBe("quarterfinal");
    expect(settingsStageFor("SEMIFINAL")).toBe("semifinal");
    expect(settingsStageFor("BRONZE")).toBe("bronze");
    expect(settingsStageFor("FINAL")).toBe("final");
  });
});

describe("formatTimeoutLength", () => {
  it("reads naturally", () => {
    expect(formatTimeoutLength(60)).toBe("1 minute");
    expect(formatTimeoutLength(120)).toBe("2 minutes");
    expect(formatTimeoutLength(30)).toBe("30 seconds");
    expect(formatTimeoutLength(90)).toBe("1:30 minutes");
  });
});

describe("the daily break", () => {
  it("is kept only when both ends are valid and in order", () => {
    const set = parseMatchSettings({ breakStart: "12:00", breakEnd: "13:00" });
    expect([set.breakStart, set.breakEnd]).toEqual(["12:00", "13:00"]);
    expect(dayBreakOf(set)).toEqual({ startMinutes: 720, endMinutes: 780 });
    for (const bad of [
      { breakStart: "12:00" },
      { breakStart: "13:00", breakEnd: "12:00" },
      { breakStart: "noon", breakEnd: "13:00" },
      {},
    ]) {
      const parsed = parseMatchSettings(bad);
      expect([parsed.breakStart, parsed.breakEnd]).toEqual([null, null]);
      expect(dayBreakOf(parsed)).toBeNull();
    }
  });
});
