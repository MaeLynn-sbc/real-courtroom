// Pickleball match scoring for the umpire app (/umpire) — owner request,
// 2026-11-30, Ill City tournament: "encode live scores... time out is 1
// minute... will indicate who is the [server]... everything same as the
// app for an umpire for any pickleball match."
//
// PURE: no Prisma, no Date.now(), no I/O. The umpire's phone runs this
// same file to update the screen instantly, and the server runs it again
// as the authority (services/tournaments/umpire.service.ts) — so the two
// can never disagree about what a rally did.
//
// A match is stored as its FORMAT plus an ordered EVENT LOG, and the live
// state is always derived by replaying the log from the start. That is
// what makes Undo exact (drop the last event, replay) instead of a pile
// of hand-written "reverse this" cases, one per rule.
//
// Traditional side-out scoring:
//   - only the serving team scores;
//   - doubles: each side-out gives the new serving team two servers,
//     EXCEPT the very first service turn of each game, which starts on
//     server 2 ("0-0-2");
//   - a team's starting server stands in the right court whenever that
//     team's score is even, and server 1 of any service turn is whoever
//     is in the right court at the moment of the side-out.

export type TeamIndex = 0 | 1;
export type PlayerIndex = 0 | 1;

export const TIMEOUT_DURATION_MS = 60_000;

export interface UmpireConfig {
  /** 11, 15 or 21. */
  pointsToWin: number;
  /** 2 = win by two; 1 = first to pointsToWin wins outright. */
  winBy: 1 | 2;
  /** 1, 3 or 5 games. */
  bestOf: number;
  timeoutsPerGame: number;
  /**
   * How long one timeout lasts, from the tournament's settings. Optional:
   * a match started before the setting existed has none and gets the
   * standard minute (see timeoutDurationMs).
   */
  timeoutSeconds?: number;
  /** False for singles — no server number, no partner positions. */
  doubles: boolean;
}

export type UmpireEvent =
  | {
      type: "START_GAME";
      servingTeam: TeamIndex;
      /** Each team's starting server for this game (the one in the right court at 0). */
      firstServers: [PlayerIndex, PlayerIndex];
      /** Which team is on the umpire's left. Display only. */
      leftTeam: TeamIndex;
    }
  | { type: "RALLY"; winner: TeamIndex }
  /** `at` is epoch milliseconds, stamped by the server. */
  | { type: "TIMEOUT"; team: TeamIndex; at: number }
  | { type: "END_TIMEOUT" }
  | { type: "SWITCH_ENDS" }
  /** Manual correction — the umpire sets the game's position outright. */
  | {
      type: "ADJUST";
      score: [number, number];
      servingTeam: TeamIndex;
      serverNumber: 1 | 2;
      serverPlayer: PlayerIndex;
    };

/** What is persisted in Match.liveState. */
export interface LiveMatchRecord {
  v: 1;
  config: UmpireConfig;
  events: UmpireEvent[];
  /** Id of the last applied operation — makes a retried request a no-op. */
  lastOpId: string | null;
}

export interface CompletedGame {
  score: [number, number];
  winner: TeamIndex;
}

export type LivePhase = "pre_game" | "playing" | "game_over" | "match_over";

export interface LiveState {
  phase: LivePhase;
  /** 1-based number of the game being played (or just finished). 0 before the first START_GAME. */
  gameNumber: number;
  completedGames: CompletedGame[];
  gamesWon: [number, number];
  score: [number, number];
  servingTeam: TeamIndex;
  serverNumber: 1 | 2;
  serverPlayer: PlayerIndex;
  firstServers: [PlayerIndex, PlayerIndex];
  /** The team that served first in the current game — used to alternate the next game's default. */
  gameFirstServingTeam: TeamIndex;
  leftTeam: TeamIndex;
  timeoutsUsed: [number, number];
  activeTimeout: { team: TeamIndex; endsAt: number } | null;
  /** True once the ends were switched during the current game. */
  endsSwitchedThisGame: boolean;
  matchWinner: TeamIndex | null;
}

