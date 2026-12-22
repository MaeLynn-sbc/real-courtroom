// Happy Holi-Plays promo (owner, 2026-12-22): Unliplay rates, 23–30 Dec 2026.
//
// Regular open play (one-tap walk-in, checked in, pays on the tab):
// ₱25 a game, but never more than ₱100 in one block —
//   day block   7 AM – 6 PM
//   night block 6 PM – 11 PM
// so 1 game ₱25, 2 ₱50, 3 ₱75, 4 or more ₱100. A game belongs to the
// block it STARTED in. Someone who stays from the day block into the
// night block pays both blocks, unless staff waive the night block on
// the tab with a reason (e.g. they only arrived at 4–5 PM).
//
// Fri/Sat Unliplay nights (seat limit, prepaid) inside the promo: the
// registration fee is ₱100 instead of the usual setting (₱150).
//
// Process timezone is Asia/Manila (Dockerfile), so local getters are
// Manila time, same as every other date-only value in this app.

export const HOLIDAY_PROMO = {
  name: "Happy Holi-Plays",
  firstDay: "2026-12-23",
  lastDay: "2026-12-30",
  gameRateCents: 2500,
  blockCapCents: 10000,
  nightStartHour: 18,
  unliNightFeeCents: 10000,
} as const;

// Marks the tab adjustment that waives the night block. creditGame looks
// for an active (not voided) adjustment with this exact description.
export const NIGHT_BLOCK_WAIVER_DESCRIPTION = "Holiday promo: night block waived";

export type HolidayPromoBlock = "DAY" | "NIGHT";

function dateValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isHolidayPromoDateValue(value: string): boolean {
  return value >= HOLIDAY_PROMO.firstDay && value <= HOLIDAY_PROMO.lastDay;
}

export function isHolidayPromoDate(date: Date): boolean {
  return isHolidayPromoDateValue(dateValue(date));
}

export function holidayPromoBlock(at: Date): HolidayPromoBlock {
  return at.getHours() >= HOLIDAY_PROMO.nightStartHour ? "NIGHT" : "DAY";
}

// What one more game costs, given what this player's games in the same
// block already cost (active charges only).
export function holidayPromoGamePriceCents(chargedInBlockCents: number): number {
  const left = HOLIDAY_PROMO.blockCapCents - chargedInBlockCents;
  return Math.max(0, Math.min(HOLIDAY_PROMO.gameRateCents, left));
}

// The Fri/Sat registration fee for a given night.
export function unliNightFeeCents(date: Date, settingFeeCents: number): number {
  return isHolidayPromoDate(date) ? HOLIDAY_PROMO.unliNightFeeCents : settingFeeCents;
}
