"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Keeps the public tournament page live (owner request, 2026-11-30: "i
// want live scores"). The page is server-rendered on every request, so
// "live" is just asking for it again — router.refresh() swaps in the new
// scores without a reload, a flash, or losing the visitor's scroll
// position. Paused while the tab is in the background, so a phone left in
// a pocket isn't polling the server all afternoon.
export function PublicLiveRefresh({ intervalMs }: { intervalMs: number }) {
  const router = useRouter();

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    }, intervalMs);
    function onVisible() {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [intervalMs, router]);

  return null;
}
