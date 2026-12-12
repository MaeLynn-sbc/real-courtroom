import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";

import { CategoryForm } from "@/features/tournaments/components/category-form";
import { CategoryList } from "@/features/tournaments/components/category-list";
import { CategoryTvToggle } from "@/features/tournaments/components/category-tv-toggle";
import { TournamentMatchSettingsForm } from "@/features/tournaments/components/tournament-match-settings-form";
import { TournamentOverview } from "@/features/tournaments/components/tournament-overview";
import { TournamentMatchTimes } from "@/features/tournaments/components/tournament-match-times";
import { matchRoundLabel } from "@/features/umpire/lib/match-label";
import { TournamentLogoUpload } from "@/features/tournaments/components/tournament-logo-upload";
import { TournamentPaymentSettingToggle } from "@/features/tournaments/components/tournament-payment-setting-toggle";
import { TournamentSlugForm } from "@/features/tournaments/components/tournament-slug-form";
import { TournamentUmpireCodeForm } from "@/features/tournaments/components/tournament-umpire-code-form";
import { TournamentStatusActions } from "@/features/tournaments/components/tournament-status-actions";
import { TournamentStatusBadge } from "@/features/tournaments/components/tournament-status-badge";
import { courtService } from "@/services/court/court.service";
import { dayBreakOf, parseMatchSettings } from "@/services/tournaments/match-settings";
import { matchTimingService } from "@/services/tournaments/match-timing.service";
import { playoffPicture, playoffTimes } from "@/services/tournaments/playoff-picture";
import { standingsService } from "@/services/tournaments/standings.service";
import { tournamentService } from "@/services/tournaments/tournament.service";

const dateFormatter = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium" });
const playoffClockFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

// A Date as a datetime-local input wants it ("2026-12-12T08:00"), in the
// server's own time — which is venue time (lib/env.ts).
function toDateTimeInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

interface TournamentDetailPageProps {
  params: Promise<{ tournamentId: string }>;
}

export async function generateMetadata({ params }: TournamentDetailPageProps): Promise<Metadata> {
  const { tournamentId } = await params;
  const tournament = await tournamentService.getTournamentById(tournamentId);
  return { title: tournament?.name ?? "Tournament" };
}

