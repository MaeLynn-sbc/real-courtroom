import type { Metadata } from "next";

import { TournamentTvDisplayClient } from "@/features/display/components/tournament-tv-display-client";
import { tournamentDisplayService } from "@/services/display/tournament-display.service";
import { settingsService } from "@/services/settings/settings.service";

// Owner request (2026-12-04): "live scores would be illcity/live the one
// with /scroll." The self-scrolling tournament screen at a public
// address. Same screen as /scroll, in its `audience` form: it never
// speaks (a spectator's phone must not start calling matches aloud) and
// starts by itself. /scroll stays as the venue TV's own address.
export const metadata: Metadata = {
  title: "Live scores — The Courtroom",
  description: "Live scores, courts, results and standings.",
};

export const dynamic = "force-dynamic";

export default async function IllCityLivePage() {
  const [initialData, announcementVoice, refreshIntervalSeconds] = await Promise.all([
    tournamentDisplayService.getDisplayData(),
    settingsService.getAnnouncementVoice(),
    settingsService.getDisplayRefreshIntervalSeconds(),
  ]);

  return (
    <TournamentTvDisplayClient
      initialData={initialData}
      announcementRepeatCount={0}
      announcementVoice={announcementVoice}
      refreshIntervalSeconds={refreshIntervalSeconds}
      layout="scroll"
      audience
    />
  );
}
