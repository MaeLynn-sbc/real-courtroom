import {
  applyEvent,
  endChangeDue,
  endsJustSwitched,
  scoreCallWords,
  eventError,
  gameScores,
  nextGameDefaults,
  rallyOutcome,
  readLiveState,
  replay,
  rightCourtPlayer,
  scoreCall,
  serverDots,
  type TeamIndex,
  type UmpireConfig,
  type UmpireEvent,
} from "./umpire-scoring";

const DOUBLES: UmpireConfig = {
  pointsToWin: 11,
  winBy: 2,
  bestOf: 1,
  timeoutsPerGame: 2,
  doubles: true,
};
const SINGLES: UmpireConfig = { ...DOUBLES, doubles: false };

const START: UmpireEvent = {
  type: "START_GAME",
  servingTeam: 0,
  firstServers: [0, 0],
  leftTeam: 0,
};

function rallies(...winners: TeamIndex[]): UmpireEvent[] {
  return winners.map((winner) => ({ type: "RALLY", winner }));
}

function repeat(winner: TeamIndex, times: number): UmpireEvent[] {
  return rallies(...Array.from({ length: times }, () => winner));
}

describe("doubles side-out scoring", () => {
  it("starts every game at 0-0-2 with the starting server serving", () => {
    const state = replay(DOUBLES, [{ ...START, firstServers: [1, 0] }]);
    expect(scoreCall(DOUBLES, state)).toBe("0-0-2");
    expect(state.serverPlayer).toBe(1);
    expect(state.phase).toBe("playing");
  });

  it("gives the serving team a point and keeps the same server", () => {
    const state = replay(DOUBLES, [START, ...rallies(0, 0)]);
    expect(state.score).toEqual([2, 0]);
    expect(state.serverPlayer).toBe(0);
    expect(scoreCall(DOUBLES, state)).toBe("2-0-2");
  });

  it("is a side out — not a second server — when the first service turn is lost", () => {
    const state = replay(DOUBLES, [START, ...rallies(1)]);
    expect(state.servingTeam).toBe(1);
    expect(state.score).toEqual([0, 0]);
    expect(scoreCall(DOUBLES, state)).toBe("0-0-1");
  });

  it("goes server 1 -> server 2 (the partner) -> side out", () => {
    // Side out to team 1 at 0-0; they score once, then lose two rallies.
    const afterPoint = replay(DOUBLES, [START, ...rallies(1, 1)]);
    expect(scoreCall(DOUBLES, afterPoint)).toBe("1-0-1");
    const firstServer = afterPoint.serverPlayer;

    const secondServer = applyEvent(DOUBLES, afterPoint, { type: "RALLY", winner: 0 });
    expect(secondServer.servingTeam).toBe(1);
    expect(secondServer.serverNumber).toBe(2);
    expect(secondServer.serverPlayer).not.toBe(firstServer);
    expect(secondServer.score).toEqual([0, 1]);

    const sideOut = applyEvent(DOUBLES, secondServer, { type: "RALLY", winner: 0 });
    expect(sideOut.servingTeam).toBe(0);
    expect(scoreCall(DOUBLES, sideOut)).toBe("0-1-1");
  });

  it("makes server 1 whoever is in the right court at the side out", () => {
    // Team 0 scores 3 (odd), so its starting server is now on the LEFT and
    // the partner is on the right. Lose the serve, win it back: the partner
    // must be server 1.
    const state = replay(DOUBLES, [START, ...rallies(0, 0, 0, 1, 0, 0)]);
    expect(state.servingTeam).toBe(0);
    expect(state.score).toEqual([3, 0]);
    expect(state.serverNumber).toBe(1);
    expect(rightCourtPlayer(state, 0)).toBe(1);
    expect(state.serverPlayer).toBe(1);
  });

  it("puts a team's starting server in the right court on even scores only", () => {
    const even = replay(DOUBLES, [START, ...rallies(0, 0)]);
    const odd = replay(DOUBLES, [START, ...rallies(0)]);
    expect(rightCourtPlayer(even, 0)).toBe(0);
    expect(rightCourtPlayer(odd, 0)).toBe(1);
  });

  it("labels what each rally result will do", () => {
    const start = replay(DOUBLES, [START]);
    expect(rallyOutcome(DOUBLES, start, 0)).toBe("POINT");
    expect(rallyOutcome(DOUBLES, start, 1)).toBe("SIDE_OUT");
    const serverOne = replay(DOUBLES, [START, ...rallies(1)]);
    expect(rallyOutcome(DOUBLES, serverOne, 0)).toBe("SECOND_SERVER");
  });
});

