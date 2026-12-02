import { PERMISSIONS, type PermissionKey } from "@/types/permissions";

interface RouteRule {
  prefix: string;
  permission: PermissionKey;
}

// Route-prefix -> required-permission config. This is the mechanism future
// phases plug into as new protected sections are added — permissions
// themselves are database-configurable (see prisma/seed.ts), only the
// mapping of a URL prefix to a required permission key lives in code.
const PROTECTED_ROUTES: RouteRule[] = [
  { prefix: "/dashboard", permission: PERMISSIONS.DASHBOARD_ACCESS },
  { prefix: "/dashboard/courts/new", permission: PERMISSIONS.COURTS_MANAGE },
  { prefix: "/dashboard/bookings", permission: PERMISSIONS.BOOKINGS_MANAGE },
  { prefix: "/dashboard/open-play", permission: PERMISSIONS.OPEN_PLAY_MANAGE },
  { prefix: "/dashboard/practice", permission: PERMISSIONS.OPEN_PLAY_MANAGE },
  { prefix: "/dashboard/tournaments", permission: PERMISSIONS.TOURNAMENTS_MANAGE },
  { prefix: "/dashboard/players", permission: PERMISSIONS.PLAYERS_MANAGE },
  { prefix: "/dashboard/memberships", permission: PERMISSIONS.PLAYERS_MANAGE },
  { prefix: "/dashboard/equipment", permission: PERMISSIONS.EQUIPMENT_MANAGE },
  { prefix: "/dashboard/lockers", permission: PERMISSIONS.EQUIPMENT_MANAGE },
  { prefix: "/dashboard/products", permission: PERMISSIONS.EQUIPMENT_MANAGE },
  { prefix: "/dashboard/reports", permission: PERMISSIONS.REPORTS_MANAGE },
  { prefix: "/dashboard/analytics", permission: PERMISSIONS.REPORTS_MANAGE },
  { prefix: "/dashboard/sales", permission: PERMISSIONS.REPORTS_MANAGE },
  { prefix: "/dashboard/announcements/new", permission: PERMISSIONS.SYSTEM_ADMIN },
  { prefix: "/dashboard/admin", permission: PERMISSIONS.SYSTEM_ADMIN },
  // v1.1: Employee/Role management is Owner-only (USERS_MANAGE), a
  // stricter rule than the /dashboard/admin parent's SYSTEM_ADMIN default
  // — longest-prefix-match means these two override it, everything else
  // under /dashboard/admin (Audit Logs, Settings, Diagnostics) inherits
  // SYSTEM_ADMIN as before.
  { prefix: "/dashboard/admin/employees", permission: PERMISSIONS.USERS_MANAGE },
  { prefix: "/dashboard/admin/roles", permission: PERMISSIONS.USERS_MANAGE },
  // v1.2 DRAFT (coaching sessions, Gate 2): sessions list gates the same
  // as bookings (BOOKINGS_MANAGE) — availability and rates are more
  // specific sub-routes that override it, same longest-prefix-match
  // pattern as /dashboard/admin/employees above.
  { prefix: "/dashboard/coaching", permission: PERMISSIONS.BOOKINGS_MANAGE },
  {
    prefix: "/dashboard/coaching/availability",
    permission: PERMISSIONS.COACHING_MANAGE_OWN_AVAILABILITY,
  },
  { prefix: "/dashboard/coaching/rates", permission: PERMISSIONS.COACHING_MANAGE_RATES },
  // Payroll Batch 1: owner-only via PAYROLL_MANAGE (see prisma/seed.ts's
  // OWNER grant), not the /dashboard/admin parent's broader SYSTEM_ADMIN.
  { prefix: "/dashboard/payroll", permission: PERMISSIONS.PAYROLL_MANAGE },
  // GCash reconciliation Gate 1 follow-up: overrides the /dashboard/admin
  // parent's SYSTEM_ADMIN default (same longest-prefix-match override
  // pattern as /dashboard/admin/employees and /dashboard/admin/roles
  // above) — the screen itself is now gated on the narrower, owner-
  // assignable permission, not just the action calls beneath it.
  {
    prefix: "/dashboard/admin/gcash-reconciliation",
    permission: PERMISSIONS.ACCOUNTS_CONFIRM_GCASH_RECONCILIATION,
  },
  // Expenses tracking Gate 1: overrides the /dashboard/admin parent's
  // SYSTEM_ADMIN default (same longest-prefix-match override pattern as
  // /dashboard/admin/employees and /dashboard/admin/roles above) — the
  // screen itself is gated on the narrower, owner-assignable permission,
  // not just the action calls beneath it.
  { prefix: "/dashboard/admin/expenses", permission: PERMISSIONS.ACCOUNTS_RECORD_EXPENSE },
  // TV Display: overrides the /dashboard/admin parent's SYSTEM_ADMIN
  // default (same longest-prefix-match override pattern as the three
  // rules above) — the page's own comment and BUILD-SPEC.md §13 both
  // say "staff can view, owner can edit," but nothing had ever added
  // the override making that true; every signed-in staff member was
  // silently blocked from a page that documents itself as viewable by
  // any of them. DASHBOARD_ACCESS (every role holds it) is the
  // correct floor here, not a narrower permission — viewing the URL/QR
  // isn't itself a privileged action. The two mutations
  // (regenerateDisplaySlugAction, setAnnouncementRepeatCountAction)
  // stay owner-only independently, via their own requireSystemAdmin
  // call inside each action — unaffected by this route-level change.
  { prefix: "/dashboard/admin/tv-display", permission: PERMISSIONS.DASHBOARD_ACCESS },
  // Open Play's day-to-day sub-routes (today's check-in redirect, every
  // [date] roster page, payment verification and its [proofId] page) —
  // overrides the /dashboard/admin parent's SYSTEM_ADMIN default with
  // the SAME permission actions/open-play-checkin.actions.ts and
  // actions/open-play-registration-payment-proof.actions.ts already
  // require for their own mutations (OPEN_PLAY_MANAGE), which staff
  // were silently locked out of ever reaching. The TRAILING SLASH is
  // load-bearing: it's what keeps this rule from also matching the
  // bare /dashboard/admin/open-play-capacity defaults page (no
  // trailing segment, so it never starts with a prefix that has one) —
  // that page is deliberately SYSTEM_ADMIN-only, per
  // open-play-capacity.actions.ts's own comment: "Business-policy
  // configuration (same category as Court Hours)... not by the
  // OPEN_PLAY_MANAGE permission the (separate) rotation feature uses."
  { prefix: "/dashboard/admin/open-play-capacity/", permission: PERMISSIONS.OPEN_PLAY_MANAGE },
  // Special events (owner request, 2026-08-08): overrides the
  // /dashboard/admin parent's SYSTEM_ADMIN default with the same
  // permission that already gates the sibling per-court maintenance
  // feature (scheduleMaintenanceAction, actions/court.actions.ts) —
  // this is that same mechanism, just multi-court and reason-typed.
  { prefix: "/dashboard/admin/special-events", permission: PERMISSIONS.COURTS_MANAGE },
];

