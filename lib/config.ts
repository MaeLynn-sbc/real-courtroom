// No server-only imports (e.g. lib/env.ts) here — this file is imported by
// client components (dashboard-header.tsx, dashboard-sidebar.tsx), and
// bundling env validation into the browser crashes on load since
// process.env is empty client-side.
export const siteConfig = {
  name: "The Courtroom",
  shortName: "TCPMS",
  description:
    "Court management, scheduling, and operations for The Courtroom indoor pickleball facility.",
} as const;

export interface DashboardNavItem {
  title: string;
  href: string;
}

interface DashboardNavGroup {
  label: string;
  items: DashboardNavItem[];
}

// v1.1: grouped by how staff actually work, not by module — Operations is
// what reception touches every day and is listed first; Administration is
// setup/management screens. See ARCHITECTURE.md's v1.1 Sub-phase 1
// addendum for the full reasoning.
// No entry here for /dashboard/open-play — that's the old, dormant
// OpenPlaySession/OpenPlayQueue system (see prisma/schema.prisma's own
// comment above those models). The route and its underlying code are
// untouched and still reachable directly; only the nav link is gone, so
// staff can't land on it and think something's broken. The live system
// is /dashboard/admin/open-play-capacity, below.
export const dashboardNavGroups: DashboardNavGroup[] = [
  {
    label: "Operations",
    items: [
      { title: "Dashboard", href: "/dashboard" },
      { title: "Shift", href: "/dashboard/shift" },
      // Regular/Fri-Sat Open Play live here, not in Administration —
      // staff touch these every day, same reasoning as the rest of
      // Operations (see this file's own v1.1 comment above). "Regular"
      // (not "Weeknight" — renamed, label only, nothing internal) since
      // this drop-in mode isn't strictly weeknights-only; it also runs
      // Friday/Saturday afternoons before the capacity night takes
      // over. Links straight to tonight's check-in via the /today
      // redirect route; Fri/Sat links to the existing capacity/roster
      // list page.
      //
      // Ordered ahead of Bookings/Verify Payments/Verify Open Play
      // Payments per staff request (2026-07-30): open play is a
      // nightly operational task reached for constantly, it shouldn't
      // sit below the verification screens.
      { title: "Regular Open Play", href: "/dashboard/admin/open-play-capacity/today" },
      { title: "Fri/Sat Open Play", href: "/dashboard/admin/open-play-capacity" },
      // Sandbox for the rotation line on /rtv (owner, 2026-09-17). Sample
      // names only, never charged; meant to replace the two entries above
      // once it's proven.
      { title: "Practice", href: "/dashboard/practice" },
      { title: "Bookings", href: "/dashboard/bookings" },
      { title: "Verify Payments", href: "/dashboard/bookings/verify-payments" },
      {
        title: "Verify Open Play Payments",
        href: "/dashboard/admin/open-play-capacity/verify-payments",
      },
      { title: "Shop", href: "/dashboard/products" },
      // Previously reachable only by typing the URL directly or via a
      // booking's own "add a coach" step — no nav entry at all. Route
      // protection (lib/rbac.ts: BOOKINGS_MANAGE) is unchanged by this;
      // see dashboard-sidebar.tsx's own note on why this list isn't
      // itself permission-filtered.
      { title: "Coaching", href: "/dashboard/coaching" },
      // Moved from Administration per staff request (2026-08-01):
      // reconciling cash/GCash and logging expenses are nightly closing
      // tasks, not setup screens — same "reception touches this every
      // day" reasoning as the rest of Operations. Title shortened from
      // "Cash & GCash Reconciliation"; href/page unchanged.
      { title: "Accounts Reconciliation", href: "/dashboard/admin/gcash-reconciliation" },
      { title: "Expenses", href: "/dashboard/admin/expenses" },
      { title: "Reports", href: "/dashboard/reports" },
      { title: "Equipment", href: "/dashboard/equipment" },
      { title: "Lockers", href: "/dashboard/lockers" },
    ],
  },
  {
    label: "Tournaments",
    items: [
      { title: "Tournaments", href: "/dashboard/tournaments" },
      { title: "Players", href: "/dashboard/players" },
      { title: "Memberships", href: "/dashboard/memberships" },
    ],
  },
  {
    label: "Administration",
    items: [
      { title: "Courts", href: "/dashboard/courts" },
      { title: "Block Courts", href: "/dashboard/admin/special-events" },
      // Owner (2026-10-01): which hours Courts 1-3 run open play instead
      // of bookings, every day.
      { title: "Open Play Schedule", href: "/dashboard/admin/open-play-schedule" },
      // Owner (2026-12-22): promo prices for open play (lib/holiday-promo.ts).
      { title: "Promo", href: "/dashboard/admin/promo" },
      { title: "Employees", href: "/dashboard/admin/employees" },
      { title: "Roles", href: "/dashboard/admin/roles" },
      { title: "Payroll", href: "/dashboard/payroll" },
      { title: "Payment Methods", href: "/dashboard/admin/payment-methods" },
      { title: "Shop Catalog", href: "/dashboard/admin/products" },
      { title: "Website", href: "/dashboard/admin/website" },
      { title: "TV Display", href: "/dashboard/admin/tv-display" },
      { title: "Audit Logs", href: "/dashboard/admin/audit-logs" },
      { title: "Settings", href: "/dashboard/admin/settings" },
      { title: "Sales", href: "/dashboard/sales" },
      { title: "Analytics", href: "/dashboard/analytics" },
      { title: "Announcements", href: "/dashboard/announcements" },
      { title: "Diagnostics", href: "/dashboard/admin/diagnostics" },
    ],
  },
];

// Owner-only "visible only to me" item, deliberately NOT in
// dashboardNavGroups (which every staff member sees) — appended to the
// Administration group by both the desktop sidebar and the phone menu
// only when the viewer has permission. See dashboard-sidebar.tsx.
export const OPEN_PLAY_SPECIAL_ITEM: DashboardNavItem = {
  title: "Special Open Play",
  href: "/dashboard/admin/openplayspecial",
};

// Flattened view — used anywhere that just needs every nav destination
// without caring about grouping (e.g. active-link matching).
// The whole menu for a tournament-only account (lib/rbac.ts's
// isTournamentOnlyAccount) — an outside organizer's login sees just this.
export const tournamentOnlyNavGroups: typeof dashboardNavGroups = [
  { label: "Tournaments", items: [{ title: "Tournaments", href: "/dashboard/tournaments" }] },
];

export const dashboardNavItems: DashboardNavItem[] = dashboardNavGroups.flatMap(
  (group) => group.items,
);
