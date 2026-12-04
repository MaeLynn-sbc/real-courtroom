import type { Metadata, Viewport } from "next";

import { TournamentLiveClient } from "@/features/display/components/tournament-live-client";
import { tournamentDisplayService } from "@/services/display/tournament-display.service";
import { settingsService } from "@/services/settings/settings.service";

// Owner request (2026-12-04): "i want to have a qr code where people can
// view the live scores, the next up bracketing and sched. same that are
// shown in tour tv but maybe just scroll down … make sure it's for
// phone's view." The same feed as /tourtv (who is on court, what's next,
// latest results, standings, schedule), laid out as one scrolling page
// for a phone. Short address for the QR code: /live.
export const metadata: Metadata = {
  title: "Live scores — The Courtroom",
  description: "Live scores, what's next, brackets and schedule.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export const dynamic = "force-dynamic";

export default async function LivePage() {
  const [initialData, refreshIntervalSeconds] = await Promise.all([
    tournamentDisplayService.getDisplayData(),
    settingsService.getDisplayRefreshIntervalSeconds(),
  ]);
  return (
    <TournamentLiveClient
      initialData={initialData}
      refreshIntervalSeconds={refreshIntervalSeconds}
    />
  );
}
