import { ManualResultForm } from "@/features/tournaments/components/manual-result-form";
import { WildcardRaceTable } from "@/features/tournaments/components/wildcard-race-table";
import { PublicCategoryTabs } from "@/features/tournaments/components/public-category-tabs";
import { STAGE_LABELS } from "@/lib/match-stage";
import { formatTeamPoolNumber } from "@/services/tournaments/bracket-generator";
import { matchService } from "@/services/tournaments/match.service";
import type { RoundRobinStandingRow } from "@/services/tournaments/standings-calculator";
import { categoryPodium, PODIUM_PLACES } from "@/services/tournaments/podium";
import { standingsService } from "@/services/tournaments/standings.service";
import { tournamentService } from "@/services/tournaments/tournament.service";
import {
  calculateWildcardRace,
  eliminationRoundIsFinished,
} from "@/services/tournaments/wildcards";

const LATEST_SHOWN = 8;

const clock = new Intl.DateTimeFormat("en-PH", {
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

type Matches = Awaited<ReturnType<typeof matchService.listMatchesByCategory>>;

const roundOf = (match: Matches[number]) =>
  match.stage
    ? (STAGE_LABELS[match.stage] ?? match.stage)
    : match.poolLabel
      ? `Bracket ${match.poolLabel}`
      : "Elimination";

// The score already saved for a game (an umpire started it), to start
// the manual entry from.
const firstSetOf = (match: Matches[number]) => {
  const set = match.scores.find((score) => score.setNumber === 1);
  return set ? { team1: set.team1Score, team2: set.team2Score } : null;
};

const finished = (match: Matches[number]) =>
  match.status === "COMPLETED" || match.status === "WALKOVER";

// Owner request (2026-12-11): "in this page can we have like standings.
// so i dont have to open the website to check the scores and everything.
// like per tab then schedule and standings and latest games" — and the
// podium winners. Read-only: scoring and court assignment stay in each
// category's scoresheet.
export async function TournamentOverview({
  tournamentId,
  categories,
  playoffRowsByCategory,
}: {
  tournamentId: string;
  categories: { id: string; name: string }[];
  /** The estimated knockout rounds of a category that has not reached them yet. */
  playoffRowsByCategory: Map<string, { time: string; label: string; text: string }[]>;
}) {
  const data = await Promise.all(
    categories.map(async (category) => {
      const [fullCategory, matches, standings] = await Promise.all([
        tournamentService.getCategoryById(category.id),
        matchService.listMatchesByCategory(category.id),
        standingsService.getStandings(category.id),
      ]);
      const names = new Map<string, string>();
      const clubs = new Map<string, string>();
      for (const registration of fullCategory?.registrations ?? []) {
        if (registration.team.name?.trim()) {
          clubs.set(registration.teamId, registration.team.name.trim());
        }
        const number = formatTeamPoolNumber(registration.poolLabel, registration.poolPosition);
        const players = [registration.team.player1, registration.team.player2]
          .filter((player) => player !== null)
          .map((player) => player.user.name ?? "Unknown player")
          .join(" / ");
        names.set(registration.teamId, number ? `${number}. ${players}` : players);
      }
      return { category, matches, standings, names, clubs };
    }),
  );
  if (data.length === 0) {
    return null;
  }

  const eventOf = (name: string) =>
    name.includes(" — ") ? name.split(" — ").slice(0, -1).join(" — ").trim() : "";
  const shortOf = (name: string) => name.split(" — ").pop()?.trim() || name;
  const events = new Set(data.map(({ category }) => eventOf(category.name)));
  const hasEvents = events.size > 1 && !events.has("");
  const live = data.find(({ matches }) => matches.some((match) => match.status === "IN_PROGRESS"));
  const unfinished = data.find(({ matches }) => categoryPodium(matches) === null);
  const defaultId = (live ?? unfinished ?? data[data.length - 1]).category.id;

  return (
    <section className="flex flex-col gap-4 rounded-xl border p-5">
      <div>
        <h2 className="text-xl font-semibold">Standings, schedule and results</h2>
        <p className="text-muted-foreground text-sm">
          Pick an event and a category. Scores are entered in the category&apos;s scoresheet.
        </p>
      </div>
      <PublicCategoryTabs
        tone="dashboard"
        syncAddress={false}
        defaultId={defaultId}
        tabs={[
          // Owner request (2026-12-11): "in the page for admin. can we add
          // there the whole sched as well" — every category's games still
          // to play in one list by time, same as the website's button.
          {
            id: "game-schedule",
            label: "Game schedule",
            slug: "game-schedule",
            group: hasEvents ? "Game schedule" : undefined,
            content: <WholeSchedule key="game-schedule" tournamentId={tournamentId} data={data} />,
          },
          ...data.map(({ category, matches, standings, names, clubs }) => {
            const nameOf = (teamId: string | null) =>
              (teamId && names.get(teamId)) || "To be decided";
            const medals = categoryPodium(matches);
            const playable = matches.filter((match) => match.team2Id !== null);
            const upcoming = playable
              .filter((match) => match.status === "SCHEDULED" || match.status === "IN_PROGRESS")
              .sort(
                (a, b) =>
                  Number(b.status === "IN_PROGRESS") - Number(a.status === "IN_PROGRESS") ||
                  (a.scheduledAt?.getTime() ?? Infinity) - (b.scheduledAt?.getTime() ?? Infinity),
              );
            const latest = playable
              .filter(finished)
              .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0))
              .slice(0, LATEST_SHOWN);
            const playoffRows = playoffRowsByCategory.get(category.id) ?? [];
            const pools = new Map<string, RoundRobinStandingRow[]>();
            if (standings.format === "ROUND_ROBIN") {
              for (const row of standings.rows) {
                const key = row.poolLabel ?? "";
                pools.set(key, [...(pools.get(key) ?? []), row]);
              }
            }
            // Owner request (2026-12-11): "in the standings, after all games
            // if theres only 3 brackets, can the wildcards also appear
            // there" — same rule as the website, the TV and the phone page.
            const race =
              standings.format === "ROUND_ROBIN" && eliminationRoundIsFinished(standings.rows)
                ? calculateWildcardRace(standings.rows)
                : null;
            return {
              id: category.id,
              label: hasEvents ? shortOf(category.name) : category.name,
              slug: category.id,
              group: hasEvents ? eventOf(category.name) : undefined,
              content: (
                <div className="flex flex-col gap-6">
                  <h3 className="text-lg font-semibold">
                    {category.name}{" "}
                    <span className="text-muted-foreground text-sm font-normal">
                      · {playable.filter(finished).length} of {playable.length} games played
                    </span>
                  </h3>

                  {medals ? (
                    <div className="border-primary/40 bg-primary/5 rounded-lg border-2 px-4 py-3">
                      <h4 className="text-sm font-semibold">Winners</h4>
                      <dl className="mt-2 flex flex-col gap-1 text-sm">
                        {PODIUM_PLACES.filter((place) => medals[place.key] !== null).map(
                          (place) => (
                            <div key={place.key} className="flex flex-col sm:flex-row sm:gap-4">
                              <dt className="text-muted-foreground w-44 shrink-0">{place.label}</dt>
                              <dd className="font-semibold">
                                {nameOf(medals[place.key])}
                                {clubs.get(medals[place.key] ?? "") ? (
                                  <span className="text-muted-foreground font-normal">
                                    {" "}
                                    · {clubs.get(medals[place.key] ?? "")}
                                  </span>
                                ) : null}
                              </dd>
                            </div>
                          ),
                        )}
                      </dl>
                    </div>
                  ) : null}

                  <div className="grid gap-6 xl:grid-cols-2">
                    <div className="flex flex-col gap-4">
                      <h4 className="text-sm font-semibold">Standings</h4>
                      {standings.format === "ROUND_ROBIN" ? (
                        Array.from(pools.entries())
                          .sort(([a], [b]) => a.localeCompare(b))
                          .map(([label, rows]) => (
                            <div key={label} className="overflow-x-auto">
                              <table className="w-full text-sm">
                                <thead>
                                  <tr className="text-muted-foreground border-b text-left text-xs uppercase">
                                    <th className="py-1.5 pr-3 font-medium">
                                      {label ? `Bracket ${label}` : "Team"}
                                    </th>
                                    <th className="px-2 py-1.5 font-medium">P</th>
                                    <th className="px-2 py-1.5 font-medium">W</th>
                                    <th className="px-2 py-1.5 font-medium">L</th>
                                    <th className="px-2 py-1.5 font-medium">Diff</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {rows.map((row, index) => (
                                    <tr key={row.teamId} className="border-b last:border-b-0">
                                      <td className="py-1.5 pr-3">
                                        <span className="text-muted-foreground mr-2 tabular-nums">
                                          {index + 1}
                                        </span>
                                        {nameOf(row.teamId)}
                                      </td>
                                      <td className="px-2 py-1.5 tabular-nums">{row.played}</td>
                                      <td className="px-2 py-1.5 tabular-nums">{row.wins}</td>
                                      <td className="px-2 py-1.5 tabular-nums">{row.losses}</td>
                                      <td className="px-2 py-1.5 tabular-nums">
                                        {row.pointDifferential > 0
                                          ? `+${row.pointDifferential}`
                                          : row.pointDifferential}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ))
                      ) : (
                        <p className="text-muted-foreground text-sm">
                          Knockout category: see its scoresheet for the bracket.
                        </p>
                      )}
                      {race && race.rows.length > 0 ? (
                        <div className="flex flex-col gap-2">
                          <h4 className="text-sm font-semibold">Wildcards</h4>
                          <div className="overflow-x-auto">
                            <WildcardRaceTable
                              race={race}
                              teamNames={Object.fromEntries(names)}
                              teamPoolNumbers={{}}
                            />
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-6">
                      <div className="flex flex-col gap-2">
                        <h4 className="text-sm font-semibold">Latest games</h4>
                        {latest.length === 0 ? (
                          <p className="text-muted-foreground text-sm">No finished games yet.</p>
                        ) : (
                          <ul className="flex flex-col text-sm">
                            {latest.map((match) => {
                              const score = (side: 1 | 2) =>
                                match.scores
                                  .map((entry) =>
                                    side === 1 ? entry.team1Score : entry.team2Score,
                                  )
                                  .join(" ");
                              const won = (teamId: string | null) => match.winnerTeamId === teamId;
                              return (
                                <li key={match.id} className="border-b py-2 last:border-b-0">
                                  <div className="text-muted-foreground text-xs">
                                    {roundOf(match)}
                                    {match.status === "WALKOVER" ? " · Forfeit" : ""}
                                  </div>
                                  {[
                                    { id: match.team1Id, side: 1 as const },
                                    { id: match.team2Id, side: 2 as const },
                                  ].map((team) => (
                                    <div
                                      key={team.side}
                                      className={`flex justify-between gap-3 ${won(team.id) ? "font-semibold" : "text-muted-foreground"}`}
                                    >
                                      <span>{nameOf(team.id)}</span>
                                      <span className="tabular-nums">{score(team.side)}</span>
                                    </div>
                                  ))}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>

                      <div className="flex flex-col gap-2">
                        <h4 className="text-sm font-semibold">Schedule</h4>
                        {upcoming.length === 0 && playoffRows.length === 0 ? (
                          <p className="text-muted-foreground text-sm">Nothing left to play.</p>
                        ) : (
                          <ul className="flex max-h-[28rem] flex-col overflow-y-auto text-sm">
                            {upcoming.map((match) => (
                              <li
                                key={match.id}
                                className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b py-1.5 last:border-b-0"
                              >
                                <span className="w-28 shrink-0 tabular-nums">
                                  {match.status === "IN_PROGRESS" ? (
                                    <span className="text-primary font-semibold">
                                      Playing{match.court ? ` · ${match.court.name}` : ""}
                                    </span>
                                  ) : match.scheduledAt ? (
                                    clock.format(match.scheduledAt)
                                  ) : (
                                    "—"
                                  )}
                                </span>
                                <span className="text-muted-foreground w-24 shrink-0">
                                  {roundOf(match)}
                                </span>
                                <span className="min-w-0">
                                  {nameOf(match.team1Id)}{" "}
                                  <span className="text-muted-foreground">v</span>{" "}
                                  {nameOf(match.team2Id)}
                                </span>
                                {match.team2Id ? (
                                  <ManualResultForm
                                    tournamentId={tournamentId}
                                    categoryId={category.id}
                                    matchId={match.id}
                                    team1={{ id: match.team1Id, name: nameOf(match.team1Id) }}
                                    team2={{ id: match.team2Id, name: nameOf(match.team2Id) }}
                                    initialScore={firstSetOf(match)}
                                  />
                                ) : null}
                              </li>
                            ))}
                            {playoffRows.map((row) => (
                              <li
                                key={row.label}
                                className="text-muted-foreground flex gap-3 border-b py-1.5 last:border-b-0"
                              >
                                <span className="w-28 shrink-0 tabular-nums">{row.time}</span>
                                <span className="w-24 shrink-0">{row.label}</span>
                                <span className="min-w-0">{row.text}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ),
            };
          }),
        ]}
      />
    </section>
  );
}

const day = new Intl.DateTimeFormat("en-PH", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: "Asia/Manila",
});
const hour = new Intl.DateTimeFormat("en-PH", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

function WholeSchedule({
  tournamentId,
  data,
}: {
  tournamentId: string;
  data: { category: { id: string; name: string }; matches: Matches; names: Map<string, string> }[];
}) {
  const games = data
    .flatMap(({ category, matches, names }) =>
      matches
        .filter(
          (match) =>
            match.team2Id !== null &&
            (match.status === "SCHEDULED" || match.status === "IN_PROGRESS"),
        )
        .map((match) => ({ match, category, names })),
    )
    // Array.sort is stable: games at the same time keep category order.
    .sort(
      (a, b) =>
        (a.match.scheduledAt?.getTime() ?? Infinity) - (b.match.scheduledAt?.getTime() ?? Infinity),
    );
  const days: { label: string; games: typeof games }[] = [];
  for (const game of games) {
    const label = game.match.scheduledAt ? day.format(game.match.scheduledAt) : "Time to be set";
    const last = days[days.length - 1];
    if (last?.label === label) {
      last.games.push(game);
    } else {
      days.push({ label, games: [game] });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h3 className="text-lg font-semibold">
        Game schedule{" "}
        <span className="text-muted-foreground text-sm font-normal">
          · {games.length} games still to play, all categories, by time
        </span>
      </h3>
      {days.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing left to play.</p>
      ) : (
        days.map((group) => (
          <div key={group.label} className="rounded-lg border p-4">
            <h4 className="mb-2 font-semibold">{group.label}</h4>
            <ul className="flex flex-col text-sm">
              {group.games.map(({ match, category, names }) => (
                <li
                  key={match.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b py-1.5 last:border-b-0"
                >
                  <span className="w-20 shrink-0 tabular-nums">
                    {match.status === "IN_PROGRESS" ? (
                      <span className="text-primary font-semibold">Playing</span>
                    ) : match.scheduledAt ? (
                      hour.format(match.scheduledAt)
                    ) : (
                      "—"
                    )}
                  </span>
                  <span className="w-20 shrink-0">{match.court?.name ?? "—"}</span>
                  <span className="text-muted-foreground w-64 shrink-0">
                    {category.name} · {roundOf(match)}
                  </span>
                  <span className="min-w-0">
                    {names.get(match.team1Id) ?? "To be decided"}{" "}
                    <span className="text-muted-foreground">v</span>{" "}
                    {(match.team2Id && names.get(match.team2Id)) || "To be decided"}
                  </span>
                  {match.team2Id ? (
                    <ManualResultForm
                      tournamentId={tournamentId}
                      categoryId={category.id}
                      matchId={match.id}
                      team1={{ id: match.team1Id, name: names.get(match.team1Id) ?? "Team 1" }}
                      team2={{ id: match.team2Id, name: names.get(match.team2Id) ?? "Team 2" }}
                      initialScore={firstSetOf(match)}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}
