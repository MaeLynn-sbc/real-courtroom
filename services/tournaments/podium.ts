// Owner request (2026-12-05): "after all the matches can we add like
// champion after their names 1st runner up and 2nd runner up or just
// summary of winners … in the live page and in the website."
//
//   Champion        winner of the final (battle for gold)
//   1st runner-up   loser of the final
//   2nd runner-up   winner of the battle for bronze
//
// Read straight off the finished FINAL and BRONZE matches, so it fills
// in as they finish — the 2nd runner-up is usually known first. Pure:
// no database.

export interface PodiumMatch {
  stage: string | null;
  status: string;
  team1Id: string;
  team2Id: string | null;
  winnerTeamId: string | null;
}

export interface Podium {
  championTeamId: string | null;
  firstRunnerUpTeamId: string | null;
  secondRunnerUpTeamId: string | null;
}

const FINISHED = new Set(["COMPLETED", "WALKOVER"]);

function decided(matches: PodiumMatch[], stage: string): PodiumMatch | null {
  // The last one wins, should a category somehow hold two.
  const found = matches.filter(
    (match) =>
      match.stage === stage &&
      FINISHED.has(match.status) &&
      match.winnerTeamId !== null &&
      match.team2Id !== null,
  );
  return found[found.length - 1] ?? null;
}

// Null until at least one place is known.
export function categoryPodium(matches: PodiumMatch[]): Podium | null {
  const final = decided(matches, "FINAL");
  const bronze = decided(matches, "BRONZE");
  if (!final && !bronze) {
    return null;
  }
  return {
    championTeamId: final?.winnerTeamId ?? null,
    firstRunnerUpTeamId: final
      ? final.winnerTeamId === final.team1Id
        ? final.team2Id
        : final.team1Id
      : null,
    secondRunnerUpTeamId: bronze?.winnerTeamId ?? null,
  };
}

export const PODIUM_PLACES = [
  { key: "championTeamId", label: "Champion" },
  { key: "firstRunnerUpTeamId", label: "1st runner-up" },
  { key: "secondRunnerUpTeamId", label: "2nd runner-up" },
] as const satisfies readonly { key: keyof Podium; label: string }[];
