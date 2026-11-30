import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PublicTournamentView } from "@/features/tournaments/components/public-tournament-view";
import { tournamentService } from "@/services/tournaments/tournament.service";

export const dynamic = "force-dynamic";

interface TournamentPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: TournamentPageProps): Promise<Metadata> {
  const { slug } = await params;
  const tournament = await tournamentService.getTournamentBySlugOrId(slug);
  // Bail HERE, not only in the component below. This page is
  // force-dynamic, so once metadata resolves successfully Next has already
  // committed a 200 and started streaming — a later notFound() then renders
  // the not-found page under a 200 (a "soft 404"). Verified against
  // production: /tournaments/<unknown> returned 200 while a genuinely
  // unrouted path returned a real 404. Public tournament URLs get shared
  // and crawled, so an unknown one has to answer 404 properly.
  if (!tournament || tournament.deletedAt || tournament.status === "DRAFT") {
    notFound();
  }
  return { title: `${tournament.name} — The Courtroom` };
}

// Public, no login. The page body lives in PublicTournamentView.
export default async function PublicTournamentPage({ params }: TournamentPageProps) {
  const { slug } = await params;
  // Resolves the readable slug, and still accepts a bare cuid so links
  // shared before migration 74 keep working — see getTournamentBySlugOrId.
  const tournament = await tournamentService.getTournamentBySlugOrId(slug);
  if (!tournament || tournament.deletedAt || tournament.status === "DRAFT") {
    notFound();
  }

  return <PublicTournamentView tournament={tournament} />;
}
