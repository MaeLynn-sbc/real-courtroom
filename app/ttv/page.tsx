import type { Metadata } from "next";

import ScrollTvPage from "@/app/scroll/page";

// Owner request (2026-12-05): "/ttv will be great" — a shorter address
// for the tournament's scrolling TV screen, in the same family as /tv
// (open play, which stays where it is), /rtv and /stv. Exactly the same
// screen as /scroll, which keeps working for any TV that already has it
// open or bookmarked.
export const metadata: Metadata = {
  title: "Tournament — Now Playing",
  robots: { index: false, follow: false },
};

// Written out here, not re-exported: Next reads this setting from the
// file itself.
export const dynamic = "force-dynamic";

export default ScrollTvPage;
