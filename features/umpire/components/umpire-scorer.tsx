"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  umpireApplyOpAction,
  umpireCancelScoringAction,
  umpireFinishMatchAction,
  umpireForfeitAction,
  umpireGetMatchAction,
  umpireStartScoringAction,
} from "@/actions/umpire.actions";
import { FullscreenButton } from "@/features/umpire/components/fullscreen-button";
import { CoinToss } from "@/features/umpire/components/coin-toss";
import { WarmUpTimer } from "@/features/umpire/components/warm-up-timer";
import { formatTimeoutLength } from "@/services/tournaments/match-settings";
import { matchRoundLabel, teamName } from "@/features/umpire/lib/match-label";
import type {
  UmpireMatchView,
  UmpireOp,
  UmpireOpResult,
} from "@/services/tournaments/umpire.service";
import {
  endsJustSwitched,
  eventError,
  nextGameDefaults,
  otherTeam,
  rallyOutcome,
  replay,
  rightCourtPlayer,
  scoreCall,
  scoreCallWords,
  serverDots,
  timeoutDurationMs,
  type LiveMatchRecord,
  type LiveState,
  type PlayerIndex,
  type TeamIndex,
  type UmpireConfig,
  type UmpireEvent,
} from "@/services/tournaments/umpire-scoring";

// The umpire's scoring pad. Owner request (2026-11-30): "encode live
// scores. the basics, time out is 1 minute. will indicate who is the
// [server]. the names. winners and scores."
//
// Every tap updates THIS screen immediately (the same pure scoring file
// the server runs) and is then sent to the server in order. Venue wifi is
// unreliable, so a tap that can't be sent stays queued and is retried —
// the umpire keeps scoring and the screen says "Reconnecting". Nothing is
// official until the server has it, which is why Finish waits for the
// queue to drain.

type StartGameEvent = Extract<UmpireEvent, { type: "START_GAME" }>;

const POLL_MS = 5_000;
const RETRY_MS = 2_000;

const OUTCOME_LABEL = {
  POINT: "Point",
  SECOND_SERVER: "2nd server",
  SIDE_OUT: "Side out",
} as const;

type RallyCall = "POINT" | "SECOND_SERVER" | "SIDE_OUT";
const CALLOUT_MS = 1400;
const CALLOUT_LABEL: Record<RallyCall, string> = {
  POINT: "Point",
  SECOND_SERVER: "Second server",
  SIDE_OUT: "Side out",
};
// Point in the serving green; a change of server or side in the red used
// for "something changed, look up".
const CALLOUT_STYLE: Record<RallyCall, string> = {
  POINT: "bg-green text-navy-900",
  SECOND_SERVER: "bg-bone text-navy-900",
  SIDE_OUT: "bg-coral text-navy-900",
};

function newOpId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function beep(frequency: number, durationMs: number): void {
  try {
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) {
      return;
    }
    const context = new AudioCtor();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.value = 0.2;
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    window.setTimeout(() => {
      oscillator.stop();
      void context.close();
    }, durationMs);
  } catch {
    // Sound is a nicety; never let it break scoring.
  }
}