export default async function TournamentDetailPage({ params }: TournamentDetailPageProps) {
  const { tournamentId } = await params;
  const tournament = await tournamentService.getTournamentById(tournamentId);

  if (!tournament) {
    notFound();
  }

  const [upcomingMatches, courts] = await Promise.all([
    matchTimingService.listUpcoming(tournamentId),
    courtService.listCourts(),
  ]);
  const matchSettings = parseMatchSettings(tournament.matchSettings);

  // Owner request (2026-12-05): "in the sched can we continue until
  // finals, battle for gold" — the knockout rounds, with estimated
  // times that follow each category's last bracket match. Worked out,
  // not stored: they are not matches yet (nobody knows the teams), and
  // they step aside once real playoff matches are created.
  const playoffRowsByCategory = new Map<string, { time: string; label: string; text: string }[]>();
  await Promise.all(
    tournament.categories
      .filter((category) => category.format === "ROUND_ROBIN" && category._count.matches > 0)
      .map(async (category) => {
        const categoryMatches = upcomingMatches.filter((match) => match.categoryId === category.id);
        if (categoryMatches.length === 0 || categoryMatches.some((match) => match.stage !== null)) {
          return;
        }
        const standings = await standingsService.getStandings(category.id);
        const picture = standings.format === "ROUND_ROBIN" ? playoffPicture(standings.rows) : null;
        if (!picture) {
          return;
        }
        const lastStart = categoryMatches.reduce<Date | null>(
          (latest, match) =>
            match.scheduledAt && (!latest || match.scheduledAt > latest)
              ? match.scheduledAt
              : latest,
          null,
        );
        const times = playoffTimes(
          picture,
          lastStart,
          matchSettings.minutesPerMatch,
          Math.max(1, courts.length),
          dayBreakOf(matchSettings),
        );
        const clock = (time: Date | null) => (time ? playoffClockFormatter.format(time) : "—");
        playoffRowsByCategory.set(category.id, [
          ...picture.pairings.map((pairing, index) => ({
            time: clock(times.pairings[index]),
            label: pairing.label,
            text: pairing.slot,
          })),
          ...picture.later.map((line, index) => {
            const [label, ...rest] = line.split(": ");
            return { time: clock(times.later[index]), label, text: rest.join(": ") };
          }),
        ]);
      }),
  );
  const firstMatchDefault = new Date(tournament.startDate);
  firstMatchDefault.setHours(8, 0, 0, 0);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{tournament.name}</h1>
          <p className="text-muted-foreground text-sm">
            {dateFormatter.format(tournament.startDate)} –{" "}
            {dateFormatter.format(tournament.endDate)}
            {tournament.venueInfo ? ` · ${tournament.venueInfo}` : ""}
          </p>
          {tournament.description ? (
            <p className="text-muted-foreground mt-1 text-sm">{tournament.description}</p>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <TournamentStatusBadge status={tournament.status} />
          <Link
            href={`/dashboard/tournaments/${tournamentId}/edit`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Edit
          </Link>
        </div>
      </div>

      {/* Owner request (2026-12-04): "i want the scoresheet bigger with
          (for court assignments) … so when people aside from me will use
          the system they can see it right away." The first thing on the
          page: one big button per category that has matchups, straight
          to its Scoresheet (where courts are assigned and matches are
          called on the TV). */}
      <section className="border-primary/40 bg-primary/5 flex flex-col gap-3 rounded-xl border-2 p-5">
        <div>
          <h2 className="text-xl font-semibold">Court assignments</h2>
          <p className="text-muted-foreground text-sm">
            Open a category&apos;s scoresheet to put matches on Court 1, 2 or 3, line up who is
            next, and call them on the TV.
          </p>
        </div>
        {tournament.categories.some((category) => category._count.matches > 0) ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tournament.categories
              .filter((category) => category._count.matches > 0)
              .map((category) => (
                <Link
                  key={category.id}
                  href={`/dashboard/tournaments/${tournamentId}/categories/${category.id}/scoresheet`}
                  target="_blank"
                  className={buttonVariants({
                    size: "lg",
                    className:
                      "h-auto min-h-14 justify-between gap-3 px-4 py-3 text-left text-base whitespace-normal",
                  })}
                >
                  <span>{category.name}</span>
                  <span aria-hidden="true">↗</span>
                </Link>
              ))}
          </div>
        ) : (
          <p className="text-sm">
            No matchups yet. Open a category below and create its brackets and matchups first; its
            button will then appear here.
          </p>
        )}
      </section>

      <TournamentOverview
        tournamentId={tournament.id}
        categories={tournament.categories.filter((category) => category._count.matches > 0)}
        playoffRowsByCategory={playoffRowsByCategory}
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Status</h2>
        <TournamentStatusActions tournamentId={tournament.id} currentStatus={tournament.status} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Logo</h2>
        <p className="text-muted-foreground text-sm">
          Shown on /tourtv alongside The Courtroom&apos;s own logo.
        </p>
        <TournamentLogoUpload tournamentId={tournament.id} logoUrl={tournament.logoUrl} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Public page</h2>
        <p className="text-muted-foreground text-sm">
          The address the public bracket and standings live at.
        </p>
        <TournamentSlugForm tournamentId={tournament.id} slug={tournament.slug} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Umpires</h2>
        <p className="text-muted-foreground text-sm">
          Umpires score matches point by point from their own phones at <strong>/umpire</strong> —
          live on the public page. They sign in with their name and this code; no staff account
          needed.
        </p>
        <TournamentUmpireCodeForm tournamentId={tournament.id} umpireCode={tournament.umpireCode} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Match settings</h2>
        <p className="text-muted-foreground text-sm">
          How matches are played in this tournament: the game format for each stage, the time set
          aside per match, and the timeouts.
        </p>
        <TournamentMatchSettingsForm
          key={JSON.stringify(matchSettings)}
          tournamentId={tournament.id}
          settings={matchSettings}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Match times</h2>
        <p className="text-muted-foreground text-sm">
          The estimated start time of each match — shown on the public page, in the umpire app and
          on /tourtv. Each category has its own start time: fill a category in one go, then change
          any single match by hand.
        </p>
        {/* Owner request (2026-12-04): "when setting the time start
            separate the matches per category" — each category plays at
            its own hour (Men 9 AM, Mixed 1 PM, Women the next day), so
            each gets its own start time, button and list. */}
        {upcomingMatches.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No matches to time yet. Create the matchups in each category first, then come back here.
          </p>
        ) : (
          tournament.categories
            .map((category) => ({
              category,
              matches: upcomingMatches.filter((match) => match.categoryId === category.id),
            }))
            .filter(({ matches }) => matches.length > 0)
            .map(({ category, matches }) => {
              // Start from the category's own earliest time when it has
              // one, so pressing the button again doesn't move its day.
              const earliest = matches
                .map((match) => match.scheduledAt)
                .filter((time): time is Date => time !== null)
                .sort((a, b) => a.getTime() - b.getTime())[0];
              return (
                <div key={category.id} className="flex flex-col gap-3 rounded-xl border p-4">
                  {/* Owner request (2026-12-05): the "On TV" switch right
                      here, beside the category's name, where the desk
                      already works during the day. */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-base font-semibold">{category.name}</h3>
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <span>
                        {matchSettings.tvHiddenCategoryIds.includes(category.id)
                          ? "Hidden from TV"
                          : "Showing on TV"}
                      </span>
                      <CategoryTvToggle
                        tournamentId={tournament.id}
                        categoryId={category.id}
                        categoryName={category.name}
                        visible={!matchSettings.tvHiddenCategoryIds.includes(category.id)}
                      />
                    </label>
                  </div>
                  <TournamentMatchTimes
                    tournamentId={tournament.id}
                    categoryId={category.id}
                    categoryName={category.name}
                    defaultStart={toDateTimeInputValue(earliest ?? firstMatchDefault)}
                    key={`${category.id}-${matchSettings.minutesPerMatch}`}
                    defaultMinutes={matchSettings.minutesPerMatch}
                    defaultCourtCount={Math.max(1, courts.length)}
                    items={matches.map((match) => ({
                      id: match.id,
                      label: matchRoundLabel(match),
                      team1: match.team1,
                      team2: match.team2,
                      courtName: match.courtName,
                      isLive: match.status === "IN_PROGRESS",
                      time: match.scheduledAt ? toDateTimeInputValue(match.scheduledAt) : "",
                    }))}
                  />
                  {playoffRowsByCategory.has(category.id) ? (
                    <div className="flex flex-col gap-2">
                      <h4 className="text-sm font-semibold">Then: the knockout rounds</h4>
                      <p className="text-muted-foreground text-xs">
                        Estimated — they follow this category&apos;s last bracket match and move
                        with it. They are not matches yet: when the brackets finish, add them in the
                        category with their stage (Quarterfinal, Semifinal, Bronze, Final).
                      </p>
                      <div className="overflow-x-auto rounded-lg border px-3">
                        <table className="w-full text-sm">
                          <tbody>
                            {(playoffRowsByCategory.get(category.id) ?? []).map((row) => (
                              <tr key={row.label} className="border-b last:border-b-0">
                                <td className="w-40 py-2 pr-3 font-medium whitespace-nowrap tabular-nums">
                                  {row.time}
                                </td>
                                <td className="text-muted-foreground w-56 px-3 py-2 text-xs whitespace-nowrap">
                                  {row.label}
                                </td>
                                <td className="px-3 py-2">{row.text}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Payment</h2>
        <TournamentPaymentSettingToggle
          tournamentId={tournament.id}
          collectsPaymentOnSite={tournament.collectsPaymentOnSite}
        />
      </section>

      <section className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Categories</h2>
          <CategoryList
            tournamentId={tournament.id}
            categories={tournament.categories}
            tvHiddenCategoryIds={matchSettings.tvHiddenCategoryIds}
          />
          <p className="text-muted-foreground text-xs">
            &quot;On TV&quot; decides whose standings, schedule and playoff screens the venue TV
            shows. A match that is on a court always shows in its court box, and the phone page and
            website always show every category.
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Add category</h2>
          <CategoryForm tournamentId={tournament.id} />
        </div>
      </section>
    </div>
  );
}
