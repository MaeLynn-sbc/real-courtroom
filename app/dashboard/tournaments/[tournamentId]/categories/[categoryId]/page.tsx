import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { notFound } from "next/navigation";

import { BracketView } from "@/features/tournaments/components/bracket-view";
import {
  GenerateBracketButton,
  ResetBracketButton,
} from "@/features/tournaments/components/generate-bracket-button";
import { ManualMatchForm } from "@/features/tournaments/components/manual-match-form";
import { MaxTeamsField } from "@/features/tournaments/components/max-teams-field";
import { ThirdPlaceMatchToggle } from "@/features/tournaments/components/third-place-match-toggle";
import { PoolAssignmentForm } from "@/features/tournaments/components/pool-assignment-form";
import { RegistrationForm } from "@/features/tournaments/components/registration-form";
import { RegistrationList } from "@/features/tournaments/components/registration-list";
import { StandingsTable } from "@/features/tournaments/components/standings-table";
import { WildcardRaceTable } from "@/features/tournaments/components/wildcard-race-table";
import { saleService } from "@/services/sales/sale.service";
import { formatTeamPoolNumber } from "@/services/tournaments/bracket-generator";
import { matchService } from "@/services/tournaments/match.service";
import { standingsService } from "@/services/tournaments/standings.service";
import { parseMatchSettings } from "@/services/tournaments/match-settings";
import { categoryRules, playoffPicture } from "@/services/tournaments/playoff-picture";
import {
  calculateWildcardRace,
  eliminationRoundIsFinished,
} from "@/services/tournaments/wildcards";
import { tournamentService } from "@/services/tournaments/tournament.service";

const FORMAT_LABELS: Record<string, string> = {
  ROUND_ROBIN: "Round Robin",
  SINGLE_ELIMINATION: "Single Elimination",
  DOUBLE_ELIMINATION: "Double Elimination",
  POOL_PLAY: "Pool Play",
};

interface CategoryDetailPageProps {
  params: Promise<{ tournamentId: string; categoryId: string }>;
}

export async function generateMetadata({ params }: CategoryDetailPageProps): Promise<Metadata> {
  const { categoryId } = await params;
  const category = await tournamentService.getCategoryById(categoryId);
  return { title: category?.name ?? "Category" };
}

