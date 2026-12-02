import type { TournamentStatus } from "@/lib/generated/prisma/enums";

// Pure state machine — same shape as services/booking/booking-status.ts and
// services/open-play/session-status.ts. Drives both tournament.service.ts
// validation and which status action buttons the UI shows.
export const TOURNAMENT_STATUS_TRANSITIONS: Record<TournamentStatus, TournamentStatus[]> = {
  // DRAFT -> IN_PROGRESS (owner request, 2026-12-02): "option that
  // there's no registration. it's done with the 3rd party" — an event
  // whose organizer took the entries elsewhere goes straight from draft
  // to live, without passing through an "open registration" it never has.
  DRAFT: ["REGISTRATION_OPEN", "IN_PROGRESS", "CANCELLED"],
  // -> COMPLETED from either registration state (owner report,
  // 2026-12-02: "no option to end the tournament"): Sayans and Friends
  // was played start to finish without anyone pressing "Start
  // tournament", which left it with no way to be marked finished short
  // of cancelling it.
  REGISTRATION_OPEN: ["REGISTRATION_CLOSED", "COMPLETED", "CANCELLED"],
  REGISTRATION_CLOSED: ["IN_PROGRESS", "COMPLETED", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionTournamentStatus(
  from: TournamentStatus,
  to: TournamentStatus,
): boolean {
  if (from === to) {
    return false;
  }
  return TOURNAMENT_STATUS_TRANSITIONS[from].includes(to);
}
