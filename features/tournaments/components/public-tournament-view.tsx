import Link from "next/link";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { PublicBracketView } from "@/features/tournaments/components/public-bracket-view";
import { PublicLatestResults } from "@/features/tournaments/components/public-latest-results";
import {
  PublicGameSchedule,
  publicRoundLabel,
} from "@/features/tournaments/components/public-game-schedule";
import { PublicPlayerSearch } from "@/features/tournaments/components/public-player-search";
import { foldName, type PlayerSearchEntry } from "@/features/tournaments/lib/player-search";
import {
  PublicPodiumFinishers,
  PublicResults,
} from "@/features/tournaments/components/public-results";
import { PublicCategoryTabs } from "@/features/tournaments/components/public-category-tabs";
import { PublicLiveNow } from "@/features/tournaments/components/public-live-now";
import { PublicLiveRefresh } from "@/features/tournaments/components/public-live-refresh";
import { PublicStandingsTable } from "@/features/tournaments/components/public-standings-table";
import { formatTeamPoolNumber } from "@/services/tournaments/bracket-generator";
import { parseMatchSettings } from "@/services/tournaments/match-settings";
import { matchService } from "@/services/tournaments/match.service";
import { categoryRules } from "@/services/tournaments/playoff-picture";
import { categoryPodium, PODIUM_PLACES } from "@/services/tournaments/podium";
import { standingsService } from "@/services/tournaments/standings.service";
import { tournamentService } from "@/services/tournaments/tournament.service";
import {
  calculateWildcardRace,
  eliminationRoundIsFinished,
} from "@/services/tournaments/wildcards";

const FORMAT_LABELS: Record<string, string> = {
  ROUND_ROBIN: "Elimination round, then playoffs",
  SINGLE_ELIMINATION: "Single Elimination",
  DOUBLE_ELIMINATION: "Double Elimination",
  POOL_PLAY: "Pool Play",
};

const dateFormatter = new Intl.DateTimeFormat("en-PH", {
  month: "long",
  day: "numeric",
  year: "numeric",
});

function formatDateRange(startDate: Date, endDate: Date): string {
  const start = dateFormatter.format(startDate);
  const end = dateFormatter.format(endDate);
  return start === end ? start : `${start} – ${end}`;
}

// "Beginner’s Battle — Men’s" → "Men’s": what fits on a button.
function shortCategoryName(name: string): string {
  return name.split(" — ").pop()?.trim() || name;
}

// "Men’s" → "mens": the address fragment of a category (#mens).
function categorySlug(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-s$/, "s");
}

type PublicTournament = NonNullable<
  Awaited<ReturnType<typeof tournamentService.getTournamentBySlugOrId>>
>;

