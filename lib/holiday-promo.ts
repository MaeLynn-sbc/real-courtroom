// Open play promo (owner, 2026-12-22 — first run "Happy Holi-Plays",
// 23–30 Dec 2026). Owner-editable at Administration → Promo
// (settingsService.getOpenPlayPromo); these are pure rules over it.
//
// Regular open play (one-tap walk-in, checked in, pays on the tab): each
// game costs gameRateCents, but one block never costs more than
// blockCapCents — at ₱35 / ₱100: 1 game ₱35, 2 games ₱70, 3 or more ₱100.
// The day has two blocks split at nightStartTime; a game belongs to the
// block it STARTED in. A player who checks in at or after
// lateCheckInTime has all their games counted in the night block, so
// arriving at 4–5 PM never pays two blocks. Staff can also waive a
// player's night block on the tab, with a reason.
//
// Fri/Sat Unliplay nights (seat limit, prepaid) inside the promo: the
// registration fee is unliNightFeeCents instead of the usual setting.
//
// Process timezone is Asia/Manila (Dockerfile), so local getters are
// Manila time, same as every other date-only value in this app.

export interface OpenPlayPromo {
  enabled: boolean;
  name: string;
  startDate: string; // "YYYY-MM-DD", inclusive
  endDate: string; // "YYYY-MM-DD", inclusive
  gameRateCents: number;
  blockCapCents: number;
  dayStartTime: string; // "HH:MM" — shown to staff/customers
  nightStartTime: string; // "HH:MM" — the block split that billing uses
  nightEndTime: string; // "HH:MM" — shown to staff/customers
  lateCheckInTime: string; // "HH:MM", or "" for off
  unliNightFeeCents: number;
}

export const DEFAULT_OPEN_PLAY_PROMO: OpenPlayPromo = {
  enabled: true,
  name: "Happy Holi-Plays",
  startDate: "2026-12-23",
  endDate: "2026-12-30",
  gameRateCents: 3500,
  blockCapCents: 10000,
  dayStartTime: "07:00",
  nightStartTime: "18:00",
  nightEndTime: "23:00",
  lateCheckInTime: "16:00",
  unliNightFeeCents: 10000,
};

// Marks the tab adjustment that waives the night block. Billing looks for
// an active (not voided) adjustment with this exact description.
export const NIGHT_BLOCK_WAIVER_DESCRIPTION = "Promo: night block waived";

export type PromoBlock = "DAY" | "NIGHT";

export function toDateValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function minutesOf(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + (m || 0);
}

function minutesOfDay(at: Date): number {
  return at.getHours() * 60 + at.getMinutes();
}

export function isPromoDateValue(promo: OpenPlayPromo, value: string): boolean {
  return promo.enabled && value >= promo.startDate && value <= promo.endDate;
}

export function isPromoDate(promo: OpenPlayPromo, date: Date): boolean {
  return isPromoDateValue(promo, toDateValue(date));
}

// Which block a game counts in: the block it started in, or the night
// block for anyone who checked in at/after the late check-in time.
export function promoBlock(promo: OpenPlayPromo, gameStartedAt: Date, checkedInAt: Date | null): PromoBlock {
  if (promo.lateCheckInTime && checkedInAt && minutesOfDay(checkedInAt) >= minutesOf(promo.lateCheckInTime)) {
    return "NIGHT";
  }
  return minutesOfDay(gameStartedAt) >= minutesOf(promo.nightStartTime) ? "NIGHT" : "DAY";
}

// What one more game costs, given what this player's games in the same
// block already cost (active charges only).
export function promoGamePriceCents(promo: OpenPlayPromo, chargedInBlockCents: number): number {
  const left = promo.blockCapCents - chargedInBlockCents;
  return Math.max(0, Math.min(promo.gameRateCents, left));
}

// The Fri/Sat registration fee for a given night.
export function unliNightFeeCents(promo: OpenPlayPromo, date: Date, settingFeeCents: number): number {
  return isPromoDate(promo, date) ? promo.unliNightFeeCents : settingFeeCents;
}

// "7 AM" / "6:30 PM"
export function formatPromoTime(time: string): string {
  const total = minutesOf(time);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${suffix}` : `${h12} ${suffix}`;
}
