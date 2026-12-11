import type { MatchWithTeams } from "@/features/tournaments/components/match-card";
import { STAGE_LABELS } from "@/lib/match-stage";

// Owner request (2026-12-11): "can we have a button for game sched? so
// that it will be dedicated to schedule only. because the novice womens
// will be started together with mens" — every game still to play, of
// EVERY category, in one list by time, so two categories running side by
// side read as one schedule.

const dayFormatter = new Intl.DateTimeFormat("en-PH", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: "Asia/Manila",
});
const timeFormatter = new Intl.DateTimeFormat("en-PH", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

const NO_TIME = "Time to be set";

export interface PublicScheduleGame {
  match: MatchWithTeams;
  categoryName: string;
  teamPoolNumbers: Record<string, string | null>;
}

function teamLabel(
  team: MatchWithTeams["team1"] | MatchWithTeams["team2"],
  number?: string | null,
) {
  if (!team) {
    return "To be decided";
  }
  const player1Name = team.player1.user.name ?? "Unknown player";
  const base = team.player2
    ? `${player1Name} / ${team.player2.user.name ?? "Unknown player"}`
    : player1Name;
  return number ? `${number}. ${base}` : base;
}

// Still to play, and a real game (a bye has nobody across the net).
export function gamesStillToPlay(games: PublicScheduleGame[]): PublicScheduleGame[] {
  const startsAt = ({ match }: PublicScheduleGame) =>
    match.scheduledAt ? match.scheduledAt.getTime() : Number.POSITIVE_INFINITY;
  return (
    games
      .filter(
        ({ match }) =>
          (match.status === "SCHEDULED" || match.status === "IN_PROGRESS") && match.team2 !== null,
      )
      // Array.sort is stable: games at the same time keep category order.
      .sort((a, b) => startsAt(a) - startsAt(b))
  );
}

export function PublicGameSchedule({ games }: { games: PublicScheduleGame[] }) {
  const upcoming = gamesStillToPlay(games);
  const days: { label: string; games: PublicScheduleGame[] }[] = [];
  for (const game of upcoming) {
    const label = game.match.scheduledAt ? dayFormatter.format(game.match.scheduledAt) : NO_TIME;
    const day = days[days.length - 1];
    if (day?.label === label) {
      day.games.push(game);
    } else {
      days.push({ label, games: [game] });
    }
  }

  return (
    <section className="border-line border-t px-6 py-[clamp(32px,5vw,56px)]">
      <div className="mx-auto max-w-5xl">
        <h2 className="font-display text-bone text-2xl font-extrabold tracking-[-0.01em] uppercase">
          Game schedule
        </h2>
        <p className="font-jetbrains text-slate mt-1 text-[11px] tracking-[0.14em] uppercase">
          Games still to play · all categories · by time
        </p>
        {days.length === 0 ? (
          <p className="text-slate mt-6 text-sm">No games left to play right now.</p>
        ) : (
          days.map((day) => (
            <div key={day.label} className="mt-6">
              <h3 className="font-jetbrains text-green mb-2 text-[11px] font-bold tracking-[0.18em] uppercase">
                {day.label}
              </h3>
              <ul className="border-line bg-navy-800 flex flex-col rounded-xl border">
                {day.games.map(({ match, categoryName, teamPoolNumbers }) => {
                  const isLive = match.status === "IN_PROGRESS";
                  const where = match.stage
                    ? (STAGE_LABELS[match.stage] ?? match.stage)
                    : match.poolLabel
                      ? `Bracket ${match.poolLabel}`
                      : null;
                  return (
                    <li
                      key={match.id}
                      className="border-line flex flex-col gap-1 border-b px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:gap-4"
                    >
                      <div className="flex shrink-0 items-baseline gap-2 sm:w-44 sm:flex-col sm:gap-0">
                        <span
                          className={`font-jetbrains text-sm font-bold tabular-nums ${isLive ? "text-coral" : "text-bone"}`}
                        >
                          {isLive
                            ? "● Live"
                            : match.scheduledAt
                              ? timeFormatter.format(match.scheduledAt)
                              : "—"}
                        </span>
                        <span className="text-slate text-xs">
                          {match.court?.name ?? "Court to be set"}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-jetbrains text-slate text-[10px] font-bold tracking-[0.14em] uppercase">
                          {[categoryName, where].filter(Boolean).join(" · ")}
                        </p>
                        <p className="text-bone text-sm font-medium">
                          {teamLabel(match.team1, teamPoolNumbers[match.team1Id])}
                          <span className="text-slate mx-2 text-xs font-normal">vs</span>
                          {teamLabel(
                            match.team2,
                            match.team2Id ? teamPoolNumbers[match.team2Id] : null,
                          )}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
