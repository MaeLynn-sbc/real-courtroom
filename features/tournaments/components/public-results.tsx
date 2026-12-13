import type { MatchWithTeams } from "@/features/tournaments/components/match-card";
import {
  PublicGameLine,
  publicRoundLabel,
} from "@/features/tournaments/components/public-game-schedule";
import { STAGE_ORDER } from "@/lib/match-stage";
import { categoryPodium, PODIUM_PLACES, type Podium } from "@/services/tournaments/podium";

// Owner request (2026-12-13): "can we have a 1 button for game results
// in /illcity then just indicate the podium winners for a certain
// category. so people can check in 1 page and not click each category
// button." Every category on one page: its winners once it is finished,
// then its finished games — the knockout rounds first (final at the
// top), then the bracket games, latest first.

export interface PublicResultsCategory {
  id: string;
  name: string;
  matches: MatchWithTeams[];
  teamNames: Record<string, string>;
  teamClubs: Record<string, string>;
  teamPoolNumbers: Record<string, string | null>;
}

/** Champion, 1st and 2nd runner-up of one category, team name under the players. */
export function PublicWinnersBox({
  medals,
  teamNames,
  teamClubs,
}: {
  medals: Podium;
  teamNames: Record<string, string>;
  teamClubs: Record<string, string>;
}) {
  return (
    <div className="border-green bg-navy-800 mt-3 rounded-xl border-2 px-5 py-4">
      <h4 className="font-jetbrains text-green text-[11px] font-bold tracking-[0.18em] uppercase">
        Winners
      </h4>
      <dl className="mt-2 flex flex-col gap-3">
        {PODIUM_PLACES.filter((place) => medals[place.key] !== null).map((place, placeIndex) => {
          const teamId = medals[place.key];
          return (
            <div key={place.key} className="flex flex-col sm:flex-row sm:gap-4">
              <dt className="font-jetbrains text-slate w-40 shrink-0 text-[11px] font-bold tracking-[0.14em] uppercase sm:pt-1">
                {place.label}
              </dt>
              <dd
                className={
                  placeIndex === 0
                    ? "text-bone text-xl font-extrabold"
                    : "text-bone text-base font-semibold"
                }
              >
                {teamId ? (teamNames[teamId] ?? "Unknown team") : "—"}
                {teamId && teamClubs[teamId] ? (
                  <span className="text-green block text-sm font-semibold">
                    {teamClubs[teamId]}
                  </span>
                ) : null}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

// Owner request (2026-12-13): "create a new one for podium finishers
// together with their team names" — a page of the winners alone: every
// category's champion and runners-up, no game lists.
export function PublicPodiumFinishers({ categories }: { categories: PublicResultsCategory[] }) {
  return (
    <section className="border-line border-t px-6 py-[clamp(32px,5vw,56px)]">
      <div className="mx-auto max-w-5xl">
        <h2 className="font-display text-bone text-2xl font-extrabold tracking-[-0.01em] uppercase">
          Podium finishers
        </h2>
        <p className="font-jetbrains text-slate mt-1 text-[11px] tracking-[0.14em] uppercase">
          All categories · champion and runners-up
        </p>
        <div className="mt-2 grid gap-x-6 lg:grid-cols-2">
          {categories.map((category) => {
            const medals = categoryPodium(category.matches);
            return (
              <div key={category.id} className="mt-6">
                <h3 className="font-display text-bone text-xl font-extrabold uppercase">
                  {category.name}
                </h3>
                {medals ? (
                  <PublicWinnersBox
                    medals={medals}
                    teamNames={category.teamNames}
                    teamClubs={category.teamClubs}
                  />
                ) : (
                  <p className="border-line text-slate mt-3 rounded-xl border px-5 py-4 text-sm">
                    Still being played — the winners appear here once the final is finished.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function finishedGames(matches: MatchWithTeams[]): MatchWithTeams[] {
  const stageRank = (match: MatchWithTeams) =>
    match.stage ? STAGE_ORDER.length - STAGE_ORDER.indexOf(match.stage) : STAGE_ORDER.length + 1;
  return matches
    .filter(
      (match) =>
        (match.status === "COMPLETED" || match.status === "WALKOVER") && match.team2 !== null,
    )
    .sort(
      (a, b) =>
        stageRank(a) - stageRank(b) ||
        (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0),
    );
}

export function PublicResults({ categories }: { categories: PublicResultsCategory[] }) {
  return (
    <section className="border-line border-t px-6 py-[clamp(32px,5vw,56px)]">
      <div className="mx-auto max-w-5xl">
        <h2 className="font-display text-bone text-2xl font-extrabold tracking-[-0.01em] uppercase">
          Results
        </h2>
        <p className="font-jetbrains text-slate mt-1 text-[11px] tracking-[0.14em] uppercase">
          All categories · winners and finished games
        </p>
        {categories.map((category) => {
          const medals = categoryPodium(category.matches);
          const games = finishedGames(category.matches);
          const total = category.matches.filter((match) => match.team2 !== null).length;
          return (
            <div key={category.id} className="mt-8">
              <h3 className="font-display text-bone text-xl font-extrabold uppercase">
                {category.name}
              </h3>
              <p className="font-jetbrains text-slate mt-1 text-[11px] tracking-[0.14em] uppercase">
                {games.length} of {total} games played
              </p>
              {medals ? (
                <PublicWinnersBox
                  medals={medals}
                  teamNames={category.teamNames}
                  teamClubs={category.teamClubs}
                />
              ) : null}
              {games.length === 0 ? (
                <p className="text-slate mt-3 text-sm">No finished games yet.</p>
              ) : (
                <ul className="border-line bg-navy-800 mt-3 flex flex-col rounded-xl border">
                  {games.map((match) => (
                    <li
                      key={match.id}
                      className="border-line flex flex-col gap-1 border-b px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:gap-4"
                    >
                      <span className="font-jetbrains text-slate shrink-0 text-[10px] font-bold tracking-[0.14em] uppercase sm:w-36">
                        {publicRoundLabel(match) ?? "Elimination round"}
                        {match.status === "WALKOVER" ? " · walkover" : ""}
                      </span>
                      <div className="min-w-0 flex-1">
                        <PublicGameLine match={match} teamPoolNumbers={category.teamPoolNumbers} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
