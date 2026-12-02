import { CHANGE_PASSWORD_PATH, canAccessRoute, requiresPasswordChangeRedirect } from "@/lib/rbac";
import { PERMISSIONS } from "@/types/permissions";

describe("canAccessRoute", () => {
  it("allows unprotected routes for anyone", () => {
    expect(canAccessRoute("/", false, [])).toBe("allowed");
  });

  it("requires authentication for protected routes", () => {
    expect(canAccessRoute("/dashboard", false, [])).toBe("unauthenticated");
  });

  it("denies authenticated users without the required permission", () => {
    expect(canAccessRoute("/dashboard", true, [])).toBe("forbidden");
  });

  it("allows authenticated users with the required permission", () => {
    expect(canAccessRoute("/dashboard", true, [PERMISSIONS.DASHBOARD_ACCESS])).toBe("allowed");
  });

  it("matches nested paths under a protected prefix", () => {
    expect(canAccessRoute("/dashboard/settings", true, [PERMISSIONS.DASHBOARD_ACCESS])).toBe(
      "allowed",
    );
  });

  it("requires the more specific permission for a nested route with a stricter rule", () => {
    expect(canAccessRoute("/dashboard/courts/new", true, [PERMISSIONS.DASHBOARD_ACCESS])).toBe(
      "forbidden",
    );
    expect(
      canAccessRoute("/dashboard/courts/new", true, [
        PERMISSIONS.DASHBOARD_ACCESS,
        PERMISSIONS.COURTS_MANAGE,
      ]),
    ).toBe("allowed");
  });

  it("falls back to the parent rule for sibling routes that aren't the nested one", () => {
    expect(canAccessRoute("/dashboard/courts", true, [PERMISSIONS.DASHBOARD_ACCESS])).toBe(
      "allowed",
    );
  });

  // Payroll Batch 1 access control: "Owner-only enforced server-side on
  // every payroll route. Nav hiding alone is insufficient." A non-owner
  // session (DASHBOARD_ACCESS only, no PAYROLL_MANAGE) must be forbidden
  // server-side here, not just hidden from the sidebar.
  it("forbids a non-owner session from the payroll route, even with general dashboard access", () => {
    expect(canAccessRoute("/dashboard/payroll", true, [PERMISSIONS.DASHBOARD_ACCESS])).toBe(
      "forbidden",
    );
  });

  it("allows a session with PAYROLL_MANAGE onto the payroll route", () => {
    expect(
      canAccessRoute("/dashboard/payroll", true, [
        PERMISSIONS.DASHBOARD_ACCESS,
        PERMISSIONS.PAYROLL_MANAGE,
      ]),
    ).toBe("allowed");
  });

  it("gates the entire bookings section, not just a sub-route, unlike courts", () => {
    expect(canAccessRoute("/dashboard/bookings", true, [PERMISSIONS.DASHBOARD_ACCESS])).toBe(
      "forbidden",
    );
    expect(canAccessRoute("/dashboard/bookings/abc123", true, [PERMISSIONS.DASHBOARD_ACCESS])).toBe(
      "forbidden",
    );
    expect(
      canAccessRoute("/dashboard/bookings", true, [
        PERMISSIONS.DASHBOARD_ACCESS,
        PERMISSIONS.BOOKINGS_MANAGE,
      ]),
    ).toBe("allowed");
  });

  it("gates coaching availability/rates more strictly than the coaching sessions list", () => {
    expect(canAccessRoute("/dashboard/coaching", true, [PERMISSIONS.BOOKINGS_MANAGE])).toBe(
      "allowed",
    );
    expect(
      canAccessRoute("/dashboard/coaching/availability", true, [PERMISSIONS.BOOKINGS_MANAGE]),
    ).toBe("forbidden");
    expect(
      canAccessRoute("/dashboard/coaching/availability", true, [
        PERMISSIONS.COACHING_MANAGE_OWN_AVAILABILITY,
      ]),
    ).toBe("allowed");
    expect(canAccessRoute("/dashboard/coaching/rates", true, [PERMISSIONS.BOOKINGS_MANAGE])).toBe(
      "forbidden",
    );
    expect(
      canAccessRoute("/dashboard/coaching/rates", true, [PERMISSIONS.COACHING_MANAGE_RATES]),
    ).toBe("allowed");
  });

  it("gates GCash reconciliation more strictly than the /dashboard/admin parent (SYSTEM_ADMIN)", () => {
    expect(
      canAccessRoute("/dashboard/admin/gcash-reconciliation", true, [PERMISSIONS.SYSTEM_ADMIN]),
    ).toBe("forbidden");
    expect(
      canAccessRoute("/dashboard/admin/gcash-reconciliation", true, [
        PERMISSIONS.ACCOUNTS_CONFIRM_GCASH_RECONCILIATION,
      ]),
    ).toBe("allowed");
  });

  it("gates expenses on its own permission, not the /dashboard/admin parent's SYSTEM_ADMIN default", () => {
    expect(canAccessRoute("/dashboard/admin/expenses", true, [PERMISSIONS.SYSTEM_ADMIN])).toBe(
      "forbidden",
    );
    expect(
      canAccessRoute("/dashboard/admin/expenses", true, [PERMISSIONS.ACCOUNTS_RECORD_EXPENSE]),
    ).toBe("allowed");
  });

  // The page itself says "staff can view, owner can edit" (BUILD-SPEC.md
  // §13) — any signed-in staff member should reach it, same floor as
  // /dashboard itself, not the /dashboard/admin parent's SYSTEM_ADMIN
  // default. The two mutations (regenerateDisplaySlugAction,
  // setAnnouncementRepeatCountAction) enforce owner-only independently,
  // inside each action — this route rule only ever governed the view.
  it("gates TV Display on plain DASHBOARD_ACCESS, not the /dashboard/admin parent's SYSTEM_ADMIN default", () => {
    expect(
      canAccessRoute("/dashboard/admin/tv-display", true, [PERMISSIONS.DASHBOARD_ACCESS]),
    ).toBe("allowed");
    expect(canAccessRoute("/dashboard/admin/tv-display", true, [])).toBe("forbidden");
  });

  // The bare capacity-defaults page is deliberately SYSTEM_ADMIN — see
  // actions/open-play-capacity.actions.ts's own comment: "Business-
  // policy configuration (same category as Court Hours)... not by the
  // OPEN_PLAY_MANAGE permission the (separate) rotation feature uses."
  // Its sub-routes (today's check-in redirect, any [date] roster page,
  // and payment verification) are day-to-day operations — actions/
  // open-play-checkin.actions.ts and actions/open-play-registration-
  // payment-proof.actions.ts both actually require OPEN_PLAY_MANAGE for
  // their mutations — so the trailing-slash prefix rule covers exactly
  // those sub-routes without loosening the bare defaults page, which
  // has no trailing segment and so never matches a ".../" prefix.
  // Real incident (2026-08-14): requiresPasswordChangeRedirect forces a
  // must-change account here, but canAccessRoute used to gate this page
  // like any other under /dashboard's generic DASHBOARD_ACCESS rule — a
  // role missing that one permission (production's TOURNAMENT_DIRECTOR,
  // in practice) got trapped: redirected here by the password check,
  // then rejected as forbidden for lacking DASHBOARD_ACCESS, with no way
  // out. Any authenticated session must always be able to reach this
  // page, regardless of its permissions — that's the whole point of it
  // being the one place a must-change account is allowed to land.
  it("always allows an authenticated session onto the change-password page, even with zero permissions", () => {
    expect(canAccessRoute(CHANGE_PASSWORD_PATH, true, [])).toBe("allowed");
    expect(canAccessRoute(`${CHANGE_PASSWORD_PATH}/confirm`, true, [])).toBe("allowed");
  });

  it("still requires authentication for the change-password page — the exemption is permission-only", () => {
    expect(canAccessRoute(CHANGE_PASSWORD_PATH, false, [])).toBe("unauthenticated");
  });

  it("gates open-play-capacity's day-to-day sub-routes on OPEN_PLAY_MANAGE, while the bare defaults page stays SYSTEM_ADMIN-only", () => {
    const openPlayManage = [PERMISSIONS.OPEN_PLAY_MANAGE];

    expect(canAccessRoute("/dashboard/admin/open-play-capacity/today", true, openPlayManage)).toBe(
      "allowed",
    );
    expect(
      canAccessRoute("/dashboard/admin/open-play-capacity/2026-07-29", true, openPlayManage),
    ).toBe("allowed");
    expect(
      canAccessRoute("/dashboard/admin/open-play-capacity/verify-payments", true, openPlayManage),
    ).toBe("allowed");
    expect(
      canAccessRoute(
        "/dashboard/admin/open-play-capacity/verify-payments/abc123",
        true,
        openPlayManage,
      ),
    ).toBe("allowed");

    // The bare defaults page — no trailing segment — must NOT be
    // unlocked by OPEN_PLAY_MANAGE; it stays behind the parent's
    // SYSTEM_ADMIN default, deliberately.
    expect(canAccessRoute("/dashboard/admin/open-play-capacity", true, openPlayManage)).toBe(
      "forbidden",
    );
    expect(
      canAccessRoute("/dashboard/admin/open-play-capacity", true, [PERMISSIONS.SYSTEM_ADMIN]),
    ).toBe("allowed");
  });
});