describe("singles", () => {
  it("has no server number and sides out on every lost serve", () => {
    const state = replay(SINGLES, [START, ...rallies(0, 1)]);
    expect(state.servingTeam).toBe(1);
    expect(scoreCall(SINGLES, state)).toBe("0-1");
    expect(rallyOutcome(SINGLES, state, 0)).toBe("SIDE_OUT");
  });
});

describe("winning games and matches", () => {
  it("ends a one-game match at 11", () => {
    const state = replay(DOUBLES, [START, ...repeat(0, 11)]);
    expect(state.phase).toBe("match_over");
    expect(state.matchWinner).toBe(0);
    expect(state.completedGames).toEqual([{ score: [11, 0], winner: 0 }]);
    expect(gameScores(state)).toEqual([[11, 0]]);
  });

  it("requires a two-point lead when winBy is 2", () => {
    // 10-0, then team 1 takes the serve (one rally) and scores ten.
    const tied = replay(DOUBLES, [START, ...repeat(0, 10), ...repeat(1, 11)]);
    expect(tied.score).toEqual([10, 10]);
    const eleven = applyEvent(DOUBLES, tied, { type: "RALLY", winner: 1 });
    expect(eleven.score).toEqual([10, 11]);
    expect(eleven.phase).toBe("playing");
    const twelve = applyEvent(DOUBLES, eleven, { type: "RALLY", winner: 1 });
    expect(twelve.phase).toBe("match_over");
    expect(twelve.matchWinner).toBe(1);
  });

  it("ends at 11-10 when winBy is 1", () => {
    const config: UmpireConfig = { ...DOUBLES, winBy: 1 };
    const state = replay(config, [START, ...repeat(0, 10), ...repeat(1, 12)]);
    expect(state.score).toEqual([10, 11]);
    expect(state.phase).toBe("match_over");
  });

  it("plays best of 3: a game ends, the next one must be started, the match needs two games", () => {
    const config: UmpireConfig = { ...DOUBLES, bestOf: 3 };
    const afterGameOne = replay(config, [START, ...repeat(0, 11)]);
    expect(afterGameOne.phase).toBe("game_over");
    expect(afterGameOne.gamesWon).toEqual([1, 0]);
    expect(eventError(config, afterGameOne, { type: "RALLY", winner: 0 })).not.toBeNull();

    const next = nextGameDefaults(afterGameOne);
    expect(next.servingTeam).toBe(1);
    expect(next.leftTeam).toBe(1);

    const gameTwo = applyEvent(config, afterGameOne, next);
    expect(gameTwo.gameNumber).toBe(2);
    expect(gameTwo.score).toEqual([0, 0]);
    expect(gameTwo.timeoutsUsed).toEqual([0, 0]);
    expect(gameScores(gameTwo)).toEqual([
      [11, 0],
      [0, 0],
    ]);

    // Team 0 gets the serve back and wins the second game too.
    const done = [...repeat(0, 12)].reduce((s, e) => applyEvent(config, s, e), gameTwo);
    expect(done.phase).toBe("match_over");
    expect(done.matchWinner).toBe(0);
    expect(done.gamesWon).toEqual([2, 0]);
  });
});

describe("timeouts", () => {
  it("runs for one minute, counts against the team, and ends when play resumes", () => {
    const state = replay(DOUBLES, [START, { type: "TIMEOUT", team: 1, at: 1_000 }]);
    expect(state.activeTimeout).toEqual({ team: 1, endsAt: 61_000 });
    expect(state.timeoutsUsed).toEqual([0, 1]);
    const resumed = applyEvent(DOUBLES, state, { type: "RALLY", winner: 0 });
    expect(resumed.activeTimeout).toBeNull();
    expect(resumed.timeoutsUsed).toEqual([0, 1]);
  });

  it("refuses a timeout a team doesn't have, or a second one while one is running", () => {
    const running = replay(DOUBLES, [START, { type: "TIMEOUT", team: 0, at: 0 }]);
    expect(eventError(DOUBLES, running, { type: "TIMEOUT", team: 1, at: 5 })).toMatch(
      /already running/,
    );

    const usedUp = replay(DOUBLES, [
      START,
      { type: "TIMEOUT", team: 0, at: 0 },
      { type: "END_TIMEOUT" },
      { type: "TIMEOUT", team: 0, at: 10 },
      { type: "END_TIMEOUT" },
    ]);
    expect(eventError(DOUBLES, usedUp, { type: "TIMEOUT", team: 0, at: 20 })).toMatch(
      /no timeouts left/,
    );
    expect(eventError(DOUBLES, usedUp, { type: "TIMEOUT", team: 1, at: 20 })).toBeNull();
  });
});

