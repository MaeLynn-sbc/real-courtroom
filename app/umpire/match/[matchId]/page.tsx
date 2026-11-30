import { notFound, redirect } from "next/navigation";

import { UmpireScorer } from "@/features/umpire/components/umpire-scorer";
import { getUmpireSession } from "@/lib/umpire-session";
import { umpireService } from "@/services/tournaments/umpire.service";

export const dynamic = "force-dynamic";

interface UmpireMatchPageProps {
  params: Promise<{ matchId: string }>;
}

export default async function UmpireMatchPage({ params }: UmpireMatchPageProps) {
  const session = await getUmpireSession();
  if (!session) {
    redirect("/umpire");
  }
  const { matchId } = await params;
  // Scoped to the umpire's own tournament — a match from any other
  // tournament is simply not found.
  const view = await umpireService.getMatch(session, matchId);
  if (!view) {
    notFound();
  }
  return (
    <main>
      <UmpireScorer initialView={view} />
    </main>
  );
}