export default async function CategoryDetailPage({ params }: CategoryDetailPageProps) {
  const { tournamentId, categoryId } = await params;

  const category = await tournamentService.getCategoryById(categoryId);
  if (!category) {
    notFound();
  }

  const [matches, standings, paymentMethods] = await Promise.all([
    matchService.listMatchesByCategory(categoryId),
    standingsService.getStandings(categoryId),
    saleService.listPaymentMethods(),
  ]);

  const paymentMethodOptions = paymentMethods.map((method) => ({
    id: method.id,
    label: method.label,
  }));

  const teamNames: Record<string, string> = {};
  for (const registration of category.registrations) {
    const player1Name =
      registration.team.player1.user.name ??
      registration.team.player1.user.email ??
      "Unknown player";
    const player2 = registration.team.player2;
    teamNames[registration.teamId] = player2
      ? `${player1Name} / ${player2.user.name ?? player2.user.email ?? "Unknown player"}`
      : player1Name;
  }

  const confirmedTeams = category.registrations
    .filter((registration) => registration.status === "CONFIRMED")
    .map((registration) => ({ teamId: registration.teamId, name: teamNames[registration.teamId] }));

  // Owner request (2026-08-12): "can the team has numbers. like what
  // number they are in the pool or bracket" — teamId -> "1a"/"2a" style
  // display string (bracket-generator.ts's formatTeamPoolNumber), null
  // for anyone unassigned. Shared by every surface on this page that
  // renders a team.
  const teamPoolNumbers: Record<string, string | null> = {};
  for (const registration of category.registrations) {
    teamPoolNumbers[registration.teamId] = formatTeamPoolNumber(
      registration.poolLabel,
      registration.poolPosition,
    );
  }

  const confirmedTeamsWithPool = category.registrations
    .filter((registration) => registration.status === "CONFIRMED")
    .map((registration) => ({
      teamId: registration.teamId,
      name: teamNames[registration.teamId],
      poolLabel: registration.poolLabel,
      poolPosition: registration.poolPosition,
      number: teamPoolNumbers[registration.teamId],
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const poolsByLabel = new Map<
    string,
    { teamId: string; name: string; poolPosition: number | null }[]
  >();
  for (const registration of category.registrations) {
    if (registration.status !== "CONFIRMED" || !registration.poolLabel) continue;
    const list = poolsByLabel.get(registration.poolLabel) ?? [];
    list.push({
      teamId: registration.teamId,
      name: teamNames[registration.teamId],
      poolPosition: registration.poolPosition,
    });
    poolsByLabel.set(registration.poolLabel, list);
  }
  const pools = Array.from(poolsByLabel.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([poolLabel, teamsInPool]) => ({
      poolLabel,
      teams: teamsInPool
        .sort((a, b) => (a.poolPosition ?? 0) - (b.poolPosition ?? 0))
        .map((team) => ({
          teamId: team.teamId,
          name: team.name,
          number: formatTeamPoolNumber(poolLabel, team.poolPosition),
        })),
    }));

  const bracketGenerated = matches.length > 0;
  const confirmedCount = category.registrations.filter((r) => r.status === "CONFIRMED").length;
  const isRoundRobin = category.format === "ROUND_ROBIN";

  // Owner request (2026-12-04): who currently holds the wildcard places.
  // Null unless the category's bracket count leaves places to fill
  // (3 brackets → 2 wildcards).
  const eliminationsFinished =
    standings.format === "ROUND_ROBIN" && eliminationRoundIsFinished(standings.rows);
  const wildcardRace =
    standings.format === "ROUND_ROBIN" && eliminationsFinished
      ? calculateWildcardRace(standings.rows)
      : null;
  const picture = standings.format === "ROUND_ROBIN" ? playoffPicture(standings.rows) : null;
  const categoryRuleLines =
    standings.format === "ROUND_ROBIN"
      ? categoryRules({
          poolCount: new Set(
            standings.rows.map((row) => row.poolLabel).filter((label) => label !== null),
          ).size,
          formats: parseMatchSettings(category.tournament.matchSettings).formats,
        })
      : [];

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{category.name}</h1>
        <p className="text-muted-foreground text-sm">
          {category.tournament.name} · {FORMAT_LABELS[category.format] ?? category.format}
        </p>
        <div className="mt-3">
          <MaxTeamsField
            tournamentId={tournamentId}
            categoryId={categoryId}
            maxTeams={category.maxTeams}
            confirmedCount={confirmedCount}
          />
        </div>
        {/* Knockout only — a round robin has no semifinals to lose. */}
        {isRoundRobin ? null : (
          <div className="mt-3">
            <ThirdPlaceMatchToggle
              tournamentId={tournamentId}
              categoryId={categoryId}
              hasThirdPlaceMatch={category.hasThirdPlaceMatch}
            />
          </div>
        )}
      </div>

      <section className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Registrations</h2>
          <RegistrationList
            tournamentId={tournamentId}
            categoryId={categoryId}
            registrations={category.registrations}
            bracketGenerated={bracketGenerated}
          />
        </div>
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Register a team</h2>
          <RegistrationForm
            tournamentId={tournamentId}
            categoryId={categoryId}
            paymentMethods={paymentMethodOptions}
            collectsPaymentOnSite={category.tournament.collectsPaymentOnSite}
          />
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-medium">{isRoundRobin ? "Matches" : "Bracket"}</h2>
          <div className="flex items-center gap-4">
            <Link
              href={`/dashboard/tournaments/${tournamentId}/categories/${categoryId}/scoresheet`}
              target="_blank"
              // A real button, named for what it is for (owner request,
              // 2026-12-04) — the small "Scoresheet" text link was easy
              // to miss for anyone who didn't already know it was there.
              className={buttonVariants({ size: "lg" })}
            >
              Court assignments (Scoresheet) ↗
            </Link>
            {!bracketGenerated ? (
              <GenerateBracketButton
                tournamentId={tournamentId}
                categoryId={categoryId}
                isRoundRobin={isRoundRobin}
              />
            ) : (
              <ResetBracketButton
                tournamentId={tournamentId}
                categoryId={categoryId}
                isRoundRobin={isRoundRobin}
              />
            )}
          </div>
        </div>
        {!bracketGenerated ? (
          <p className="text-muted-foreground text-sm">
            {confirmedCount} confirmed team{confirmedCount === 1 ? "" : "s"} — at least 2 are
            required to {isRoundRobin ? "create the matchups" : "generate the bracket"}.
            {isRoundRobin
              ? " Score entry for each match appears here once matchups are created."
              : ""}
          </p>
        ) : null}
        {isRoundRobin ? (
          <PoolAssignmentForm
            tournamentId={tournamentId}
            categoryId={categoryId}
            confirmedCount={confirmedCount}
            plannedPoolCount={category.plannedPoolCount}
            bracketGenerated={bracketGenerated}
            pools={pools}
            teams={confirmedTeamsWithPool}
          />
        ) : null}
        <BracketView
          tournamentId={tournamentId}
          categoryId={categoryId}
          matches={matches}
          teamPoolNumbers={teamPoolNumbers}
        />
        <ManualMatchForm
          tournamentId={tournamentId}
          categoryId={categoryId}
          teams={confirmedTeams}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Standings</h2>
        <StandingsTable
          standings={standings}
          teamNames={teamNames}
          teamPoolNumbers={teamPoolNumbers}
        />
      </section>

      {categoryRuleLines.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">How this category works</h2>
          <p className="text-muted-foreground text-sm">
            The short rules, for when players ask. Players see the same list on the phone page.
          </p>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
            {categoryRuleLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {picture ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">
            {picture.firstRound}: who plays whom
            {picture.complete
              ? ""
              : " (teams are filled in when the elimination round is finished)"}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {picture.pairings.map((pairing) => (
              <div key={pairing.label} className="rounded-lg border p-3 text-sm">
                <p className="text-muted-foreground mb-1 text-xs font-semibold uppercase">
                  {pairing.label}
                </p>
                <p className="text-muted-foreground mb-1 text-xs">{pairing.slot}</p>
                {/* Names only once the elimination round is finished. */}
                {eliminationsFinished
                  ? [pairing.team1, pairing.team2].map((seed) => (
                      <p key={seed.teamId} className="py-0.5">
                        <span className="font-medium">
                          {teamPoolNumbers[seed.teamId] ? `${teamPoolNumbers[seed.teamId]}. ` : ""}
                          {teamNames[seed.teamId] ?? "Unknown team"}
                        </span>
                        <span className="text-muted-foreground"> — {seed.via}</span>
                      </p>
                    ))
                  : null}
              </div>
            ))}
          </div>
          <ul className="text-muted-foreground flex flex-col gap-1 text-sm">
            {picture.later.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="text-muted-foreground text-sm">
            The system works this out but does not create the playoff matches. Add them under
            Matches with the stage set to Quarterfinal or Semifinal.
          </p>
        </section>
      ) : null}

      {wildcardRace ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Wildcard race</h2>
          <WildcardRaceTable
            race={wildcardRace}
            teamNames={teamNames}
            teamPoolNumbers={teamPoolNumbers}
          />
        </section>
      ) : null}
    </div>
  );
}
