import { randomUUID } from "node:crypto";

import { currentGameFormat } from "@/lib/game-format";
import { DEFAULT_OPEN_PLAY_PROMO, type OpenPlayPromo } from "@/lib/holiday-promo";
import type {
  BookingCommunicationSettings,
  BusinessInfo,
  CourtHoursSettings,
  GalleryImage,
  GcashPaymentInfo,
  HomepageHero,
  OpenPlaySettings,
  OtherRateLine,
} from "@/features/cms/schemas/cms.schema";
import type { UpsertSettingInput } from "@/features/settings/schemas/settings.schema";
import { CMS_KEYS } from "@/lib/cms-keys";
import { logger } from "@/lib/logger";
import { MODULE_KEYS, type EnabledModules, type ModuleKey } from "@/lib/module-flags";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  PUBLIC_VISIBILITY_KEYS,
  type PublicVisibilityFlags,
  type PublicVisibilityKey,
} from "@/lib/public-visibility";

function toJsonValue(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

// Phase 8 Gate 2 — see getBookingRequirePrepayment/setBookingRequirePrepayment.
const BOOKING_REQUIRE_PREPAYMENT_KEY = "booking.requirePrepayment";

// How long an unpaid public booking hold (createBookingHold) reserves
// a slot before the customer must actually pay. Same small-object
// convention as DISPLAY_TIME_UP_FLASH_KEY below. Default 30 minutes —
// matches Open Play's own, separately-defined hold window
// (open-play-registration.service.ts's HOLD_DURATION_MINUTES), and
// was previously a hardcoded 4 hours in booking.service.ts: long
// enough that a single visitor could hold every court for most of a
// day with no payment and no consequence. 30 minutes gives a real
// customer real margin to open GCash and send money; it stops being
// enough runway for someone to lock up the whole schedule for free.
const BOOKING_HOLD_KEY = "booking.holdMinutes";
interface BookingHoldSettings {
  holdMinutes: number;
}
const DEFAULT_BOOKING_HOLD: BookingHoldSettings = { holdMinutes: 30 };

// Phase 10 Gate 1 — see getOrCreateDisplaySlug. An unguessable path
// component (not a permission check) standing in for "the TV display's
// URL isn't listed anywhere a random visitor would find it" — the route
// itself is intentionally login-free per BUILD-SPEC.md §12/§13.
const DISPLAY_SLUG_KEY = "display.slug";

// TV display voice announcements: how many times each court-assignment
// announcement plays (a noisy indoor court means people miss the first
// pass). Stored as a small object rather than a bare number to match
// this file's own JSON-value convention (getJsonValue/setJsonValue),
// not because the shape needs to grow.
const DISPLAY_ANNOUNCEMENT_REPEAT_KEY = "display.announcementRepeat";
interface AnnouncementRepeatSettings {
  repeatCount: number;
}
const DEFAULT_ANNOUNCEMENT_REPEAT: AnnouncementRepeatSettings = { repeatCount: 2 };

// TV display poll interval: how often the kiosk (and now /phone —
// features/display/components/phone-display-client.tsx, its own
// independent 10s constant, not driven by this setting) re-fetches
// /api/display. Approved earlier this session and never actually built;
// building it now. Load reconsidered specifically for the multi-client
// case now that /phone exists (previously just one TV kiosk polling):
// /api/display costs ~8-9 small, indexed queries per call (traced
// earlier), no unbounded scans. Even dozens of phones at 10s each plus
// one TV at 10s is on the order of a handful of requests/second at this
// venue's scale — still trivial for Postgres. Default dropped from the
// old hardcoded 30s to 10s, matching /phone's own interval, so both
// surfaces feel equally live. New-assignment detection (courtAssignment
// Signature in tv-display-client.tsx) is a pure diff against the
// PREVIOUS poll's signature, run BEFORE any announcement fires — an
// unchanged assignment never re-announces regardless of how often that
// diff runs, so a faster interval doesn't introduce any new duplicate-
// announcement risk; this was already true at 30s and stays true here.
const DISPLAY_REFRESH_INTERVAL_KEY = "display.refreshInterval";
interface DisplayRefreshIntervalSettings {
  intervalSeconds: number;
}
const DEFAULT_DISPLAY_REFRESH_INTERVAL: DisplayRefreshIntervalSettings = { intervalSeconds: 10 };

// TV display "time's up" flash: how long a court's card keeps flashing
// after its booking's end time before stopping on its own. Same small-
// object convention as DISPLAY_ANNOUNCEMENT_REPEAT_KEY just above.
// Default 180s (3 minutes) — long enough to be clearly noticed from
// across the room even if nobody's looking right at that moment it
// starts, short enough it isn't still flashing by the time anyone
// walks over to check.
const DISPLAY_TIME_UP_FLASH_KEY = "display.timeUpFlash";
interface TimeUpFlashSettings {
  durationSeconds: number;
}
const DEFAULT_TIME_UP_FLASH: TimeUpFlashSettings = { durationSeconds: 180 };

// TV display voice announcements: which SpeechSynthesisVoice to use.
// Reported live: the announcement voice changed from female to male on
// its own — the code never specified one, so it rode whatever the
// browser/OS considered the default, which a browser or OS update on
// the display machine can silently change. name+lang (not voiceURI,
// which some browsers leave blank or don't expose consistently) is the
// same pair the Web Speech API itself uses to identify a
// SpeechSynthesisVoice, and is exactly what the TV client matches
// against its OWN speechSynthesis.getVoices() at runtime — voices are a
// property of the device playing them, not the server, so this setting
// is a NAME to look up locally, not a value the server can enforce.
// null (the default) means "no preference set" — same as today's actual
// behavior (browser default), so an unconfigured venue sees no change.
const DISPLAY_ANNOUNCEMENT_VOICE_KEY = "display.announcementVoice";
interface AnnouncementVoiceSettings {
  voice: { name: string; lang: string } | null;
}
const DEFAULT_ANNOUNCEMENT_VOICE: AnnouncementVoiceSettings = { voice: null };

// Reported live: announcements were being drowned out by music playing
// through the venue PA from the same laptop. utterance.rate was
// hardcoded (0.95 — barely slower than normal speed, not much real
// help) with no owner control at all. Now editable so staff can slow it
// down further themselves, tonight, without a code deploy — 1.0 is
// normal speed; slower is more intelligible over background noise, per
// the same reasoning this app already applies to Web Speech elsewhere.
// Default dropped to 0.8 (was 0.95) for exactly that reason.
const DISPLAY_ANNOUNCEMENT_RATE_KEY = "display.announcementRate";
interface AnnouncementRateSettings {
  rate: number;
}
const DEFAULT_ANNOUNCEMENT_RATE: AnnouncementRateSettings = { rate: 0.8 };

// Reported live, same PA-drowned-out-by-music incident: the fixed
// "Attention: {names}, please proceed to {court}." wastes its first
// word (no actual information) right when a distracted listener is
// still tuning in, and only says the court number once. Now an
// owner-editable template with two placeholders — {names} and {court}
// — so staff can tune the actual wording without a code change, same
// reasoning as announcementRate above. Default format leads with the
// court number (a short, real "heads up" cue instead of a wasted
// "Attention"), states names once clearly, then repeats the court
// number at the end — the one piece of information a listener who
// missed the start most needs to catch.
const DISPLAY_ANNOUNCEMENT_TEMPLATE_KEY = "display.announcementTemplate";
interface AnnouncementTemplateSettings {
  template: string;
}
const DEFAULT_ANNOUNCEMENT_TEMPLATE: AnnouncementTemplateSettings = {
  template: "{court}. {names}. Please proceed to {court}.",
};

// Manual "Time's up" staff call (twin of the assignment announcement
// above, for calling players OFF the court) — owner-editable phrasing,
// one placeholder: {court}. No {names} here — the ask was specifically
// "Reminder, Court [number], your time is up!", not a per-player call.
const DISPLAY_TIMES_UP_TEMPLATE_KEY = "display.timesUpTemplate";
interface TimesUpTemplateSettings {
  template: string;
}
const DEFAULT_TIMES_UP_TEMPLATE: TimesUpTemplateSettings = {
  template: "Reminder, {court}, your time is up!",
};

// TV display "one minute remaining" warning for a running open-play
// game — reported live: the assignment announcement is deliberately
// manual (players take time to walk over, so that timing depends on a
// human), but this one is purely clock-driven, relative to the timer
// staff already started manually — no human judgment involved, so it
// can fire on its own. Same lazy-on-read pattern as isTimeUpFlashing:
// derived from a court's own endAt at render/poll time, no scheduler.
// minutes is owner-editable (some venues want 2, not just 1) — same
// small-object convention as this file's other display settings.
// enabled defaults true: this is a feature staff explicitly asked to be
// built and want active, not an opt-in add-on nobody's seen yet.
const DISPLAY_GAME_WARNING_KEY = "display.gameWarning";
interface GameWarningSettings {
  enabled: boolean;
  minutes: number;
}
const DEFAULT_GAME_WARNING: GameWarningSettings = { enabled: true, minutes: 1 };

// Open-play online self-registration, Gate 1 — see
// getOpenPlayOnlineRegistrationEnabled/setOpenPlayOnlineRegistrationEnabled.
// Named differently from BOOKING_REQUIRE_PREPAYMENT_KEY on purpose:
// Booking's switch toggles a payment METHOD on an already-existing
// public flow (prepay vs. pay-at-venue) — this switch gates whether the
// public registration flow exists at all. There is no "online
// registration without prepayment" mode to toggle between; prepayment
// is inherent to the flow itself whenever a slot is open (BUILD-SPEC.md
// §6). Off means the feature isn't reachable; on means it is. Same
// single-point-of-control, required-OFF-by-default shape either way.
const OPEN_PLAY_ONLINE_REGISTRATION_ENABLED_KEY = "openPlay.onlineRegistrationEnabled";

// What the public website says when open-play registration is switched
// off (owner request, 2026-09-11). Registration is turned off for more
// than one reason, and one of them is simply that the night is full
// from walk-ins and regulars — but the site then showed nothing at all,
// which reads as "closed" or "broken" rather than "full".
//
// Off (the default, and the behaviour before this existed): a closed
// night shows as closed. On: a closed night shows as FULL, disabled.
// Read through getBooleanFlags, whose "no row -> false" is exactly
// right here — nothing changes until someone deliberately flips it.
const OPEN_PLAY_CLOSED_SHOWS_FULL_KEY = "openPlay.closedShowsFull";

// Practice takeover of /rtv (owner, 2026-09-17). On: /rtv shows the
// practice rotation (lib/practice.ts) instead of live open play. Off (no
// row, the default): /rtv is live. /tv never looks at this.
const PRACTICE_TAKEOVER_RTV_KEY = "practice.takeoverRtv";

// Short game format (owner, 2026-09-18): on = new games are 15 min ·
// ₱30 (lib/game-format.ts); off (no row, the default) = the regular
// targetGameMinutes / weeknightGameRateCents.
const OPEN_PLAY_SHORT_GAME_KEY = "openPlay.shortGame";
// Open play promo (lib/holiday-promo.ts), owner-editable at Administration → Promo.
const OPEN_PLAY_PROMO_KEY = "openPlay.promo";

// SMS master switch (owner decision, 2026-08-28, revised the same day).
// Defaults to OFF. The owner wants TWO deliberate actions between a
// deploy and a customer receiving a message — setting SMS_PROVIDER at the
// host, and flipping this on in the CMS — so that neither one alone can
// start traffic.
//
// It doubles as the kill switch: flipping it off stops every send
// instantly, with no deploy and no restart, which is the only control
// that is fast enough during an incident.
//
// Read directly rather than through getBooleanFlags only because that
// helper is shared by every other flag; this needs its own explicit
// "absent means off" so the default can never drift with someone else's.
const SMS_ENABLED_KEY = "sms.enabled";

// Equipment page toggle — hides just the LOW_STOCK alert type from the
// Equipment page's own banner (services/inventory/inventory-alerts.service.ts's
// fixed threshold flags any item with availableQuantity <= 2 as "low
// stock" even when nothing is actually rented out, e.g. a 2-of-2-owned
// Ball Machine). UNRESOLVED_DAMAGE/OVERDUE_EQUIPMENT_RENTAL alerts are
// real operational problems and are unaffected by this — see
// app/dashboard/equipment/page.tsx's own filter. Default false (shown,
// today's behavior) via getBooleanFlags' shared "no row -> false".
const EQUIPMENT_HIDE_LOW_STOCK_ALERT_KEY = "equipment.hideLowStockAlert";

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

const DEFAULT_HERO: HomepageHero = {
  title: "THE COURTROOM",
  subtitle: "Indoor pickleball courts, open play, and more.",
  ctaText: "Book Now",
  imageUrl: null,
};

const DEFAULT_BUSINESS_INFO: BusinessInfo = {
  name: "The Courtroom",
  phone: "",
  email: "",
  address: "",
  hours: "",
  facebookUrl: "",
  mapsUrl: "",
};

// Owner decision: one static GCash QR + account name/number, shown to
// every customer on the payment step (both court bookings and open
// play). No row yet -> nulls/blanks, same "absence means not configured
// yet" doctrine as every other CMS default here.
const DEFAULT_GCASH_PAYMENT_INFO: GcashPaymentInfo = {
  qrImageUrl: null,
  accountName: "",
  accountNumber: "",
};

// Owner decision (2026-08-03): banned every customer-facing string that
// implies "not confirmed yet" ("pending verification," "unverified,"
// "isn't reserved until...") in favor of stating what IS happening — see
// features/bookings/components/public-booking-form.tsx's own
// confirmation-screen comment for the full reasoning. Both copy defaults
// below are exactly the wording the owner specified live;
// {phone}/{reference}/{shortCode}/{court}/{date}/{time}/{duration} are
// the only placeholders substituted at render/send time.
const DEFAULT_BOOKING_COMMUNICATION: BookingCommunicationSettings = {
  smsSenderName: "",
  smsConfirmationTemplate:
    "The Courtroom Kalibo: Booking {shortCode} CONFIRMED. {court}, {date}, {time}, {duration}. Payment received. See you then!",
  pageConfirmationCopy:
    "Your slot is reserved. We'll text you at {phone} to confirm — usually within an hour during opening hours (7AM–11PM). Bookings made late at night are confirmed the next morning.",
};

// BUILD-SPEC.md §0's confirmed business facts — facility open 7AM, close
// 11PM every day; Court 1 until 6PM, Court 2 until 8PM, Court 3 has no
// per-court cutoff of its own (runs until facility close); everyone until
// 6PM on Fri/Sat; business day rolls over at 3AM. A facility with no
// admin edits yet behaves exactly as documented.
const DEFAULT_COURT_HOURS: CourtHoursSettings = {
  facilityOpenTime: "07:00",
  facilityCloseTimes: {
    "0": "23:00",
    "1": "23:00",
    "2": "23:00",
    "3": "23:00",
    "4": "23:00",
    "5": "23:00",
    "6": "23:00",
  },
  fridaySaturdayCloseTime: "18:00",
  fridaySaturdayCourtCloseTimes: {},
  // Owner (2026-09-24/26): Courts 2 and 3 hand over to open play at 6 PM
  // on Wednesdays and Thursdays, every week. A coach booking already in
  // that window stays booked — classifyCourtSlot checks bookings before
  // the cutoff. A default rather than a saved value so it applies without
  // anyone editing Court Hours; once that panel is saved, the stored map
  // (even an empty one) wins over this.
  courtCloseTimesByWeekday: {
    "3": { "Court 2": "18:00", "Court 3": "18:00" },
    "4": { "Court 2": "18:00", "Court 3": "18:00" },
  },
  courtCloseTimes: {
    "Court 1": "18:00",
    "Court 2": "20:00",
    "Court 3": "00:00",
  },
  businessDateRolloverHour: 3,
};

// BUILD-SPEC.md §6/§7 defaults.
const DEFAULT_OPEN_PLAY_SETTINGS: OpenPlaySettings = {
  noShowReleaseMinutes: 30,
  maxWaitMinutes: 20,
  skillWindow: 1,
  autoConfirmProposals: false,
  targetGameMinutes: 15,
  weeknightGameRateCents: 3500,
  // Open-play online self-registration, Gate 2 review follow-up: 4 days
  // (owner-editable) — midway through the user's own proposed 3-5 day
  // range, giving a Friday night a Monday open and a Saturday night a
  // Tuesday open by default.
  onlineRegistrationLeadTimeDays: 4,
  // BUILD-SPEC.md §9 "Fri/Sat ₱150 registrations" — the actual, real
  // amount collected at the desk since Phase 7, only now recorded.
  friSatRegistrationFeeCents: 15000,
  // Manual timer/announce: 3 minutes, per the user's own "default maybe
  // 3 minutes" ask.
  forgottenAssignmentNudgeMinutes: 3,
  closedRegistrationMessage: "Unlimited open play isn't open for online registration yet.",
  waitlistedMessage: "We'll get in touch if a slot opens up, and you can pay then.",
  // Off by default (owner, 2026-10-16) — see the schema field.
  waitlistEnabled: false,
};

// A generic key -> value(Json) table (existing since Phase 2, never
// written to by any service until now) rather than typed columns per
// setting — this workspace is intentionally a small, generic editor; it
// doesn't invent specific settings nobody asked for yet.
// Owner decision (2026-08-18): a missing cms.courtHours row must be LOUD,
// not silent. Production ran without one, so every caller got
// DEFAULT_COURT_HOURS' rollover hour of 3 with no way to distinguish that
// from a deliberate choice — tolerable while it only shaped reports,
// not once attendance workDate began deriving from it.
//
// Deliberately NOT a throw and NOT process.exit, unlike lib/env.ts's
// timezone guard. That guard protects a process-level invariant read once
// at boot, where being wrong makes every date wrong and there is no
// defensible reading. This is a per-request database read on a code path
// public pages also use, and its fallback (3) is both defensible and
// exactly what all existing data already assumes — so failing hard would
// turn a benign, correct-by-accident state into an outage. It also has no
// boot moment to assert at, and process.exit here would take a jest
// worker down the way lib/env.ts already does.
//
// Logged once per process rather than per request: getCourtHours is called
// on ordinary page loads, and a per-request log would bury the signal in
// its own noise. Once per process still reappears on every restart until
// somebody fixes it.
let courtHoursRowMissingWarned = false;
function warnCourtHoursRowMissing(): void {
  if (courtHoursRowMissingWarned) {
    return;
  }
  courtHoursRowMissingWarned = true;
  logger.error(
    { key: CMS_KEYS.COURT_HOURS, fallbackRolloverHour: DEFAULT_COURT_HOURS.businessDateRolloverHour },
    "No cms.courtHours setting row exists — falling back to the built-in defaults, including the " +
      "business-date rollover hour that attendance workDate and every report range derive from. " +
      "Run the seed, or save the CMS court-hours panel, to make this an explicit configured value.",
  );
}

export class SettingsService {
  async listSettings() {
    return prisma.setting.findMany({ orderBy: { key: "asc" } });
  }

  async upsertSetting(input: UpsertSettingInput, actorUserId: string) {
    const setting = await prisma.setting.upsert({
      where: { key: input.key },
      update: { value: input.value, description: input.description, updatedById: actorUserId },
      create: {
        key: input.key,
        value: input.value,
        description: input.description,
        updatedById: actorUserId,
      },
    });

    await this.writeSettingAuditLog(
      "setting.updated",
      setting.id,
      setting.key,
      setting.value,
      actorUserId,
    );

    return setting;
  }

  async deleteSetting(key: string, actorUserId: string) {
    const setting = await prisma.setting.delete({ where: { key } });

    try {
      await prisma.auditLog.create({
        data: {
          userId: actorUserId,
          action: "setting.deleted",
          entityType: "Setting",
          entityId: setting.id,
          oldValues: { key: setting.key },
        },
      });
    } catch (error) {
      logger.error(
        { err: error, action: "setting.deleted", userId: actorUserId },
        "Failed to write audit log entry",
      );
    }
  }

  // --- Boolean flag groups (module toggles, public visibility) -----------
  // Same shape for both: fixed known keys, real JSON booleans, absence of
  // a row means false — distinct from the free-text generic editor above.

  async getEnabledModules(): Promise<EnabledModules> {
    return this.getBooleanFlags(Object.values(MODULE_KEYS)) as Promise<EnabledModules>;
  }

  async setModuleEnabled(key: ModuleKey, enabled: boolean, actorUserId: string) {
    return this.setBooleanFlag(key, enabled, actorUserId);
  }

  async getPublicVisibility(): Promise<PublicVisibilityFlags> {
    return this.getBooleanFlags(
      Object.values(PUBLIC_VISIBILITY_KEYS),
    ) as Promise<PublicVisibilityFlags>;
  }

  async setPublicVisibility(key: PublicVisibilityKey, visible: boolean, actorUserId: string) {
    return this.setBooleanFlag(key, visible, actorUserId);
  }

  // Phase 8 Gate 2 (BUILD-SPEC.md §8): the ONE switch that decides
  // whether the public booking path requires GCash prepayment. Every
  // other piece of Phase 8 code reads THIS, never a second copy of the
  // decision — actions/public-booking.actions.ts is the only call site.
  //
  // Owner's final, informed decision at deploy time: court bookings ship
  // requiring prepayment, same as open play's own switch below — not
  // the original built-OFF default. getBooleanFlags' own "no row ->
  // false" is shared by every boolean flag in this service (module
  // toggles, public visibility, ...); flipping that shared default
  // would silently turn ON every other flag too, so — same fix as
  // getOpenPlayOnlineRegistrationEnabled just below — this method
  // deliberately does NOT go through it. Direct query instead: no row
  // at all (a genuinely fresh database, or this key never explicitly
  // touched) -> true; a row that exists reflects a real, later decision
  // (an owner explicitly toggling it via setBookingRequirePrepayment)
  // and always wins.
  // ⚠ TURNING THIS OFF SILENTLY KILLS EVERY PUBLIC BOOKING CONFIRMATION SMS.
  //
  // The PUBLIC_BOOKING trigger fires from approveBookingPaymentProof —
  // the moment a booking becomes genuinely confirmed. That is the ONLY
  // place it fires. With prepayment ON (the default below, and the state
  // production is in), every public booking routes
  // createBookingHold -> proof -> approval, so every one gets its text.
  //
  // With prepayment OFF, createBooking writes status CONFIRMED directly,
  // no BookingPaymentProof row is ever created, approveBookingPaymentProof
  // never runs, and NO CONFIRMATION IS EVER SENT. There is nothing in
  // SmsLog to show for it either — not a SKIPPED row, not a FAILED one —
  // because no dispatch is attempted at all. The failure is invisible by
  // construction, which is why this warning is here rather than in a
  // dashboard nobody reads.
  //
  // If this is ever switched off and confirmations are still wanted, the
  // fix is a dispatch inside createBooking gated on source === "PUBLIC".
  // The dedupeKey ("PUBLIC_BOOKING:{bookingId}") makes that safe to add
  // alongside the approval trigger — whichever fires first wins and the
  // other returns DUPLICATE.
  //
  // ── Approval latency, measured against production (119 approved proofs,
  //    2026-08-28). The confirmation lands whenever staff get to it:
  //        median   9.9 min      p90  74.9 min
  //        average 41.8 min      worst 9.3 hours
  //    TWO of those 119 were approved AFTER the booking had already
  //    started — the customer got "confirmed" for a slot in progress.
  //    Tolerable while the owner is the only approver; it becomes a real
  //    customer-experience problem the day approval is delegated to staff
  //    who batch it. The submission acknowledgement SMS is what keeps the
  //    customer from sitting in silence in the meantime.
  async getBookingRequirePrepayment(): Promise<boolean> {
    const row = await prisma.setting.findUnique({ where: { key: BOOKING_REQUIRE_PREPAYMENT_KEY } });
    if (!row) {
      return true;
    }
    return row.value === true;
  }

  async setBookingRequirePrepayment(value: boolean, actorUserId: string) {
    return this.setBooleanFlag(BOOKING_REQUIRE_PREPAYMENT_KEY, value, actorUserId);
  }

  async getBookingHoldMinutes(): Promise<number> {
    const stored = await this.getMergedJsonValue<BookingHoldSettings>(
      BOOKING_HOLD_KEY,
      DEFAULT_BOOKING_HOLD,
    );
    return stored.holdMinutes;
  }

  async setBookingHoldMinutes(value: number, actorUserId: string) {
    return this.setJsonValue(BOOKING_HOLD_KEY, { holdMinutes: value }, actorUserId);
  }

  // Open-play online self-registration. Originally built required-OFF
  // (BUILD-SPEC.md §6 "PARKED" subsection) using the same shared
  // getBooleanFlags helper every other flag here uses (missing row ->
  // false). Owner's final, informed decision at deploy time: this ships
  // ON by default, not off. getBooleanFlags' own "no row -> false" is
  // shared by every boolean flag in this service (booking prepayment,
  // feature modules, public visibility, ...) — flipping that default
  // would silently turn ON every other flag too, so this method
  // deliberately does NOT go through it. Direct query instead: no row
  // at all (a genuinely fresh database, or this key never explicitly
  // touched) -> true; a row that exists reflects a real, later decision
  // (an owner explicitly toggling it, e.g. via
  // setOpenPlayOnlineRegistrationEnabled below) and always wins.
  async getOpenPlayOnlineRegistrationEnabled(): Promise<boolean> {
    const row = await prisma.setting.findUnique({
      where: { key: OPEN_PLAY_ONLINE_REGISTRATION_ENABLED_KEY },
    });
    if (!row) {
      return true;
    }
    return row.value === true;
  }

  async setOpenPlayOnlineRegistrationEnabled(value: boolean, actorUserId: string) {
    return this.setBooleanFlag(OPEN_PLAY_ONLINE_REGISTRATION_ENABLED_KEY, value, actorUserId);
  }

  async getOpenPlayClosedShowsFull(): Promise<boolean> {
    const flags = await this.getBooleanFlags([OPEN_PLAY_CLOSED_SHOWS_FULL_KEY]);
    return flags[OPEN_PLAY_CLOSED_SHOWS_FULL_KEY];
  }

  async setOpenPlayClosedShowsFull(value: boolean, actorUserId: string) {
    return this.setBooleanFlag(OPEN_PLAY_CLOSED_SHOWS_FULL_KEY, value, actorUserId);
  }

  async getOpenPlayPromo(): Promise<OpenPlayPromo> {
    return this.getMergedJsonValue(OPEN_PLAY_PROMO_KEY, DEFAULT_OPEN_PLAY_PROMO);
  }

  async setOpenPlayPromo(value: OpenPlayPromo, actorUserId: string) {
    return this.setJsonValue(OPEN_PLAY_PROMO_KEY, value, actorUserId);
  }

  async getOpenPlayShortGame(): Promise<boolean> {
    const flags = await this.getBooleanFlags([OPEN_PLAY_SHORT_GAME_KEY]);
    return flags[OPEN_PLAY_SHORT_GAME_KEY];
  }

  async setOpenPlayShortGame(value: boolean, actorUserId: string) {
    return this.setBooleanFlag(OPEN_PLAY_SHORT_GAME_KEY, value, actorUserId);
  }

  // The format a game put on court right now gets.
  async getCurrentGameFormat() {
    const [settings, shortGame] = await Promise.all([this.getOpenPlaySettings(), this.getOpenPlayShortGame()]);
    return currentGameFormat(settings, shortGame);
  }

  async getPracticeTakeoverRtv(): Promise<boolean> {
    const flags = await this.getBooleanFlags([PRACTICE_TAKEOVER_RTV_KEY]);
    return flags[PRACTICE_TAKEOVER_RTV_KEY];
  }

  async setPracticeTakeoverRtv(value: boolean, actorUserId: string) {
    return this.setBooleanFlag(PRACTICE_TAKEOVER_RTV_KEY, value, actorUserId);
  }

  async getEquipmentHideLowStockAlert(): Promise<boolean> {
    const flags = await this.getBooleanFlags([EQUIPMENT_HIDE_LOW_STOCK_ALERT_KEY]);
    return flags[EQUIPMENT_HIDE_LOW_STOCK_ALERT_KEY];
  }

  async setEquipmentHideLowStockAlert(value: boolean, actorUserId: string) {
    return this.setBooleanFlag(EQUIPMENT_HIDE_LOW_STOCK_ALERT_KEY, value, actorUserId);
  }

  private async getBooleanFlags(keys: readonly string[]): Promise<Record<string, boolean>> {
    const rows = await prisma.setting.findMany({ where: { key: { in: keys as string[] } } });
    const byKey = new Map(rows.map((row) => [row.key, row.value === true]));
    return Object.fromEntries(keys.map((key) => [key, byKey.get(key) ?? false]));
  }

  private async setBooleanFlag(key: string, value: boolean, actorUserId: string) {
    const setting = await prisma.setting.upsert({
      where: { key },
      update: { value, updatedById: actorUserId },
      create: { key, value, updatedById: actorUserId },
    });

    await this.writeSettingAuditLog(
      "setting.updated",
      setting.id,
      setting.key,
      setting.value,
      actorUserId,
    );

    return setting;
  }

  // --- Website CMS (structured JSON) --------------------------------------
  // First real use of Setting.value as an object/array rather than a
  // string or boolean — one fixed key per content section.

  // No row at all -> FALSE. Absence means "nobody has turned this on,"
  // which is the only safe reading for something that spends money and
  // texts customers.
  async getSmsEnabled(): Promise<boolean> {
    const row = await prisma.setting.findUnique({ where: { key: SMS_ENABLED_KEY } });
    return row?.value === true;
  }

  async setSmsEnabled(value: boolean, actorUserId: string) {
    return this.setBooleanFlag(SMS_ENABLED_KEY, value, actorUserId);
  }

  async getHomepageHero(): Promise<HomepageHero> {
    return this.getMergedJsonValue(CMS_KEYS.HOMEPAGE_HERO, DEFAULT_HERO);
  }

  async setHomepageHero(value: HomepageHero, actorUserId: string) {
    return this.setJsonValue(CMS_KEYS.HOMEPAGE_HERO, value, actorUserId);
  }

  async getBusinessInfo(): Promise<BusinessInfo> {
    return this.getMergedJsonValue(CMS_KEYS.BUSINESS_INFO, DEFAULT_BUSINESS_INFO);
  }

  async setBusinessInfo(value: BusinessInfo, actorUserId: string) {
    return this.setJsonValue(CMS_KEYS.BUSINESS_INFO, value, actorUserId);
  }

  async getOtherRates(): Promise<OtherRateLine[]> {
    return this.getJsonValue(CMS_KEYS.OTHER_RATES, [] as OtherRateLine[]);
  }

  async setOtherRates(value: OtherRateLine[], actorUserId: string) {
    return this.setJsonValue(CMS_KEYS.OTHER_RATES, value, actorUserId);
  }

  async getGalleryImages(): Promise<GalleryImage[]> {
    return this.getJsonValue(CMS_KEYS.GALLERY_IMAGES, [] as GalleryImage[]);
  }

  async setGalleryImages(value: GalleryImage[], actorUserId: string) {
    return this.setJsonValue(CMS_KEYS.GALLERY_IMAGES, value, actorUserId);
  }

  async getGcashPaymentInfo(): Promise<GcashPaymentInfo> {
    return this.getMergedJsonValue(CMS_KEYS.GCASH_PAYMENT_INFO, DEFAULT_GCASH_PAYMENT_INFO);
  }

  async setGcashPaymentInfo(value: GcashPaymentInfo, actorUserId: string) {
    return this.setJsonValue(CMS_KEYS.GCASH_PAYMENT_INFO, value, actorUserId);
  }

  async getBookingCommunicationSettings(): Promise<BookingCommunicationSettings> {
    return this.getMergedJsonValue(CMS_KEYS.BOOKING_COMMUNICATION, DEFAULT_BOOKING_COMMUNICATION);
  }

  async setBookingCommunicationSettings(value: BookingCommunicationSettings, actorUserId: string) {
    return this.setJsonValue(CMS_KEYS.BOOKING_COMMUNICATION, value, actorUserId);
  }

  // Merges over DEFAULT_COURT_HOURS (rather than returning the stored row
  // as-is like the other getX methods) because this shape has already
  // grown once — a row saved before facilityCloseTimes/
  // businessDateRolloverHour existed would otherwise come back missing
  // both and crash lib/court-hours.ts on the next read. Also transparently
  // migrates the old "24:00" no-cutoff sentinel (pre-BUILD-SPEC.md §0) to
  // today's "00:00" sentinel, so a stale stored value keeps working
  // instead of being silently misread as a literal cutoff.
  async getCourtHours(): Promise<CourtHoursSettings> {
    // Read the row directly rather than via getJsonValue so ABSENT can be
    // told apart from PRESENT-BUT-PARTIAL. Only the first is a
    // misconfiguration; the second is the merge doing its job.
    const row = await prisma.setting.findUnique({ where: { key: CMS_KEYS.COURT_HOURS } });
    if (!row) {
      warnCourtHoursRowMissing();
    }
    const stored = (row?.value as Partial<CourtHoursSettings> | undefined) ?? {};
    const courtCloseTimes = { ...DEFAULT_COURT_HOURS.courtCloseTimes, ...stored.courtCloseTimes };
    for (const [court, time] of Object.entries(courtCloseTimes)) {
      if (time === "24:00") {
        courtCloseTimes[court] = "00:00";
      }
    }

    return {
      ...DEFAULT_COURT_HOURS,
      ...stored,
      fridaySaturdayCourtCloseTimes: { ...stored.fridaySaturdayCourtCloseTimes },
      facilityCloseTimes: {
        ...DEFAULT_COURT_HOURS.facilityCloseTimes,
        ...stored.facilityCloseTimes,
      },
      courtCloseTimes,
    };
  }

  async setCourtHours(value: CourtHoursSettings, actorUserId: string) {
    return this.setJsonValue(CMS_KEYS.COURT_HOURS, value, actorUserId);
  }

  // Merges over DEFAULT_OPEN_PLAY_SETTINGS rather than returning the
  // stored row as-is (same reasoning, same fix shape, as getCourtHours
  // above) — this shape has now grown twice in one session
  // (onlineRegistrationLeadTimeDays, then friSatRegistrationFeeCents).
  // Found live: a stored row saved before a field existed came back
  // missing it, and registerWalkIn's Sale creation crashed on
  // `amountCents` being undefined — not hypothetical, reproduced via a
  // real browser smoke test against the actual dev database.
  async getOpenPlaySettings(): Promise<OpenPlaySettings> {
    return this.getMergedJsonValue(CMS_KEYS.OPEN_PLAY_SETTINGS, DEFAULT_OPEN_PLAY_SETTINGS);
  }

  async setOpenPlaySettings(value: OpenPlaySettings, actorUserId: string) {
    return this.setJsonValue(CMS_KEYS.OPEN_PLAY_SETTINGS, value, actorUserId);
  }

  // Phase 10 Gate 1 (BUILD-SPEC.md §12/§13): lazily provisions the
  // unguessable slug /display/[slug] validates against, the first time
  // anything asks for it — same "no seeded Setting rows, everything is
  // created on first write" doctrine every other setting in this file
  // follows (see the class-level comment above). No real user initiates
  // this, so the audit trail records actorUserId: null rather than
  // borrowing an unrelated identity — see setJsonValue's comment.
  // create() (not upsert) is deliberate: it lets Postgres's own unique
  // index on Setting.key be the race guard between two concurrent first
  // callers, instead of two upserts silently overwriting each other with
  // two different slugs.
  async getOrCreateDisplaySlug(): Promise<string> {
    const existing = await this.getJsonValue<string | null>(DISPLAY_SLUG_KEY, null);
    if (existing) {
      return existing;
    }

    const slug = randomUUID();
    try {
      const setting = await prisma.setting.create({
        data: { key: DISPLAY_SLUG_KEY, value: slug, updatedById: null },
      });
      await this.writeSettingAuditLog(
        "setting.updated",
        setting.id,
        setting.key,
        setting.value,
        null,
      );
      return slug;
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        const row = await prisma.setting.findUniqueOrThrow({ where: { key: DISPLAY_SLUG_KEY } });
        return row.value as string;
      }
      throw error;
    }
  }

  // BUILD-SPEC.md §13's setup page: owner-only "Regenerate URL" — issues
  // a new slug and invalidates the old one (the TV display's own auth
  // model IS the slug; the old URL simply 404s once this overwrites it,
  // same as any other unguessable-token rotation in this app). Always an
  // update (never create — getOrCreateDisplaySlug already guarantees a
  // row exists by the time anyone can reach a page offering this
  // button).
  async regenerateDisplaySlug(actorUserId: string): Promise<string> {
    const slug = randomUUID();
    const setting = await prisma.setting.update({
      where: { key: DISPLAY_SLUG_KEY },
      data: { value: slug, updatedById: actorUserId },
    });
    await this.writeSettingAuditLog(
      "setting.updated",
      setting.id,
      setting.key,
      setting.value,
      actorUserId,
    );
    return slug;
  }

  async getDisplayRefreshIntervalSeconds(): Promise<number> {
    const stored = await this.getMergedJsonValue<DisplayRefreshIntervalSettings>(
      DISPLAY_REFRESH_INTERVAL_KEY,
      DEFAULT_DISPLAY_REFRESH_INTERVAL,
    );
    return stored.intervalSeconds;
  }

  async setDisplayRefreshIntervalSeconds(value: number, actorUserId: string) {
    return this.setJsonValue(DISPLAY_REFRESH_INTERVAL_KEY, { intervalSeconds: value }, actorUserId);
  }

  async getAnnouncementRepeatCount(): Promise<number> {
    const stored = await this.getMergedJsonValue<AnnouncementRepeatSettings>(
      DISPLAY_ANNOUNCEMENT_REPEAT_KEY,
      DEFAULT_ANNOUNCEMENT_REPEAT,
    );
    return stored.repeatCount;
  }

  async setAnnouncementRepeatCount(value: number, actorUserId: string) {
    return this.setJsonValue(DISPLAY_ANNOUNCEMENT_REPEAT_KEY, { repeatCount: value }, actorUserId);
  }

  async getTimeUpFlashDurationSeconds(): Promise<number> {
    const stored = await this.getMergedJsonValue<TimeUpFlashSettings>(
      DISPLAY_TIME_UP_FLASH_KEY,
      DEFAULT_TIME_UP_FLASH,
    );
    return stored.durationSeconds;
  }

  async setTimeUpFlashDurationSeconds(value: number, actorUserId: string) {
    return this.setJsonValue(DISPLAY_TIME_UP_FLASH_KEY, { durationSeconds: value }, actorUserId);
  }

  async getAnnouncementVoice(): Promise<{ name: string; lang: string } | null> {
    const stored = await this.getMergedJsonValue<AnnouncementVoiceSettings>(
      DISPLAY_ANNOUNCEMENT_VOICE_KEY,
      DEFAULT_ANNOUNCEMENT_VOICE,
    );
    return stored.voice;
  }

  async setAnnouncementVoice(value: { name: string; lang: string } | null, actorUserId: string) {
    return this.setJsonValue(DISPLAY_ANNOUNCEMENT_VOICE_KEY, { voice: value }, actorUserId);
  }

  async getAnnouncementRate(): Promise<number> {
    const stored = await this.getMergedJsonValue<AnnouncementRateSettings>(
      DISPLAY_ANNOUNCEMENT_RATE_KEY,
      DEFAULT_ANNOUNCEMENT_RATE,
    );
    return stored.rate;
  }

  async setAnnouncementRate(value: number, actorUserId: string) {
    return this.setJsonValue(DISPLAY_ANNOUNCEMENT_RATE_KEY, { rate: value }, actorUserId);
  }

  async getAnnouncementTemplate(): Promise<string> {
    const stored = await this.getMergedJsonValue<AnnouncementTemplateSettings>(
      DISPLAY_ANNOUNCEMENT_TEMPLATE_KEY,
      DEFAULT_ANNOUNCEMENT_TEMPLATE,
    );
    return stored.template;
  }

  async setAnnouncementTemplate(value: string, actorUserId: string) {
    return this.setJsonValue(DISPLAY_ANNOUNCEMENT_TEMPLATE_KEY, { template: value }, actorUserId);
  }

  async getTimesUpTemplate(): Promise<string> {
    const stored = await this.getMergedJsonValue<TimesUpTemplateSettings>(
      DISPLAY_TIMES_UP_TEMPLATE_KEY,
      DEFAULT_TIMES_UP_TEMPLATE,
    );
    return stored.template;
  }

  async setTimesUpTemplate(value: string, actorUserId: string) {
    return this.setJsonValue(DISPLAY_TIMES_UP_TEMPLATE_KEY, { template: value }, actorUserId);
  }

  async getGameWarningSettings(): Promise<GameWarningSettings> {
    return this.getMergedJsonValue<GameWarningSettings>(DISPLAY_GAME_WARNING_KEY, DEFAULT_GAME_WARNING);
  }

  async setGameWarningSettings(value: GameWarningSettings, actorUserId: string) {
    return this.setJsonValue(DISPLAY_GAME_WARNING_KEY, value, actorUserId);
  }

  // Returns the stored row VERBATIM, defaults only when the row is
  // absent. Correct for the settings whose value is an ARRAY
  // (otherRates, galleryImages) or a bare string (the display slug).
  // Object-shaped settings want getMergedJsonValue below instead.
  private async getJsonValue<T>(key: string, fallback: T): Promise<T> {
    const row = await prisma.setting.findUnique({ where: { key } });
    return row ? (row.value as T) : fallback;
  }

  // Sibling of getJsonValue for OBJECT-shaped settings: the stored row is
  // merged OVER the defaults instead of replacing them, so a row saved
  // before a field existed — or written partially by a script — comes
  // back complete rather than with that field silently undefined.
  //
  // getCourtHours and getOpenPlaySettings each hit this and grew their own
  // one-off merge (the latter after registerWalkIn crashed live on an
  // undefined amountCents). This is that same fix made general, prompted
  // by a partial write to cms.bookingCommunication that would have broken
  // the booking-confirmation SMS and the public confirmation copy at once
  // — see partial-settings-row-merge.integration.ts.
  //
  // Deliberately NOT folded into getJsonValue. Shallow-spreading an array
  // ({ ...[], ...["a"] }) turns it into an object, so doing this blindly
  // would corrupt otherRates and galleryImages; the caller picks.
  //
  // Shallow on purpose — every caller's shape is flat. courtHours is the
  // one with nested maps, and it keeps its bespoke merge, which also
  // carries the absent-row warning and the "24:00" sentinel migration.
  //
  // Spread semantics are exactly the rule wanted: only ABSENT keys fall
  // back, so a deliberately-stored `false` or `null` still wins.
  private async getMergedJsonValue<T extends object>(key: string, defaults: T): Promise<T> {
    const row = await prisma.setting.findUnique({ where: { key } });
    const stored = row?.value;
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      return defaults;
    }
    return { ...defaults, ...(stored as Partial<T>) };
  }

  // actorUserId is nullable for the one genuinely-system-initiated write
  // this service does — getOrCreateDisplaySlug's self-provisioning, below
  // — which has no real user behind it and no natural existing system
  // identity to borrow (the seeded Website identity means "a public
  // booking," a semantic stretch for "the TV display bootstrapped its
  // own access token"). Setting.updatedById and AuditLog.userId are both
  // already nullable in schema for exactly this shape of event.
  private async setJsonValue<T>(key: string, value: T, actorUserId: string | null) {
    const setting = await prisma.setting.upsert({
      where: { key },
      update: { value: value as object, updatedById: actorUserId },
      create: { key, value: value as object, updatedById: actorUserId },
    });

    await this.writeSettingAuditLog(
      "setting.updated",
      setting.id,
      setting.key,
      setting.value,
      actorUserId,
    );

    return setting;
  }

  private async writeSettingAuditLog(
    action: string,
    settingId: string,
    key: string,
    value: unknown,
    actorUserId: string | null,
  ): Promise<void> {
    try {
      await prisma.auditLog.create({
        data: {
          userId: actorUserId,
          action,
          entityType: "Setting",
          entityId: settingId,
          newValues: toJsonValue({ key, value }),
        },
      });
    } catch (error) {
      logger.error({ err: error, action, userId: actorUserId }, "Failed to write audit log entry");
    }
  }
}

export const settingsService = new SettingsService();
