"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setOpenPlayPromoAction } from "@/actions/open-play-promo.actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatPromoTime, promoGamePriceCents, type OpenPlayPromo } from "@/lib/holiday-promo";

const peso = (cents: number) => `₱${(cents / 100).toLocaleString("en-PH")}`;

// "1 game ₱35 · 2 games ₱70 · 3 games ₱100" — what a block costs as games
// add up, until the cap is reached.
function priceLadder(promo: OpenPlayPromo): string {
  if (promo.gameRateCents <= 0) return "Games are free.";
  const steps: string[] = [];
  let total = 0;
  for (let games = 1; games <= 10; games++) {
    const price = promoGamePriceCents(promo, total);
    if (price === 0) break;
    total += price;
    steps.push(`${games} game${games === 1 ? "" : "s"} ${peso(total)}`);
  }
  const last = steps.length;
  if (total >= promo.blockCapCents && last > 0) {
    steps[last - 1] = `${last} or more games ${peso(total)}`;
  }
  return steps.join(" · ");
}

export function OpenPlayPromoForm({ initial }: { initial: OpenPlayPromo }) {
  const router = useRouter();
  const [promo, setPromo] = useState<OpenPlayPromo>(initial);
  const [isPending, startTransition] = useTransition();

  function set<K extends keyof OpenPlayPromo>(key: K, value: OpenPlayPromo[K]) {
    setPromo((current) => ({ ...current, [key]: value }));
  }

  function setPeso(key: "gameRateCents" | "blockCapCents" | "unliNightFeeCents", value: string) {
    set(key, Math.max(0, Math.round(Number(value) * 100)) || 0);
  }

  function save() {
    startTransition(async () => {
      const result = await setOpenPlayPromoAction(promo);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("Promo saved.");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-3">
          <span>{promo.name || "Promo"}</span>
          <span className="flex items-center gap-2 text-sm font-normal">
            <Label htmlFor="promoEnabled">{promo.enabled ? "On" : "Off"}</Label>
            <Switch id="promoEnabled" checked={promo.enabled} onCheckedChange={(v) => set("enabled", v)} />
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5 sm:col-span-3">
            <Label htmlFor="promoName">Name</Label>
            <Input id="promoName" value={promo.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="promoStart">First day</Label>
            <Input id="promoStart" type="date" value={promo.startDate} onChange={(e) => set("startDate", e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="promoEnd">Last day</Label>
            <Input id="promoEnd" type="date" value={promo.endDate} onChange={(e) => set("endDate", e.target.value)} />
          </div>
        </div>

        <section className="flex flex-col gap-3">
          <h2 className="font-medium">Walk-in price (on the tab)</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="promoRate">Per game (₱)</Label>
              <Input
                id="promoRate"
                type="number"
                min={0}
                step="1"
                value={promo.gameRateCents / 100}
                onChange={(e) => setPeso("gameRateCents", e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="promoCap">Most per block (₱)</Label>
              <Input
                id="promoCap"
                type="number"
                min={0}
                step="1"
                value={promo.blockCapCents / 100}
                onChange={(e) => setPeso("blockCapCents", e.target.value)}
              />
            </div>
          </div>
          <p className="bg-primary/10 text-primary rounded-md px-3 py-2 text-sm font-medium">{priceLadder(promo)}</p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-medium">Time blocks</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="promoDayStart">Day block starts</Label>
              <Input id="promoDayStart" type="time" value={promo.dayStartTime} onChange={(e) => set("dayStartTime", e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="promoNightStart">Night block starts</Label>
              <Input id="promoNightStart" type="time" value={promo.nightStartTime} onChange={(e) => set("nightStartTime", e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="promoNightEnd">Night block ends</Label>
              <Input id="promoNightEnd" type="time" value={promo.nightEndTime} onChange={(e) => set("nightEndTime", e.target.value)} />
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            A game counts in the block it started in.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-medium">Late check-in counts as night block</h2>
            <Switch
              checked={promo.lateCheckInTime !== ""}
              onCheckedChange={(v) => set("lateCheckInTime", v ? "16:00" : "")}
              aria-label="Late check-in counts as night block"
            />
          </div>
          {promo.lateCheckInTime ? (
            <div className="flex flex-col gap-1.5 sm:w-1/3">
              <Label htmlFor="promoLate">Checked in from</Label>
              <Input id="promoLate" type="time" value={promo.lateCheckInTime} onChange={(e) => set("lateCheckInTime", e.target.value)} />
            </div>
          ) : null}
          <p className="text-muted-foreground text-sm">
            {promo.lateCheckInTime
              ? `Someone who checks in at ${formatPromoTime(promo.lateCheckInTime)} or later pays one block for the rest of the day, at most ${peso(promo.blockCapCents)}. `
              : "Off: games before the night block start count in the day block. "}
            Staff can still waive any player&apos;s night block on their tab, with a reason.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-medium">Fri/Sat Unliplay nights (prepaid, seat limit)</h2>
          <div className="flex flex-col gap-1.5 sm:w-1/3">
            <Label htmlFor="promoUnli">Fee during the promo (₱)</Label>
            <Input
              id="promoUnli"
              type="number"
              min={0}
              step="1"
              value={promo.unliNightFeeCents / 100}
              onChange={(e) => setPeso("unliNightFeeCents", e.target.value)}
            />
          </div>
        </section>

        <div>
          <Button type="button" disabled={isPending} onClick={save}>
            {isPending ? "Saving…" : "Save promo"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
