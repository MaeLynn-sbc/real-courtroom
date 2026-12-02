"use client";

import { Banknote, Menu, Receipt, UserCheck } from "lucide-react";
import { NAV_ICONS } from "@/components/layout/nav-icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { UserNav } from "@/components/layout/user-nav";
import { Logo } from "@/components/shared/logo";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import {
  OPEN_PLAY_SPECIAL_ITEM,
  dashboardNavGroups,
  siteConfig,
  tournamentOnlyNavGroups,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import type { shiftService } from "@/services/shift/shift.service";

const onDutyTimeFormatter = new Intl.DateTimeFormat("en-PH", {
  hour: "numeric",
  minute: "2-digit",
});

// null = the viewer doesn't hold SYSTEM_ADMIN, so app/dashboard/layout.tsx
// never even queried open shifts — distinct from an empty array, which
// means "permitted, nobody's clocked in right now." Both render
// differently below (indicator hidden vs. shown with a 0).
type OnDutyShifts = Awaited<ReturnType<typeof shiftService.listOpenShiftsWithEmployee>> | null;

interface DashboardHeaderProps {
  // Same owner-only item the desktop sidebar appends (see
  // OPEN_PLAY_SPECIAL_ITEM) — the phone menu used to leave it out, so it
  // was unreachable on a phone (2026-10-05 mobile audit).
  canViewOpenPlaySpecial?: boolean;
  // An outside organizer's login — the phone menu shows only Tournaments,
  // same as the desktop sidebar.
  tournamentOnly?: boolean;
  pendingVerificationCount: number;
  pendingOpenPlayVerificationCount: number;
  onDutyShifts: OnDutyShifts;
}

export function DashboardHeader({
  canViewOpenPlaySpecial = false,
  tournamentOnly = false,
  pendingVerificationCount,
  pendingOpenPlayVerificationCount,
  onDutyShifts,
}: DashboardHeaderProps) {
  // Reported on mobile (2026-08-17): "when u press menu and then bookings,
  // it doesnt go to bookings right away." The Sheet was uncontrolled, so
  // nothing ever closed it — tapping a nav link DID navigate, but the
  // drawer stayed open on top of the new page, so it read as "nothing
  // happened" until you closed it by hand.
  //
  // Closing on pathname change rather than only in each link's onClick:
  // it fires when the navigation actually commits, covers every link
  // automatically (including any added later), and also closes the drawer
  // on browser back/forward. The onClick below is the companion case —
  // tapping the page you're already on leaves pathname unchanged, so
  // there'd be no change to react to.
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  return (
    <header className="border-border/60 bg-background/80 sticky top-0 z-40 flex h-16 items-center gap-3 border-b px-4 backdrop-blur-md md:px-6">
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger
          render={
            <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu">
              <Menu className="size-5" aria-hidden="true" />
            </Button>
          }
        />
        <SheetContent side="left" className="w-64 overflow-y-auto">
          <SheetHeader className="flex-row items-center gap-2">
            <Logo size="sm" />
            <SheetTitle>{siteConfig.name}</SheetTitle>
          </SheetHeader>
          <nav className="flex flex-col gap-4 p-3">
            {(tournamentOnly ? tournamentOnlyNavGroups : dashboardNavGroups).map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                <h2 className="text-muted-foreground px-3 pb-1 text-xs font-semibold tracking-wide uppercase">
                  {group.label}
                </h2>
                {(group.label === "Administration" && canViewOpenPlaySpecial
                  ? [...group.items, OPEN_PLAY_SPECIAL_ITEM]
                  : group.items
                ).map((item) => {
                  const Icon = NAV_ICONS[item.href];
                  const isActive =
                    pathname === item.href || (pathname ?? "").startsWith(`${item.href}/`);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMenuOpen(false)}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "hover:bg-accent hover:text-accent-foreground flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium",
                        isActive && "bg-accent text-accent-foreground",
                      )}
                    >
                      {Icon ? <Icon className="size-4" aria-hidden="true" /> : null}
                      {item.title}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </SheetContent>
      </Sheet>

      <Link href="/dashboard" className="flex items-center gap-2 md:hidden">
        <Logo size="sm" />
        <span className="text-sm font-semibold tracking-tight">{siteConfig.name}</span>
      </Link>

      <div className="ml-auto flex items-center gap-2">
        {/* Reported live: the old icon + tiny corner-dot badge (a 20px
            circle with 10px text) was easy for staff to miss entirely on
            a busy desk screen. Now a real, wide pill — icon, a large bold
            count, and a plain-language label — same destructive/red
            treatment as before (still reads as "needs attention"), just
            actually sized to be seen at a glance instead of squinted at.
            The label collapses on narrow screens; the icon and count
            never do. */}
        {pendingVerificationCount > 0 ? (
          <Link
            href="/dashboard/bookings/verify-payments"
            aria-label={`${pendingVerificationCount} payment ${pendingVerificationCount === 1 ? "verification" : "verifications"} pending`}
            className="border-destructive/40 bg-destructive/15 text-destructive hover:bg-destructive/25 flex items-center gap-2 rounded-xl border px-3 py-2 transition-colors"
          >
            <Receipt className="size-5 shrink-0" aria-hidden="true" />
            <span className="text-base leading-none font-bold">{pendingVerificationCount}</span>
            <span className="hidden text-sm leading-none font-semibold sm:inline">
              {pendingVerificationCount === 1 ? "payment to verify" : "payments to verify"}
            </span>
          </Link>
        ) : null}
        {pendingOpenPlayVerificationCount > 0 ? (
          <Link
            href="/dashboard/admin/open-play-capacity/verify-payments"
            aria-label={`${pendingOpenPlayVerificationCount} open-play payment ${pendingOpenPlayVerificationCount === 1 ? "verification" : "verifications"} pending`}
            className="border-destructive/40 bg-destructive/15 text-destructive hover:bg-destructive/25 flex items-center gap-2 rounded-xl border px-3 py-2 transition-colors"
          >
            <Banknote className="size-5 shrink-0" aria-hidden="true" />
            <span className="text-base leading-none font-bold">
              {pendingOpenPlayVerificationCount}
            </span>
            <span className="hidden text-sm leading-none font-semibold sm:inline">
              {pendingOpenPlayVerificationCount === 1
                ? "open play payment to verify"
                : "open play payments to verify"}
            </span>
          </Link>
        ) : null}
        {/* Who's on duty — driven by open Shifts, not login sessions
            (staff staying signed in after going home would otherwise
            show as "on duty" when they aren't). null means the viewer
            doesn't hold SYSTEM_ADMIN; the indicator is absent entirely
            for them, not shown-and-empty. */}
        {onDutyShifts !== null ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`${onDutyShifts.length} on duty`}
              className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "relative")}
            >
              <UserCheck className="size-5" aria-hidden="true" />
              <Badge
                variant={onDutyShifts.length > 0 ? "status" : "outline"}
                className="absolute -top-1 -right-1 h-5 min-w-5 rounded-full px-1 text-[10px]"
              >
                {onDutyShifts.length > 9 ? "9+" : onDutyShifts.length}
              </Badge>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>On duty ({onDutyShifts.length})</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {onDutyShifts.length === 0 ? (
                <div className="text-muted-foreground px-2 py-3 text-center text-sm">
                  Nobody&apos;s clocked in.
                </div>
              ) : (
                <div className="flex flex-col gap-0.5 px-2 py-1">
                  {onDutyShifts.map((shift) => (
                    <div
                      key={shift.id}
                      className="flex items-center justify-between gap-3 py-1 text-sm"
                    >
                      <span className="font-medium">
                        {shift.employee.firstName} {shift.employee.lastName}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        since {onDutyTimeFormatter.format(shift.startedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <NotificationBell />
        <UserNav />
      </div>
    </header>
  );
}