describe("ends, corrections and undo", () => {
  it("switches ends by itself at 6 in a one-game match to 11, once", () => {
    const five = replay(DOUBLES, [START, ...repeat(0, 5)]);
    expect(five.leftTeam).toBe(0);
    expect(endsJustSwitched(DOUBLES, five)).toBe(false);
    const six = applyEvent(DOUBLES, five, { type: "RALLY", winner: 0 });
    expect(six.leftTeam).toBe(1);
    expect(endChangeDue(DOUBLES, six)).toBe(false);
    expect(endsJustSwitched(DOUBLES, six)).toBe(true);
    const seven = applyEvent(DOUBLES, six, { type: "RALLY", winner: 0 });
    expect(seven.leftTeam).toBe(1);
    expect(endsJustSwitched(DOUBLES, seven)).toBe(false);
  });

  it("switches at 8 in a game to 15", () => {
    const config: UmpireConfig = { ...DOUBLES, pointsToWin: 15 };
    expect(replay(config, [START, ...repeat(0, 7)]).leftTeam).toBe(0);
    expect(replay(config, [START, ...repeat(0, 8)]).leftTeam).toBe(1);
  });

  it("undoing the point that switched ends puts the teams back", () => {
    const events = [START, ...repeat(0, 6)];
    expect(replay(DOUBLES, events).leftTeam).toBe(1);
    expect(replay(DOUBLES, events.slice(0, -1)).leftTeam).toBe(0);
  });

  it("a switch by hand only fixes the sides — the end change at 6 still happens", () => {
    const fixed = applyEvent(DOUBLES, replay(DOUBLES, [START, ...repeat(0, 2)]), {
      type: "SWITCH_ENDS",
    });
    expect(fixed.leftTeam).toBe(1);
    let state = fixed;
    for (let point = 0; point < 4; point += 1) {
      state = applyEvent(DOUBLES, state, { type: "RALLY", winner: 0 });
    }
    expect(state.score[0]).toBe(6);
    expect(state.leftTeam).toBe(0);
  });

  it("does not switch in a non-deciding game", () => {
    const config: UmpireConfig = { ...DOUBLES, bestOf: 3 };
    expect(replay(config, [START, ...repeat(0, 7)]).leftTeam).toBe(0);
  });

  it("lets the umpire set the position outright, and a winning correction ends the game", () => {
    const adjusted = replay(DOUBLES, [
      START,
      { type: "ADJUST", score: [7, 5], servingTeam: 1, serverNumber: 2, serverPlayer: 1 },
    ]);
    expect(adjusted.score).toEqual([7, 5]);
    expect(scoreCall(DOUBLES, adjusted)).toBe("5-7-2");

    const won = applyEvent(DOUBLES, adjusted, {
      type: "ADJUST",
      score: [11, 5],
      servingTeam: 0,
      serverNumber: 1,
      serverPlayer: 0,
    });
    expect(won.phase).toBe("match_over");
  });

  it("undoes exactly by dropping the last event, even across a finished game", () => {
    const events: UmpireEvent[] = [START, ...repeat(0, 11)];
    expect(replay(DOUBLES, events).phase).toBe("match_over");
    const undone = replay(DOUBLES, events.slice(0, -1));
    expect(undone.phase).toBe("playing");
    expect(undone.score).toEqual([10, 0]);
    expect(undone.matchWinner).toBeNull();
  });
});

describe("readLiveState", () => {
  it("returns null for anything that is not a stored record, and never throws", () => {
    expect(readLiveState(null)).toBeNull();
    expect(readLiveState({ v: 2 })).toBeNull();
    expect(readLiveState({ v: 1, config: DOUBLES, events: rallies(0), lastOpId: null })).toBeNull();
  });

  it("replays a stored record", () => {
    const read = readLiveState({
      v: 1,
      config: DOUBLES,
      events: [START, ...rallies(0)],
      lastOpId: "x",
    });
    expect(read?.state.score).toEqual([1, 0]);
  });
});

describe("serverDots", () => {
  it("shows one dot for the first server and two for the second", () => {
    expect(serverDots(true, 1)).toBe("●");
    expect(serverDots(true, 2)).toBe("●●");
  });

  it("is always one dot in singles", () => {
    expect(serverDots(false, 1)).toBe("●");
    expect(serverDots(false, 2)).toBe("●");
  });
});

describe("scoreCallWords", () => {
  it("spells the call the way it is said: server's score, receiver's score, server number", () => {
    expect(scoreCallWords(DOUBLES, replay(DOUBLES, [START]))).toBe("zero – zero – two");
    // Team 0 scores once, then loses the serve; team 1's first server is up.
    const state = replay(DOUBLES, [START, ...rallies(0, 1)]);
    expect(scoreCall(DOUBLES, state)).toBe("0-1-1");
    expect(scoreCallWords(DOUBLES, state)).toBe("zero – one – one");
  });
});
