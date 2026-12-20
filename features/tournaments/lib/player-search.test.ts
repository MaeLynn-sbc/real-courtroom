import { foldName, searchPlayers } from "@/features/tournaments/lib/player-search";

const players = [
  "Jay Fernandez",
  "Joseph D. Laguna",
  "Averille Sacapaño",
  "Arnel Sacapaño",
  "Faye Quinto",
  "Dhudz Quinto",
].map((name) => ({ name, key: foldName(name) }));

const names = (query: string) => searchPlayers(players, query).map((player) => player.name);

describe("player search", () => {
  it("finds a player by first name", () => {
    expect(names("jay")).toEqual(["Jay Fernandez"]);
  });

  it("finds a player by last name", () => {
    expect(names("fernandez")).toEqual(["Jay Fernandez"]);
  });

  it("suggests every name with a word starting with the first letter", () => {
    expect(names("j")).toEqual(["Jay Fernandez", "Joseph D. Laguna"]);
  });

  it("ignores accents and capitals", () => {
    expect(names("SACAPANO")).toEqual(["Arnel Sacapaño", "Averille Sacapaño"]);
  });

  it("narrows with a second word, in any order", () => {
    expect(names("quinto f")).toEqual(["Faye Quinto"]);
  });

  it("puts first-name matches before last-name matches", () => {
    const list = [
      { name: "Ana Quinto", key: foldName("Ana Quinto") },
      { name: "Quincy Reyes", key: foldName("Quincy Reyes") },
    ];
    expect(searchPlayers(list, "qui").map((player) => player.name)).toEqual([
      "Quincy Reyes",
      "Ana Quinto",
    ]);
  });

  it("suggests nothing for an empty box", () => {
    expect(names("  ")).toEqual([]);
  });
});
