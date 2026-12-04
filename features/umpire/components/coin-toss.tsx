"use client";

import { useEffect, useRef, useState } from "react";

import type { TeamIndex } from "@/services/tournaments/umpire-scoring";

// Owner request (2026-12-02): "add option for toss coin in the app" —
// "it's usually serve or court … then the umpire will just assign the
// team who will serve." So the toss only names the winner. The winner
// tells the umpire whether they take the serve or the court, the other
// team takes what's left, and the umpire sets "Serves first" and the
// sides with the ordinary buttons below. Optional: an umpire who tossed
// a real coin skips it. The toss itself isn't stored.
//
// Owner request (2026-12-02): "the app will be used in the phone. i want
// a 3d toss coin like same with other toss coin app. use a 1peso coin."
// A real 3D coin (CSS 3D: two faces, a stacked edge for thickness) that
// is thrown up, tumbles and lands. Heads is the Rizal side, tails the
// flower side; the umpire sets which team has which.

const FLIP_MS = 2200;
const COIN_PX = 168;
// Half the coin's thickness. The edge is a stack of discs 1px apart.
const HALF_THICKNESS = 5;
const EDGE_LAYERS = Array.from(
  { length: HALF_THICKNESS * 2 - 1 },
  (_, i) => i - HALF_THICKNESS + 1,
);

const FACE_STYLE: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  backfaceVisibility: "hidden",
  WebkitBackfaceVisibility: "hidden",
};

// The two sides are a photograph of a real one-peso coin (supplied by
// the owner, 2026-12-02: "make it clear"), cut to a circle with a
// transparent surround: public/umpire/peso-heads.webp and peso-tails.webp.
function CoinFace({ side }: { side: "heads" | "tails" }) {
  return (
    <div
      className="h-full w-full rounded-full bg-cover bg-center"
      style={{
        backgroundImage: `url(/umpire/peso-${side}.webp)`,
        // A fine dark rim and a soft highlight, so the cut edge of the
        // photo reads as the coin's own raised border.
        boxShadow: "inset 0 0 0 1.5px rgba(70,76,84,0.9), inset 0 2px 6px rgba(255,255,255,0.5)",
      }}
    />
  );
}

