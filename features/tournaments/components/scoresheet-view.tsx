"use client";

import type { StagedGroupSlot } from "@/lib/generated/prisma/enums";
import Link from "next/link";
import { Megaphone, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  scheduleMatchAction,
  setMatchTimeAction,
  stageMatchAction,
} from "@/actions/tournament.actions";
import { CategoryTvToggle } from "@/features/tournaments/components/category-tv-toggle";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// The shared slot enum. Tournaments offer only the first three (see the
// page's stageOptions); the rest belong to open play's racks.
type StagedSlot = StagedGroupSlot;

interface ScoresheetMatch {
  id: string;
  poolLabel: string | null;
  round: number | null;
  // "Quarterfinal", "Semifinal", "Bronze", "Gold · Final" for a knockout
  // match; null for an elimination-round match.
  stageLabel: string | null;
  // ISO string; the estimated start time, when Match times has been run.
  scheduledAt: string | null;
  // The same time as "2026-12-05T09:00" in venue time ("" when none).
  time: string;
  team1Name: string;
  team2Name: string;
  courtId: string | null;
  courtName: string | null;
  stagedSlot: StagedSlot | null;
}

interface ScoresheetCourtOption {
  id: string;
  name: string;
  // Owner request (2026-08-15): "remove the court 1 if it is filled
  // already" — the id of whichever match currently occupies this court
  // (playing now or up next), null if it's open. A row still offers ITS
  // OWN court even when occupiedByMatchId equals its own match id.
  occupiedByMatchId: string | null;
  // Owner request (2026-12-04): a match is being played on this court
  // right now. Other rows see it greyed out and cannot pick it.
  inPlay: boolean;
}

// Owner report (2026-08-15): "next up and others are not filtered out
// after using it and clicking on save" — a staging slot can only ever
// hold one match at a time (mirrors the TV's own single Next up/After
// that/Then boxes), so it needs the exact same occupied-hides-from-
// other-rows treatment as a real court.
interface ScoresheetStageOption {
  value: StagedSlot;
  label: string;
  occupiedByMatchId: string | null;
}

interface ScoresheetViewProps {
  tournamentId: string;
  categoryId: string;
  categoryName: string;
  tournamentName: string;
  matches: ScoresheetMatch[];
  // "2026-12-05" — the day given to a match that has no time yet.
  defaultDate: string;
  // Whether the venue TV is showing this category's standings and
  // schedule (the "On TV" switch).
  shownOnTv: boolean;
  // Knockout rounds that do not exist yet: the slot in words and an
  // estimated time. Read-only; they become real rows when created.
  upcomingKnockout: { time: string; label: string; text: string }[];
  // The wildcard list, once the elimination round is finished (drawn by
  // the page, which has the standings).
  wildcards?: React.ReactNode;
  courts: ScoresheetCourtOption[];
  stageOptions: ScoresheetStageOption[];
}

const NO_COURT_VALUE = "__none__";

function groupByPool(matches: ScoresheetMatch[]): Map<string | null, ScoresheetMatch[]> {
  const groups = new Map<string | null, ScoresheetMatch[]>();
  for (const match of matches) {
    const list = groups.get(match.poolLabel) ?? [];
    list.push(match);
    groups.set(match.poolLabel, list);
  }
  return groups;
}

const slotTimeFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

interface ScoresheetGroup {
  key: string;
  heading: string | null;
  matches: ScoresheetMatch[];
}

// Owner request (2026-12-04): "make the matches like in order the ones
// who have same time in the score sheet" — with three courts running at
// once, the desk fills them from one time slot, and a slot mixes
// brackets. So once matches have times the sheet is grouped by time
// (earliest first, matches without a time last) and each row says which
// bracket it is. Without any times it stays grouped by bracket.
function buildGroups(matches: ScoresheetMatch[]): { byTime: boolean; groups: ScoresheetGroup[] } {
  if (!matches.some((match) => match.scheduledAt)) {
    const groups = Array.from(groupByPool(matches).entries())
      .sort(([a], [b]) => (a ?? "").localeCompare(b ?? ""))
      .map(([poolLabel, poolMatches]) => ({
        key: poolLabel ?? "none",
        heading: poolLabel ? `Bracket ${poolLabel}` : null,
        matches: poolMatches,
      }));
    return { byTime: false, groups };
  }

  const slots = new Map<string, ScoresheetMatch[]>();
  for (const match of matches) {
    const key = match.scheduledAt ?? "";
    slots.set(key, [...(slots.get(key) ?? []), match]);
  }
  const groups = Array.from(slots.entries())
    // ISO strings sort in time order; "" (no time) goes last.
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)))
    .map(([key, slotMatches]) => ({
      key: key || "none",
      heading: key ? slotTimeFormatter.format(new Date(key)) : "No time yet",
      matches: [...slotMatches].sort((a, b) =>
        (a.poolLabel ?? "").localeCompare(b.poolLabel ?? ""),
      ),
    }));
  return { byTime: true, groups };
}

