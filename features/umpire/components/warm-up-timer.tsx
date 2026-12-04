"use client";

import { useEffect, useRef, useState } from "react";

// Owner request (2026-12-05): "in the umpire add start warm up timer
// option for 2 or 3 or 5 minutes." Shown on the setup screen, before the
// match starts: the umpire taps a length and a full-screen countdown
// runs — a beep at 15 seconds left and a longer one at zero.
//
// Purely a stopwatch on the umpire's own phone: nothing is saved and the
// TV does not show it. Scoring cannot start while it is up (it covers
// the screen), and "End warm-up" closes it early.

const WARM_UP_MINUTES = [2, 3, 5] as const;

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
    // Sound is a nicety; never let it break the app.
  }
}

function Countdown({ endsAt, onClose }: { endsAt: number; onClose: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const warned = useRef(false);
  const ended = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000));

  useEffect(() => {
    if (remaining <= 15 && remaining > 0 && !warned.current) {
      warned.current = true;
      beep(880, 300);
    }
    if (remaining === 0 && !ended.current) {
      ended.current = true;
      beep(1320, 900);
      window.navigator.vibrate?.([200, 100, 200]);
    }
  }, [remaining]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Warm-up"
      // Same two layouts as the timeout screen: stacked when the phone
      // is upright, clock left and button right when it is sideways.
      className="bg-navy-900 fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-y-auto p-6 text-center landscape:flex-row landscape:gap-10 landscape:p-4"
    >
      <p
        className={`font-display order-2 text-[min(40vw,220px)] leading-none font-extrabold tabular-nums landscape:order-1 landscape:text-[min(55vh,30vw,220px)] ${
          remaining <= 15 ? "text-coral" : "text-bone"
        }`}
        aria-live="off"
      >
        {`${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`}
      </p>
      <div className="contents landscape:order-2 landscape:flex landscape:max-w-sm landscape:min-w-0 landscape:flex-1 landscape:flex-col landscape:items-center landscape:gap-3">
        <span className="font-jetbrains text-green order-1 text-sm font-bold tracking-[0.22em] uppercase">
          Warm-up
        </span>
        <p className="text-slate order-3 text-lg" role="status">
          {remaining === 0
            ? "Warm-up over — players ready"
            : remaining <= 15
              ? "15 seconds — call the players in"
              : "Players are warming up"}
        </p>
        <button
          type="button"
          className="bg-green text-navy-900 order-4 min-h-14 w-full max-w-sm rounded-xl px-4 text-lg font-bold"
          onClick={onClose}
        >
          {remaining === 0 ? "Done" : "End warm-up"}
        </button>
      </div>
    </div>
  );
}

export function WarmUpTimer() {
  const [endsAt, setEndsAt] = useState<number | null>(null);

  return (
    <div className="border-line bg-navy-800 flex flex-col gap-3 rounded-xl border p-4">
      <span className="font-jetbrains text-slate text-[11px] font-bold tracking-[0.18em] uppercase">
        Warm-up timer (optional)
      </span>
      <div className="grid grid-cols-3 gap-2">
        {WARM_UP_MINUTES.map((minutes) => (
          <button
            key={minutes}
            type="button"
            onClick={() => setEndsAt(Date.now() + minutes * 60_000)}
            className="border-line text-bone bg-navy-900 min-h-12 rounded-xl border px-2 text-base font-semibold"
          >
            {minutes} min
          </button>
        ))}
      </div>
      {endsAt !== null ? <Countdown endsAt={endsAt} onClose={() => setEndsAt(null)} /> : null}
    </div>
  );
}
