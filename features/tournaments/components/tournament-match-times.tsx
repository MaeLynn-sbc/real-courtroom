"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { autoAssignMatchTimesAction, setMatchTimeAction } from "@/actions/tournament.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface MatchTimeItem {
  id: string;
  label: string;
  team1: string;
  team2: string;
  courtName: string | null;
  isLive: boolean;
  // "2026-12-12T08:00" in venue time, or "" when the match has no time.
  time: string;
}

function TimeRow({ tournamentId, item }: { tournamentId: string; item: MatchTimeItem }) {
  const router = useRouter();
  const [value, setValue] = useState(item.time);
  const [saved, setSaved] = useState(item.time);
  const [isPending, startTransition] = useTransition();

  // The fill-all button above rewrites every time; pick the new one up
  // without a remount (React's "adjust state during render" pattern).
  if (item.time !== saved) {
    setSaved(item.time);
    setValue(item.time);
  }

  function save(next: string) {
    if (next === saved) {
      return;
    }
    startTransition(async () => {
      const result = await setMatchTimeAction(tournamentId, item.id, next);
      if (result.error) {
        toast.error(result.error);
        setValue(saved);
        return;
      }
      setSaved(next);
      toast.success(next ? "Time saved." : "Time cleared.");
      router.refresh();
    });
  }

  return (
    <tr className="border-b last:border-b-0">
      <td className="py-2 pr-3 align-middle">
        <Input
          type="datetime-local"
          aria-label={`Start time for ${item.team1} versus ${item.team2}`}
          value={value}
          disabled={isPending}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => save(value)}
          className="w-56"
        />
      </td>
      <td className="text-muted-foreground px-3 py-2 align-middle text-xs whitespace-nowrap">
        {item.label}
        {item.isLive ? " · LIVE" : item.courtName ? ` · ${item.courtName}` : ""}
      </td>
      <td className="px-3 py-2 align-middle text-sm">
        {item.team1} <span className="text-muted-foreground">vs</span> {item.team2}
      </td>
      <td className="py-2 pl-3 text-right align-middle">
        {saved ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isPending}
            onClick={() => {
              setValue("");
              save("");
            }}
          >
            Clear
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

// Owner request (2026-12-02): "we will put a start to every match but can
// manually edit it." One button fills every match that hasn't started;
// the list underneath is for moving a single match by hand. Times are
// estimates shown to players — they don't assign a court or call anyone.
export function TournamentMatchTimes({
  tournamentId,
  categoryId,
  categoryName,
  defaultStart,
  defaultMinutes,
  defaultCourtCount,
  items,
}: {
  tournamentId: string;
  // The one category this block times (owner request, 2026-12-04:
  // "separate the matches per category"). Its button never touches
  // another category's matches.
  categoryId: string;
  categoryName: string;
  defaultStart: string;
  // From the tournament's Match settings.
  defaultMinutes: number;
  defaultCourtCount: number;
  items: MatchTimeItem[];
}) {
  const router = useRouter();
  const [startAt, setStartAt] = useState(defaultStart);
  const [minutes, setMinutes] = useState(String(defaultMinutes));
  const [courts, setCourts] = useState(String(defaultCourtCount));
  const [isPending, startTransition] = useTransition();

  const waiting = items.filter((item) => !item.isLive);
  const hasTimes = waiting.some((item) => item.time !== "");

  function fillAll() {
    if (
      hasTimes &&
      !window.confirm(
        `Replace the times of every ${categoryName} match that hasn't started yet?\n\nTimes you edited by hand will be overwritten. Matches being played or already finished, and other categories, are not touched.`,
      )
    ) {
      return;
    }
    startTransition(async () => {
      const result = await autoAssignMatchTimesAction(tournamentId, {
        categoryId,
        startAt,
        minutesPerMatch: Number(minutes),
        courtCount: Number(courts),
      });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(`Times set for ${result.count ?? 0} matches.`);
      router.refresh();
    });
  }

  if (items.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No matches to time yet. Create the matchups in each category first, then come back here.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`match-times-start-${categoryId}`}>First match starts</Label>
          <Input
            id={`match-times-start-${categoryId}`}
            type="datetime-local"
            value={startAt}
            onChange={(event) => setStartAt(event.target.value)}
            disabled={isPending}
            className="w-56"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`match-times-minutes-${categoryId}`}>Minutes per match</Label>
          <Input
            id={`match-times-minutes-${categoryId}`}
            type="number"
            min={5}
            max={180}
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
            disabled={isPending}
            className="w-28"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`match-times-courts-${categoryId}`}>Courts in use</Label>
          <Input
            id={`match-times-courts-${categoryId}`}
            type="number"
            min={1}
            max={20}
            value={courts}
            onChange={(event) => setCourts(event.target.value)}
            disabled={isPending}
            className="w-28"
          />
        </div>
        <Button type="button" onClick={fillAll} disabled={isPending || !startAt}>
          {isPending ? "Setting times…" : `Set times for ${waiting.length} matches`}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Running late? Set &quot;First match starts&quot; to the time the next match will really
        begin and press the button again — only matches that haven&apos;t started are re-timed. A
        team is never given two matches at the same time.
      </p>

      <div className="overflow-x-auto rounded-lg border px-3">
        <table className="w-full">
          <tbody>
            {items.map((item) => (
              <TimeRow key={item.id} tournamentId={tournamentId} item={item} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