export type RouteAccessDecision = "allowed" | "unauthenticated" | "forbidden";

// v1.2: the only page a must-change-password account may reach under
// /dashboard. Logout needs no special-casing here — signOut() posts to
// an /api/auth/* route, outside middleware's /dashboard/:path* matcher.
export const CHANGE_PASSWORD_PATH = "/dashboard/change-password";

// Checked BEFORE canAccessRoute's permission logic (see middleware.ts) —
// a must-change account is blocked from everything under /dashboard
// regardless of what permissions its role would otherwise grant, until it
// changes its password. Kept as its own pure function (not folded into
// canAccessRoute) because it's a different kind of decision: permission-
// independent, and applies even to paths canAccessRoute would otherwise
// mark "allowed" (e.g. the /dashboard root itself).
export function requiresPasswordChangeRedirect(
  pathname: string,
  mustChangePassword: boolean,
): boolean {
  return mustChangePassword && !pathname.startsWith(CHANGE_PASSWORD_PATH);
}

// Picks the longest (most specific) matching prefix rather than the first
// match in array order, so nested rules like /dashboard/courts/new can
// require a stricter permission than their /dashboard parent regardless of
// where they're declared in PROTECTED_ROUTES.
function matchRoute(pathname: string): RouteRule | undefined {
  const matches = PROTECTED_ROUTES.filter((rule) => pathname.startsWith(rule.prefix));

  if (matches.length === 0) {
    return undefined;
  }

  return matches.reduce((longest, rule) =>
    rule.prefix.length > longest.prefix.length ? rule : longest,
  );
}

// Owner request (2026-12-02): "can we create a log in that the person
// can only view the tournament page and nothing else" — for an outside
// organizer running their event on our system.
//
// A tournament-only account is one whose role grants tournaments and
// NOTHING else (dashboard access aside) — exactly the seeded Tournament
// Director role. Such an account is kept inside /dashboard/tournaments:
// the dashboard home (revenue, bookings, shifts) redirects there and the
// menu shows only Tournaments. Grant the role any other permission and
// it becomes an ordinary staff account again.
export const TOURNAMENTS_HOME_PATH = "/dashboard/tournaments";

export function isTournamentOnlyAccount(permissions: string[]): boolean {
  return (
    permissions.includes(PERMISSIONS.TOURNAMENTS_MANAGE) &&
    permissions.every(
      (permission) =>
        permission === PERMISSIONS.TOURNAMENTS_MANAGE ||
        permission === PERMISSIONS.DASHBOARD_ACCESS,
    )
  );
}

/** Where a tournament-only account may be: its own section, and the change-password page. */
export function tournamentOnlyMayVisit(pathname: string): boolean {
  return (
    pathname === TOURNAMENTS_HOME_PATH ||
    pathname.startsWith(`${TOURNAMENTS_HOME_PATH}/`) ||
    pathname.startsWith(CHANGE_PASSWORD_PATH)
  );
}

export function hasPermission(permissions: string[], permission: PermissionKey): boolean {
  return permissions.includes(permission);
}

export function canAccessRoute(
  pathname: string,
  isAuthenticated: boolean,
  permissions: string[],
): RouteAccessDecision {
  const rule = matchRoute(pathname);

  if (!rule) {
    return "allowed";
  }

  if (!isAuthenticated) {
    return "unauthenticated";
  }

  // Real incident (2026-08-14): CHANGE_PASSWORD_PATH's own comment above
  // has always claimed this is "the only page a must-change-password
  // account may reach under /dashboard" — but nothing here actually
  // enforced that. It fell under the generic /dashboard rule (requires
  // DASHBOARD_ACCESS), same as every other page, so a role missing that
  // one permission (found live: production's TOURNAMENT_DIRECTOR role,
  // drifted from its own seeded default of
  // [DASHBOARD_ACCESS, TOURNAMENTS_MANAGE] at some point via the Roles
  // admin page) got trapped: mustChangePassword redirects it here, but
  // reaching the page it was just redirected to gets rejected as
  // forbidden — an inescapable loop with no way to ever change the
  // password and unlock anything else. Any authenticated account must
  // always be able to reach this one page, regardless of what
  // permissions its role does or doesn't currently hold.
  if (pathname.startsWith(CHANGE_PASSWORD_PATH)) {
    return "allowed";
  }

  return hasPermission(permissions, rule.permission) ? "allowed" : "forbidden";
}