// The public tournament page body — brackets, standings, and (2026-11-30)
// live scores. Lifted out of app/tournaments/[slug]/page.tsx unchanged so
// a tournament can also be served at its own short address
// (thecourtroomkalibo.com/illcity) without a second copy of this markup
// to drift. The caller has already decided the tournament is public.
//
// Bracketing-is-done gate (owner, 2026-08-04): a category with no matches
// yet has nothing to show here — it's simply omitted, not shown as an
// empty bracket. Mirrors listPublicTournamentsWithBrackets' own filter,
// applied per-category here since a single tournament can have a mix (one
// category bracketed, another still in registration).
export async function PublicTournamentView({
  tournament,
  quickLinks,
}: {
  tournament: PublicTournament;
  // Owner request (2026-12-04): "put a button in the website when they
  // click the tournament illcity option for schedule and live scores."
  // Big buttons under the tournament's name. Only the page that has
  // such addresses (/illcity) passes them.
  quickLinks?: { href: string; label: string; hint: string }[];
}) {
  const bracketedCategories = tournament.categories.filter(
    (category) => category._count.matches > 0,
  );

  const categoryData = await Promise.all(
    bracketedCategories.map(async (category) => {
      const [fullCategory, matches, standings] = await Promise.all([
        tournamentService.getCategoryById(category.id),
        matchService.listMatchesByCategory(category.id),
        standingsService.getStandings(category.id),
      ]);
      const teamNames: Record<string, string> = {};
      // The team's own name ("A's Court Boracay"), shown after the
      // players of a podium place (owner request, 2026-12-11).
      const teamClubs: Record<string, string> = {};
      const teamPoolNumbers: Record<string, string | null> = {};
      for (const registration of fullCategory?.registrations ?? []) {
        const player1Name = registration.team.player1.user.name ?? "Unknown player";
        const player2 = registration.team.player2;
        if (registration.team.name?.trim()) {
          teamClubs[registration.teamId] = registration.team.name.trim();
        }
        teamNames[registration.teamId] = player2
          ? `${player1Name} / ${player2.user.name ?? "Unknown player"}`
          : player1Name;
        teamPoolNumbers[registration.teamId] = formatTeamPoolNumber(
          registration.poolLabel,
          registration.poolPosition,
        );
      }
      return { category, matches, standings, teamNames, teamClubs, teamPoolNumbers, fullCategory };
    }),
  );

  // Everything being played right now, across all categories — the first
  // thing a spectator opening the page mid-tournament is looking for.
  const liveMatches = categoryData.flatMap(({ category, matches }) =>
    matches
      .filter((match) => match.status === "IN_PROGRESS" && match.team2 !== null)
      .map((match) => ({ match, categoryName: category.name })),
  );

  // Owner request (2026-12-20): player search — every player of every
  // category, the same person in two categories under one name, with
  // their teams and games.
  const playersByKey = new Map<string, PlayerSearchEntry>();
  for (const { category, matches, teamNames, teamClubs, fullCategory } of categoryData) {
    const playerNamesOf = new Map<string, string[]>();
    for (const registration of fullCategory?.registrations ?? []) {
      const names = [registration.team.player1, registration.team.player2]
        .filter((player) => player !== null)
        .map((player) => player.user.name?.trim())
        .filter((name): name is string => Boolean(name) && name !== "TBA");
      playerNamesOf.set(registration.teamId, names);
      for (const name of names) {
        const key = foldName(name);
        const entry = playersByKey.get(key) ?? { key, name, teams: [], games: [] };
        entry.teams.push({
          categoryName: category.name,
          label: teamNames[registration.teamId] ?? name,
          club: teamClubs[registration.teamId] ?? null,
        });
        playersByKey.set(key, entry);
      }
    }
    for (const match of matches) {
      if (!match.team2Id || match.status === "CANCELLED") {
        continue;
      }
      for (const [mine, theirs, index] of [
        [match.team1Id, match.team2Id, 0],
        [match.team2Id, match.team1Id, 1],
      ] as const) {
        const set = match.scores[0];
        for (const name of playerNamesOf.get(mine) ?? []) {
          playersByKey.get(foldName(name))?.games.push({
            id: `${match.id}-${index}`,
            categoryName: category.name,
            round: publicRoundLabel(match),
            at: match.scheduledAt?.toISOString() ?? null,
            court: match.court?.name ?? null,
            status: match.status as "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "WALKOVER",
            myTeam: teamNames[mine] ?? "",
            opponent: teamNames[theirs] ?? "To be decided",
            myScore: set ? (index === 0 ? set.team1Score : set.team2Score) : null,
            opponentScore: set ? (index === 0 ? set.team2Score : set.team1Score) : null,
            won: match.winnerTeamId ? match.winnerTeamId === mine : null,
          });
        }
      }
    }
  }
  const searchPlayers = [...playersByKey.values()];

  // The category a visitor sees first: the one being played, else the
  // first that still has matches to play, else the last one (everything
  // is over).
  const defaultCategoryId =
    liveMatches[0]?.match.tournamentCategoryId ??
    categoryData.find(({ matches }) => categoryPodium(matches) === null)?.category.id ??
    categoryData[categoryData.length - 1]?.category.id ??
    "";
  const shortNames = categoryData.map(({ category }) => shortCategoryName(category.name));
  const shortNamesAreDistinct = new Set(shortNames).size === shortNames.length;
  // "Novice Knockout — Men’s" → event "Novice Knockout". Events get their
  // own row of buttons when every category names one and there are
  // several; then the short name is enough on the category button.
  const eventOf = (name: string) =>
    name.includes(" — ") ? name.split(" — ").slice(0, -1).join(" — ").trim() : "";
  const events = new Set(categoryData.map(({ category }) => eventOf(category.name)));
  const hasEvents = events.size > 1 && !events.has("");

  return (
    <div className="bg-navy-900 flex min-h-svh flex-1 flex-col">
      <SiteHeader />
      <PublicLiveRefresh
        intervalMs={liveMatches.length > 0 || tournament.status === "IN_PROGRESS" ? 5_000 : 30_000}
      />

      <section className="border-line border-t px-6 py-[clamp(40px,6vw,72px)]">
        <div className="mx-auto max-w-5xl">
          <span className="font-jetbrains text-green text-[11px] font-bold tracking-[0.22em] uppercase">
            {formatDateRange(tournament.startDate, tournament.endDate)}
          </span>
          <h1 className="font-display text-bone mt-2 text-[clamp(36px,6vw,64px)] leading-[0.95] font-extrabold tracking-[-0.01em] uppercase">
            {tournament.name}
          </h1>
          {tournament.venueInfo ? (
            <p className="text-slate mt-2 text-sm">{tournament.venueInfo}</p>
          ) : null}
          {tournament.description ? (
            <p className="text-slate mt-4 max-w-[60ch] text-sm">{tournament.description}</p>
          ) : null}
          {quickLinks && quickLinks.length > 0 ? (
            <div className="mt-6 grid max-w-xl gap-3 sm:grid-cols-2">
              {quickLinks.map((link, index) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`flex min-h-16 flex-col justify-center rounded-xl border px-5 py-3 ${
                    index === 0
                      ? "bg-green text-navy-900 border-green"
                      : "border-line bg-navy-800 text-bone"
                  }`}
                >
                  <span className="font-display text-2xl leading-none font-extrabold uppercase">
                    {link.label} →
                  </span>
                  <span
                    className={`mt-1 text-xs ${index === 0 ? "text-navy-900/80" : "text-slate"}`}
                  >
                    {link.hint}
                  </span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {searchPlayers.length > 0 ? <PublicPlayerSearch players={searchPlayers} /> : null}

      <PublicLiveNow matches={liveMatches} />

      {categoryData.length === 0 ? (
        <section className="px-6 py-16">
          <div className="mx-auto max-w-5xl">
            <p className="text-slate text-sm">
              Brackets haven&apos;t been generated yet — check back once the tournament gets
              underway.
            </p>
          </div>
        </section>
      ) : (
        <PublicCategoryTabs
          defaultId={defaultCategoryId}
          tabs={[
            // Owner request (2026-12-11): "a button for game sched …
            // dedicated to schedule only" — first in the row, every
            // category's games still to play in one list by time.
            {
              id: "game-schedule",
              label: "Game schedule",
              slug: "schedule",
              standalone: true,
              content: (
                <PublicGameSchedule
                  key="game-schedule"
                  games={categoryData.flatMap(({ category, matches, teamPoolNumbers }) =>
                    matches.map((match) => ({
                      match,
                      categoryName: category.name,
                      teamPoolNumbers,
                    })),
                  )}
                />
              ),
            },
            // Owner request (2026-12-13): "1 button for game results …
            // so people can check in 1 page and not click each category."
            {
              id: "results",
              label: "Results",
              slug: "results",
              standalone: true,
              content: (
                <PublicResults
                  key="results"
                  categories={categoryData.map(
                    ({ category, matches, teamNames, teamClubs, teamPoolNumbers }) => ({
                      id: category.id,
                      name: category.name,
                      matches,
                      teamNames,
                      teamClubs,
                      teamPoolNumbers,
                    }),
                  )}
                />
              ),
            },
            // Owner request (2026-12-13): "create a new one for podium
            // finishers together with their team names."
            {
              id: "podium",
              label: "Podium finishers",
              slug: "podium",
              standalone: true,
              content: (
                <PublicPodiumFinishers
                  key="podium"
                  categories={categoryData.map(
                    ({ category, matches, teamNames, teamClubs, teamPoolNumbers }) => ({
                      id: category.id,
                      name: category.name,
                      matches,
                      teamNames,
                      teamClubs,
                      teamPoolNumbers,
                    }),
                  )}
                />
              ),
            },
            ...categoryData.map(
              ({
                category,
                matches,
                standings,
                teamNames,
                teamClubs,
                teamPoolNumbers,
                fullCategory,
              }) => ({
                id: category.id,
                label:
                  shortNamesAreDistinct || hasEvents
                    ? shortCategoryName(category.name)
                    : category.name,
                slug: categorySlug(
                  shortNamesAreDistinct ? shortCategoryName(category.name) : category.name,
                ),
                group: hasEvents ? eventOf(category.name) : undefined,
                content: (
                  <section
                    key={category.id}
                    className="border-line border-t px-6 py-[clamp(32px,5vw,56px)]"
                  >
                    <div className="mx-auto max-w-5xl">
                      <h2 className="font-display text-bone text-2xl font-extrabold tracking-[-0.01em] uppercase">
                        {category.name}
                      </h2>
                      <p className="font-jetbrains text-slate mt-1 text-[11px] tracking-[0.14em] uppercase">
                        {FORMAT_LABELS[category.format] ?? category.format}
                      </p>
                      {(() => {
                        // Owner request (2026-12-05): the winners, once the
                        // medal matches are finished.
                        const medals = categoryPodium(matches);
                        if (!medals) {
                          return null;
                        }
                        return (
                          <div className="border-green bg-navy-800 mt-4 max-w-3xl rounded-xl border-2 px-5 py-4">
                            <h3 className="font-jetbrains text-green text-[11px] font-bold tracking-[0.18em] uppercase">
                              Winners
                            </h3>
                            <dl className="mt-2 flex flex-col gap-2">
                              {PODIUM_PLACES.filter((place) => medals[place.key] !== null).map(
                                (place, placeIndex) => {
                                  const teamId = medals[place.key];
                                  return (
                                    <div
                                      key={place.key}
                                      className="flex flex-col sm:flex-row sm:gap-4"
                                    >
                                      <dt className="font-jetbrains text-slate w-40 shrink-0 text-[11px] font-bold tracking-[0.14em] uppercase sm:pt-1">
                                        {place.label}
                                      </dt>
                                      <dd
                                        className={
                                          teamId
                                            ? placeIndex === 0
                                              ? "text-bone text-xl font-extrabold"
                                              : "text-bone text-base font-semibold"
                                            : "text-slate text-sm"
                                        }
                                      >
                                        {teamId
                                          ? (teamNames[teamId] ?? "Unknown team")
                                          : "To be decided"}
                                        {teamId && teamClubs[teamId] ? (
                                          <span className="text-green block text-sm font-semibold">
                                            {teamClubs[teamId]}
                                          </span>
                                        ) : null}
                                      </dd>
                                    </div>
                                  );
                                },
                              )}
                            </dl>
                          </div>
                        );
                      })()}
                      {standings.format === "ROUND_ROBIN" ? (
                        <details className="border-line bg-navy-800 mt-4 max-w-3xl rounded-xl border px-4 py-3">
                          <summary className="font-jetbrains text-bone cursor-pointer text-[11px] font-bold tracking-[0.18em] uppercase">
                            How it works · rules
                          </summary>
                          <ul className="text-slate mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm">
                            {categoryRules({
                              poolCount: new Set(
                                standings.rows
                                  .map((row) => row.poolLabel)
                                  .filter((label) => label !== null),
                              ).size,
                              formats: parseMatchSettings(tournament.matchSettings).formats,
                            }).map((line) => (
                              <li key={line}>{line}</li>
                            ))}
                          </ul>
                        </details>
                      ) : null}

                      <PublicLatestResults matches={matches} teamPoolNumbers={teamPoolNumbers} />

                      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[1.4fr_1fr]">
                        <div>
                          <h3 className="font-jetbrains text-slate mb-3 text-[11px] font-bold tracking-[0.18em] uppercase">
                            Bracket
                          </h3>
                          <PublicBracketView
                            matches={matches}
                            teamPoolNumbers={teamPoolNumbers}
                            format={category.format}
                            hasThirdPlaceMatch={fullCategory?.hasThirdPlaceMatch ?? false}
                          />
                        </div>
                        <div>
                          <h3 className="font-jetbrains text-slate mb-3 text-[11px] font-bold tracking-[0.18em] uppercase">
                            Standings
                          </h3>
                          <PublicStandingsTable
                            standings={standings}
                            teamNames={teamNames}
                            teamPoolNumbers={teamPoolNumbers}
                          />
                          {/* Owner report (2026-12-05): "the wildcard list doesnt
                        appear." Only once every elimination match is
                        finished, same as the TV and the phone page. */}
                          {(() => {
                            const race =
                              standings.format === "ROUND_ROBIN" &&
                              eliminationRoundIsFinished(standings.rows)
                                ? calculateWildcardRace(standings.rows)
                                : null;
                            if (!race || race.rows.length === 0) return null;
                            return (
                              <div className="mt-6">
                                <h3 className="font-jetbrains text-slate mb-3 text-[11px] font-bold tracking-[0.18em] uppercase">
                                  Wildcards
                                </h3>
                                <ul className="border-line bg-navy-800 flex flex-col rounded-xl border">
                                  {race.rows.map((row) => (
                                    <li
                                      key={row.teamId}
                                      className="border-line flex items-center gap-3 border-b px-4 py-2.5 text-sm last:border-b-0"
                                    >
                                      <span
                                        className={`min-w-0 flex-1 truncate font-medium ${row.qualifies ? "text-bone" : "text-slate"}`}
                                      >
                                        {teamNames[row.teamId] ?? "Unknown team"}
                                      </span>
                                      <span className="text-slate shrink-0 tabular-nums">
                                        {row.poolLabel ? `Bracket ${row.poolLabel} · ` : ""}
                                        {row.wins}–{row.losses} ·{" "}
                                        {row.pointDifferentialPerMatch > 0 ? "+" : ""}
                                        {row.pointDifferentialPerMatch.toFixed(1)}
                                      </span>
                                      <span className="font-jetbrains w-20 shrink-0 text-right text-[10px] font-bold tracking-widest uppercase">
                                        {row.tiedAtCut ? "Tied" : row.qualifies ? "Wildcard" : ""}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  </section>
                ),
              }),
            ),
          ]}
        />
      )}

      <SiteFooter />
    </div>
  );
}
