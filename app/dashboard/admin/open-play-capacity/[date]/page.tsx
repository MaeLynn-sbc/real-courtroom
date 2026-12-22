import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";
import { CheckInPanel } from "@/features/open-play-capacity/components/checkin-panel";
import { ClosedMessageField } from "@/features/open-play-capacity/components/closed-message-field";
import { CloseSessionButton } from "@/features/open-play-capacity/components/close-session-button";
import { OnlineRegistrationBlockToggle } from "@/features/open-play-capacity/components/online-registration-block-toggle";
import { OpenPlayDateNav } from "@/features/open-play-capacity/components/open-play-date-nav";
import { OpenPlaySessionTabs } from "@/features/open-play-capacity/components/open-play-session-tabs";
import { OpenTabsCarryoverBanner } from "@/features/open-play-capacity/components/open-tabs-carryover-banner";
import { RegistrationRosterPanel } from "@/features/open-play-capacity/components/registration-roster-panel";
import { RegularPlayHoursPanel } from "@/features/open-play-capacity/components/regular-play-hours-panel";
import { RegularPlayToggle } from "@/features/open-play-capacity/components/regular-play-toggle";
import { GameFormatToggle } from "@/features/open-play-capacity/components/game-format-toggle";
import { LivePageRefresh } from "@/features/open-play-capacity/components/live-page-refresh";
import { RotationBoard } from "@/features/open-play-capacity/components/rotation-board";
import { StartTimeOverrideField } from "@/features/open-play-capacity/components/start-time-override-field";
import { TabsPanel } from "@/features/open-play-capacity/components/tabs-panel";
import {
  WalkInRegistrationForm,
  type RegistrablePlayer,
} from "@/features/open-play-capacity/components/walk-in-registration-form";
import type { PlayerTab } from "@/lib/generated/prisma/client";
import {
  getCourtBookingWindow,
  getFacilityCloseMinutes,
  isBeforeFridaySaturdayOpenPlayCutoff,
} from "@/lib/court-hours";
import { currentGameFormat } from "@/lib/game-format";
import { formatPromoTime, isPromoDate, unliNightFeeCents } from "@/lib/holiday-promo";
import { shouldShowCarryoverBanner } from "@/lib/open-play-carryover";
import { toSettlementPaymentMethodOptions } from "@/lib/settlement-payment-methods";
import { serializeBoard } from "@/features/open-play-capacity/lib/serialize-rotation-board";
import { isRegistrationOccupyingSeat } from "@/lib/open-play-seats";
import { courtService } from "@/services/court/court.service";
import { openPlayCapacityService } from "@/services/open-play/open-play-capacity.service";
import { openPlayCheckinService } from "@/services/open-play/open-play-checkin.service";
import { openPlayRegistrationService } from "@/services/open-play/open-play-registration.service";
import { openPlayRotationService } from "@/services/open-play/open-play-rotation.service";
import { playerTabService, type TabItemView } from "@/services/open-play/player-tab.service";
import { playerService } from "@/services/player/player.service";
import { productService } from "@/services/products/product.service";
import { saleService } from "@/services/sales/sale.service";
import { settingsService } from "@/services/settings/settings.service";

export const metadata: Metadata = {
  title: "Open Play Night",
};

export const dynamic = "force-dynamic";

