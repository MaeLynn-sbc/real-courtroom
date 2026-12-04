import type { Metadata } from "next";

import { TournamentTvDisplayClient } from "@/features/display/components/tournament-tv-display-client";
import { tournamentDisplayService } from "@/services/display/tournament-display.service";
import { settingsService } from "@/services/settings/settings.service";

// Owner request (2026-12-04): "can u make the scroll url shorter" — the
// self-scrolling tournament TV, same screen as /tourtv?view=scroll, at an
// address short enough to type on a TV remote.
export const metadata: Metadata = {
  title: "Tournament — Now Playing",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function ScrollTvPage() {
  const [initialData, announcementRepeatCount, announcementVoice, refreshIntervalSeconds] =
    await Promise.all([
      tournamentDisplayService.getDisplayData(),
      settingsService.getAnnouncementRepeatCount(),
      settingsService.getAnnouncementVoice(),
      settingsService.getDisplayRefreshIntervalSeconds(),
    ]);

  return (
    <TournamentTvDisplayClient
      initialData={initialData}
      announcementRepeatCount={announcementRepeatCount}
      announcementVoice={announcementVoice}
      refreshIntervalSeconds={refreshIntervalSeconds}
      layout="scroll"
    />
  );
}
