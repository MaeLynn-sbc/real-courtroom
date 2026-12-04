"use client";

import { useEffect, useState } from "react";

// Owner report (2026-12-05): "no option yet to install as app in the
// /umpire." The umpire pages have been installable since the manifest
// went in, but only through the browser's own menu, which nobody finds.
// This is a visible "Install app" button:
//  - Android / desktop Chrome hand the page an install prompt
//    (`beforeinstallprompt`); the button fires it.
//  - iPhone Safari never does, and some Android browsers don't either;
//    there the button shows the two or three taps to do by hand.
// Hidden once the app is running from the home screen.

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function InstallAppButton({ className = "" }: { className?: string }) {
  const [installed, setInstalled] = useState(true);
  const [isIOS, setIsIOS] = useState(false);
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    const ua = window.navigator.userAgent;
    setIsIOS(
      /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1),
    );

    const onPrompt = (event: Event) => {
      // Keep it for the button instead of the browser's own mini-bar.
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) {
    return null;
  }

  async function handleClick() {
    if (!promptEvent) {
      setShowSteps(true);
      return;
    }
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice.catch(() => null);
    if (choice?.outcome === "accepted") {
      setInstalled(true);
    }
    // A prompt can only be used once.
    setPromptEvent(null);
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`border-green text-green shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold whitespace-nowrap ${className}`}
      >
        ⤓ Install app
      </button>
      {showSteps ? (
        <div
          role="dialog"
          aria-label="Install the Umpire app"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4"
          onClick={() => setShowSteps(false)}
        >
          <div className="border-line bg-navy-800 text-bone w-full max-w-md rounded-2xl border p-5 text-left text-base">
            <p className="font-bold">Install the Umpire app</p>
            {isIOS ? (
              <ol className="text-slate mt-2 list-decimal space-y-1 pl-5 text-sm">
                <li>
                  Open this page in <strong className="text-bone">Safari</strong>.
                </li>
                <li>
                  Tap the <strong className="text-bone">Share</strong> button (the square with an
                  arrow).
                </li>
                <li>
                  Choose <strong className="text-bone">Add to Home Screen</strong>, then{" "}
                  <strong className="text-bone">Add</strong>.
                </li>
              </ol>
            ) : (
              <ol className="text-slate mt-2 list-decimal space-y-1 pl-5 text-sm">
                <li>
                  Open this page in <strong className="text-bone">Chrome</strong>.
                </li>
                <li>
                  Tap the <strong className="text-bone">⋮ menu</strong> at the top right.
                </li>
                <li>
                  Choose <strong className="text-bone">Add to Home screen</strong> or{" "}
                  <strong className="text-bone">Install app</strong>.
                </li>
              </ol>
            )}
            <p className="text-slate mt-3 text-sm">
              An <strong className="text-bone">Umpire</strong> icon appears with your other apps.
              Open it from there: it runs full screen, without the browser bars.
            </p>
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
