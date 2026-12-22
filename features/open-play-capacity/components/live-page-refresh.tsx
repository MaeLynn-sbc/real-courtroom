"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Owner (2026-12-22): "just fix it" — staff shouldn't have to remember to
// refresh the open play screen.
//
// 1. Data: router.refresh() every intervalSeconds re-renders the server
//    data (tabs, totals, check-ins) without remounting client components,
//    so anything typed or opened on the page stays put. 0 = off (the
//    Fri/Sat screen already polls in OpenPlaySessionTabs).
// 2. New version: after a deploy the open tab would keep running old
//    JavaScript (missing buttons, crashes on stale chunks). This checks
//    /api/version every minute and, once it changes, reloads the page —
//    but only after a minute with no taps or typing and nothing focused,
//    so it never interrupts someone mid-settle.
const VERSION_CHECK_MS = 60_000;
const IDLE_BEFORE_RELOAD_MS = 60_000;

async function fetchVersion(): Promise<string | null> {
  try {
    const response = await fetch("/api/version", { cache: "no-store" });
    if (!response.ok) return null;
    const body = (await response.json()) as { version?: string };
    return body.version ?? null;
  } catch {
    return null;
  }
}

export function LivePageRefresh({ intervalSeconds }: { intervalSeconds: number }) {
  const router = useRouter();

  useEffect(() => {
    if (intervalSeconds <= 0) return;
    const id = setInterval(() => router.refresh(), intervalSeconds * 1000);
    return () => clearInterval(id);
  }, [intervalSeconds, router]);

  useEffect(() => {
    let loadedVersion: string | null = null;
    let newVersionReady = false;
    let lastActivity = Date.now();
    const markActive = () => {
      lastActivity = Date.now();
    };
    const events = ["pointerdown", "keydown", "input"] as const;
    events.forEach((name) => window.addEventListener(name, markActive, true));

    const check = async () => {
      if (!newVersionReady) {
        const current = await fetchVersion();
        if (current === null) return;
        if (loadedVersion === null) loadedVersion = current;
        else if (current !== loadedVersion) newVersionReady = true;
      }
      const typing = document.activeElement?.matches("input, textarea, select, [contenteditable]") ?? false;
      if (newVersionReady && !typing && Date.now() - lastActivity >= IDLE_BEFORE_RELOAD_MS) {
        window.location.reload();
      }
    };
    void check();
    const id = setInterval(() => void check(), VERSION_CHECK_MS);
    return () => {
      clearInterval(id);
      events.forEach((name) => window.removeEventListener(name, markActive, true));
    };
  }, []);

  return null;
}
