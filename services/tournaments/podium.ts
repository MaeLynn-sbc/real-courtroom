// Owner request (2026-12-05): "after all the matches can we add like
// champion after their names 1st runner up and 2nd runner up or just
// summary of winners … in the live page and in the website."
//
//   Champion        winner of the final (battle for gold)
//   1st runner-up   loser of the final
//   2nd runner-up   winner of the battle for bronze
//
// Read straight off the finished FINAL and BRONZE matches. Pure: no
// database.
//
// Owner (2026-12-05): "winners box will only appear if all the matches
// are done for a certain category" — so there is no half-filled list:
// nothing is returned until the final is decided AND no match of the
// category is still waiting or being played.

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

const STILL_OPEN = new Set(["SCHEDULED", "IN_PROGRESS"]);

// Null until the whole category is finished. The 2nd runner-up stays
// null when no bronze match was played — callers leave that place out.
export function categoryPodium(matches: PodiumMatch[]): Podium | null {
  const final = decided(matches, "FINAL");
  const stillPlaying = matches.some(
    (match) => match.team2Id !== null && STILL_OPEN.has(match.status),
  );
  if (!final || stillPlaying) {
    return null;
  }
  const bronze = decided(matches, "BRONZE");
  return {
    championTeamId: final.winnerTeamId,
    firstRunnerUpTeamId: final.winnerTeamId === final.team1Id ? final.team2Id : final.team1Id,
    secondRunnerUpTeamId: bronze?.winnerTeamId ?? null,
  };
}

export const PODIUM_PLACES = [
  { key: "championTeamId", label: "Champion" },
  { key: "firstRunnerUpTeamId", label: "1st runner-up" },
  { key: "secondRunnerUpTeamId", label: "2nd runner-up" },
] as const satisfies readonly { key: keyof Podium; label: string }[];
