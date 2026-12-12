"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setCategoryPlannedPoolCountAction } from "@/actions/tournament.actions";

const OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8];

// Owner request (2026-12-02): "can we add here how many brackets we can
// create?" — the planned number of brackets (pools) for a category,
// picked right in the tournament's Categories table and saved on change.
//
// It is a plan: nothing is drawn here. Opening the category and drawing
// the pools is still what puts teams into brackets, and that form opens
// with this number. Beside it: how many teams that makes per bracket,
// once teams are registered.
export function CategoryBracketCountField({
  tournamentId,
  categoryId,
  categoryName,
  count,
  teamCount,
}: {
  tournamentId: string;
  categoryId: string;
  categoryName: string;
  count: number | null;
  teamCount: number;
}) {
  const router = useRouter();
  const [value, setValue] = useState(count);
  const [isPending, startTransition] = useTransition();

  function save(next: number | null) {
    const previous = value;
    setValue(next);
    startTransition(async () => {
      const result = await setCategoryPlannedPoolCountAction(tournamentId, categoryId, next);
      if (result.error) {
        toast.error(result.error);
        setValue(previous);
        return;
      }
      toast.success(
        next === null
          ? "Bracket plan cleared."
          : `${next} bracket${next === 1 ? "" : "s"} planned.`,
      );
      router.refresh();
    });
  }

  // "4–5 per bracket": the even split the draw makes, remainder spread out.
  let perBracket: string | null = null;
  if (value && teamCount >= value) {
    const low = Math.floor(teamCount / value);
    const high = Math.ceil(teamCount / value);
    perBracket = low === high ? `${low} teams each` : `${low}–${high} teams each`;
  }

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label={`Number of brackets for ${categoryName}`}
        // Owner report (2026-12-12): "cant read the text" — the control
        // took the table's dark text on its own dark background. Light
        // text on the closed control; the open list is plain black on white.
        className="border-input bg-background text-foreground h-8 rounded-md border px-2 text-sm disabled:opacity-50 [&>option]:bg-white [&>option]:text-black"
        disabled={isPending}
        value={value ?? ""}
        onChange={(event) => save(event.target.value === "" ? null : Number(event.target.value))}
      >
        <option value="">Not set</option>
        {OPTIONS.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {perBracket ? (
        <span className="text-muted-foreground text-xs whitespace-nowrap">{perBracket}</span>
      ) : null}
    </div>
  );
}
