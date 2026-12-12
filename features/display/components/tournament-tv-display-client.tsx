"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Logo } from "@/components/shared/logo";
import { createAnnouncementRepeater } from "@/features/display/lib/announcement-repeater";
import { cn } from "@/lib/utils";
import { pickNextUp } from "@/features/display/lib/tournament-tv-next-up";
import {
  buildTvSlides,
  TV_BOARD_SLIDE_MS,
  TV_COURTS_SLIDE_MS,
} from "@/features/display/lib/tournament-tv-slides";
import {
  ResultRow,
  TournamentTvBoardSlide,
} from "@/features/display/components/tournament-tv-board-slide";
import type {
  TournamentDisplayData,
  TournamentDisplayMatch,
  TournamentDisplayResult,
} from "@/services/display/tournament-display.service";

// Every match the service returns, across every court's queue plus the
// not-yet-scheduled bucket — used for the announcement token diff and
// for the "any matches at all?" empty state, now that the data isn't
// one flat array anymore (owner request, 2026-08-15: real per-court
// queues, not just a single match per court).
// Scroll layout: reading speed of the lower panel, and the short pause
// before it starts moving when the page first opens.
const TV_SCROLL_PX_PER_SECOND = 45;
const TV_SCROLL_START_HOLD_MS = 4_000;

// How long a just-finished match's result takes over the screen.
const RESULT_FLASH_MS = 12_000;

function flattenMatches(data: TournamentDisplayData): TournamentDisplayMatch[] {
  return [...data.courts.flatMap((court) => court.matches), ...data.unscheduled, ...data.staged];
}

// Tournament twin of tv-display-client.tsx — same poll-loop/speech-queue/
// token-diff architecture, trimmed to what a tournament actually needs:
// no game timer/countdown (a match has no fixed target duration the way
// an Open Play game or a court booking does), no wake-lock CSS module
// port (fresh Tailwind markup instead, no existing reference design to
// port here). Own localStorage key for muting — a separate kiosk screen,
// muting this one must not silently mute the Open Play TV or vice versa.

const RETRY_INTERVAL_MS = 5_000;
const RELOAD_AFTER_MS = 6 * 60 * 60 * 1000;
const ANNOUNCEMENT_REPEAT_GAP_MS = 6_000;
const ANNOUNCEMENTS_MUTED_STORAGE_KEY = "tourtv-announcements-muted";

function matchAnnouncementToken(match: TournamentDisplayMatch): string | null {
  return match.announcementRequestedAt;
}

// Same natural-list phrasing as tv-display-client.tsx's joinNamesForSpeech
// — duplicated, not imported, so the two kiosk displays stay independent
// (see this file's own top comment).
function joinNamesForSpeech(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return `${names[0]} and ${names[1]}`;
}

// Same formatters as tv-display-client.tsx's own clock (owner request,
// 2026-08-15: "i want it to be the same as /tv").
const clockFormatter = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
// A match's estimated start, in venue time whatever the TV box's own
// clock zone is.
const matchTimeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

function matchTime(match: TournamentDisplayMatch): string | null {
  return match.scheduledAt ? matchTimeFormatter.format(new Date(match.scheduledAt)) : null;
}

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "short",
  day: "numeric",
});

// Owner request (2026-08-15): "can the voice announcement read the
// complete names as well?" — reads match.team1/team2.names as-is now
// (already full names since tournament-display.service.ts's own
// shortDisplayName stopped abbreviating, see that file's comment),
// no longer trimmed down to bare first names for speech.
export function formatMatchAnnouncement(match: TournamentDisplayMatch): string {
  const team1 = joinNamesForSpeech(match.team1.names);
  const team2 = joinNamesForSpeech(match.team2.names);
  // courtName is only ever null for an unscheduled match, which can
  // never have a real announcementRequestedAt token in the first place
  // (scheduleMatch is what stamps it, and that always sets a court at
  // the same time) — this guard is just for the type, not a real case.
  if (!team1 || !team2 || !match.courtName) return "";
  return `Attention: ${team1}, versus ${team2}, please proceed to ${match.courtName}.`;
}

