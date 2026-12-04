import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Umpire — The Courtroom",
  robots: { index: false, follow: false },
  // Owner request (2026-12-04): the umpire screen installs as its own
  // home-screen app ("Umpire"), opening straight on /umpire, full screen
  // and free to rotate — the main site's manifest is portrait-only and
  // opens the home page.
  manifest: "/umpire/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Umpire", statusBarStyle: "default" },
};

// Scoring is done by thumb, fast. Pinch/double-tap zoom on a rally button
// would cost points, so zoom is off for this app only.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function UmpireLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-navy-900 text-bone min-h-svh touch-manipulation select-none">{children}</div>
  );
}
