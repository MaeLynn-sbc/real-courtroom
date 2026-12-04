// Per-tournament match settings (owner request, 2026-12-02): "so it will
// be 1-11 semis 15 and finals 15. give me an option also to the settings
// in every tournament to adjust the time and all."
//
// Stored as JSON on Tournament.matchSettings and always read through
// parseMatchSettings, so a tournament saved before a setting existed (or
// never configured at all) simply gets that setting's default. Pure — no
// database, safe to import from client components.

export interface StageFormat {
  pointsToWin: number;
  winBy: 1 | 2;
  bestOf: number;
}

export const SETTINGS_STAGES = ["pool", "quarterfinal", "semifinal", "bronze", "final"] as const;
export type SettingsStage = (typeof SETTINGS_STAGES)[number];

export const SETTINGS_STAGE_LABELS: Record<SettingsStage, string> = {
  pool: "Bracket / elimination games",
  quarterfinal: "Quarterfinals",
  semifinal: "Semifinals",
  bronze: "Bronze match",
  final: "Finals",
};

export interface TournamentMatchSettings {
  /** Minutes set aside per match when filling in match times. */
  minutesPerMatch: number;
  /** How long one timeout lasts. */
  timeoutSeconds: number;
  /** Timeouts each team gets per game. */
  timeoutsPerGame: number;
  /**
   * Owner request (2026-12-05): "i think we need to include lunch break
   * at 12-1pm." A daily stretch with no matches, as "HH:MM" venue time
   * (24-hour). Both null = no break. Match times and the knockout
   * estimates skip over it.
   */
  breakStart: string | null;
  breakEnd: string | null;
  /**
   * Owner request (2026-12-05): "can we have an option or toggle on what
   * category will only appear on tv … everything appears on tv." The
   * categories switched OFF for the venue TV: their standings, schedule
   * and playoff screens are left out of the rotation. A match of theirs
   * that is actually on a court still shows in its court box, and the
   * phone page and website still show everything.
   */
  tvHiddenCategoryIds: string[];
  formats: Record<SettingsStage, StageFormat>;
}

export const POINTS_OPTIONS = [11, 15, 21] as const;
export const BEST_OF_OPTIONS = [1, 3, 5] as const;
export const TIMEOUT_SECONDS_OPTIONS = [30, 60, 90, 120] as const;

// Win by 1 (owner, 2026-12-02: "games usually win by 1") — first to the
// target takes the game, no deuce. Each stage can be switched to win by
// 2 in the tournament's settings.
const format = (pointsToWin: number): StageFormat => ({ pointsToWin, winBy: 1, bestOf: 1 });

// The owner's own format for Ill City: one game to 11 through the pools,
// one game to 15 from the semifinals on.
export const DEFAULT_MATCH_SETTINGS: TournamentMatchSettings = {
  minutesPerMatch: 20,
  timeoutSeconds: 60,
  timeoutsPerGame: 2,
  breakStart: null,
  breakEnd: null,
  tvHiddenCategoryIds: [],
  formats: {
    pool: format(11),
    quarterfinal: format(11),
    semifinal: format(15),
    bronze: format(15),
    final: format(15),
  },
};

function intInRange(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;
}

function oneOf<T extends number>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

function parseFormat(value: unknown, fallback: StageFormat): StageFormat {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Partial<StageFormat>;
  return {
    pointsToWin: oneOf(raw.pointsToWin, POINTS_OPTIONS, fallback.pointsToWin as 11),
    winBy: raw.winBy === 1 || raw.winBy === 2 ? raw.winBy : fallback.winBy,
    bestOf: oneOf(raw.bestOf, BEST_OF_OPTIONS, fallback.bestOf as 1),
  };
}

function clockMinutes(value: unknown): number | null {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return null;
  }
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

// A break needs both ends, the end after the start; anything else is
// "no break" rather than a half-set one.
function parseBreak(
  start: unknown,
  end: unknown,
): { breakStart: string | null; breakEnd: string | null } {
  const from = clockMinutes(start);
  const to = clockMinutes(end);
  return from !== null && to !== null && to > from
    ? { breakStart: start as string, breakEnd: end as string }
    : { breakStart: null, breakEnd: null };
}

/** The daily break as minutes of the day, for the timing functions; null when there is none. */
export function dayBreakOf(
  settings: Pick<TournamentMatchSettings, "breakStart" | "breakEnd">,
): { startMinutes: number; endMinutes: number } | null {
  const from = clockMinutes(settings.breakStart);
  const to = clockMinutes(settings.breakEnd);
  return from !== null && to !== null && to > from ? { startMinutes: from, endMinutes: to } : null;
}

/** Anything in, valid settings out — unknown or out-of-range values fall back to the default. */
export function parseMatchSettings(value: unknown): TournamentMatchSettings {
  const raw = (
    typeof value === "object" && value !== null ? value : {}
  ) as Partial<TournamentMatchSettings>;
  const rawFormats = (
    typeof raw.formats === "object" && raw.formats !== null ? raw.formats : {}
  ) as Partial<Record<SettingsStage, unknown>>;
  const defaults = DEFAULT_MATCH_SETTINGS;

  return {
    minutesPerMatch: intInRange(raw.minutesPerMatch, 5, 180, defaults.minutesPerMatch),
    timeoutSeconds: intInRange(raw.timeoutSeconds, 15, 300, defaults.timeoutSeconds),
    timeoutsPerGame: intInRange(raw.timeoutsPerGame, 0, 5, defaults.timeoutsPerGame),
    ...parseBreak(raw.breakStart, raw.breakEnd),
    tvHiddenCategoryIds: Array.isArray(raw.tvHiddenCategoryIds)
      ? [
          ...new Set(
            raw.tvHiddenCategoryIds.filter(
              (id): id is string => typeof id === "string" && id.length > 0 && id.length <= 64,
            ),
          ),
        ].slice(0, 200)
      : [],
    formats: Object.fromEntries(
      SETTINGS_STAGES.map((stage) => [
        stage,
        parseFormat(rawFormats[stage], defaults.formats[stage]),
      ]),
    ) as Record<SettingsStage, StageFormat>,
  };
}

/** Which settings row a match plays under. `stage` is Match.stage (null for pool/round play). */
export function settingsStageFor(stage: string | null): SettingsStage {
  switch (stage) {
    case "QUARTERFINAL":
      return "quarterfinal";
    case "SEMIFINAL":
      return "semifinal";
    case "BRONZE":
      return "bronze";
    case "FINAL":
      return "final";
    default:
      return "pool";
  }
}

/** "1:00", "1:30", "0:30" — a timeout length for a label. */
export function formatTimeoutLength(seconds: number): string {
  if (seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  return seconds < 60
    ? `${seconds} seconds`
    : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} minutes`;
}
