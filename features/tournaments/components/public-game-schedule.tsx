import type { MatchWithTeams } from "@/features/tournaments/components/match-card";
import { PublicDayPicker } from "@/features/tournaments/components/public-day-picker";
import { STAGE_LABELS } from "@/lib/match-stage";

// Owner request (2026-12-11): "can we have a button for game sched? so
// that it will be dedicated to schedule only. because the novice womens
// will be started together with mens" — the games of EVERY category in
// one list by time, so two categories running side by side read as one
// schedule.
// Owner request (2026-12-13): "1 button for game schedules for the days.
// example for dec 12 … so that in next tournament they dont have to
// check per category" — one button per day; a day lists all its games,
// the finished ones with their score.

const TIME_ZONE = "Asia/Manila";
// "2026-12-12": sorts as text, one per calendar day at the venue.
const dayKeyFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const dayButtonFormatter = new Intl.DateTimeFormat("en-PH", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: TIME_ZONE,
});
const dayHeadingFormatter = new Intl.DateTimeFormat("en-PH", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: TIME_ZONE,
});
const timeFormatter = new Intl.DateTimeFormat("en-PH", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

const NO_TIME = "no-time";

export interface PublicScheduleGame {
  match: MatchWithTeams;
  categoryName: string;
  teamPoolNumbers: Record<string, string | null>;
}

export function publicTeamLabel(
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

/** "Quarterfinal", "Bracket A" — where a game sits in its category. */
export function publicRoundLabel(match: MatchWithTeams): string | null {
  if (match.stage) {
    return STAGE_LABELS[match.stage] ?? match.stage;
  }
  return match.poolLabel ? `Bracket ${match.poolLabel}` : null;
}

const isFinished = (match: MatchWithTeams) =>
  match.status === "COMPLETED" || match.status === "WALKOVER";
const isOpen = (match: MatchWithTeams) =>
  match.status === "SCHEDULED" || match.status === "IN_PROGRESS";

/** One game on one line: both teams, the winner picked out, the score. */
export function PublicGameLine({
  match,
  teamPoolNumbers,
}: Omit<PublicScheduleGame, "categoryName">) {
  const sides = [
    { team: match.team1, teamId: match.team1Id as string | null },
    { team: match.team2, teamId: match.team2Id },
  ];
  return (
    <div className="flex flex-col gap-0.5">
      {sides.map(({ team, teamId }, index) => {
        const won = teamId !== null && match.winnerTeamId === teamId;
        const lost = match.winnerTeamId !== null && !won;
        return (
          <div
            key={index}
            className={`flex items-baseline justify-between gap-3 text-sm ${
              won ? "text-green font-bold" : lost ? "text-slate" : "text-bone font-medium"
            }`}
          >
            <span className="min-w-0">
              {publicTeamLabel(team, teamId ? teamPoolNumbers[teamId] : null)}
            </span>
            {match.scores.length > 0 ? (
              <span className="font-jetbrains shrink-0 tabular-nums">
                {match.scores
                  .map((score) => (index === 0 ? score.team1Score : score.team2Score))
                  .join(" · ")}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function DayGames({ heading, games }: { heading: string; games: PublicScheduleGame[] }) {
  const left = games.filter(({ match }) => isOpen(match)).length;
  return (
    <div className="mt-6">
      <h3 className="font-jetbrains text-green mb-2 text-[11px] font-bold tracking-[0.18em] uppercase">
        {heading} · {games.length} game{games.length === 1 ? "" : "s"}
        {left > 0 ? ` · ${left} still to play` : " · all played"}
      </h3>
      <ul className="border-line bg-navy-800 flex flex-col rounded-xl border">
        {games.map(({ match, categoryName, teamPoolNumbers }) => {
          const isLive = match.status === "IN_PROGRESS";
          return (
            <li
              key={match.id}
              className="border-line flex flex-col gap-1 border-b px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:gap-4"
            >
              <div className="flex shrink-0 items-baseline gap-2 sm:w-36 sm:flex-col sm:gap-0">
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
                  {isFinished(match)
                    ? match.status === "WALKOVER"
                      ? "Walkover"
                      : "Finished"
                    : (match.court?.name ?? "Court to be set")}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-jetbrains text-slate mb-1 text-[10px] font-bold tracking-[0.14em] uppercase">
                  {[categoryName, publicRoundLabel(match)].filter(Boolean).join(" · ")}
                </p>
                <PublicGameLine match={match} teamPoolNumbers={teamPoolNumbers} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PublicGameSchedule({ games }: { games: PublicScheduleGame[] }) {
  // A bye has nobody across the net; a cancelled game is not played.
  const real = games
    .filter(({ match }) => match.team2 !== null && (isOpen(match) || isFinished(match)))
    // Array.sort is stable: games at the same time keep category order.
    .sort(
      (a, b) =>
        (a.match.scheduledAt?.getTime() ?? Number.POSITIVE_INFINITY) -
        (b.match.scheduledAt?.getTime() ?? Number.POSITIVE_INFINITY),
    );

  const byDay = new Map<string, PublicScheduleGame[]>();
  for (const game of real) {
    const key = game.match.scheduledAt ? dayKeyFormatter.format(game.match.scheduledAt) : NO_TIME;
    byDay.set(key, [...(byDay.get(key) ?? []), game]);
  }
  const keys = [...byDay.keys()];

  // Opens on today; outside the tournament's days, on the first day with
  // a game still to play, else the last day.
  const today = dayKeyFormatter.format(new Date());
  const defaultId =
    (byDay.has(today) ? today : undefined) ??
    keys.find((key) => (byDay.get(key) ?? []).some(({ match }) => isOpen(match))) ??
    keys[keys.length - 1] ??
    "";

  return (
    <section className="border-line border-t px-6 py-[clamp(32px,5vw,56px)]">
      <div className="mx-auto max-w-5xl">
        <h2 className="font-display text-bone text-2xl font-extrabold tracking-[-0.01em] uppercase">
          Game schedule
        </h2>
        <p className="font-jetbrains text-slate mt-1 text-[11px] tracking-[0.14em] uppercase">
          All categories · by time · pick a day
        </p>
        {keys.length === 0 ? (
          <p className="text-slate mt-6 text-sm">No games on the schedule yet.</p>
        ) : (
          <PublicDayPicker
            defaultId={defaultId}
            days={keys.map((key) => {
              const dayGames = byDay.get(key) ?? [];
              const first = dayGames[0]?.match.scheduledAt;
              return {
                id: key,
                label: key === NO_TIME || !first ? "No time yet" : dayButtonFormatter.format(first),
                content: (
                  <DayGames
                    key={key}
                    heading={
                      key === NO_TIME || !first
                        ? "Time to be set"
                        : dayHeadingFormatter.format(first)
                    }
                    games={dayGames}
                  />
                ),
              };
            })}
          />
        )}
      </div>
    </section>
  );
}
