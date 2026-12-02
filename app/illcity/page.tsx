import type { Metadata } from "next";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { PublicTournamentView } from "@/features/tournaments/components/public-tournament-view";
import { tournamentService } from "@/services/tournaments/tournament.service";

export const dynamic = "force-dynamic";

// Owner request (2026-11-30): "i want to create
// thecourtroomkalibo.com/illcity" — a short address for the Ill City
// tournament that fits on a poster, instead of /tournaments/illcity.
//
// It is the SAME page as /tournaments/illcity (PublicTournamentView), for
// whichever tournament has the public URL "illcity" on its dashboard
// page. Nothing is hardcoded about the event itself — name, dates,
// categories, brackets and live scores all come from that tournament.
//
// Until that tournament exists (or while it is still a draft) this shows
// a holding page rather than a 404, because the address goes on posters
// before the brackets are ready.
const SLUG = "illcity";

// The public URL doesn't have to be exactly "illcity": the dashboard
// suggests one from the tournament's name ("illcity-tournament"), and an
// address that silently shows "check back soon" because of that suffix
// is a trap. Exact match first, then the newest tournament whose URL
// starts with "illcity".
async function loadTournament() {
  const slug = (await tournamentService.findSlugStartingWith(SLUG)) ?? SLUG;
  const tournament = await tournamentService.getTournamentBySlugOrId(slug);
  if (!tournament || tournament.deletedAt || tournament.status === "DRAFT") {
    return null;
  }
  return tournament;
}

export async function generateMetadata(): Promise<Metadata> {
  const tournament = await loadTournament();
  return { title: `${tournament?.name ?? "Ill City"} — The Courtroom` };
}

export default async function IllCityPage() {
  const tournament = await loadTournament();
  if (tournament) {
    return <PublicTournamentView tournament={tournament} />;
  }

  return (
    <div className="bg-navy-900 flex min-h-svh flex-1 flex-col">
      <SiteHeader />
      <section className="border-line flex flex-1 items-center border-t px-6 py-[clamp(56px,10vw,120px)]">
        <div className="mx-auto max-w-5xl">
          <span className="font-jetbrains text-green text-[11px] font-bold tracking-[0.22em] uppercase">
            Tournament
          </span>
          <h1 className="font-display text-bone mt-2 text-[clamp(48px,9vw,96px)] leading-[0.95] font-extrabold tracking-[-0.01em] uppercase">
            Ill City
          </h1>
          <p className="text-slate mt-4 max-w-[52ch] text-base">
            Brackets, live scores and results will be on this page once the tournament gets
            underway. Check back soon.
          </p>
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}
