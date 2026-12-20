// Owner request (2026-12-20): "in every tournament can u make player
// search by name. then the text to name will appear like last name or
// first name or first letter then the suggested names will appear."
//
// Pure: no React, no database — the matching rule, so it can be tested.

export interface PlayerSearchGame {
  id: string;
  categoryName: string;
  /** "Bracket A", "Quarterfinal". */
  round: string | null;
  /** ISO time the game is set for. */
  at: string | null;
  court: string | null;
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "WALKOVER";
  myTeam: string;
  opponent: string;
  myScore: number | null;
  opponentScore: number | null;
  /** Null until the game is decided. */
  won: boolean | null;
}

export interface PlayerSearchEntry {
  /** The name folded for matching and grouping. */
  key: string;
  name: string;
  /** Each category this player is entered in, with partner and team name. */
  teams: { categoryName: string; label: string; club: string | null }[];
  games: PlayerSearchGame[];
}

// "Sacapaño" → "sacapano": case and accents do not matter when typing.
export function foldName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// A name matches when every typed word starts one of the name's words, in
// any order: "j" (a first letter), "jay", "fernandez", "fern jay" all find
// "Jay Fernandez". Names whose first word matches come first, then A–Z.
export function searchPlayers<T extends { key: string; name: string }>(
  players: T[],
  query: string,
  limit = 8,
): T[] {
  const typed = foldName(query).split(" ").filter(Boolean);
  if (typed.length === 0) {
    return [];
  }
  const scored: { player: T; rank: number }[] = [];
  for (const player of players) {
    const words = player.key.split(" ");
    const matches = typed.every((part) => words.some((word) => word.startsWith(part)));
    if (!matches) {
      continue;
    }
    const rank = words[0]?.startsWith(typed[0]!) ? 0 : 1;
    scored.push({ player, rank });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || a.player.name.localeCompare(b.player.name))
    .slice(0, limit)
    .map((entry) => entry.player);
}