function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-jetbrains text-slate text-[11px] font-bold tracking-[0.18em] uppercase">
        {label}
      </span>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={option.value === value}
            className={`min-h-12 flex-1 rounded-xl border px-3 py-2 text-base font-semibold ${
              option.value === value
                ? "bg-bone text-navy-900 border-bone"
                : "border-line text-bone bg-navy-800"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Modal({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="bg-navy-900/90 fixed inset-0 z-40 flex items-end justify-center p-4 sm:items-center"
    >
      <div className="bg-navy-800 border-line flex max-h-full w-full max-w-md flex-col gap-4 overflow-y-auto rounded-2xl border p-5">
        <h2 className="font-display text-bone text-2xl font-extrabold uppercase">{title}</h2>
        {children}
      </div>
    </div>
  );
}

const PRIMARY =
  "bg-green text-navy-900 min-h-14 rounded-xl px-4 text-lg font-bold disabled:opacity-50";
const SECONDARY =
  "border-line text-bone bg-navy-800 min-h-12 rounded-xl border px-4 text-base font-semibold disabled:opacity-40";

// Who serves first, each team's starting server, and which side each team
// is on. Asked before game 1 (with the match format) and again before
// every later game (pre-filled: ends swapped, the other team serving).
function GameSetup({
  view,
  doubles,
  gameNumber,
  defaults,
  withFormat,
  busy,
  onStart,
}: {
  view: UmpireMatchView;
  doubles: boolean;
  gameNumber: number;
  defaults: StartGameEvent;
  withFormat: boolean;
  busy: boolean;
  onStart: (start: StartGameEvent, config: UmpireConfig) => void;
}) {
  // Opens with the format the tournament's settings give this stage
  // (pool to 11, semifinals and finals to 15, …). The umpire can still
  // change it for this one match before starting.
  const suggested = view.suggestedFormat;
  const [pointsToWin, setPointsToWin] = useState<number>(suggested.pointsToWin);
  const [winBy, setWinBy] = useState<1 | 2>(suggested.winBy);
  const [bestOf, setBestOf] = useState<number>(suggested.bestOf);
  const [timeoutsPerGame, setTimeoutsPerGame] = useState<number>(suggested.timeoutsPerGame);
  const [servingTeam, setServingTeam] = useState<TeamIndex>(defaults.servingTeam);
  const [firstServers, setFirstServers] = useState<[PlayerIndex, PlayerIndex]>(
    defaults.firstServers,
  );
  const [leftTeam, setLeftTeam] = useState<TeamIndex>(defaults.leftTeam);
  const teamOptions = ([0, 1] as const).map((index) => ({
    value: index,
    label: teamName(view.teams[index]),
  }));

  function handleStart() {
    const config: UmpireConfig = {
      pointsToWin,
      winBy,
      bestOf,
      timeoutsPerGame,
      timeoutSeconds: suggested.timeoutSeconds,
      doubles,
    };
    onStart({ type: "START_GAME", servingTeam, firstServers, leftTeam }, config);
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Courts are the desk's call (owner, 2026-12-04: "no need for
          umpire to assign the court. only the admin"). The umpire is only
          told when none is set, because /tourtv can't show a live match
          in a court box until the desk assigns one. */}
      {withFormat && !view.courtName ? (
        <p className="border-coral text-bone rounded-xl border px-4 py-3 text-sm">
          <strong>No court assigned yet.</strong> This match cannot be started until the desk
          assigns it a court. Ask the desk, then come back to it from the match list.
        </p>
      ) : null}
      {withFormat ? (
        <>
          <Choice
            label="Game to"
            value={pointsToWin}
            onChange={setPointsToWin}
            options={[11, 15, 21].map((value) => ({ value, label: String(value) }))}
          />
          <Choice
            label="Win by"
            value={winBy}
            onChange={setWinBy}
            options={[
              { value: 2 as const, label: "2 points" },
              { value: 1 as const, label: "1 point" },
            ]}
          />
          <Choice
            label="Match"
            value={bestOf}
            onChange={setBestOf}
            options={[
              { value: 1, label: "1 game" },
              { value: 3, label: "Best of 3" },
              { value: 5, label: "Best of 5" },
            ]}
          />
          <Choice
            label={`Timeouts per team, per game (${formatTimeoutLength(suggested.timeoutSeconds ?? 60)} each)`}
            value={timeoutsPerGame}
            onChange={setTimeoutsPerGame}
            options={[0, 1, 2, 3].map((value) => ({ value, label: String(value) }))}
          />
        </>
      ) : null}

      {withFormat ? <WarmUpTimer /> : null}

      {withFormat ? <CoinToss teams={[teamName(view.teams[0]), teamName(view.teams[1])]} /> : null}

      <Choice
        label={`Serves first — game ${gameNumber}`}
        value={servingTeam}
        onChange={setServingTeam}
        options={teamOptions}
      />

      {doubles
        ? ([0, 1] as const).map((team) => (
            <Choice
              key={team}
              label={`Starting server — ${teamName(view.teams[team])}`}
              value={firstServers[team]}
              onChange={(player) =>
                setFirstServers(team === 0 ? [player, firstServers[1]] : [firstServers[0], player])
              }
              options={(view.teams[team]?.players ?? []).map((name, index) => ({
                value: index as PlayerIndex,
                label: name,
              }))}
            />
          ))
        : null}

      <Choice
        label="On your left (umpire's view)"
        value={leftTeam}
        onChange={setLeftTeam}
        options={teamOptions}
      />

      {/* Game 1 needs a court (owner request, 2026-12-05); a match already
          under way is never blocked between games. */}
      <button
        type="button"
        className={PRIMARY}
        disabled={busy || (withFormat && !view.courtName)}
        onClick={handleStart}
      >
        {busy
          ? "Starting…"
          : withFormat && !view.courtName
            ? "Waiting for a court"
            : `Start game ${gameNumber}`}
      </button>
    </div>
  );
}

function TimeoutOverlay({
  teamLabel,
  lengthLabel,
  endsAtLocal,
  onResume,
}: {
  teamLabel: string;
  /** "1 minute", "30 seconds" — the tournament's timeout length. */
  lengthLabel: string;
  endsAtLocal: number;
  onResume: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const warned = useRef(false);
  const ended = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = Math.max(0, Math.ceil((endsAtLocal - now) / 1000));

  useEffect(() => {
    if (remaining <= 15 && remaining > 0 && !warned.current) {
      warned.current = true;
      beep(880, 300);
    }
    if (remaining === 0 && !ended.current) {
      ended.current = true;
      beep(1320, 900);
    }
  }, [remaining]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Timeout"
      // Owner report (2026-12-04): on a phone held sideways the clock
      // filled the whole height and "Resume play" was pushed off the
      // screen. Sideways, the clock sits on the left (sized by the
      // screen's height) and the rest, with the button, on the right;
      // the overlay can also scroll, as a last resort.
      className="bg-navy-900 fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-y-auto p-6 text-center landscape:flex-row landscape:gap-10 landscape:p-4"
    >
      <p
        className={`font-display order-2 text-[min(40vw,220px)] leading-none font-extrabold tabular-nums landscape:order-1 landscape:text-[min(55vh,30vw,220px)] ${
          remaining <= 15 ? "text-coral" : "text-bone"
        }`}
        aria-live="off"
      >
        {remaining === 0
          ? "0:00"
          : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`}
      </p>
      <div className="contents landscape:order-2 landscape:flex landscape:max-w-sm landscape:min-w-0 landscape:flex-1 landscape:flex-col landscape:items-center landscape:gap-3">
        <span className="font-jetbrains text-coral order-1 text-sm font-bold tracking-[0.22em] uppercase">
          Timeout
        </span>
        <p className="text-bone order-1 text-2xl font-semibold landscape:text-xl">{teamLabel}</p>
        <p className="text-slate order-3 text-lg" role="status">
          {remaining === 0
            ? "Time in!"
            : remaining <= 15
              ? "15 seconds — call the players back"
              : `${lengthLabel} timeout`}
        </p>
        <button type="button" className={`${PRIMARY} order-4 w-full max-w-sm`} onClick={onResume}>
          Resume play
        </button>
      </div>
    </div>
  );
}

