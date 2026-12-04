"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setTournamentMatchSettingsAction } from "@/actions/tournament.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BEST_OF_OPTIONS,
  POINTS_OPTIONS,
  SETTINGS_STAGES,
  SETTINGS_STAGE_LABELS,
  TIMEOUT_SECONDS_OPTIONS,
  formatTimeoutLength,
  type SettingsStage,
  type StageFormat,
  type TournamentMatchSettings,
} from "@/services/tournaments/match-settings";

const SELECT = "border-input bg-background h-9 rounded-md border px-2 text-sm disabled:opacity-50";

// Owner request (2026-12-02): "so it will be 1-11 semis 15 and finals 15.
// give me an option also to the settings in every tournament to adjust
// the time and all." One place per tournament for the match format of
// each stage, the minutes set aside per match and the timeout length.
//
// The umpire app opens every match with the format for its stage, so the
// umpire doesn't have to remember that the semifinal goes to 15. A change
// here applies to matches that haven't started; a match already being
// scored keeps the format it started with.
export function TournamentMatchSettingsForm({
  tournamentId,
  settings,
}: {
  tournamentId: string;
  settings: TournamentMatchSettings;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(settings);
  const [isPending, startTransition] = useTransition();
  const isDirty = JSON.stringify(draft) !== JSON.stringify(settings);

  function setFormat(stage: SettingsStage, patch: Partial<StageFormat>) {
    setDraft((current) => ({
      ...current,
      formats: { ...current.formats, [stage]: { ...current.formats[stage], ...patch } },
    }));
  }

  function save() {
    startTransition(async () => {
      const result = await setTournamentMatchSettingsAction(tournamentId, draft);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("Match settings saved.");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr className="text-muted-foreground text-left text-xs">
              <th className="pr-4 pb-2 font-medium">Stage</th>
              <th className="px-2 pb-2 font-medium">Game to</th>
              <th className="px-2 pb-2 font-medium">Win by</th>
              <th className="px-2 pb-2 font-medium">Match</th>
            </tr>
          </thead>
          <tbody>
            {SETTINGS_STAGES.map((stage) => {
              const format = draft.formats[stage];
              const label = SETTINGS_STAGE_LABELS[stage];
              return (
                <tr key={stage}>
                  <td className="py-1.5 pr-4 font-medium whitespace-nowrap">{label}</td>
                  <td className="px-2 py-1.5">
                    <select
                      aria-label={`${label}: game to`}
                      className={SELECT}
                      disabled={isPending}
                      value={format.pointsToWin}
                      onChange={(event) =>
                        setFormat(stage, { pointsToWin: Number(event.target.value) })
                      }
                    >
                      {POINTS_OPTIONS.map((points) => (
                        <option key={points} value={points}>
                          {points} points
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      aria-label={`${label}: win by`}
                      className={SELECT}
                      disabled={isPending}
                      value={format.winBy}
                      onChange={(event) =>
                        setFormat(stage, { winBy: event.target.value === "1" ? 1 : 2 })
                      }
                    >
                      <option value={2}>2 points</option>
                      <option value={1}>1 point</option>
                    </select>
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      aria-label={`${label}: number of games`}
                      className={SELECT}
                      disabled={isPending}
                      value={format.bestOf}
                      onChange={(event) => setFormat(stage, { bestOf: Number(event.target.value) })}
                    >
                      {BEST_OF_OPTIONS.map((games) => (
                        <option key={games} value={games}>
                          {games === 1 ? "1 game" : `Best of ${games}`}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-minutes">Minutes per match</Label>
          <Input
            id="settings-minutes"
            type="number"
            min={5}
            max={180}
            className="w-28"
            disabled={isPending}
            value={draft.minutesPerMatch}
            onChange={(event) =>
              setDraft((current) => ({ ...current, minutesPerMatch: Number(event.target.value) }))
            }
          />
        </div>
        {/* Owner request (2026-12-05): a lunch break. Both boxes empty =
            no break. Applied the next time match times are set. */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-break-start">Break from (lunch)</Label>
          <Input
            id="settings-break-start"
            type="time"
            className="w-32"
            disabled={isPending}
            value={draft.breakStart ?? ""}
            onChange={(event) =>
              setDraft((current) => ({ ...current, breakStart: event.target.value || null }))
            }
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-break-end">Break until</Label>
          <Input
            id="settings-break-end"
            type="time"
            className="w-32"
            disabled={isPending}
            value={draft.breakEnd ?? ""}
            onChange={(event) =>
              setDraft((current) => ({ ...current, breakEnd: event.target.value || null }))
            }
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-timeout-length">Timeout length</Label>
          <select
            id="settings-timeout-length"
            className={SELECT}
            disabled={isPending}
            value={draft.timeoutSeconds}
            onChange={(event) =>
              setDraft((current) => ({ ...current, timeoutSeconds: Number(event.target.value) }))
            }
          >
            {TIMEOUT_SECONDS_OPTIONS.map((seconds) => (
              <option key={seconds} value={seconds}>
                {formatTimeoutLength(seconds)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-timeouts">Timeouts per team, per game</Label>
          <select
            id="settings-timeouts"
            className={SELECT}
            disabled={isPending}
            value={draft.timeoutsPerGame}
            onChange={(event) =>
              setDraft((current) => ({ ...current, timeoutsPerGame: Number(event.target.value) }))
            }
          >
            {[0, 1, 2, 3].map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </div>
        <Button type="button" onClick={save} disabled={!isDirty || isPending}>
          {isPending ? "Saving…" : "Save settings"}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        The umpire app opens each match with these. Changes apply to matches that haven&apos;t
        started yet — a match already being scored keeps the format it started with. &quot;Minutes
        per match&quot; is what Match times below uses.
      </p>
    </div>
  );
}
