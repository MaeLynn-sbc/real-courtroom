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

  it("waits for every match of the category, not just the final", () => {
    // Bronze done, final not yet.
    expect(
      categoryPodium([
        match("BRONZE", "COMPLETED", "c", "e", "e"),
        match("FINAL", "SCHEDULED", "a", "d", null),
      ]),
    ).toBeNull();
    // Final done, bronze still being played.
    expect(
      categoryPodium([
        match("FINAL", "COMPLETED", "a", "d", "a"),
        match("BRONZE", "IN_PROGRESS", "c", "e", null),
      ]),
    ).toBeNull();
    // Final done, a leftover elimination match never played.
    expect(
      categoryPodium([
        match("FINAL", "COMPLETED", "a", "d", "a"),
        match(null, "SCHEDULED", "x", "y", null),
      ]),
    ).toBeNull();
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