/** The length of one timeout for this match, in milliseconds. */
export function timeoutDurationMs(config: Pick<UmpireConfig, "timeoutSeconds">): number {
  return config.timeoutSeconds ? config.timeoutSeconds * 1000 : TIMEOUT_DURATION_MS;
}

export function defaultTimeoutsPerGame(pointsToWin: number): number {
  return pointsToWin >= 21 ? 3 : 2;
}

export function otherTeam(team: TeamIndex): TeamIndex {
  return team === 0 ? 1 : 0;
}

function otherPlayer(player: PlayerIndex): PlayerIndex {
  return player === 0 ? 1 : 0;
}

/** Who is standing in the right-hand court for `team` at the current score. */
export function rightCourtPlayer(state: LiveState, team: TeamIndex): PlayerIndex {
  const first = state.firstServers[team];
  return state.score[team] % 2 === 0 ? first : otherPlayer(first);
}

function initialState(): LiveState {
  return {
    phase: "pre_game",
    gameNumber: 0,
    completedGames: [],
    gamesWon: [0, 0],
    score: [0, 0],
    servingTeam: 0,
    serverNumber: 1,
    serverPlayer: 0,
    firstServers: [0, 0],
    gameFirstServingTeam: 0,
    leftTeam: 0,
    timeoutsUsed: [0, 0],
    activeTimeout: null,
    endsSwitchedThisGame: false,
    matchWinner: null,
  };
}

function gameWinner(config: UmpireConfig, score: [number, number]): TeamIndex | null {
  for (const team of [0, 1] as const) {
    const other = otherTeam(team);
    if (score[team] >= config.pointsToWin && score[team] - score[other] >= config.winBy) {
      return team;
    }
  }
  return null;
}

// Owner request (2026-12-04): the teams "will automatically change court
// when 6 if up to 11 and 8 when 15." The moment the leading team reaches
// the end-change score, the sides swap on their own — once per game. It
// is part of scoring the point, so Undo on that point undoes the swap.
function switchEndsIfDue(config: UmpireConfig, state: LiveState): LiveState {
  return endChangeDue(config, state)
    ? { ...state, leftTeam: otherTeam(state.leftTeam), endsSwitchedThisGame: true }
    : state;
}

function closeGameIfWon(config: UmpireConfig, state: LiveState): LiveState {
  const winner = gameWinner(config, state.score);
  if (winner === null) {
    return switchEndsIfDue(config, state);
  }
  const gamesWon: [number, number] = [state.gamesWon[0], state.gamesWon[1]];
  gamesWon[winner] += 1;
  const matchDecided = gamesWon[winner] > config.bestOf / 2;
  return {
    ...state,
    phase: matchDecided ? "match_over" : "game_over",
    completedGames: [...state.completedGames, { score: [state.score[0], state.score[1]], winner }],
    gamesWon,
    activeTimeout: null,
    matchWinner: matchDecided ? winner : null,
  };
}

/** Why `event` can't be applied right now, or null if it can. */
export function eventError(
  config: UmpireConfig,
  state: LiveState,
  event: UmpireEvent,
): string | null {
  switch (event.type) {
    case "START_GAME":
      if (state.phase === "playing") {
        return "A game is already in progress.";
      }
      if (state.phase === "match_over") {
        return "This match is already decided.";
      }
      return null;
    case "RALLY":
    case "SWITCH_ENDS":
    case "ADJUST":
      if (state.phase !== "playing") {
        return "Start the game first.";
      }
      if (event.type === "ADJUST") {
        const [a, b] = event.score;
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 99 || b > 99) {
          return "Enter a valid score.";
        }
      }
      return null;
    case "TIMEOUT":
      if (state.phase !== "playing") {
        return "Timeouts can only be called during a game.";
      }
      if (state.activeTimeout) {
        return "A timeout is already running.";
      }
      if (state.timeoutsUsed[event.team] >= config.timeoutsPerGame) {
        return "That team has no timeouts left this game.";
      }
      return null;
    case "END_TIMEOUT":
      return state.activeTimeout ? null : "No timeout is running.";
  }
}