export function CoinToss({ teams }: { teams: [string, string] }) {
  const [flipping, setFlipping] = useState(false);
  // How the coin landed: 0 = heads, 1 = tails.
  const [landed, setLanded] = useState<0 | 1 | null>(null);
  // Owner request (2026-12-04): the umpire decides who gets heads and who
  // gets tails (a team calls it). Heads starts with the first team; the
  // Swap button hands it to the other.
  const [headsTeam, setHeadsTeam] = useState<TeamIndex>(0);
  const sideTeams: [TeamIndex, TeamIndex] = [headsTeam, headsTeam === 0 ? 1 : 0];
  const winner: TeamIndex | null = landed === null ? null : sideTeams[landed];
  // Total rotation so far, in degrees. Only ever grows, so every toss
  // spins forward. A multiple of 360 shows heads; +180 shows tails.
  const [angle, setAngle] = useState(0);
  const liftRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  function toss() {
    if (flipping) {
      return;
    }
    // crypto, not Math.random — a toss nobody can argue was "due".
    const values = new Uint32Array(1);
    window.crypto.getRandomValues(values);
    const result: 0 | 1 = values[0] % 2 === 0 ? 0 : 1;

    setFlipping(true);
    setLanded(null);
    setAngle((current) => Math.ceil(current / 360) * 360 + 360 * 7 + (result === 1 ? 180 : 0));

    // The throw: up toward the viewer and back down, while the shadow
    // shrinks and returns. Optional chaining: not every browser (or the
    // test environment) has the Web Animations API — the spin alone
    // still works.
    const timing = { duration: FLIP_MS, easing: "cubic-bezier(0.3, 0, 0.5, 1)" };
    liftRef.current?.animate?.(
      [
        { transform: "translateY(0) scale(1)" },
        { transform: "translateY(-64px) scale(1.28)", offset: 0.45 },
        { transform: "translateY(0) scale(1)", offset: 0.9 },
        { transform: "translateY(-6px) scale(1.02)", offset: 0.95 },
        { transform: "translateY(0) scale(1)" },
      ],
      timing,
    );
    shadowRef.current?.animate?.(
      [
        { transform: "scale(1)", opacity: 0.55 },
        { transform: "scale(0.55)", opacity: 0.2, offset: 0.45 },
        { transform: "scale(1)", opacity: 0.55, offset: 0.9 },
        { transform: "scale(1)", opacity: 0.55 },
      ],
      timing,
    );

    timerRef.current = window.setTimeout(() => {
      setFlipping(false);
      setLanded(result);
      window.navigator.vibrate?.(40);
    }, FLIP_MS);
  }

  return (
    <div className="border-line bg-navy-800 flex flex-col items-center gap-3 rounded-xl border p-4">
      <span className="font-jetbrains text-slate self-start text-[11px] font-bold tracking-[0.18em] uppercase">
        Coin toss
      </span>

      <button
        type="button"
        onClick={toss}
        disabled={flipping}
        aria-label={landed === null ? "Toss the coin" : "Toss the coin again"}
        className="relative mt-16 flex flex-col items-center gap-3 rounded-full outline-none"
        style={{ perspective: 900, WebkitTapHighlightColor: "transparent" }}
      >
        <div ref={liftRef} style={{ width: COIN_PX, height: COIN_PX }}>
          <div
            className="relative h-full w-full"
            style={{
              transformStyle: "preserve-3d",
              transform: `rotateX(${angle}deg)`,
              transition: `transform ${FLIP_MS}ms cubic-bezier(0.2, 0.6, 0.25, 1)`,
            }}
          >
            {EDGE_LAYERS.map((z) => (
              <div
                key={z}
                className="absolute inset-0 rounded-full"
                style={{
                  transform: `translateZ(${z}px)`,
                  background:
                    "linear-gradient(90deg, #6f777f, #dfe3e7 30%, #8d959e 55%, #c9ced4 80%, #6f777f)",
                }}
              />
            ))}
            <div style={{ ...FACE_STYLE, transform: `translateZ(${HALF_THICKNESS}px)` }}>
              <CoinFace side="heads" />
            </div>
            <div
              style={{
                ...FACE_STYLE,
                transform: `rotateX(180deg) translateZ(${HALF_THICKNESS}px)`,
              }}
            >
              <CoinFace side="tails" />
            </div>
          </div>
        </div>
        <div
          ref={shadowRef}
          className="h-3 rounded-full bg-black blur-md"
          style={{ width: COIN_PX * 0.7, opacity: 0.55 }}
        />
      </button>

      <div className="grid w-full grid-cols-2 gap-2 text-center text-sm">
        {sideTeams.map((team, side) => (
          <div
            key={side}
            className={`rounded-lg border px-2 py-2 ${
              landed === side ? "border-green bg-green/10" : "border-line"
            }`}
          >
            <span className="font-jetbrains text-slate block text-[10px] font-bold tracking-[0.18em] uppercase">
              {side === 0 ? "Heads · Rizal" : "Tails · flower"}
            </span>
            <span className={`block font-semibold ${landed === side ? "text-green" : "text-bone"}`}>
              {teams[team]}
            </span>
          </div>
        ))}
      </div>
      <button
        type="button"
        disabled={flipping}
        onClick={() => {
          setHeadsTeam((current) => (current === 0 ? 1 : 0));
          // A toss made under the old call no longer stands.
          setLanded(null);
        }}
        className="border-line text-bone min-h-11 w-full rounded-xl border px-4 text-sm font-semibold disabled:opacity-40"
      >
        ⇄ Swap heads and tails
      </button>

      <p
        className="text-bone min-h-7 text-center text-lg font-bold"
        role="status"
        aria-live="polite"
      >
        {flipping ? (
          <span className="text-slate">Coin in the air…</span>
        ) : winner !== null ? (
          <>
            {landed === 0 ? "Heads" : "Tails"} — <span className="text-green">{teams[winner]}</span>{" "}
            won the toss
          </>
        ) : (
          <span className="text-slate text-sm font-normal">
            Set who has heads, then tap the coin. Optional.
          </span>
        )}
      </p>
      {winner !== null && !flipping ? (
        <p className="text-slate text-center text-sm">
          They choose <strong className="text-bone">serve or court</strong>; the other team gets the
          other. Then set who serves first and the sides below.
        </p>
      ) : null}
    </div>
  );
}
