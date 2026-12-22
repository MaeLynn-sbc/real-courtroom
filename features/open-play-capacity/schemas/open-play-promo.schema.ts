import { z } from "zod";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 18:00.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date.");
const cents = z.number().int().nonnegative();

// Mirrors lib/holiday-promo.ts's OpenPlayPromo.
export const openPlayPromoSchema = z
  .object({
    enabled: z.boolean(),
    name: z.string().trim().min(1, "Give the promo a name.").max(60),
    startDate: day,
    endDate: day,
    gameRateCents: cents,
    blockCapCents: cents,
    dayStartTime: time,
    nightStartTime: time,
    nightEndTime: time,
    lateCheckInTime: z.union([time, z.literal("")]),
    unliNightFeeCents: cents,
  })
  .refine((promo) => promo.endDate >= promo.startDate, {
    message: "The last day can't be before the first day.",
    path: ["endDate"],
  })
  .refine((promo) => promo.dayStartTime < promo.nightStartTime && promo.nightStartTime < promo.nightEndTime, {
    message: "Block times must go day start → night start → night end.",
    path: ["nightStartTime"],
  });