function CorrectScoreModal({
  view,
  config,
  state,
  onCancel,
  onSave,
  onSwitchSides,
}: {
  view: UmpireMatchView;
  config: UmpireConfig;
  state: LiveState;
  onCancel: () => void;
  onSave: (event: Extract<UmpireEvent, { type: "ADJUST" }>) => void;
  onSwitchSides: () => void;
}) {
  const [score, setScore] = useState<[number, number]>([state.score[0], state.score[1]]);
  const [servingTeam, setServingTeam] = useState<TeamIndex>(state.servingTeam);
  const [serverNumber, setServerNumber] = useState<1 | 2>(state.serverNumber);
  const [serverPlayer, setServerPlayer] = useState<PlayerIndex>(state.serverPlayer);

  function bump(team: TeamIndex, delta: number) {
    setScore((current) => {
      const next: [number, number] = [current[0], current[1]];
      next[team] = Math.max(0, Math.min(99, next[team] + delta));
      return next;
    });
  }

  return (
    <Modal title="Correct the score">
      {([0, 1] as const).map((team) => (
        <div key={team} className="flex items-center justify-between gap-3">
          <span className="text-bone text-base font-semibold">{teamName(view.teams[team])}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={SECONDARY}
              onClick={() => bump(team, -1)}
              aria-label={`Minus one, ${teamName(view.teams[team])}`}
            >
              −
            </button>
            <span className="font-display text-bone w-12 text-center text-4xl font-extrabold tabular-nums">
              {score[team]}
            </span>
            <button
              type="button"
              className={SECONDARY}
              onClick={() => bump(team, 1)}
              aria-label={`Plus one, ${teamName(view.teams[team])}`}
            >
              +
            </button>
          </div>
        </div>
      ))}
      <Choice
        label="Serving team"
        value={servingTeam}
        onChange={(team) => {
          setServingTeam(team);
          setServerPlayer(0);
        }}
        options={([0, 1] as const).map((team) => ({
          value: team,
          label: teamName(view.teams[team]),
        }))}
      />
      {config.doubles ? (
        <>
          <Choice
            label="Server number"
            value={serverNumber}
            onChange={setServerNumber}
            options={[
              { value: 1 as const, label: "Server 1" },
              { value: 2 as const, label: "Server 2" },
            ]}
          />
          <Choice
            label="Who is serving"
            value={serverPlayer}
            onChange={setServerPlayer}
            options={(view.teams[servingTeam]?.players ?? []).map((name, index) => ({
              value: index as PlayerIndex,
              label: name,
            }))}
          />
        </>
      ) : null}
      {/* Owner request (2026-12-12): "in correct button can we add switch
          sides. sometimes the teams are assigned at wrong sides." The
          same fix as in More, here where umpires look for it. Swaps the
          sides right away and leaves the score as it is. */}
      <div className="border-line flex flex-col gap-2 border-t pt-3">
        <p className="text-slate text-sm">
          Left: {teamName(view.teams[state.leftTeam])} · Right:{" "}
          {teamName(view.teams[state.leftTeam === 0 ? 1 : 0])}
        </p>
        <button type="button" className={SECONDARY} onClick={onSwitchSides}>
          Switch sides (teams are on the wrong side)
        </button>
      </div>
      <div className="flex gap-2">
        <button type="button" className={`${SECONDARY} flex-1`} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={`${PRIMARY} flex-1`}
          onClick={() => onSave({ type: "ADJUST", score, servingTeam, serverNumber, serverPlayer })}
        >
          Save
        </button>
      </div>
    </Modal>
  );
}