describe("requiresPasswordChangeRedirect", () => {
  it("does nothing when mustChangePassword is false", () => {
    expect(requiresPasswordChangeRedirect("/dashboard/bookings", false)).toBe(false);
    expect(requiresPasswordChangeRedirect(CHANGE_PASSWORD_PATH, false)).toBe(false);
  });

  it("redirects away from any other /dashboard path when mustChangePassword is true", () => {
    expect(requiresPasswordChangeRedirect("/dashboard/bookings", true)).toBe(true);
    expect(requiresPasswordChangeRedirect("/dashboard", true)).toBe(true);
  });

  it("allows the change-password page itself, and nested paths under it", () => {
    expect(requiresPasswordChangeRedirect(CHANGE_PASSWORD_PATH, true)).toBe(false);
    expect(requiresPasswordChangeRedirect(`${CHANGE_PASSWORD_PATH}/confirm`, true)).toBe(false);
  });
});

describe("tournament-only accounts", () => {
  const { isTournamentOnlyAccount, tournamentOnlyMayVisit } = jest.requireActual("@/lib/rbac");

  it("is a role with tournaments and nothing else", () => {
    expect(isTournamentOnlyAccount(["dashboard:access", "tournaments:manage"])).toBe(true);
    expect(isTournamentOnlyAccount(["tournaments:manage"])).toBe(true);
  });

  it("is not a role with any other permission, or without tournaments", () => {
    expect(
      isTournamentOnlyAccount(["dashboard:access", "tournaments:manage", "bookings:manage"]),
    ).toBe(false);
    expect(isTournamentOnlyAccount(["dashboard:access"])).toBe(false);
    expect(isTournamentOnlyAccount([])).toBe(false);
  });

  it("may only be in the tournaments section and on the change-password page", () => {
    expect(tournamentOnlyMayVisit("/dashboard/tournaments")).toBe(true);
    expect(tournamentOnlyMayVisit("/dashboard/tournaments/abc/categories/def")).toBe(true);
    expect(tournamentOnlyMayVisit("/dashboard/change-password")).toBe(true);
    expect(tournamentOnlyMayVisit("/dashboard")).toBe(false);
    expect(tournamentOnlyMayVisit("/dashboard/tournaments-archive")).toBe(false);
    expect(tournamentOnlyMayVisit("/dashboard/sales")).toBe(false);
  });
});
