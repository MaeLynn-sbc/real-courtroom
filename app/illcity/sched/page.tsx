import type { Metadata, Viewport } from "next";

import { TournamentLiveClient } from "@/features/display/components/tournament-live-client";
import { tournamentDisplayService } from "@/services/display/tournament-display.service";
import { settingsService } from "@/services/settings/settings.service";

// Owner request (2026-12-04): "the live url can it be
// thecourtroomkalibo.com/illcity/sched for the schedule." The same phone
// page as /live (which stays, because the printed QR code points to it).
export const metadata: Metadata = {
  title: "Schedule — The Courtroom",
  description: "Who is on court, what's next, results, brackets and schedule.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export const dynamic = "force-dynamic";

export default async function IllCitySchedulePage() {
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
