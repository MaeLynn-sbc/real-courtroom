import { STAGE_LABELS } from "@/lib/match-stage";

interface LabelSource {
  stage: string | null;
  round: number | null;
  poolLabel: string | null;
}

/** "Semifinal", "Bracket A · Round 2", "Round 3" — where a match sits in its category. */
export function matchRoundLabel(match: LabelSource): string {
  if (match.stage) {
    return STAGE_LABELS[match.stage] ?? match.stage;
  }
  if (match.poolLabel) {
    return match.round
      ? `Bracket ${match.poolLabel} · Round ${match.round}`
      : `Bracket ${match.poolLabel}`;
  }
  return match.round ? `Round ${match.round}` : "Match";
}

export function teamName(team: { players: string[] } | null): string {
  return team ? team.players.join(" / ") : "BYE";
}
