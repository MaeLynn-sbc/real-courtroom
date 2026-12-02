import { STAGE_ORDER } from "@/lib/match-stage";

// Owner request (2026-12-02): "i also want to include the time. possible
// time. maybe we will set aside 20min each." Pure planning — which match
// gets which time slot — kept apart from the database so the rules can
// be tested on their own.
//
// The times are ESTIMATES ("possible time"): nothing starts or stops a
// match because of them, and the desk still assigns the real court when
// the match is called.

export interface TimingMatch {
  id: string;
  categoryId: string | null;
  round: number | null;
  stage: string | null;
  bracketPosition: number | null;
  createdAt: Date;
  team1Id: string;
  team2Id: string | null;
}

export interface TimingOptions {
  startAt: Date;
  minutesPerMatch: number;
  // How many matches run at the same time (the venue has 3 courts).
  courtCount: number;
}

export interface PlannedTime {
  matchId: string;
  scheduledAt: Date;
}

function stageRank(stage: string | null): number {
  if (!stage) {
    return -1;
  }
  const index = STAGE_ORDER.indexOf(stage);
  return index === -1 ? STAGE_ORDER.length : index;
}

// Playing order: every pool/round-robin match before any playoff match,
// playoffs in bracket order (quarters, semis, bronze, final); inside
// that, round by round ACROSS categories — so all of round 1 is played
// before anyone's round 2 and no category sits idle for an hour.
export function orderForTiming<T extends TimingMatch>(matches: T[]): T[] {
  return [...matches].sort(
    (a, b) =>
      stageRank(a.stage) - stageRank(b.stage) ||
      (a.round ?? 0) - (b.round ?? 0) ||
      (a.categoryId ?? "").localeCompare(b.categoryId ?? "") ||
      (a.bracketPosition ?? 0) - (b.bracketPosition ?? 0) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  );
}

// Fills one time slot after another with up to `courtCount` matches. A
// team is never given two matches in the same slot: a match that would
// clash waits for the next slot and the one behind it moves up.
export function planMatchTimes(matches: TimingMatch[], options: TimingOptions): PlannedTime[] {
  const slotMs = options.minutesPerMatch * 60_000;
  const remaining = orderForTiming(matches);
  const planned: PlannedTime[] = [];

  for (let slot = 0; remaining.length > 0; slot += 1) {
    const busyTeams = new Set<string>();
    const scheduledAt = new Date(options.startAt.getTime() + slot * slotMs);
    let filled = 0;

    for (let index = 0; index < remaining.length && filled < options.courtCount;) {
      const match = remaining[index];
      const teams = [match.team1Id, match.team2Id].filter((id): id is string => id !== null);
      if (teams.some((id) => busyTeams.has(id))) {
        index += 1;
        continue;
      }
      teams.forEach((id) => busyTeams.add(id));
      planned.push({ matchId: match.id, scheduledAt });
      remaining.splice(index, 1);
      filled += 1;
    }
  }

  return planned;
}