const labelFormatter = new Intl.DateTimeFormat("en-PH", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

interface OpenPlayNightPageProps {
  params: Promise<{ date: string }>;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function toDateValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toTimeValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Decision logic (lib/open-play-carryover.ts) is pure and unit-tested
// directly — this wrapper only adds the DB fetch. Owner-reported
// follow-up (2026-08-08): no longer gated on today having zero tabs of
// its own — see shouldShowCarryoverBanner's own comment for why that
// used to let the warning go silent too easily.
async function findCarryoverBanner(
  previousDate: Date,
  previousDateValue: string,
): Promise<{ dateValue: string; label: string } | null> {
  const previousTabs = await playerTabService.listTabsForDate(previousDate);
  if (!shouldShowCarryoverBanner(previousTabs.map((tab) => tab.status))) {
    return null;
  }
  return { dateValue: previousDateValue, label: labelFormatter.format(previousDate) };
}

// Same courts the weekly Open Play Schedule covers (owner, 2026-10-01).
const SCHEDULED_COURT_NAMES = ["Court 1", "Court 2", "Court 3"];

// The per-court hours grid for a Fri/Sat switched to regular play, starting
// from what the courts actually do on this date right now.
async function getRegularPlayCourtHours(date: Date) {
  const [courts, courtHours, { regularPlayNight }] = await Promise.all([
    courtService.listCourts(),
    settingsService.getCourtHours(),
    openPlayCapacityService.getCourtDateOverrides(date),
  ]);
  const courtNames = SCHEDULED_COURT_NAMES.filter((name) =>
    courts.some((court) => court.name === name && court.status !== "DISABLED"),
  );
  const startHour = Number(courtHours.facilityOpenTime.slice(0, 2));
  const hours = Array.from(
    { length: Math.ceil(getFacilityCloseMinutes(courtHours, date) / 60) - startHour },
    (_, index) => startHour + index,
  );
  const initialHours = Object.fromEntries(
    courtNames.map((name) => {
      const window = getCourtBookingWindow(courtHours, name, date, undefined, regularPlayNight);
      return [name, hours.filter((hour) => window.openPlayHours.includes(hour) || (hour + 1) * 60 > window.closeMinutes)];
    }),
  );
  return { courtNames, hours, initialHours };
}

function toRegistrablePlayers(
  players: Awaited<ReturnType<typeof playerService.listPlayers>>,
): RegistrablePlayer[] {
  // No phone filter — a player missing a phone number should still be
  // searchable/selectable (prefills an empty phone field, same as a
  // guest); excluding them made the combobox unusable whenever players
  // don't have phones on file.
  return players.map((player) => ({
    id: player.id,
    name: player.user.name ?? player.user.email ?? "Unnamed player",
    phone: player.phone ?? "",
    openPlaySkillLevel: player.openPlaySkillLevel,
  }));
}

export default async function OpenPlayNightPage({ params }: OpenPlayNightPageProps) {
  const { date: dateParam } = await params;
  const date = new Date(`${dateParam}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    notFound();
  }

  const previousDate = addDays(date, -1);
  const previousDateValue = toDateValue(previousDate);
  const nextDateValue = toDateValue(addDays(date, 1));

  // Fri/Sat is Unliplay unless the owner switched this date to regular
  // play (OpenPlayNightSession.regularPlay). Viewing the page materializes
  // the session (if it doesn't already exist) the same way an owner
  // setting a per-date override does — "one per date, created on demand"
  // (BUILD-SPEC.md §5).
  const nightSession = [5, 6].includes(date.getDay())
    ? await openPlayCapacityService.getOrCreateSessionForDate(date)
    : null;
  const isCapacityNight = nightSession !== null && !nightSession.regularPlay;
  const [players, openPlaySettings, shortGame, promo] = await Promise.all([
    playerService.listPlayers("regulars").then(toRegistrablePlayers),
    settingsService.getOpenPlaySettings(),
    settingsService.getOpenPlayShortGame(),
    settingsService.getOpenPlayPromo(),
  ]);
  const baseGameFormat = currentGameFormat(openPlaySettings, shortGame);
  // Promo (lib/holiday-promo.ts, Administration → Promo): walk-ins pay the
  // promo's per-game rate, capped per block.
  const promoDay = isPromoDate(promo, date);
  const gameFormat = promoDay ? { ...baseGameFormat, rateCents: promo.gameRateCents } : baseGameFormat;
  const peso = (cents: number) => `₱${(cents / 100).toLocaleString("en-PH")}`;
  const promoBanner = promoDay ? (
    <div className="rounded-lg border border-pink-300 bg-pink-50 p-3 text-sm text-pink-950 dark:border-pink-800 dark:bg-pink-950 dark:text-pink-50">
      <p className="font-semibold">
        {promo.name} · Unliplay {peso(promo.blockCapCents)}
      </p>
      <p>
        Walk-ins: {peso(promo.gameRateCents)} a game, never more than {peso(promo.blockCapCents)} per
        block ({formatPromoTime(promo.dayStartTime)} – {formatPromoTime(promo.nightStartTime)},{" "}
        {formatPromoTime(promo.nightStartTime)} – {formatPromoTime(promo.nightEndTime)}).
        {promo.lateCheckInTime
          ? ` Checked in from ${formatPromoTime(promo.lateCheckInTime)}: all games count as the night block.`
          : ""}{" "}
        You can also waive a player&apos;s night block on their tab.
        {isCapacityNight ? ` Tonight's prepaid Unliplay is ${peso(promo.unliNightFeeCents)}.` : ""}
      </p>
    </div>
  ) : null;
  const gameFormatToggle = (
    <GameFormatToggle
      shortGame={shortGame}
      regularMinutes={openPlaySettings.targetGameMinutes}
      regularRateCents={openPlaySettings.weeknightGameRateCents}
      unliNight={isCapacityNight}
    />
  );

  if (nightSession && isCapacityNight) {
    // Reported live: walk-in registration was always routed into the
    // P150 unlimited capacity system on a Fri/Sat date, at every hour —
    // this page only ever checked the calendar date, never whether Open
    // Play had actually taken over the courts yet (see
    // isBeforeFridaySaturdayOpenPlayCutoff's own comment). Owner
    // decision: the capacity roster/queue/waitlist/tabs below stay
    // visible all day regardless (staff prep for the night during the
    // afternoon) — only the walk-in FORM itself switches mode, same
    // cutoff getCourtBookingWindow already uses for Fri/Sat court
    // bookings, not a second guess at it.
    const courtHours = await settingsService.getCourtHours();

    const session = nightSession;
    // Owner request (2026-08-08): a per-date start-time override must move
    // this same cutoff, not just the court-booking window — otherwise
    // walk-in registration would keep routing to the regular (per-game)
    // form for an hour Open Play has already taken over.
    const startTimeOverrideMinutes = session.startAtOverridden
      ? session.startAt.getHours() * 60 + session.startAt.getMinutes()
      : undefined;
    const walkInRegularMode = isBeforeFridaySaturdayOpenPlayCutoff(
      courtHours,
      date,
      new Date(),
      startTimeOverrideMinutes,
    );
    const [
      { registrations, skillBreakdown, onlineWaitlist },
      { expected, checkedIn },
      board,
      tabs,
      paymentMethods,
      products,
      refreshIntervalSeconds,
    ] = await Promise.all([
      openPlayRegistrationService.getSessionRegistrations(session.id),
      openPlayCheckinService.getCheckInScreenData({ sessionId: session.id, date: session.date }),
      openPlayRotationService.getRotationBoardData(date),
      playerTabService.listTabsForDate(date),
      saleService.listPaymentMethods(),
      productService.listActiveProducts(),
      // Same interval the TV display's own auto-refresh already uses
      // (owner-editable) — see OpenPlaySessionTabs's own comment.
      settingsService.getDisplayRefreshIntervalSeconds(),
    ]);
    const hasUnsettledTabs = tabs.some((t) => t.status === "OPEN" && t.totalCents > 0);
    const now = new Date();
    const occupiedCount = registrations.filter((r) => isRegistrationOccupyingSeat(r, now)).length;
    const waitlistedCount = registrations.filter((r) => r.waitlistPos !== null).length;
    const carryoverBanner = await findCarryoverBanner(previousDate, previousDateValue);

    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-6">
        {carryoverBanner ? <OpenTabsCarryoverBanner {...carryoverBanner} /> : null}
        {promoBanner}
        <LivePageRefresh intervalSeconds={0} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Link
              href="/dashboard/admin/open-play-capacity"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              ‹ Open Play Capacity
            </Link>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">
              {labelFormatter.format(session.date)}
            </h1>
            <p className="text-muted-foreground text-sm">
              {occupiedCount} / {session.capacity} seats · {waitlistedCount} waiting ·{" "}
              {session.status}
            </p>
            <div className="mt-2 flex flex-col gap-3">
              <OpenPlayDateNav
                dateValue={dateParam}
                prevDateValue={previousDateValue}
                nextDateValue={nextDateValue}
              />
              <RegularPlayToggle date={dateParam} regularPlay={false} />
              <OnlineRegistrationBlockToggle
                date={dateParam}
                blocked={session.onlineRegistrationBlocked}
              />
              <ClosedMessageField date={dateParam} message={session.closedMessage} />
              <StartTimeOverrideField
                date={dateParam}
                startTime={toTimeValue(session.startAt)}
                overridden={session.startAtOverridden}
              />
            </div>
          </div>
          {session.status === "OPEN" ? (
            <CloseSessionButton sessionId={session.id} disabled={hasUnsettledTabs} />
          ) : null}
        </div>

        <OpenPlaySessionTabs
          expectedNotCheckedInCount={expected.length}
          refreshIntervalSeconds={refreshIntervalSeconds}
          rotation={
            <div className="flex flex-col gap-4">
              {gameFormatToggle}
              <RotationBoard
                {...serializeBoard(dateParam, board, openPlaySettings.targetGameMinutes)}
              />
            </div>
          }
          checkIn={
            <div className="flex flex-col gap-4">
              {/* URGENT (reported live): before the cutoff, a customer at
                  the desk wanting to prepay for TONIGHT's unlimited
                  session had no form to use — only the regular
                  (playing-now) form rendered. Both are real, different
                  needs and both must be reachable before 6PM: someone
                  playing right now (regular, per-game) and someone
                  prepaying for tonight (unlimited, capacity night). After
                  the cutoff, Open Play has taken the courts over, so only
                  the unlimited form makes sense — matches
                  getCourtBookingWindow's own Fri/Sat rule. */}
              {walkInRegularMode ? (
                <>
                  <WalkInRegistrationForm
                    formId="regularWalkIn"
                    title="Register a walk-in (playing now)"
                    target={{ date: dateParam }}
                    players={players}
                    weeknightGameRateCents={gameFormat.rateCents}
                  />
                  <WalkInRegistrationForm
                    formId="unlimitedWalkIn"
                    title="Register for tonight's unlimited session"
                    target={{ sessionId: session.id }}
                    players={players}
                    paymentMethods={toSettlementPaymentMethodOptions(paymentMethods)}
                    friSatRegistrationFeeCents={unliNightFeeCents(promo, date, openPlaySettings.friSatRegistrationFeeCents)}
                    seatsRemaining={session.capacity - occupiedCount}
                    waitlistEnabled={openPlaySettings.waitlistEnabled}
                  />
                </>
              ) : (
                <WalkInRegistrationForm
                  target={{ sessionId: session.id }}
                  players={players}
                  paymentMethods={toSettlementPaymentMethodOptions(paymentMethods)}
                  weeknightGameRateCents={gameFormat.rateCents}
                  friSatRegistrationFeeCents={unliNightFeeCents(promo, date, openPlaySettings.friSatRegistrationFeeCents)}
                  seatsRemaining={session.capacity - occupiedCount}
                  waitlistEnabled={openPlaySettings.waitlistEnabled}
                />
              )}
              <CheckInPanel
                expected={serializeRegistrations(expected)}
                checkedIn={serializeRegistrations(checkedIn)}
                isCapacityNight
              />
            </div>
          }
          tabs={
            <TabsPanel
              tabs={serializeTabs(tabs)}
              paymentMethods={toSettlementPaymentMethodOptions(paymentMethods)}
              products={products.map((p) => ({ id: p.id, name: p.name, priceCents: p.priceCents }))}
            />
          }
          roster={
            <RegistrationRosterPanel
              registrations={registrations.map((registration) => ({
                ...registration,
                isPaid: registration.sale !== null || registration.creditsRedeemed.length > 0,
              }))}
              skillBreakdown={skillBreakdown}
              capacity={session.capacity}
              seatsRemaining={session.capacity - occupiedCount}
              paymentMethods={toSettlementPaymentMethodOptions(paymentMethods)}
              friSatRegistrationFeeCents={unliNightFeeCents(promo, date, openPlaySettings.friSatRegistrationFeeCents)}
              onlineWaitlist={onlineWaitlist}
            />
          }
        />
      </div>
    );
  }

  // Weeknight — BUILD-SPEC.md §0: no capacity, no waitlist, no
  // prepayment. Registration is optional and uncapped; most players just
  // walk in.
  const [{ expected, checkedIn }, board, tabs, paymentMethods, products, refreshIntervalSeconds] = await Promise.all([
    openPlayCheckinService.getCheckInScreenData({ date }),
    openPlayRotationService.getRotationBoardData(date),
    playerTabService.listTabsForDate(date),
    saleService.listPaymentMethods(),
    productService.listActiveProducts(),
    // Same owner-editable interval as the Fri/Sat screen and the TV.
    settingsService.getDisplayRefreshIntervalSeconds(),
  ]);
  const carryoverBanner = await findCarryoverBanner(previousDate, previousDateValue);
  // A Fri/Sat switched to regular play: same screen as a weeknight, plus
  // the switch back and this date's court hours.
  const regularPlayCourts = nightSession ? await getRegularPlayCourtHours(date) : null;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      {carryoverBanner ? <OpenTabsCarryoverBanner {...carryoverBanner} /> : null}
        {promoBanner}
      <LivePageRefresh intervalSeconds={refreshIntervalSeconds} />
      <div>
        {/* This regular-open-play branch has no list/roster page of its
            own to go "back" to the way Fri/Sat's own branch does
            (below) — it's reached directly from the "Regular Open
            Play" nav entry by default, though OpenPlayDateNav below now
            reaches any other date without a URL edit (incident, reported
            live: the nav entry always resolves to the server's current
            calendar date, which stops pointing at a still-open session
            right after midnight). Pointing "Back" at
            /dashboard/admin/open-play-capacity (now Fri/Sat-only, per the
            nav split) would be actively wrong, not just stale, so this
            goes back to the dashboard instead. */}
        <Link href="/dashboard" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          ‹ Back to Dashboard
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          {labelFormatter.format(date)}
        </h1>
        <p className="text-muted-foreground text-sm">
          {nightSession
            ? "Regular play tonight (₱35 per game) instead of Unliplay — no capacity, no prepayment."
            : "Regular drop-in — no capacity, no prepayment."}
        </p>
        <div className="mt-2 flex flex-col gap-3">
          <OpenPlayDateNav
            dateValue={dateParam}
            prevDateValue={previousDateValue}
            nextDateValue={nextDateValue}
          />
          {nightSession ? <RegularPlayToggle date={dateParam} regularPlay /> : null}
        </div>
      </div>

      {regularPlayCourts ? <RegularPlayHoursPanel date={dateParam} {...regularPlayCourts} /> : null}

      <WalkInRegistrationForm
        target={{ date: dateParam }}
        players={players}
        showRegisterOnly={false}
        weeknightGameRateCents={gameFormat.rateCents}
      />
      <CheckInPanel
        expected={serializeRegistrations(expected)}
        checkedIn={serializeRegistrations(checkedIn)}
      />
      {gameFormatToggle}
      <RotationBoard {...serializeBoard(dateParam, board, openPlaySettings.targetGameMinutes)} />
      <TabsPanel
        tabs={serializeTabs(tabs)}
        paymentMethods={toSettlementPaymentMethodOptions(paymentMethods)}
        products={products.map((p) => ({ id: p.id, name: p.name, priceCents: p.priceCents }))}
      />
    </div>
  );
}

function serializeTabs(
  tabs: (PlayerTab & {
    totalCents: number;
    gamesPlayed: number;
    items: TabItemView[];
    placement: string | null;
    startedAt: Date | null;
    endedAt: Date | null;
    promo: { nightWaived: boolean } | null;
  })[],
) {
  return tabs.map((tab) => ({
    startedAt: tab.startedAt ? tab.startedAt.toISOString() : null,
    endedAt: tab.endedAt ? tab.endedAt.toISOString() : null,
    promo: tab.promo,
    id: tab.id,
    registrationId: tab.registrationId,
    playerName: tab.playerName,
    status: tab.status,
    totalCents: tab.totalCents,
    gamesPlayed: tab.gamesPlayed,
    settledVia: tab.settledVia,
    items: tab.items,
    placement: tab.placement,
  }));
}

function serializeRegistrations<T extends { checkedInAt: Date | null }>(
  registrations: T[],
): (Omit<T, "checkedInAt"> & { checkedInAt: string | null })[] {
  return registrations.map((registration) => ({
    ...registration,
    checkedInAt: registration.checkedInAt ? registration.checkedInAt.toISOString() : null,
  }));
}
