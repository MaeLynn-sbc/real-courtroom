import type { Metadata } from "next";

import { OpenPlayPromoForm } from "@/features/open-play-capacity/components/open-play-promo-form";
import { settingsService } from "@/services/settings/settings.service";

export const metadata: Metadata = {
  title: "Open Play Promo",
};

export const dynamic = "force-dynamic";

export default async function OpenPlayPromoPage() {
  const [promo, openPlaySettings] = await Promise.all([
    settingsService.getOpenPlayPromo(),
    settingsService.getOpenPlaySettings(),
  ]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Open Play Promo</h1>
        <p className="text-muted-foreground text-sm">
          Promo prices for open play. Outside the promo dates (or when it&apos;s off), the usual
          prices apply: {`₱${openPlaySettings.weeknightGameRateCents / 100}`} a game and{" "}
          {`₱${openPlaySettings.friSatRegistrationFeeCents / 100}`} for Fri/Sat Unliplay.
        </p>
      </div>
      <OpenPlayPromoForm initial={promo} />
    </div>
  );
}
