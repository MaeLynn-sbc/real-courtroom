import type { PlayoffPicture } from "@/services/tournaments/playoff-picture";

// Owner request (2026-12-05): "if all the elimination rounds are done can
// we add the quarterfinals once we refresh with the respective names of
// the team each box" — the knockout matches are created by the system,
// round by round, instead of typed in by hand under time pressure:
//
//   first round   (quarterfinals for 3 brackets, semifinals for 2)
//                 as soon as the elimination round is finished
//   semifinals    as soon as all four quarterfinals have a winner
//   bronze + gold as soon as both semifinals have a winner
//
// This file only DECIDES what is due (pure, tested); knockout.service.ts
// reads the database and creates it.
//
// Positions are how a later round finds its feeders: the system's own
// quarterfinals carry bracketPosition 0-3 (A-D) and semifinals 0-1. A
// knockout match somebody added by hand has no position, so the system
// never builds on it — and never creates a round that already has any
// match in it. Once people take over by hand, it stays out of the way.

export interface KnockoutMatch {
  stage: string | null;
  status: string;
  bracketPosition: number | null;
  team1Id: string;
  team2Id: string | null;
  winnerTeamId: string | null;
}

export interface KnockoutMatchToCreate {
  stage: "QUARTERFINAL" | "SEMIFINAL" | "BRONZE" | "FINAL";
  bracketPosition: number;
  team1Id: string;
  team2Id: string;
  /** Where its estimated time comes from: a pairing or a `later` line of the picture. */
  timeFrom: { kind: "pairing" | "later"; index: number };
}

const FINISHED = new Set(["COMPLETED", "WALKOVER"]);

function decidedByPosition(
  matches: KnockoutMatch[],
  stage: string,
  count: number,
): KnockoutMatch[] | null {
  const ofStage = matches.filter((match) => match.stage === stage);
  if (ofStage.length !== count) {
    return null;
  }
  const ordered: KnockoutMatch[] = [];
  for (let position = 0; position < count; position += 1) {
    const match = ofStage.find((entry) => entry.bracketPosition === position);
    if (!match || !FINISHED.has(match.status) || !match.winnerTeamId || !match.team2Id) {
      return null;
    }
    ordered.push(match);
  }
  return ordered;
}

const loserOf = (match: KnockoutMatch) =>
  match.winnerTeamId === match.team1Id ? (match.team2Id as string) : match.team1Id;

export function planKnockoutMatches(input: {
  /** From playoffPicture(); null when the category has no worked-out playoff. */
  picture: PlayoffPicture | null;
  /** Two third-placed teams are exactly level at the wildcard cut. */
  wildcardsTied: boolean;
  /** Every match of the category that is not cancelled. */
  matches: KnockoutMatch[];
}): KnockoutMatchToCreate[] {
  const { picture, wildcardsTied, matches } = input;
  if (!picture) {
    return [];
  }
  const has = (stage: string) => matches.some((match) => match.stage === stage);
  const startsWithQuarterfinals = picture.firstRound === "Quarterfinals";
  const firstStage = startsWithQuarterfinals ? "QUARTERFINAL" : "SEMIFINAL";

  // 1. The first knockout round, from the finished elimination round.
  if (!has("QUARTERFINAL") && !has("SEMIFINAL") && !has("BRONZE") && !has("FINAL")) {
    // A tie at the wildcard cut is the organizers' to settle (tiebreak
    // game or toss); they then add the quarterfinals themselves.
    if (!picture.complete || wildcardsTied) {
      return [];
    }
    return picture.pairings.map((pairing, index) => ({
      stage: firstStage,
      bracketPosition: index,
      team1Id: pairing.team1.teamId,
      team2Id: pairing.team2.teamId,
      timeFrom: { kind: "pairing", index },
    }));
  }

  // 2. Semifinals, from four decided quarterfinals: A v D and B v C.
  if (startsWithQuarterfinals && !has("SEMIFINAL") && !has("BRONZE") && !has("FINAL")) {
    const quarters = decidedByPosition(matches, "QUARTERFINAL", 4);
    if (!quarters) {
      return [];
    }
    const [a, b, c, d] = quarters.map((match) => match.winnerTeamId as string);
    return [
      {
        stage: "SEMIFINAL",
        bracketPosition: 0,
        team1Id: a,
        team2Id: d,
        timeFrom: { kind: "later", index: 0 },
      },
      {
        stage: "SEMIFINAL",
        bracketPosition: 1,
        team1Id: b,
        team2Id: c,
        timeFrom: { kind: "later", index: 1 },
      },
    ];
  }

  // 3. Battle for bronze and battle for gold, from two decided semifinals.
  if (!has("BRONZE") && !has("FINAL")) {
    const semis = decidedByPosition(matches, "SEMIFINAL", 2);
    if (!semis) {
      return [];
    }
    // The `later` lines end with bronze, then gold.
    const bronzeIndex = picture.later.length - 2;
    return [
      {
        stage: "BRONZE",
        bracketPosition: 0,
        team1Id: loserOf(semis[0]),
        team2Id: loserOf(semis[1]),
        timeFrom: { kind: "later", index: bronzeIndex },
      },
      {
        stage: "FINAL",
        bracketPosition: 0,
        team1Id: semis[0].winnerTeamId as string,
        team2Id: semis[1].winnerTeamId as string,
        timeFrom: { kind: "later", index: bronzeIndex + 1 },
      },
    ];
  }

  return [];
}