/** Applies one event. Throws if the event is not legal in this state. */
export function applyEvent(config: UmpireConfig, state: LiveState, event: UmpireEvent): LiveState {
  const error = eventError(config, state, event);
  if (error) {
    throw new Error(error);
  }

  switch (event.type) {
    case "START_GAME":
      return {
        ...state,
        phase: "playing",
        gameNumber: state.gameNumber + 1,
        score: [0, 0],
        servingTeam: event.servingTeam,
        // The first service turn of a game has only one server, called
        // as server 2 ("0-0-2").
        serverNumber: config.doubles ? 2 : 1,
        serverPlayer: config.doubles ? event.firstServers[event.servingTeam] : 0,
        firstServers: config.doubles ? event.firstServers : [0, 0],
        gameFirstServingTeam: event.servingTeam,
        leftTeam: event.leftTeam,
        timeoutsUsed: [0, 0],
        activeTimeout: null,
        endsSwitchedThisGame: false,
      };

    case "RALLY": {
      // Play has resumed, so any running timeout is over.
      const base: LiveState = { ...state, activeTimeout: null };
      if (event.winner === base.servingTeam) {
        const score: [number, number] = [base.score[0], base.score[1]];
        score[event.winner] += 1;
        return closeGameIfWon(config, { ...base, score });
      }
      if (config.doubles && base.serverNumber === 1) {
        return { ...base, serverNumber: 2, serverPlayer: otherPlayer(base.serverPlayer) };
      }
      const servingTeam = otherTeam(base.servingTeam);
      return {
        ...base,
        servingTeam,
        serverNumber: 1,
        serverPlayer: config.doubles ? rightCourtPlayer(base, servingTeam) : 0,
      };
    }

    case "TIMEOUT": {
      const timeoutsUsed: [number, number] = [state.timeoutsUsed[0], state.timeoutsUsed[1]];
      timeoutsUsed[event.team] += 1;
      return {
        ...state,
        timeoutsUsed,
        activeTimeout: { team: event.team, endsAt: event.at + timeoutDurationMs(config) },
      };
    }

    case "END_TIMEOUT":
      return { ...state, activeTimeout: null };

    // By hand, from More: only fixes which team is shown on which side
    // (e.g. the wrong team was put on the left at the start). It does not
    // count as the game's end change, which still happens on its own.
    case "SWITCH_ENDS":
      return { ...state, leftTeam: otherTeam(state.leftTeam) };

    case "ADJUST":
      return closeGameIfWon(config, {
        ...state,
        score: [event.score[0], event.score[1]],
        servingTeam: event.servingTeam,
        serverNumber: config.doubles ? event.serverNumber : 1,
        serverPlayer: config.doubles ? event.serverPlayer : 0,
      });
  }
}

export function replay(config: UmpireConfig, events: UmpireEvent[]): LiveState {
  let state = initialState();
  for (const event of events) {
    state = applyEvent(config, state, event);
  }
  return state;
}

/**
 * The serving marker every screen shows beside the serving team: one dot
 * for the first server, two for the second (owner request, 2026-12-02:
 * "2 dots if 2nd server"). Singles has no second server — always one.
 */
export function serverDots(doubles: boolean, serverNumber: 1 | 2): string {
  return doubles && serverNumber === 2 ? "●●" : "●";
}

/** The score as the referee calls it: "4-2-1" (doubles) or "4-2" (singles), server's score first. */
export function scoreCall(config: UmpireConfig, state: LiveState): string {
  const serving = state.score[state.servingTeam];
  const receiving = state.score[otherTeam(state.servingTeam)];
  return config.doubles
    ? `${serving}-${receiving}-${state.serverNumber}`
    : `${serving}-${receiving}`;
}

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];

