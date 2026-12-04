"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { setCategoryTvVisibilityAction } from "@/actions/tournament.actions";
import { Switch } from "@/components/ui/switch";

// Owner request (2026-12-05): "can we have an option or toggle on what
// category will only appear on tv … everything appears on tv." One
// switch per category on the tournament page. Off = the venue TV leaves
// that category's standings, schedule and playoff screens out, so a
// Saturday crowd is not scrolled through Sunday's category.
export function CategoryTvToggle({
  tournamentId,
  categoryId,
  categoryName,
  visible,
}: {
  tournamentId: string;
  categoryId: string;
  categoryName: string;
  visible: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleToggle(checked: boolean) {
    startTransition(async () => {
      const result = await setCategoryTvVisibilityAction(tournamentId, categoryId, checked);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(
        checked ? `${categoryName} is back on the TV.` : `${categoryName} is off the TV.`,
      );
      router.refresh();
    });
  }

  return (
    <Switch
      checked={visible}
      onCheckedChange={handleToggle}
      disabled={isPending}
      tone="status"
      aria-label={`Show ${categoryName} on the TV`}
    />
  );
}
