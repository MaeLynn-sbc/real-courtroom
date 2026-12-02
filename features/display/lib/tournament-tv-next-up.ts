// Owner request (2026-12-02): "can we add in tourtv the next matches?"
// The three boxes under the courts (Next up / After that / Then) used to
// stay empty unless staff staged a match by hand. Now the empty boxes
// fill themselves from the match times: the earliest-timed matches that
// aren't on a court yet.
//
// Matches staff staged by hand always come first, in the order staff
// chose — the desk's word beats the estimate. A match with no time is
// never guessed into a box.

export interface NextUpCandidate {
  id: string;
  scheduledAt: string | null;
}

export function pickNextUp<T extends NextUpCandidate>(
  staged: T[],
  unscheduled: T[],
  slots: number,
): T[] {
  const picked = staged.slice(0, slots);
  const taken = new Set(picked.map((match) => match.id));
  const timed = unscheduled
    .filter((match) => match.scheduledAt !== null && !taken.has(match.id))
    .map((match, index) => ({ match, index, at: new Date(match.scheduledAt!).getTime() }))
    // Same time: keep the order the server sent (stable).
    .sort((a, b) => a.at - b.at || a.index - b.index);
  return [...picked, ...timed.slice(0, slots - picked.length).map((entry) => entry.match)];
}
