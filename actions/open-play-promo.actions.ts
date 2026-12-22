"use server";

import { revalidatePath } from "next/cache";

import { openPlayPromoSchema } from "@/features/open-play-capacity/schemas/open-play-promo.schema";
import { requireSystemAdmin } from "@/lib/action-auth";
import { toActionError } from "@/lib/errors";
import type { OpenPlayPromo } from "@/lib/holiday-promo";
import { settingsService } from "@/services/settings/settings.service";

// Owner-only, like the other open play settings: it sets prices.
export async function setOpenPlayPromoAction(input: OpenPlayPromo): Promise<{ error: string | null }> {
  const authz = await requireSystemAdmin("You don't have permission to change the promo.");
  if (!authz.ok) {
    return { error: authz.error };
  }

  const parsed = openPlayPromoSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid promo settings." };
  }

  try {
    await settingsService.setOpenPlayPromo(parsed.data, authz.userId);
    revalidatePath("/dashboard/admin/promo");
    revalidatePath("/dashboard/admin/open-play-capacity");
    revalidatePath("/open-play/register");
    revalidatePath("/");
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "setOpenPlayPromoAction", userId: authz.userId }) };
  }
}