function numberWord(value: number): string {
  if (value <= 20) {
    return NUMBER_WORDS[value] ?? String(value);
  }
  if (value < 30) {
    return `twenty-${NUMBER_WORDS[value - 20]}`;
  }
  return String(value);
}

/**
 * The score call spelled out, as the umpire says it aloud before each
 * serve: "zero – zero – two" (owner request, 2026-12-04: "a small detail
 * for the umpire to call out"). Same order as scoreCall.
 */
export function scoreCallWords(config: UmpireConfig, state: LiveState): string {
  const parts = [state.score[state.servingTeam], state.score[otherTeam(state.servingTeam)]];
  if (config.doubles) {
    parts.push(state.serverNumber);
  }
  return parts.map(numberWord).join(" – ");
}

/** What a rally won by `winner` will do — the label on the umpire's button. */
export function rallyOutcome(
  config: UmpireConfig,
  state: LiveState,
  winner: TeamIndex,
): "POINT" | "SECOND_SERVER" | "SIDE_OUT" {
  if (winner === state.servingTeam) {
    return "POINT";
  }
  return config.doubles && state.serverNumber === 1 ? "SECOND_SERVER" : "SIDE_OUT";
}

/** The score at which ends change: 6 in a game to 11, 8 to 15, 11 to 21. */
export function endChangeScore(config: UmpireConfig): number {
  return config.pointsToWin >= 21 ? 11 : config.pointsToWin >= 15 ? 8 : 6;
}

/**
 * Ends are switched mid-game in a deciding game (and in a one-game
 * match): at 6 in a game to 11, 8 in a game to 15, 11 in a game to 21.
 * True when a team has reached that score and the ends have not been
 * switched yet this game — the reducer then switches them at once (see
 * switchEndsIfDue), so a state it produced never stays "due".
 */
export function endChangeDue(config: UmpireConfig, state: LiveState): boolean {
  if (state.phase !== "playing" || state.endsSwitchedThisGame) {
    return false;
  }
  if (state.gameNumber !== config.bestOf) {
    return false;
  }
  return Math.max(state.score[0], state.score[1]) >= endChangeScore(config);
}

/**
 * True right after the automatic end change, until the next point: the
 * umpire's cue to send the teams to the other side.
 */
export function endsJustSwitched(config: UmpireConfig, state: LiveState): boolean {
  return (
    state.phase === "playing" &&
    state.endsSwitchedThisGame &&
    Math.max(state.score[0], state.score[1]) === endChangeScore(config)
  );
}

/** Sensible defaults for the next game: ends swap, and the team that received first now serves first. */
export function nextGameDefaults(state: LiveState): Extract<UmpireEvent, { type: "START_GAME" }> {
  return {
    type: "START_GAME",
    servingTeam: otherTeam(state.gameFirstServingTeam),
    firstServers: [state.firstServers[0], state.firstServers[1]],
    leftTeam: otherTeam(state.leftTeam),
  };
}

/**
 * The per-game scores to mirror into Score rows: every finished game,
 * plus the game in progress. Row N is game N.
 */
export function gameScores(state: LiveState): [number, number][] {
  const games: [number, number][] = state.completedGames.map((game) => [
    game.score[0],
    game.score[1],
  ]);
  if (state.phase === "playing") {
    games.push([state.score[0], state.score[1]]);
  }
  return games;
}

/** Null unless `value` has the shape of a stored record. Guards every read of Match.liveState. */
export function parseLiveRecord(value: unknown): LiveMatchRecord | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Partial<LiveMatchRecord>;
  if (record.v !== 1 || typeof record.config !== "object" || !Array.isArray(record.events)) {
    return null;
  }
  return record as LiveMatchRecord;
}

/** Replays a stored record, or null if it is missing or unreadable. Never throws. */
export function readLiveState(
  value: unknown,
): { record: LiveMatchRecord; state: LiveState } | null {
  const record = parseLiveRecord(value);
  if (!record) {
    return null;
  }
  try {
    return { record, state: replay(record.config, record.events) };
  } catch {
    return null;
  }
}
