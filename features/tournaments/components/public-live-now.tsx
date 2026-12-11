import type { MatchWithTeams } from "@/features/tournaments/components/match-card";
import { STAGE_LABELS } from "@/lib/match-stage";
import { formatTimeoutLength } from "@/services/tournaments/match-settings";
import {
  readLiveState,
  scoreCall,
  serverDots,
  timeoutDurationMs,
} from "@/services/tournaments/umpire-scoring";

function playerNames(team: MatchWithTeams["team1"] | MatchWithTeams["team2"]): string[] {
  if (!team) {
    return [];
  }
  // User.name only — never email — same rule as PublicMatchCard.
  const names = [team.player1.user.name ?? "Unknown player"];
  if (team.player2) {
    names.push(team.player2.user.name ?? "Unknown player");
  }
  return names;
}

function roundLabel(match: MatchWithTeams): string {
  if (match.stage) {
    return STAGE_LABELS[match.stage] ?? match.stage;
  }
  if (match.poolLabel) {
    return match.round
      ? `Bracket ${match.poolLabel} · Round ${match.round}`
      : `Bracket ${match.poolLabel}`;
  }
  return match.round ? `Round ${match.round}` : "Match";
}

// LIVE NOW — the block at the top of the public tournament page (owner
// request, 2026-11-30: "i want live scores"). One large scoreboard per
// match in progress.
//
// A match scored from the umpire app carries its point-by-point record,
// so its card shows the server, the referee's call and a running
// timeout. A match staff are scoring the old way (typing set scores on
// the dashboard) has no such record — it still appears here, with just
// its scores. Renders nothing when no match is in progress.
export function PublicLiveNow({
  matches,
}: {
  matches: { match: MatchWithTeams; categoryName: string }[];
}) {
  if (matches.length === 0) {
    return null;
  }

  return (
    <section className="border-line border-t px-6 py-[clamp(24px,4vw,40px)]" aria-label="Live now">
      <div className="mx-auto max-w-5xl">
        <h2 className="font-jetbrains text-coral mb-4 text-xs font-bold tracking-[0.22em] uppercase">
          ● Live now
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {matches.map(({ match, categoryName }) => {
            const live = readLiveState(match.liveState);
            const state = live?.state;
            const playing = state?.phase === "playing";
            const teams = [match.team1, match.team2] as const;
            // Finished games, then the one in progress — as Score rows hold them.
            const games = match.scores.map(
              (score) => [score.team1Score, score.team2Score] as const,
            );
            const finishedGames = playing ? games.slice(0, -1) : games;
            const currentGame = playing ? games[games.length - 1] : undefined;

            return (
              <article
                key={match.id}
                className="border-coral/60 bg-navy-800 flex flex-col gap-3 rounded-2xl border p-5"
              >
                <div className="font-jetbrains text-slate flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold tracking-[0.14em] uppercase">
                  <span>
                    {categoryName} · {roundLabel(match)}
                  </span>
                  <span>
                    {[match.court?.name, state && playing ? `Game ${state.gameNumber}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>

                {teams.map((team, index) => {
                  const isServing = playing && state.servingTeam === index;
                  return (
                    <div key={index} className="flex items-center gap-3">
                      <span
                        className={`w-7 text-center whitespace-nowrap ${isServing ? "text-green" : "text-transparent"}`}
                        aria-hidden="true"
                      >
                        {/* One dot = first server, two = second server. */}
                        {isServing && live
                          ? serverDots(live.record.config.doubles, state.serverNumber)
                          : "●"}
                      </span>
                      <div className="min-w-0 flex-1">
                        {playerNames(team).map((name, playerIndex) => (
                          <p
                            key={playerIndex}
                            className={`truncate text-base ${
                              isServing &&
                              live?.record.config.doubles &&
                              state.serverPlayer === playerIndex
                                ? "text-green font-bold"
                                : "text-bone font-semibold"
                            }`}
                          >
                            {name}
                          </p>
                        ))}
                        {isServing ? <span className="sr-only">serving</span> : null}
                      </div>
                      <div className="font-jetbrains flex items-baseline gap-3 tabular-nums">
                        {finishedGames.map((game, gameIndex) => (
                          <span key={gameIndex} className="text-slate text-lg">
                            {game[index]}
                          </span>
                        ))}
                        {currentGame ? (
                          <span className="font-display text-bone w-12 text-right text-5xl leading-none font-extrabold">
                            {currentGame[index]}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}

                {state && live ? (
                  <p className="font-jetbrains text-slate text-[11px] tracking-[0.1em] uppercase">
                    {state.activeTimeout && state.activeTimeout.endsAt > Date.now() ? (
                      <span className="text-coral font-bold">
                        Timeout ·{" "}
                        {formatTimeoutLength(timeoutDurationMs(live.record.config) / 1000)}
                      </span>
                    ) : playing ? (
                      <>
                        <span className="text-green">●</span> 1st server{" "}
                        {live.record.config.doubles ? (
                          <>
                            <span className="text-green">●●</span> 2nd server{" "}
                          </>
                        ) : null}
                        · score called {scoreCall(live.record.config, state)}
                      </>
                    ) : state.phase === "match_over" ? (
                      "Match point played — awaiting the umpire's confirmation"
                    ) : (
                      "Between games"
                    )}
                  </p>
                ) : null}
                {/* Owner report (2026-12-11): "the umpires doesnt show" —
                    on a line of its own, not at the tail of the status
                    line, and also for a match scored from the dashboard. */}
                {match.umpireName?.trim() ? (
                  <p className="text-slate text-sm">
                    Umpire:{" "}
                    <span className="text-bone font-semibold">{match.umpireName.trim()}</span>
                  </p>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
