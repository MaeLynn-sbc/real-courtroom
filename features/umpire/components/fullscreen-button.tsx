"use client";

import { useEffect, useState } from "react";

// Owner request (2026-12-04): "can we make the umpire as a web app and
// option to make it full screen."
//
// Two ways to get there, because phones differ:
//  - Android (Chrome): this button hides the address bar straight away.
//  - iPhone (Safari): web pages are not allowed to go full screen at all.
//    The only way is Share → Add to Home Screen, which opens the umpire
//    app on its own with no browser bars — so there the button explains
//    that instead of doing nothing.
// Opened from the home screen, the app is already full screen and the
// button hides itself.

type Mode = "hidden" | "button" | "hint";

export function FullscreenButton({ className = "" }: { className?: string }) {
  const [mode, setMode] = useState<Mode>("hidden");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    const installed =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    const sync = () => setIsFullscreen(document.fullscreenElement !== null);
    sync();
    if (document.fullscreenEnabled) {
      setMode("button");
    } else if (!installed) {
      setMode("hint");
    }
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  if (mode === "hidden") {
    return null;
  }

  function toggle() {
    if (mode === "hint") {
      setShowHint((current) => !current);
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement
        .requestFullscreen({ navigationUI: "hide" })
        .catch(() => undefined);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        className={`border-line text-slate shrink-0 rounded-lg border px-3 py-2 text-sm whitespace-nowrap ${className}`}
      >
        {isFullscreen ? "Exit full screen" : "⛶ Full screen"}
      </button>
      {showHint ? (
        <div
          role="dialog"
          aria-label="Full screen on iPhone"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4"
          onClick={() => setShowHint(false)}
        >
          <div className="border-line bg-navy-800 text-bone w-full max-w-md rounded-2xl border p-5 text-left text-base">
            <p className="font-bold">Full screen on iPhone</p>
            <ol className="text-slate mt-2 list-decimal space-y-1 pl-5 text-sm">
              <li>
                Tap the <strong className="text-bone">Share</strong> button in Safari.
              </li>
              <li>
                Choose <strong className="text-bone">Add to Home Screen</strong>.
              </li>
              <li>
                Open <strong className="text-bone">Umpire</strong> from the home screen. It runs
                full screen, without the browser bars.
              </li>
            </ol>
            <button
              type="button"
              className="bg-bone text-navy-900 mt-4 min-h-11 w-full rounded-xl font-semibold"
            >
              OK
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
