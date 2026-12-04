import { categoryPodium, type PodiumMatch } from "@/services/tournaments/podium";

const match = (
  stage: string | null,
  status: string,
  team1Id: string,
  team2Id: string,
  winnerTeamId: string | null,
): PodiumMatch => ({ stage, status, team1Id, team2Id, winnerTeamId });

describe("categoryPodium", () => {
  it("is empty until a medal match is finished", () => {
    expect(categoryPodium([])).toBeNull();
    expect(
      categoryPodium([
        match(null, "COMPLETED", "a", "b", "a"),
        match("SEMIFINAL", "COMPLETED", "a", "c", "a"),
        match("FINAL", "IN_PROGRESS", "a", "d", null),
        match("BRONZE", "SCHEDULED", "c", "e", null),
      ]),
    ).toBeNull();
  });

  it("names the 2nd runner-up as soon as the bronze match ends", () => {
    expect(
      categoryPodium([
        match("BRONZE", "COMPLETED", "c", "e", "e"),
        match("FINAL", "SCHEDULED", "a", "d", null),
      ]),
    ).toEqual({ championTeamId: null, firstRunnerUpTeamId: null, secondRunnerUpTeamId: "e" });
  });

  it("names all three once both are finished, whichever side won", () => {
    expect(
      categoryPodium([
        match("BRONZE", "COMPLETED", "c", "e", "c"),
        match("FINAL", "COMPLETED", "a", "d", "d"),
      ]),
    ).toEqual({ championTeamId: "d", firstRunnerUpTeamId: "a", secondRunnerUpTeamId: "c" });
  });

  it("counts a walkover in the final", () => {
    expect(categoryPodium([match("FINAL", "WALKOVER", "a", "d", "a")])).toEqual({
      championTeamId: "a",
      firstRunnerUpTeamId: "d",
      secondRunnerUpTeamId: null,
    });
  });
});