// Owner request (2026-08-11): "i want it to be lines only so that the
// people can see it" — a plain, printable line-per-match list (not the
// staff match cards with score-entry controls), one line per scheduled
// match: teams, court, time. Print button + a `.print\:hidden` /
// `@media print` pair follow the exact same convention already
// established for the payroll period preview's own print view.
export function ScoresheetView({
  tournamentId,
  categoryId,
  categoryName,
  tournamentName,
  matches,
  defaultDate,
  shownOnTv,
  upcomingKnockout,
  wildcards,
  courts,
  stageOptions,
}: ScoresheetViewProps) {
  const { byTime, groups } = buildGroups(matches);
  // Owner report (2026-12-05): "after choosing court 1, the court1 still
  // appears in the second match." A choice only reaches the TV once Save
  // is pressed, so until then the other rows had no way to know about
  // it. Each row now reports what it has picked but not yet saved, and
  // the other rows stop offering that court (or Next up / After that /
  // Then box) straight away.
  const [unsavedPicks, setUnsavedPicks] = useState<Record<string, string>>({});
  const reportPick = useCallback((matchId: string, value: string | null) => {
    setUnsavedPicks((current) => {
      const next = { ...current };
      if (value === null) {
        delete next[matchId];
      } else {
        next[matchId] = value;
      }
      return next;
    });
  }, []);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link
          href={`/dashboard/tournaments/${tournamentId}/categories/${categoryId}`}
          className="text-primary text-sm underline underline-offset-2"
        >
          ← Back to category
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          {/* Owner request (2026-12-05): "add button here also to show
              on tv on/off. basically the organizer will just open the
              scoresheet." The same switch as on the tournament page. */}
          <label className="flex items-center gap-2 text-sm font-medium">
            <span>{shownOnTv ? "Showing on TV" : "Hidden from TV"}</span>
            <CategoryTvToggle
              tournamentId={tournamentId}
              categoryId={categoryId}
              categoryName={categoryName}
              visible={shownOnTv}
            />
          </label>
          <Button type="button" variant="outline" onClick={() => window.print()}>
            <Printer className="mr-1.5 size-4" />
            Print
          </Button>
        </div>
      </div>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{categoryName}</h1>
        <p className="text-muted-foreground text-sm">
          {tournamentName} · Scoresheet · Court assignments
        </p>
      </div>

      {matches.length === 0 ? (
        <p className="text-muted-foreground text-sm">No scheduled matches right now.</p>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-2">
              {group.heading ? <h2 className="text-lg font-medium">{group.heading}</h2> : null}
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="py-1.5 pr-3 text-left font-medium">
                      {byTime ? "Bracket" : "Round"}
                    </th>
                    <th className="py-1.5 text-left font-medium">Team 1</th>
                    <th className="py-1.5 text-center font-medium">Score</th>
                    <th className="py-1.5 text-left font-medium">Team 2</th>
                    <th className="py-1.5 text-center font-medium">Score</th>
                    <th className="py-1.5 text-left font-medium print:hidden">Time</th>
                    <th className="py-1.5 text-left font-medium">Court</th>
                  </tr>
                </thead>
                <tbody>
                  {group.matches.map((match) => (
                    <ScoresheetRow
                      // Remounts when the time changes, so the time box
                      // always starts from the saved value.
                      key={`${match.id}-${match.time}`}
                      showBracket={byTime}
                      defaultDate={defaultDate}
                      pickedElsewhere={Object.entries(unsavedPicks)
                        .filter(([matchId]) => matchId !== match.id)
                        .map(([, value]) => value)}
                      onPick={reportPick}
                      tournamentId={tournamentId}
                      categoryId={categoryId}
                      match={match}
                      courts={courts}
                      stageOptions={stageOptions}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {/* Owner request (2026-12-05): the knockout rounds carry on here.
          Until a round's matches exist it is shown in words — "1st in
          Bracket A v Wildcard 1" — with its estimated time; the system
          creates the matches, with the real names and a court dropdown,
          as soon as the round before is finished. */}
      {upcomingKnockout.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-medium">Knockout rounds to come</h2>
          <p className="text-muted-foreground text-sm print:hidden">
            These appear above as real matches, with the team names, by themselves: the first round
            when every elimination match is finished, each later round when the one before it is
            decided. Refresh this page to see them.
          </p>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b">
                <th className="w-32 py-1.5 text-left font-medium">Time (est.)</th>
                <th className="w-44 py-1.5 text-left font-medium">Match</th>
                <th className="py-1.5 text-left font-medium">Teams</th>
              </tr>
            </thead>
            <tbody>
              {upcomingKnockout.map((row) => (
                <tr key={row.label} className="border-b">
                  <td className="py-2 tabular-nums">{row.time}</td>
                  <td className="py-2 font-medium">{row.label}</td>
                  <td className="text-muted-foreground py-2">{row.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {wildcards ? (
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-medium">Wildcards</h2>
          {wildcards}
        </div>
      ) : null}

      <style>{`
        @media print {
          nav, header, .print\\:hidden {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}

// Owner request (2026-08-11): "remove this and put it on other tabs.
// the schedule. it shouldnt conflict with the score cards" — court
// assignment lives here now instead of on the score-entry match card.
// Each row keeps its own local court state (same shape match-card.tsx
// used to have) so editing one match never touches another's unsaved
// input. The editor is print:hidden; a plain-text duplicate of the same
// court (hidden on screen, shown only on print) is what actually
// prints, so the printed sheet stays a clean line, not a form control.
// Owner request (2026-08-15): "remove the scheduling. i dont need it.
// all games doesnt have real schedule" — dropped the scheduledAt time
// input entirely; court assignment alone is what's left. scheduleMatch
// still technically accepts a scheduledAt (Match.scheduledAt stays in
// the schema, untouched — no migration, nothing reads it once this form
// stops sending it), just nothing here calls it anymore.
function ScoresheetRow({
  tournamentId,
  categoryId,
  match,
  showBracket,
  defaultDate,
  pickedElsewhere,
  onPick,
  courts,
  stageOptions,
}: {
  tournamentId: string;
  categoryId: string;
  match: ScoresheetMatch;
  showBracket: boolean;
  defaultDate: string;
  // Courts and staging boxes other rows have picked but not saved yet.
  pickedElsewhere: string[];
  onPick: (matchId: string, value: string | null) => void;
  courts: ScoresheetCourtOption[];
  stageOptions: ScoresheetStageOption[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [selected, setSelected] = useState<string>(
    match.courtId ?? match.stagedSlot ?? NO_COURT_VALUE,
  );

  // A court already occupied by ANOTHER match is hidden from the
  // dropdown ("remove the court 1 if it is filled already"); this row's
  // own current court always stays offered. Same treatment for a
  // staging slot already taken by another match ("next up and others
  // are not filtered out after using it").
  // A row that goes away (its match started, or it moved to another time
  // block) takes its unsaved choice with it, so it cannot keep a court
  // hidden from the others.
  useEffect(() => () => onPick(match.id, null), [match.id, onPick]);
  const saved = match.courtId ?? match.stagedSlot ?? NO_COURT_VALUE;
  const isDirty = selected !== saved;
  const availableCourts = courts.filter(
    (court) =>
      (court.occupiedByMatchId === null || court.occupiedByMatchId === match.id || court.inPlay) &&
      !pickedElsewhere.includes(court.id),
  );
  const isLocked = (court: ScoresheetCourtOption) => court.inPlay && court.id !== match.courtId;
  const availableStageOptions = stageOptions.filter(
    (option) =>
      (option.occupiedByMatchId === null || option.occupiedByMatchId === match.id) &&
      !pickedElsewhere.includes(option.value),
  );
  const isStageOption = stageOptions.some((option) => option.value === selected);

  function selectedLabel(): string {
    if (selected === NO_COURT_VALUE) return "No court";
    const stageOption = stageOptions.find((option) => option.value === selected);
    if (stageOption) return stageOption.label;
    return courts.find((court) => court.id === selected)?.name ?? "No court";
  }

  // Owner request (2026-12-04): "can every match have an option to edit
  // the time." Only the hour is typed; the match stays on its own day
  // (or, with no time yet, the day the category plays). Saved when the
  // box is left; emptying it clears the time. Same action as the Match
  // times list on the tournament page.
  const savedClock = match.time.slice(11, 16);
  const [clock, setClock] = useState(savedClock);
  function saveTime() {
    if (clock === savedClock) return;
    startTransition(async () => {
      const date = match.time ? match.time.slice(0, 10) : defaultDate;
      const result = await setMatchTimeAction(
        tournamentId,
        match.id,
        clock ? `${date}T${clock}` : "",
      );
      if (result.error) {
        toast.error(result.error);
        setClock(savedClock);
        return;
      }
      toast.success(clock ? "Time saved." : "Time cleared.");
      router.refresh();
    });
  }

  function handleSave() {
    startTransition(async () => {
      // Owner report (2026-08-15), LIVE during the tournament: "make
      // sure that everytime i click on no court it will clear it up and
      // the courts will be usable again" — courtId: null (not
      // undefined) is what actually clears the court; Prisma treats
      // undefined as "leave unchanged," so the old undefined here
      // silently never cleared anything (see scheduleMatchSchema's own
      // comment).
      const result = isStageOption
        ? await stageMatchAction(tournamentId, categoryId, match.id, {
            slot: selected as "NEXT_UP" | "AFTER_THAT" | "THEN",
          })
        : await scheduleMatchAction(tournamentId, categoryId, match.id, {
            courtId: selected === NO_COURT_VALUE ? null : selected,
          });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      onPick(match.id, null);
      toast.success(isStageOption ? "Match staged." : "Match scheduled.");
      router.refresh();
    });
  }

  // Owner request (2026-08-15): "add here announce button. to repeat it
  // incase they did not hear it the first time" — re-fires the same
  // scheduleMatch call with the match's CURRENTLY SAVED court (not
  // whatever's newly picked but unsaved in the dropdown above), which
  // re-bumps announcementRequestedAt and re-triggers the TV's TTS. Only
  // meaningful once a match is actually on a real court.
  function handleAnnounce() {
    if (!match.courtId) return;
    startTransition(async () => {
      const result = await scheduleMatchAction(tournamentId, categoryId, match.id, {
        courtId: match.courtId!,
      });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("Announcement repeated.");
    });
  }

  return (
    <tr className="border-b">
      <td className="py-2 pr-2">
        {match.stageLabel ? (
          <span className="font-semibold">{match.stageLabel}</span>
        ) : showBracket ? (
          (match.poolLabel ?? "—")
        ) : (
          (match.round ?? "—")
        )}
      </td>
      <td className="py-2">{match.team1Name}</td>
      <td className="py-2">
        <span className="inline-block w-16 border-b border-dotted">&nbsp;</span>
      </td>
      <td className="py-2">{match.team2Name}</td>
      <td className="py-2">
        <span className="inline-block w-16 border-b border-dotted">&nbsp;</span>
      </td>
      <td className="py-2 pr-2 print:hidden">
        <input
          type="time"
          aria-label={`Start time for ${match.team1Name} versus ${match.team2Name}`}
          value={clock}
          disabled={isPending}
          onChange={(event) => setClock(event.target.value)}
          onBlur={saveTime}
          className="border-input bg-background h-8 rounded-md border px-2 text-xs"
        />
      </td>
      <td className="py-2">
        <span className="hidden print:inline">{match.courtName ?? "—"}</span>
        <div className="flex flex-wrap items-center gap-1.5 print:hidden">
          <Select
            value={selected}
            onValueChange={(value) => {
              if (!value) return;
              setSelected(value);
              onPick(match.id, value === saved || value === NO_COURT_VALUE ? null : value);
            }}
          >
            <SelectTrigger className="h-8 w-32 text-xs">
              <SelectValue>{selectedLabel()}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_COURT_VALUE}>No court</SelectItem>
              {availableCourts.map((court) => (
                <SelectItem key={court.id} value={court.id} disabled={isLocked(court)}>
                  {court.name}
                  {isLocked(court) ? " · playing" : ""}
                </SelectItem>
              ))}
              {availableStageOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Green while there is a choice waiting: nothing goes to the
              TV until this is pressed. */}
          <Button
            type="button"
            size="sm"
            variant={isDirty ? "default" : "outline"}
            disabled={isPending}
            onClick={handleSave}
          >
            Save
          </Button>
          {isDirty ? (
            <span className="text-xs font-medium text-amber-500">Not saved yet</span>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isPending || !match.courtId}
            onClick={handleAnnounce}
            title="Repeat the TV announcement for this match"
          >
            <Megaphone className="size-3.5" />
          </Button>
        </div>
      </td>
    </tr>
  );
}