export function TournamentTvDisplayClient({
  initialData,
  announcementRepeatCount,
  announcementVoice,
  refreshIntervalSeconds,
  layout = "slides",
  audience = false,
}: {
  initialData: TournamentDisplayData;
  announcementRepeatCount: number;
  announcementVoice: { name: string; lang: string } | null;
  refreshIntervalSeconds: number;
  // "slides" (the default): the screen takes turns. "scroll": one long
  // page that glides from top to bottom and returns to the top, like the
  // phone page — owner request (2026-12-04), reached at /tourtv?view=scroll
  // so the two can be compared on the real TV.
  layout?: "slides" | "scroll";
  // The public copy of the screen (/illcity/live), opened by spectators
  // on their own phones and laptops: it never speaks, needs no "Start
  // display" tap, and has no announcements switch. The venue TV does
  // not set this.
  audience?: boolean;
}) {
  const [data, setData] = useState(initialData);
  const [reconnecting, setReconnecting] = useState(false);
  const [started, setStarted] = useState(audience);
  const [announcementsMuted, setAnnouncementsMutedState] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  // Live clock in the header — same pattern as tv-display-client.tsx's
  // own `now` state (owner request, 2026-08-15: "i want it to be the
  // same as /tv").
  const [now, setNow] = useState(() => Date.now());

  // Owner request (2026-12-02): "we only have 1 tv and small 1 … i want
  // that it be alternate with the brackets and the points system." The
  // screen takes turns: the courts, then standings/matches boards, with
  // the courts coming back between every two boards (see
  // tournament-tv-slides.ts). `slideTurn` restarts the timer when an
  // announcement forces the courts back on screen.
  const [slideIndex, setSlideIndex] = useState(0);
  const [slideTurn, setSlideTurn] = useState(0);
  const slides = useMemo(
    () =>
      buildTvSlides(data.boards ?? [], data.recentResults ?? [], {
        scheduleByTime: layout === "scroll",
      }),
    [data.boards, data.recentResults, layout],
  );

  // Owner request (2026-12-02): "once the game is finished, it flashes
  // in the screen." A result the TV hasn't seen before takes over the
  // whole screen for a few seconds, one at a time. Results that were
  // already final when the page loaded are "seen" from the start, so
  // turning the TV on never replays old matches. No voice — the speaker
  // is for calling teams to a court.
  const seenResultIdsRef = useRef<Set<string>>(
    new Set((initialData.recentResults ?? []).map((result) => result.id)),
  );
  const [resultFlashQueue, setResultFlashQueue] = useState<TournamentDisplayResult[]>([]);
  const flashingResult = resultFlashQueue[0] ?? null;
  const flashingResultId = flashingResult?.id ?? null;
  useEffect(() => {
    if (!flashingResultId) {
      return;
    }
    const id = setTimeout(() => setResultFlashQueue((queue) => queue.slice(1)), RESULT_FLASH_MS);
    return () => clearTimeout(id);
  }, [flashingResultId]);
  const slide = slides[slideIndex % slides.length];

  // Keyed on the slide COUNT and the current slide's kind, not on
  // `slides` itself: every poll (and every live point) hands back a new
  // array, and restarting the timer each time would keep the screen from
  // ever turning.
  const slideCount = slides.length;
  const slideKind = slide.kind;
  useEffect(() => {
    if (slideCount <= 1 || layout === "scroll") {
      return;
    }
    const id = setTimeout(
      () => setSlideIndex((index) => (index + 1) % slideCount),
      slideKind === "courts" ? TV_COURTS_SLIDE_MS : TV_BOARD_SLIDE_MS,
    );
    return () => clearTimeout(id);
  }, [slideCount, slideKind, slideIndex, slideTurn, layout]);

  // Scroll layout. Owner (2026-12-04): "the scrolling doesnt end. it
  // should be continuous" — so it is one endless loop, like a ticker:
  // the whole page is drawn twice, one copy under the other, and the
  // moment the first copy has gone by the position steps back by exactly
  // one copy's height. Both copies look the same, so nothing jumps and
  // it never stops at a bottom.
  //
  // Owner request (2026-12-05): "why dont we divide it into 3 courts then
  // below that is up next and so on then it will be steady and the one
  // who scrolls down repeatively are the schedules and other info." So
  // only the lower panel scrolls; the courts and Next up never move, and
  // a team called to a court needs no jump back to see it.
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollCopyRef = useRef<HTMLDivElement>(null);
  // Owner report (2026-12-05): "why is the latest results keep on
  // repeating in the display." With little to show (every category
  // switched off the TV left only Latest results), the second copy that
  // makes the loop seamless sat right under the first, so the same four
  // results were on screen twice, scrolling round and round. The second
  // copy is only drawn — and the panel only scrolls — when one copy is
  // taller than the panel. Otherwise the content just sits still.
  const scrollFirstRef = useRef<HTMLDivElement>(null);
  const [scrollNeedsLoop, setScrollNeedsLoop] = useState(false);
  useEffect(() => {
    if (layout !== "scroll") {
      return;
    }
    const measure = () => {
      const panel = scrollRef.current;
      const first = scrollFirstRef.current;
      const needs = !!panel && !!first && first.offsetHeight > panel.clientHeight;
      setScrollNeedsLoop(needs);
      if (!needs && panel) {
        panel.scrollTop = 0;
      }
    };
    measure();
    const id = window.setInterval(measure, 2_000);
    window.addEventListener("resize", measure);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("resize", measure);
    };
  }, [layout]);
  const scrollPausedRef = useRef(false);
  useEffect(() => {
    scrollPausedRef.current = flashingResultId !== null;
  }, [flashingResultId]);
  useEffect(() => {
    if (layout !== "scroll") {
      return;
    }
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    element.scrollTop = 0;
    let position = 0;
    const holdUntil = performance.now() + TV_SCROLL_START_HOLD_MS;
    let last = performance.now();
    const id = window.setInterval(() => {
      const nowMs = performance.now();
      const elapsed = nowMs - last;
      last = nowMs;
      // Where the second copy starts = the height of one full loop. No
      // second copy (no schedules or standings yet): nothing to scroll.
      const loop = scrollCopyRef.current?.offsetTop ?? 0;
      // Stands still under a final score, and carries on from the same
      // place afterwards.
      if (loop <= 0 || nowMs < holdUntil || scrollPausedRef.current) {
        return;
      }
      position += (TV_SCROLL_PX_PER_SECOND * elapsed) / 1000;
      if (position >= loop) {
        position -= loop;
      }
      element.scrollTop = position;
    }, 40);
    return () => window.clearInterval(id);
  }, [layout]);

  const containerRef = useRef<HTMLDivElement>(null);
  const mountedAtRef = useRef(Date.now());
  const dataRef = useRef(data);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  // Seeded from initialData, not empty — the first live poll only
  // announces a genuinely NEW court assignment relative to what's
  // already on screen at load, not every match already on a court when
  // the TV was turned on. Same pattern as tv-display-client.tsx.
  const previousTokensRef = useRef<Record<string, string>>(
    Object.fromEntries(
      flattenMatches(initialData)
        .map((match) => [match.id, matchAnnouncementToken(match)] as const)
        .filter((entry): entry is [string, string] => entry[1] !== null),
    ),
  );
  const speechQueueRef = useRef<string[]>([]);
  const isSpeakingRef = useRef(false);
  const mutedRef = useRef(false);
  const resolvedVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const announcementRepeatCountRef = useRef(announcementRepeatCount);

  useEffect(() => {
    announcementRepeatCountRef.current = announcementRepeatCount;
  }, [announcementRepeatCount]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const supported = typeof window !== "undefined" && "speechSynthesis" in window;
    setSpeechSupported(supported);
    const stored = window.localStorage.getItem(ANNOUNCEMENTS_MUTED_STORAGE_KEY);
    const initialMuted = audience || stored === "true";
    mutedRef.current = initialMuted;
    setAnnouncementsMutedState(initialMuted);
  }, [audience]);

  useEffect(() => {
    if (!announcementVoice || typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    function resolveVoice() {
      const match = window.speechSynthesis
        .getVoices()
        .find(
          (candidate) =>
            candidate.name === announcementVoice!.name &&
            candidate.lang === announcementVoice!.lang,
        );
      if (match) {
        resolvedVoiceRef.current = match;
      }
    }
    resolveVoice();
    window.speechSynthesis.addEventListener("voiceschanged", resolveVoice);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", resolveVoice);
  }, [announcementVoice]);

  const processSpeechQueue = useCallback(() => {
    if (isSpeakingRef.current) return;
    const next = speechQueueRef.current.shift();
    if (!next) return;
    isSpeakingRef.current = true;
    const utterance = new SpeechSynthesisUtterance(next);
    utterance.rate = 0.95;
    if (resolvedVoiceRef.current) {
      utterance.voice = resolvedVoiceRef.current;
    }
    utterance.onend = () => {
      isSpeakingRef.current = false;
      processSpeechQueue();
    };
    utterance.onerror = () => {
      isSpeakingRef.current = false;
      processSpeechQueue();
    };
    window.speechSynthesis.speak(utterance);
  }, []);

  const enqueueAnnouncement = useCallback(
    (text: string) => {
      if (
        !text ||
        mutedRef.current ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        return;
      }
      speechQueueRef.current.push(text);
      processSpeechQueue();
    },
    [processSpeechQueue],
  );

  const announcementRepeater = useMemo(
    () =>
      createAnnouncementRepeater({
        speak: (text) => enqueueAnnouncement(text),
        gapMs: ANNOUNCEMENT_REPEAT_GAP_MS,
        getRepeatCount: () => announcementRepeatCountRef.current,
      }),
    [enqueueAnnouncement],
  );

  const scheduleAnnouncement = useCallback(
    (match: TournamentDisplayMatch) => {
      const text = formatMatchAnnouncement(match);
      if (!text) return;
      announcementRepeater.schedule(text);
      // A team being called must be able to SEE its court while it is
      // read out — back to the courts, with a fresh full turn.
      setSlideIndex(0);
      setSlideTurn((turn) => turn + 1);
    },
    [announcementRepeater],
  );

  function toggleAnnouncementsMuted() {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setAnnouncementsMutedState(next);
    window.localStorage.setItem(ANNOUNCEMENTS_MUTED_STORAGE_KEY, String(next));
    if (next && typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      speechQueueRef.current = [];
      isSpeakingRef.current = false;
      announcementRepeater.cancelPending();
    }
  }

  useEffect(() => {
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;
    const pollIntervalMs = refreshIntervalSeconds * 1000;

    async function poll() {
      try {
        const response = await fetch("/api/tournament-display", { cache: "no-store" });
        if (!response.ok) {
          throw new Error(`Unexpected status ${response.status}`);
        }
        const json = (await response.json()) as TournamentDisplayData;
        if (cancelled) return;

        for (const match of flattenMatches(json)) {
          const token = matchAnnouncementToken(match);
          const previousToken = previousTokensRef.current[match.id];
          if (token && token !== previousToken) {
            scheduleAnnouncement(match);
          }
          if (token) {
            previousTokensRef.current[match.id] = token;
          } else {
            delete previousTokensRef.current[match.id];
          }
        }

        // Oldest first, so two matches ending together flash in the
        // order they finished.
        const fresh = (json.recentResults ?? [])
          .filter((result) => !result.beyondLatest && !seenResultIdsRef.current.has(result.id))
          .reverse();
        if (fresh.length > 0) {
          fresh.forEach((result) => seenResultIdsRef.current.add(result.id));
          setResultFlashQueue((queue) => [...queue, ...fresh]);
        }

        setData(json);
        setReconnecting(false);
        timeoutId = setTimeout(poll, pollIntervalMs);
      } catch {
        if (cancelled) return;
        setReconnecting(true);
        timeoutId = setTimeout(poll, RETRY_INTERVAL_MS);
      }
    }

    timeoutId = setTimeout(poll, pollIntervalMs);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      announcementRepeater.cancelPending();
    };
  }, [scheduleAnnouncement, announcementRepeater, refreshIntervalSeconds]);

  const acquireWakeLock = useCallback(async () => {
    try {
      if ("wakeLock" in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
      }
    } catch {
      // Not fatal — same as tv-display-client.tsx's own acquireWakeLock.
    }
  }, []);

  useEffect(() => {
    function onVisibilityChange() {
      if (started && document.visibilityState === "visible") {
        void acquireWakeLock();
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [started, acquireWakeLock]);

  // Auto-reload every 6h to pick up deploys — no "ending soon" guard to
  // check (unlike Open Play's countdown-aware version), a tournament
  // match has no fixed end time to avoid interrupting.
  useEffect(() => {
    const id = setInterval(() => {
      if (Date.now() - mountedAtRef.current < RELOAD_AFTER_MS) return;
      window.location.reload();
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  async function handleStart() {
    setStarted(true);
    try {
      await containerRef.current?.requestFullscreen?.();
    } catch {
      // Some browsers/OSes deny fullscreen outright — still works windowed.
    }
    await acquireWakeLock();
  }

  return (
    <div
      ref={containerRef}
      // The scroll layout keeps the header and margins small: the venue
      // TV is a 32-inch (owner, 2026-12-05), and every pixel saved up
      // here goes to the courts and the scrolling panel.
      className={cn(
        "bg-navy-900 text-bone relative flex h-dvh flex-col overflow-hidden",
        layout === "scroll" ? "gap-3 p-4" : "gap-6 p-8",
      )}
    >
      {!started && (
        <div className="bg-navy-900/95 absolute inset-0 z-10 flex items-center justify-center">
          <button
            type="button"
            onClick={handleStart}
            className="bg-green text-navy-900 rounded-full px-8 py-4 text-xl font-bold tracking-wide uppercase"
          >
            Start display
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* Owner request (2026-08-15): "use their logo... emphasize the
            logo of the tournament itself" but "we can still put the
            courtroom somewhere" — The Courtroom stays present (small,
            secondary) while the organizer's own uploaded logo (bigger,
            leading) is the one that reads first. Falls back to the
            plain-text heading whenever the feed spans more than one
            tournament (or none) — tournamentLogoUrl/tournamentName are
            only ever set when every match on screen belongs to the same
            one, see tournament-display.service.ts's own comment. */}
        <div className="flex items-center gap-4">
          {data.tournamentLogoUrl ? (
            // A fixed-height, wider-than-tall box (not a square) —
            // organizer logos are commonly wide banner wordmarks (a
            // real one confirmed this: ~3:1), and object-contain inside
            // a square would shrink one down to an unreadable sliver.
            // Still centers/contains a genuinely square logo fine too.
            <div
              className={cn("relative shrink-0", layout === "scroll" ? "h-12 w-40" : "h-20 w-64")}
            >
              <Image
                src={data.tournamentLogoUrl}
                alt={data.tournamentName ?? "Tournament logo"}
                fill
                className="object-contain object-left"
                unoptimized
                priority
              />
            </div>
          ) : null}
          <h1 className="font-display text-[clamp(28px,4vw,44px)] leading-none font-extrabold uppercase">
            {data.tournamentName ?? "Tournament — Now Playing"}
          </h1>
        </div>

        {/* Owner request (2026-12-11): "put this logo on the right side.
            quite awkward its not really in the center. maybe before the
            time and date" — The Courtroom's logo sits with the clock,
            just before it, instead of floating between the title and
            the clock. */}
        <div className="flex items-center gap-5">
          {/* Owner request (2026-12-11): "can u make the logo larger" —
              as tall as the clock block beside it on the scrolling
              screen too; the negative margin keeps the header from
              growing and pushing the courts down. */}
          <Logo size="2xl" className={cn("opacity-70", layout === "scroll" && "-my-3")} />
          {/* Owner request (2026-08-15): clock stacked on top, status
              line underneath, in one right-aligned column. */}
          <div className="text-right">
            <b className="font-display block text-[clamp(24px,3.5vw,36px)] leading-none font-extrabold">
              {clockFormatter.format(now)}
            </b>
            <span className="text-slate block font-mono text-xs tracking-[0.2em] uppercase">
              {dateFormatter.format(now)}
            </span>
            <span
              className={cn(
                "font-display block text-[1.4vh] font-light tracking-[0.14em] uppercase",
                reconnecting ? "text-warning" : "text-slate",
              )}
            >
              {reconnecting ? "Reconnecting…" : `Live · Updates every ${refreshIntervalSeconds}s`}
            </span>
          </div>
        </div>
      </div>

      {/* Owner request (2026-08-15): "the list of players that are not
          playing shouldnt be visible in the tv. only those who will
          play or playing needs to be on display" — the unscheduled
          bucket is still fetched (courtsDisplayService still returns
          it, still useful for a future combined match-card reference
          view), just never rendered here. Reversal of the earlier
          "show every match" ask specifically for the AUDIENCE-facing TV
          — a long list of who hasn't been called yet isn't useful to
          someone watching the venue screen, only who's on court or
          queued up next. */}
      {layout === "scroll" ? (
        <>
          {/* Steady top: the courts side by side, then Next up. */}
          <div
            className="grid shrink-0 grid-cols-1 gap-3 sm:[grid-template-columns:repeat(var(--courts),minmax(0,1fr))]"
            style={{ "--courts": Math.max(1, data.courts.length) } as React.CSSProperties}
          >
            {data.courts.map((court) => (
              <CourtColumn
                key={court.courtName}
                courtName={court.courtName}
                matches={court.matches}
              />
            ))}
          </div>
          <div className="shrink-0">
            <NextUpRow
              staged={data.staged}
              unscheduled={data.unscheduled.filter((match) => !match.hiddenOnTv)}
            />
          </div>
          {/* The only part that moves: results, standings, schedules.
              Its wrapper is also where a final score flashes (owner
              request, 2026-12-05): "it will just flash … in the center
              of the half of the remaining space after the next up" — the
              courts and Next up stay in view while it does. */}
          <div className="relative flex min-h-0 flex-1 flex-col">
            {flashingResult ? (
              <div className="bg-navy-900 border-coral absolute inset-0 z-[5] flex flex-col items-center justify-center gap-2 rounded-2xl border-2 p-4">
                <div className="flex w-full max-w-4xl flex-col gap-2 2xl:[zoom:1.5]">
                  <span className="font-display text-coral animate-pulse text-center text-[30px] leading-none font-extrabold uppercase">
                    Final score
                  </span>
                  <ResultRow result={flashingResult} size="md" />
                </div>
              </div>
            ) : null}
            <div
              ref={scrollRef}
              className="border-line relative min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto border-t pt-4"
            >
              {/* Drawn twice so the scroll can loop without a visible jump
                (see the scroll effect). The second copy is a picture of
                the first for sighted viewers only. */}
              {(slides.length > 1 ? (scrollNeedsLoop ? [0, 1] : [0]) : []).map((copy) => (
                <div
                  key={copy}
                  ref={copy === 1 ? scrollCopyRef : scrollFirstRef}
                  aria-hidden={copy === 1}
                  className="flex flex-col gap-6 pb-6"
                >
                  {slides.map((entry, index) =>
                    entry.kind === "courts" ? null : (
                      <div key={index} className="flex shrink-0 flex-col">
                        <TournamentTvBoardSlide slide={entry} compact />
                      </div>
                    ),
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : slide.kind !== "courts" ? (
        <TournamentTvBoardSlide slide={slide} />
      ) : data.courts.length === 0 ? (
        <p className="text-slate text-lg">No matches right now.</p>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            {data.courts.map((court) => (
              <CourtCard
                key={court.courtName}
                courtName={court.courtName}
                matches={court.matches}
              />
            ))}
          </div>
          <NextUpRow
            staged={data.staged}
            unscheduled={data.unscheduled.filter((match) => !match.hiddenOnTv)}
          />
        </>
      )}

      {/* The slides layout (/tourtv) still gives the whole screen to a
          final score; the scroll layout shows it in its lower panel. */}
      {flashingResult && layout === "slides" ? (
        <div className="bg-navy-900 absolute inset-0 z-[5] flex flex-col justify-center gap-6 p-12">
          <span className="font-display text-coral animate-pulse text-[64px] leading-none font-extrabold uppercase">
            Final score
          </span>
          <ResultRow result={flashingResult} size="lg" />
        </div>
      ) : null}

      {slides.length > 1 && layout === "slides" ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
          {slides.map((entry, index) => (
            <span
              key={index}
              className={cn(
                "h-1.5 rounded-full",
                index === slideIndex % slides.length ? "bg-green w-6" : "bg-slate/40 w-1.5",
              )}
            />
          ))}
        </div>
      ) : null}

      {speechSupported && !audience ? (
        <button
          type="button"
          onClick={toggleAnnouncementsMuted}
          aria-pressed={!announcementsMuted}
          className="border-line fixed right-6 bottom-6 rounded-full border px-4 py-2 text-sm"
        >
          {announcementsMuted ? "Announcements off" : "Announcements on"}
        </button>
      ) : null}
    </div>
  );
}

// The badge for whichever match is first in this court's queue — only
// that slot is ever "In progress"/"Up now"; anything queued behind it
// shows as the smaller "Next up" line inside CourtRow instead of its
// own badge.
function queueBadge(match: TournamentDisplayMatch): { label: string; tone: "now" | "next" } {
  return match.status === "IN_PROGRESS"
    ? { label: "In progress", tone: "now" }
    : { label: "Up now", tone: "next" };
}

// Owner request (2026-08-15): "1 team per line" — the main court box
// (size "lg") stacks each team on its own full line instead of
// squeezing both onto one "vs" line, so a complete (non-abbreviated)
// name always has room. NextUpRow's small side boxes (size "sm") stay
// compact and inline — there isn't room to stack there and the owner's
// "fill this space" complaint was about the big court boxes, not those.
// Owner request (2026-08-15): "just make 1 team a 1 liner only" then
// "now it wont fit on the screen. can it auto adjust?" — a JS
// ResizeObserver + CSS transform-scale approach was tried and reverted
// (2026-08-15) after it caused a visible flicker (its effect re-ran on
// every parent render, including the header clock ticking every
// second, briefly resetting the scale) and, in a later iteration, text
// disappearing entirely — too fragile to keep patching live. Settled on
// a plain CSS-only approach instead: a smaller fixed font size (proven
// to fit 3 stacked full-width rows even with long full names) plus
// `overflow-hidden`+`text-ellipsis` as a hard backstop so a name that's
// STILL too long truncates cleanly with "…" — never overflows, never
// disappears, no JS timing to get wrong.
function TeamsLine({ match, size }: { match: TournamentDisplayMatch; size: "lg" | "sm" }) {
  if (size === "sm") {
    // Owner request (2026-08-15): "in the next up and so on. can we put
    // the vs and the 2nd team on the 2nd line" — same 2-line pattern as
    // the main court boxes (team1 alone, "vs" folded onto team2's own
    // line) instead of squeezing all three onto one inline line here.
    return (
      <div className="flex w-full flex-col gap-0.5">
        <span className="block w-full max-w-full overflow-hidden text-sm leading-snug font-semibold text-ellipsis whitespace-nowrap">
          {match.team1.number ? (
            <span className="text-green mr-1.5">{match.team1.number}</span>
          ) : null}
          {match.team1.names.join(" & ")}
        </span>
        <span className="block w-full max-w-full overflow-hidden text-sm leading-snug font-semibold text-ellipsis whitespace-nowrap">
          <span className="text-slate mr-1.5 text-xs uppercase">vs</span>
          {match.team2.number ? (
            <span className="text-green mr-1.5">{match.team2.number}</span>
          ) : null}
          {match.team2.names.join(" & ")}
        </span>
      </div>
    );
  }

  // Owner report, LIVE during the actual tournament (2026-08-15): the
  // viewport-relative min(dvh,vw) sizing overflowed the box ("the text
  // names gone wild", "its over the box") — vw is relative to the WHOLE
  // screen width, not this box's own (narrower) available width, so a
  // long name at "6% of screen width" could need more room than the box
  // actually has, and the ellipsis backstop didn't reliably engage
  // either. Reverted to a plain FIXED size (no clamp/vw/dvh math) that's
  // unambiguously safe on any real screen — stability over "maximize
  // the space" while the event is live. Bumped from the initial
  // conservative 26px to 39px ("the text became too small... add half
  // the size to actual size") — still a flat value, no viewport
  // relativity, so no risk of the same overflow bug recurring. `w-full`
  // (not just max-w-full) on each span so text-overflow:ellipsis has an
  // unambiguous, definite width to truncate against as a hard backstop.
  // Owner request (2026-12-02): "also want a live score." Shown only
  // once the match is under way and has a score. The score sits in its
  // own fixed-width column at the right of each team's line, so the name
  // keeps a definite width to truncate against (same hard backstop as
  // before) and the two scores line up under each other.
  const showScore = match.status === "IN_PROGRESS" && match.scores.length > 0;
  const teams = [match.team1, match.team2] as const;
  return (
    // Owner report (2026-12-02): "score is so far away from the names" —
    // the score used to sit at the far right edge of the box. Now the
    // names and scores are one centred block: a names column only as
    // wide as the longer name, the score column right beside it. The
    // names column may still shrink (minmax(0,auto)) so the ellipsis
    // backstop keeps working for a pair too long for the box.
    <div
      className={cn(
        "grid w-full items-center justify-center gap-x-6 gap-y-1.5",
        showScore ? "grid-cols-[minmax(0,auto)_auto]" : "grid-cols-[minmax(0,auto)]",
      )}
    >
      {teams.map((team, index) => (
        <div key={index} className="contents">
          <span className="block min-w-0 overflow-hidden text-[39px] leading-tight font-bold text-ellipsis whitespace-nowrap">
            {index === 1 ? (
              <span className="text-slate mr-2 text-xs font-normal uppercase">vs</span>
            ) : null}
            {team.number ? <span className="text-green mr-2">{team.number}</span> : null}
            {team.names.join(" & ")}
          </span>
          {showScore ? (
            // Owner request (2026-12-02): "maybe different font and color
            // so it will be recognized" — the current game's score is a
            // light scoreboard tile in the heading font, right beside the
            // names. Finished games (best of 3) sit before it in grey;
            // the serving dots come after, so the tile never shifts.
            <span className="flex shrink-0 items-center gap-3 leading-none tabular-nums">
              {match.scores.slice(0, -1).map((game, gameIndex) => (
                <span key={gameIndex} className="font-display text-slate text-[26px] font-bold">
                  {game[index]}
                </span>
              ))}
              <span className="bg-bone text-navy-900 font-display min-w-[60px] rounded-lg px-2 py-0.5 text-center text-[40px] font-extrabold">
                {match.scores[match.scores.length - 1][index]}
              </span>
              <span
                className={cn(
                  // Fixed width for two dots, so nothing moves when the
                  // serve passes to the second server.
                  "w-[44px] text-left text-[20px] whitespace-nowrap",
                  match.servingTeam === index ? "text-green" : "text-transparent",
                )}
                aria-hidden="true"
              >
                {match.servingTeam === index ? (match.servingDots ?? "●") : "●"}
              </span>
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

// Owner request (2026-08-15): "the 3 boxes should be on horizontal
// display. so that the names will be more visible and the space will
// be used accordingly" — one full-width row per real court, stacked
// (always shown, even with nothing assigned yet — see
// tournament-display.service.ts's own comment on that), court label +
// badge on the left, teams laid out in the center where long doubles
// names have room to breathe, instead of the earlier 3-column
// tall-card grid which squeezed names into a narrow column. `flex-1`
// on the root — not sized to content — so the 3 rows evenly split
// whatever vertical space the parent container has, instead of
// shrink-wrapping and leaving a dead gap above NextUpRow ("fill this
// space", owner report 2026-08-15). No per-card footer here, "these 3
// boxes will be only at the bottom, not after the court [each court]"
// — the shared Next up/After that/Then row lives once, after all 3
// rows (see NextUpRow below), not repeated per row.
function CourtCard({
  courtName,
  matches,
}: {
  courtName: string;
  matches: TournamentDisplayMatch[];
}) {
  const [current] = matches;
  const badge = current ? queueBadge(current) : null;

  return (
    // No `items-center` (default items-stretch) so both the label
    // column and the content area stretch to this card's full height —
    // the label column gets its own `justify-center` (below) to stay
    // vertically centered now that it spans the taller box.
    <div className="border-green/60 bg-navy-800 flex min-h-0 flex-1 gap-6 rounded-2xl border-2 p-4">
      <div className="flex w-40 shrink-0 flex-col items-start justify-center gap-1.5">
        <span className="font-jetbrains text-lg font-extrabold tracking-widest uppercase">
          {courtName}
        </span>
        {badge ? (
          <span
            className={
              badge.tone === "now"
                ? "bg-green/15 text-green rounded-full px-2 py-0.5 text-xs font-semibold uppercase"
                : "bg-court-blue/15 text-court-blue rounded-full px-2 py-0.5 text-xs font-semibold uppercase"
            }
          >
            {badge.label}
          </span>
        ) : null}
        {/* The estimated start — only while the match is still waiting;
            once it's being played the time is no longer news. */}
        {current && current.status === "SCHEDULED" && matchTime(current) ? (
          <span className="font-jetbrains text-slate text-sm font-bold">{matchTime(current)}</span>
        ) : null}
      </div>

      <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-0.5 overflow-hidden text-center">
        {current ? (
          <>
            {/* Owner request (2026-08-15): sized up to 32px + mb-6 earlier
                tonight, then reported "it doesnt appear on our tv" — "it
                fits on my macbook but not on our own tv" (the real TV's
                actual viewport is smaller/tighter than a laptop browser
                window). With all 3 courts occupied, the taller block
                pushed past the box's available height; since this whole
                stack is vertically centered inside an overflow-hidden
                box, the category label — the first/topmost element —
                was the first thing clipped away, reading as "gone"
                rather than just cramped. Halved back down (32px→16px,
                mb-6→mb-3) to restore real headroom on the actual venue
                screen, not just what fit on a development laptop. */}
            <span className="text-slate mb-3 max-w-full overflow-hidden text-[16px] text-ellipsis whitespace-nowrap">
              {current.stageLabel ? (
                <span className="text-green font-semibold">{current.stageLabel} · </span>
              ) : null}
              {current.categoryLabel}
            </span>
            <TeamsLine match={current} size="lg" />
          </>
        ) : (
          <span className="text-green text-[clamp(32px,5vw,64px)] leading-none font-extrabold uppercase">
            Available
          </span>
        )}
      </div>
    </div>
  );
}

// Owner request (2026-12-05): "since the 1 horizontal line for court1
// is so long and the scores are quite far. why dont we divide it into 3
// courts" — one court as a narrow upright card, three side by side. In
// a narrow card the score cannot drift away from the names: each team is
// its two players (one per line) with its score tile right beside them.
// Used by the scroll layout only; /tourtv keeps the full-width rows.
//
// Fixed px with an ellipsis on every name, never vw/dvh (the lesson of
// 2026-08-15, see TeamsLine).
function CourtColumn({
  courtName,
  matches,
}: {
  courtName: string;
  matches: TournamentDisplayMatch[];
}) {
  const [current] = matches;
  const badge = current ? queueBadge(current) : null;
  const showScore = current ? current.status === "IN_PROGRESS" && current.scores.length > 0 : false;

  return (
    // Owner request (2026-12-05): "can u make this occupy a bigger space
    // atleast so people can see the live scores" — the venue TV is a
    // 32-inch read from the courts. A tall card, big names, and a score
    // tile as large as the two name lines beside it. The team number sits
    // in front of the first name (no column of its own) and the serving
    // dots under the score, so the names get almost the whole width.
    <div className="border-green/60 bg-navy-800 flex min-h-[230px] min-w-0 flex-col gap-2 rounded-2xl border-2 px-4 py-3 2xl:min-h-[280px] 2xl:px-5 2xl:py-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-jetbrains text-[22px] leading-none font-extrabold tracking-widest uppercase 2xl:text-[26px]">
          {courtName}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {current && current.status === "SCHEDULED" && matchTime(current) ? (
            <span className="font-jetbrains text-slate text-base font-bold">
              {matchTime(current)}
            </span>
          ) : null}
          {badge ? (
            <span
              className={
                badge.tone === "now"
                  ? "bg-green/15 text-green rounded-full px-2.5 py-0.5 text-sm font-semibold uppercase"
                  : "bg-court-blue/15 text-court-blue rounded-full px-2.5 py-0.5 text-sm font-semibold uppercase"
              }
            >
              {badge.label}
            </span>
          ) : null}
        </span>
      </div>

      {current ? (
        <>
          <span className="block w-full overflow-hidden text-[14px] leading-tight text-ellipsis whitespace-nowrap">
            {current.stageLabel ? (
              <span className="font-jetbrains text-green font-extrabold tracking-wider uppercase">
                {current.stageLabel}
                {" · "}
              </span>
            ) : null}
            <span className="text-slate">{current.categoryLabel}</span>
          </span>
          {/* One grid for both teams: names, then the score. The names
              column is only as wide as the longer pair, so the score
              tiles sit right beside the names and line up under each
              other. Sizes step up on a wider screen (px breakpoints, not
              vw — see TeamsLine). */}
          <div
            className={cn(
              "grid min-w-0 flex-1 content-center items-center justify-start gap-x-4 gap-y-3",
              showScore ? "grid-cols-[minmax(0,auto)_auto]" : "grid-cols-[minmax(0,auto)]",
            )}
          >
            {([current.team1, current.team2] as const).map((team, index) => (
              <div key={index} className="contents">
                <div className="min-w-0 text-[25px] leading-[1.15] font-bold 2xl:text-[32px]">
                  {team.names.map((name, nameIndex) => (
                    <span
                      key={nameIndex}
                      className="block w-full overflow-hidden text-ellipsis whitespace-nowrap"
                    >
                      {nameIndex === 0 && team.number ? (
                        <span className="text-green mr-2 text-[0.75em]">{team.number}</span>
                      ) : null}
                      {name}
                    </span>
                  ))}
                </div>
                {showScore ? (
                  <span className="flex shrink-0 items-center gap-2 leading-none tabular-nums">
                    {current.scores.slice(0, -1).map((game, gameIndex) => (
                      <span
                        key={gameIndex}
                        className="font-display text-slate text-[28px] font-bold"
                      >
                        {game[index]}
                      </span>
                    ))}
                    <span className="flex flex-col items-center gap-1">
                      <span
                        className={cn(
                          "bg-bone text-navy-900 font-display min-w-[72px] rounded-xl px-2 py-0.5 text-center text-[54px] font-extrabold 2xl:min-w-[92px] 2xl:text-[68px]",
                          current.servingTeam === index ? "ring-green ring-4" : null,
                        )}
                      >
                        {current.scores[current.scores.length - 1][index]}
                      </span>
                      {/* Always takes its line, so nothing moves when
                          the serve changes hands. */}
                      <span
                        className={cn(
                          // Owner (2026-12-05): "make the balls a bit bigger" — the
                          // serving dots, readable from the courts.
                          "text-[24px] leading-none tracking-[0.15em] whitespace-nowrap 2xl:text-[30px]",
                          current.servingTeam === index ? "text-green" : "text-transparent",
                        )}
                        aria-hidden="true"
                      >
                        {current.servingTeam === index ? (current.servingDots ?? "●") : "●"}
                      </span>
                    </span>
                  </span>
                ) : null}
              </div>
            ))}
          </div>
          {/* Owner request (2026-12-06): the umpire's name at the bottom
              of the court box, and nothing else of the phone page's
              footer line. Only while the match is being played. */}
          {current.status === "IN_PROGRESS" && current.umpireName ? (
            <span className="font-jetbrains text-slate block w-full overflow-hidden text-[15px] leading-tight font-bold tracking-wider text-ellipsis whitespace-nowrap uppercase 2xl:text-[17px]">
              Umpire: <span className="text-bone">{current.umpireName}</span>
            </span>
          ) : null}
        </>
      ) : (
        <span className="text-green flex flex-1 items-center justify-center text-[52px] leading-none font-extrabold uppercase 2xl:text-[64px]">
          Available
        </span>
      )}
    </div>
  );
}

const NEXT_SLOT_LABELS = ["Next up", "After that", "Then"] as const;

// One shared row, after all 3 court cards — not per court (owner
// correction, 2026-08-15). Owner request (2026-08-15): "add also in the
// dropdown the next up after that and then. then we will just manually
// transfer them to court numbers" — these 3 boxes now read directly from
// staff's own manual staging (Match.stagedSlot via the Scoresheet
// dropdown) instead of auto-deriving overflow from each court's queue,
// so what's on screen always matches what staff actually staged. No
// court name shown (a staged match has none yet — that's the point).
//
// Owner request (2026-12-02): "can we add in tourtv the next matches?" —
// boxes staff left empty now fill from the match times (see
// tournament-tv-next-up.ts). Hand-staged matches still come first.
function NextUpRow({
  staged,
  unscheduled,
}: {
  staged: TournamentDisplayMatch[];
  unscheduled: TournamentDisplayMatch[];
}) {
  const upcoming = pickNextUp(staged, unscheduled, NEXT_SLOT_LABELS.length);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {NEXT_SLOT_LABELS.map((label, index) => {
        const match = upcoming[index] ?? null;
        return (
          <div
            key={label}
            className="border-line bg-navy-800/60 flex flex-col gap-1 rounded-xl border p-4"
          >
            <span className="text-slate text-[10px] font-bold tracking-widest uppercase">
              {label}
              {match && matchTime(match) ? (
                <span className="text-green"> · {matchTime(match)}</span>
              ) : null}
            </span>
            {match ? (
              <TeamsLine match={match} size="sm" />
            ) : (
              <span className="text-slate/50 text-sm">—</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