function TeamPanel({
  view,
  config,
  state,
  team,
  disabled,
  onRally,
  onTimeout,
}: {
  view: UmpireMatchView;
  config: UmpireConfig;
  state: LiveState;
  team: TeamIndex;
  disabled: boolean;
  onRally: () => void;
  onTimeout: () => void;
}) {
  const isServing = state.servingTeam === team;
  const players = view.teams[team]?.players ?? [];
  const rightPlayer = rightCourtPlayer(state, team);
  const timeoutsLeft = config.timeoutsPerGame - state.timeoutsUsed[team];
  const outcome = rallyOutcome(config, state, team);
  // Doubles: the partners side by side as they stand on court — the
  // left-court player on the left, the right-court player on the right.
  const playerOrder =
    config.doubles && players.length > 1 ? [rightPlayer === 0 ? 1 : 0, rightPlayer] : [0];

  // Owner request (2026-12-03): "make it horizontal and make the names
  // bigger. just like other scoring pickleball app." Each team is one
  // band: the two partners side by side with big names, then the score
  // beside the WON RALLY button. Phone upright → the two bands stack;
  // phone turned sideways → they sit left and right, as on the court.
  return (
    <div
      className={`flex min-w-0 flex-1 flex-col gap-2 rounded-2xl border-2 p-3 ${
        isServing ? "border-green bg-navy-800" : "border-line bg-navy-800/60"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`font-jetbrains text-[11px] font-bold tracking-[0.14em] uppercase ${
            isServing ? "text-green" : "text-slate"
          }`}
        >
          {isServing
            ? config.doubles
              ? `Serving · Server ${state.serverNumber}`
              : "Serving"
            : "Receiving"}
          <span className="text-slate"> · Games {state.gamesWon[team]}</span>
        </span>
        <button
          type="button"
          disabled={disabled || timeoutsLeft <= 0}
          onClick={onTimeout}
          className="border-line text-bone min-h-10 shrink-0 rounded-lg border px-3 text-sm font-semibold disabled:opacity-40"
        >
          Timeout · {Math.max(0, timeoutsLeft)} left
        </button>
      </div>

      <ul className={`grid gap-2 ${playerOrder.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
        {playerOrder.map((index) => {
          const name = players[index] ?? "";
          const isServer = isServing && state.serverPlayer === index;
          const isStartingServer = config.doubles && state.firstServers[team] === index;
          return (
            <li
              key={index}
              className={`flex min-w-0 flex-col gap-1 rounded-xl px-3 py-2 ${
                isServer ? "bg-green text-navy-900" : "bg-navy-700/50 text-bone"
              }`}
            >
              {/* Wrapping, never cut — a name cut to "Juan D…" is no use
                  to an umpire telling two partners apart. */}
              <span className="text-[22px] leading-tight font-bold break-words landscape:text-lg">
                {name}
              </span>
              <span className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
                {config.doubles ? (
                  <span className={`font-jetbrains text-xs ${isServer ? "" : "text-slate"}`}>
                    {rightPlayer === index ? "Right" : "Left"}
                  </span>
                ) : null}
                {isStartingServer ? (
                  <span
                    title="Starting server"
                    className={`rounded px-1.5 text-[10px] font-bold tracking-wider uppercase ${
                      isServer ? "bg-navy-900 text-green" : "bg-navy-700 text-slate"
                    }`}
                  >
                    1st
                  </span>
                ) : null}
                {/* One pickleball = first server, two = second server
                    (owner request, 2026-12-03: "can the 2nd serve show
                    the 2 pickleballs"). Singles has no second server, so
                    it is always one. */}
                {isServer ? (
                  <span
                    className="flex items-center gap-1"
                    role="img"
                    aria-label={`serving, server ${state.serverNumber}`}
                  >
                    {Array.from({
                      length: serverDots(config.doubles, state.serverNumber).length,
                    }).map((_, ball) => (
                      <Pickleball key={ball} />
                    ))}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-1 items-stretch gap-3">
        <p className="font-display text-bone w-[30%] shrink-0 self-center text-center text-[84px] leading-none font-extrabold tabular-nums landscape:text-[60px]">
          {state.score[team]}
        </p>
        <button
          type="button"
          disabled={disabled}
          onClick={onRally}
          className={`flex min-h-24 flex-1 flex-col items-center justify-center rounded-2xl text-2xl font-extrabold uppercase active:scale-[0.98] disabled:opacity-50 landscape:min-h-16 ${
            outcome === "POINT" ? "bg-green text-navy-900" : "bg-bone text-navy-900"
          }`}
        >
          Won rally
          <span className="text-sm font-semibold normal-case opacity-80">
            {OUTCOME_LABEL[outcome]}
          </span>
        </button>
      </div>
    </div>
  );
}

// A small pickleball: optic yellow with the holes of a real ball.
function Pickleball() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#f2f55c" stroke="#0d1424" strokeWidth="1.5" />
      {[
        [12, 12],
        [12, 5.5],
        [12, 18.5],
        [5.8, 9],
        [18.2, 9],
        [5.8, 15.5],
        [18.2, 15.5],
      ].map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.7" fill="#0d1424" opacity="0.75" />
      ))}
    </svg>
  );
}

export function UmpireScorer({ initialView }: { initialView: UmpireMatchView }) {
  const matchId = initialView.id;
  const [view, setView] = useState(initialView);
  const [record, setRecord] = useState<LiveMatchRecord | null>(initialView.record);
  const [pendingCount, setPendingCount] = useState(0);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"none" | "correct" | "more" | "forfeit" | "cancel">("none");
  // Owner request (2026-12-04): a flash after each rally saying what just
  // happened — "Point", "Second server", "Side out" — so the umpire has
  // the call in front of them. Goes away by itself; never blocks a tap.
  const [callout, setCallout] = useState<{ key: number; outcome: RallyCall } | null>(null);
  useEffect(() => {
    if (!callout) {
      return;
    }
    const id = window.setTimeout(() => setCallout(null), CALLOUT_MS);
    return () => window.clearTimeout(id);
  }, [callout]);

  const recordRef = useRef(record);
  const revRef = useRef(initialView.rev);
  const queueRef = useRef<{ opId: string; op: UmpireOp }[]>([]);
  const sendingRef = useRef(false);
  // A timeout's countdown runs on THIS phone's clock from the moment it
  // was tapped, so a phone whose clock is off by a minute still counts a
  // true 60 seconds.
  const timeoutEndsLocalRef = useRef<{ key: string; endsAt: number } | null>(null);

  const adopt = useCallback((next: UmpireMatchView) => {
    revRef.current = next.rev;
    recordRef.current = next.record;
    setView(next);
    setRecord(next.record);
  }, []);

  const pump = useCallback(async () => {
    if (sendingRef.current) {
      return;
    }
    sendingRef.current = true;
    while (queueRef.current.length > 0) {
      const item = queueRef.current[0];
      let result: UmpireOpResult;
      try {
        result = await umpireApplyOpAction(matchId, {
          opId: item.opId,
          baseRev: revRef.current,
          op: item.op,
        });
      } catch {
        // No connection. Keep the tap, keep the order, try again — the
        // opId makes a tap that DID land (but whose reply was lost) a no-op.
        setOffline(true);
        await new Promise((resolve) => window.setTimeout(resolve, RETRY_MS));
        continue;
      }
      setOffline(false);
      if (result.ok) {
        queueRef.current.shift();
        revRef.current = result.view.rev;
        setPendingCount(queueRef.current.length);
        if (queueRef.current.length === 0) {
          adopt(result.view);
        }
        continue;
      }
      // Rejected: drop everything queued behind it and show the truth.
      queueRef.current = [];
      setPendingCount(0);
      if (result.conflict) {
        adopt(result.view);
        toast.message("This match was updated on another device — showing the latest score.");
      } else {
        toast.error(result.error);
        try {
          const fresh = await umpireGetMatchAction(matchId);
          if (fresh.ok) {
            adopt(fresh.view);
          }
        } catch {
          // The poll below will catch up.
        }
      }
    }
    sendingRef.current = false;
  }, [adopt, matchId]);

  const dispatch = useCallback(
    (op: UmpireOp) => {
      const current = recordRef.current;
      if (!current) {
        return;
      }
      let events: UmpireEvent[];
      if (op.kind === "undo") {
        setCallout(null);
        if (current.events.length <= 1) {
          toast.message("Nothing to undo. To start over, use More → Cancel scoring.");
          return;
        }
        events = current.events.slice(0, -1);
      } else {
        const state = replay(current.config, current.events);
        const error = eventError(current.config, state, op.event);
        if (error) {
          toast.error(error);
          return;
        }
        events = [...current.events, op.event];
        if (op.event.type === "RALLY") {
          const outcome = rallyOutcome(current.config, state, op.event.winner);
          // A point that ends the game has its own screen.
          const after = replay(current.config, events);
          setCallout(after.phase === "playing" ? { key: Date.now(), outcome } : null);
        }
      }
      const next: LiveMatchRecord = { ...current, events };
      recordRef.current = next;
      setRecord(next);
      queueRef.current.push({ opId: newOpId(), op });
      setPendingCount(queueRef.current.length);
      void pump();
    },
    [pump],
  );

  // Pick up changes made elsewhere (a second phone, a staff correction) —
  // but never while our own taps are still on their way.
  useEffect(() => {
    const timer = window.setInterval(async () => {
      if (
        document.visibilityState !== "visible" ||
        sendingRef.current ||
        queueRef.current.length > 0
      ) {
        return;
      }
      try {
        const result = await umpireGetMatchAction(matchId);
        if (
          result.ok &&
          !sendingRef.current &&
          queueRef.current.length === 0 &&
          (result.view.rev !== revRef.current || result.view.status !== view.status)
        ) {
          adopt(result.view);
        }
      } catch {
        // Offline — nothing to do until it comes back.
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [adopt, matchId, view.status]);

  // Don't let the phone sleep mid-match.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const wakeLock = (
      navigator as Navigator & {
        wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
      }
    ).wakeLock;
    async function acquire() {
      try {
        lock = (await wakeLock?.request("screen")) ?? null;
      } catch {
        lock = null;
      }
    }
    function onVisible() {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    }
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, []);

  async function runServerAction(work: () => Promise<UmpireOpResult>, successMessage?: string) {
    setBusy(true);
    try {
      const result = await work();
      if (result.ok) {
        adopt(result.view);
        if (successMessage) {
          toast.success(successMessage);
        }
      } else if (result.conflict) {
        adopt(result.view);
        toast.message("This match was updated on another device — showing the latest.");
      } else {
        toast.error(result.error);
      }
    } catch {
      toast.error("No connection. Check the wifi and try again.");
    } finally {
      setBusy(false);
      setDialog("none");
    }
  }

  const header = (
    <header className="flex items-center justify-between gap-3">
      <Link
        href="/umpire"
        className="text-slate shrink-0 text-sm whitespace-nowrap underline underline-offset-4"
      >
        ← Matches
      </Link>
      <FullscreenButton className="px-2 py-1 text-xs" />
      <div className="min-w-0 text-right">
        <p className="font-jetbrains text-slate truncate text-[11px] font-bold tracking-[0.14em] uppercase">
          {view.categoryName} · {matchRoundLabel(view)}
          {view.courtName ? ` · ${view.courtName}` : ""}
        </p>
        <p
          role="status"
          className={`font-jetbrains text-[11px] tracking-[0.1em] uppercase ${
            offline ? "text-coral" : "text-slate"
          }`}
        >
          {offline
            ? `Reconnecting — ${pendingCount} saved on this phone`
            : pendingCount > 0
              ? "Saving…"
              : record
                ? "All saved"
                : ""}
        </p>
      </div>
    </header>
  );

  const shell = (children: React.ReactNode) => (
    <div className="mx-auto flex min-h-svh w-full max-w-3xl flex-col gap-4 px-3 py-4 landscape:max-w-5xl landscape:gap-2 landscape:py-2">
      {header}
      {children}
    </div>
  );

  const names: [string, string] = [teamName(view.teams[0]), teamName(view.teams[1])];
  const doubles = (view.teams[0]?.players.length ?? 1) > 1;

  // ── Finished ────────────────────────────────────────────────────────
  if (view.status === "COMPLETED" || view.status === "WALKOVER" || view.status === "CANCELLED") {
    return shell(
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <span className="font-jetbrains text-green text-sm font-bold tracking-[0.22em] uppercase">
          {view.status === "WALKOVER"
            ? "Walkover"
            : view.status === "CANCELLED"
              ? "Cancelled"
              : "Final"}
        </span>
        {view.winnerTeamIndex !== null ? (
          <p className="font-display text-bone text-4xl font-extrabold uppercase">
            {names[view.winnerTeamIndex]} win
          </p>
        ) : null}
        {view.scores.length > 0 ? (
          <p className="font-jetbrains text-bone text-2xl tabular-nums">
            {view.scores.map((score) => `${score[0]}–${score[1]}`).join("   ")}
          </p>
        ) : null}
        <p className="text-slate text-sm">
          The result is on the public page. If it needs correcting, tell the tournament desk.
        </p>
        <Link
          href="/umpire"
          className={`${PRIMARY} flex w-full max-w-sm items-center justify-center`}
        >
          Back to matches
        </Link>
      </div>,
    );
  }

  if (!view.teams[1]) {
    return shell(<p className="text-slate">This is a bye — there is nothing to score.</p>);
  }

  // ── Not started ─────────────────────────────────────────────────────
  if (!record) {
    return shell(
      <>
        <div>
          <h1 className="font-display text-bone text-3xl leading-tight font-extrabold uppercase">
            {names[0]}
            <span className="text-slate"> vs </span>
            {names[1]}
          </h1>
          <p className="text-slate mt-1 text-sm">Set the format, then start the match.</p>
        </div>
        <GameSetup
          view={view}
          doubles={doubles}
          gameNumber={1}
          withFormat
          busy={busy}
          defaults={{ type: "START_GAME", servingTeam: 0, firstServers: [0, 0], leftTeam: 0 }}
          onStart={(start, config) =>
            runServerAction(() =>
              umpireStartScoringAction(matchId, { config, start, opId: newOpId() }),
            )
          }
        />
        <button
          type="button"
          className={SECONDARY}
          disabled={busy}
          onClick={() => setDialog("forfeit")}
        >
          A team didn&apos;t show — record a walkover
        </button>
        {dialog === "forfeit" ? (
          <ForfeitModal
            names={names}
            busy={busy}
            onCancel={() => setDialog("none")}
            onPick={(winner) =>
              runServerAction(() => umpireForfeitAction(matchId, winner), "Walkover recorded.")
            }
          />
        ) : null}
      </>,
    );
  }

  const config = record.config;
  const state = replay(config, record.events);
  const synced = pendingCount === 0 && !offline;

  // ── Between games / match decided ───────────────────────────────────
  if (state.phase === "game_over" || state.phase === "match_over") {
    const lastGame = state.completedGames[state.completedGames.length - 1];
    return shell(
      <div className="flex flex-col gap-5">
        <div className="text-center">
          <span className="font-jetbrains text-green text-sm font-bold tracking-[0.22em] uppercase">
            {state.phase === "match_over" ? "Match" : `Game ${state.gameNumber}`}
          </span>
          <p className="font-display text-bone text-4xl leading-tight font-extrabold uppercase">
            {
              names[
                state.phase === "match_over" ? (state.matchWinner as TeamIndex) : lastGame.winner
              ]
            }{" "}
            win
          </p>
          <p className="font-jetbrains text-bone mt-2 text-2xl tabular-nums">
            {state.completedGames.map((game) => `${game.score[0]}–${game.score[1]}`).join("   ")}
          </p>
          <p className="text-slate mt-1 text-sm">
            {names[0]} first · games {state.gamesWon[0]}–{state.gamesWon[1]}
          </p>
        </div>

        {state.phase === "match_over" ? (
          <>
            <button
              type="button"
              className={PRIMARY}
              disabled={busy || !synced}
              onClick={() =>
                runServerAction(() => umpireFinishMatchAction(matchId), "Result recorded.")
              }
            >
              {busy
                ? "Recording…"
                : synced
                  ? "Confirm result & finish match"
                  : "Waiting for connection…"}
            </button>
            <p className="text-slate text-center text-sm">
              Confirm with both teams first. After this the result is official and the next round is
              created.
            </p>
          </>
        ) : (
          <GameSetup
            key={state.gameNumber}
            view={view}
            doubles={config.doubles}
            gameNumber={state.gameNumber + 1}
            withFormat={false}
            busy={false}
            defaults={nextGameDefaults(state)}
            onStart={(start) => dispatch({ kind: "event", event: start })}
          />
        )}

        <button type="button" className={SECONDARY} onClick={() => dispatch({ kind: "undo" })}>
          Undo last rally
        </button>
      </div>,
    );
  }

  // ── Playing ─────────────────────────────────────────────────────────
  const order: [TeamIndex, TeamIndex] = [state.leftTeam, otherTeam(state.leftTeam)];
  const serverName = view.teams[state.servingTeam]?.players[state.serverPlayer] ?? "";

  let timeoutEndsLocal: number | null = null;
  if (state.activeTimeout) {
    const key = `${state.gameNumber}:${state.timeoutsUsed[0]}:${state.timeoutsUsed[1]}`;
    if (timeoutEndsLocalRef.current?.key !== key) {
      // Tapped just now on this phone → a full minute from now. Opened
      // mid-timeout (page reload, second phone) → whatever the server
      // says is left.
      const remainingByServer = state.activeTimeout.endsAt - Date.now();
      timeoutEndsLocalRef.current = {
        key,
        endsAt: Date.now() + Math.min(timeoutDurationMs(config), Math.max(0, remainingByServer)),
      };
    }
    timeoutEndsLocal = timeoutEndsLocalRef.current.endsAt;
  }

  return shell(
    <>
      <div className="text-center landscape:flex landscape:items-center landscape:justify-center landscape:gap-5">
        <p className="font-jetbrains text-slate text-[11px] font-bold tracking-[0.18em] uppercase">
          Game {state.gameNumber}
          {config.bestOf > 1 ? ` of ${config.bestOf}` : ""} · to {config.pointsToWin}
          {config.winBy === 2 ? ", win by 2" : ""}
        </p>
        <p
          className="font-display text-bone text-6xl leading-none font-extrabold tabular-nums landscape:text-4xl"
          aria-live="polite"
        >
          {scoreCall(config, state)}
        </p>
        {/* What to say before the serve, spelled out, with a reminder of
            what the three numbers mean. */}
        <p className="text-bone mt-1 text-base font-semibold landscape:mt-0">
          <span className="text-slate font-normal">Call: </span>“{scoreCallWords(config, state)}”
        </p>
        <p className="font-jetbrains text-slate text-[10px] tracking-[0.08em] uppercase landscape:hidden">
          {config.doubles ? "Server · Receiver · Server no." : "Server · Receiver"}
        </p>
        <p className="text-slate mt-1 text-sm landscape:mt-0">
          {serverName} serving from the{" "}
          {(
            config.doubles
              ? rightCourtPlayer(state, state.servingTeam) === state.serverPlayer
              : state.score[state.servingTeam] % 2 === 0
          )
            ? "right"
            : "left"}
        </p>
      </div>

      {/* The sides have just swapped on their own (owner request,
          2026-12-04). Shown until the next point is scored. */}
      {endsJustSwitched(config, state) ? (
        <p
          role="status"
          className="bg-coral text-navy-900 rounded-xl px-4 py-3 text-center text-base font-bold"
        >
          Change ends now — the teams switch sides. The screen has already swapped them.
        </p>
      ) : null}

      <div className="flex flex-1 flex-col items-stretch gap-2 landscape:flex-row">
        {order.map((team) => (
          <TeamPanel
            key={team}
            view={view}
            config={config}
            state={state}
            team={team}
            disabled={busy}
            onRally={() => dispatch({ kind: "event", event: { type: "RALLY", winner: team } })}
            onTimeout={() =>
              dispatch({ kind: "event", event: { type: "TIMEOUT", team, at: Date.now() } })
            }
          />
        ))}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button type="button" className={SECONDARY} onClick={() => dispatch({ kind: "undo" })}>
          Undo
        </button>
        <button type="button" className={SECONDARY} onClick={() => setDialog("correct")}>
          Correct
        </button>
        <button type="button" className={SECONDARY} onClick={() => setDialog("more")}>
          More
        </button>
      </div>

      {callout ? (
        <div
          key={callout.key}
          role="status"
          className="pointer-events-none fixed inset-x-0 top-[38%] z-30 flex justify-center px-6"
        >
          <span
            className={`font-display rounded-2xl px-8 py-4 text-center text-5xl leading-none font-extrabold uppercase shadow-2xl ${CALLOUT_STYLE[callout.outcome]}`}
          >
            {CALLOUT_LABEL[callout.outcome]}
          </span>
        </div>
      ) : null}

      {timeoutEndsLocal !== null && state.activeTimeout ? (
        <TimeoutOverlay
          teamLabel={names[state.activeTimeout.team]}
          lengthLabel={formatTimeoutLength(timeoutDurationMs(config) / 1000)}
          endsAtLocal={timeoutEndsLocal}
          onResume={() => dispatch({ kind: "event", event: { type: "END_TIMEOUT" } })}
        />
      ) : null}

      {dialog === "correct" ? (
        <CorrectScoreModal
          view={view}
          config={config}
          state={state}
          onCancel={() => setDialog("none")}
          onSave={(event) => {
            dispatch({ kind: "event", event });
            setDialog("none");
          }}
          onSwitchSides={() => {
            dispatch({ kind: "event", event: { type: "SWITCH_ENDS" } });
            setDialog("none");
          }}
        />
      ) : null}

      {dialog === "more" ? (
        <Modal title="More">
          <button
            type="button"
            className={SECONDARY}
            onClick={() => {
              dispatch({ kind: "event", event: { type: "SWITCH_ENDS" } });
              setDialog("none");
            }}
          >
            Swap sides on screen (fix a wrong side)
          </button>
          <button type="button" className={SECONDARY} onClick={() => setDialog("forfeit")}>
            A team retires or forfeits
          </button>
          <button type="button" className={SECONDARY} onClick={() => setDialog("cancel")}>
            Cancel scoring (wrong match or format)
          </button>
          <button type="button" className={PRIMARY} onClick={() => setDialog("none")}>
            Back to the match
          </button>
        </Modal>
      ) : null}

      {dialog === "forfeit" ? (
        <ForfeitModal
          names={names}
          busy={busy || !synced}
          onCancel={() => setDialog("none")}
          onPick={(winner) =>
            runServerAction(() => umpireForfeitAction(matchId, winner), "Walkover recorded.")
          }
        />
      ) : null}

      {dialog === "cancel" ? (
        <Modal title="Cancel scoring?">
          <p className="text-slate text-base">
            This erases every point recorded for this match and puts it back to &ldquo;not
            started&rdquo;. Use it only if you opened the wrong match or chose the wrong format.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={`${SECONDARY} flex-1`}
              onClick={() => setDialog("none")}
            >
              Keep scoring
            </button>
            <button
              type="button"
              className="bg-coral text-navy-900 min-h-12 flex-1 rounded-xl px-4 text-base font-bold disabled:opacity-50"
              disabled={busy || !synced}
              onClick={() =>
                runServerAction(() => umpireCancelScoringAction(matchId), "Scoring cancelled.")
              }
            >
              Erase & start over
            </button>
          </div>
        </Modal>
      ) : null}
    </>,
  );
}

function ForfeitModal({
  names,
  busy,
  onCancel,
  onPick,
}: {
  names: [string, string];
  busy: boolean;
  onCancel: () => void;
  onPick: (winner: TeamIndex) => void;
}) {
  return (
    <Modal title="Who wins by walkover?">
      <p className="text-slate text-base">
        The other team is recorded as having forfeited. This ends the match and can&apos;t be undone
        from here.
      </p>
      {([0, 1] as const).map((team) => (
        <button
          key={team}
          type="button"
          className={SECONDARY}
          disabled={busy}
          onClick={() => onPick(team)}
        >
          {names[team]} win
        </button>
      ))}
      <button type="button" className={PRIMARY} onClick={onCancel}>
        Never mind
      </button>
    </Modal>
  );
}
