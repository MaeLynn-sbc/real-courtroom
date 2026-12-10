import type { MatchWithTeams } from "@/features/tournaments/components/match-card";
import { PublicMatchCard } from "@/features/tournaments/components/public-match-card";
import { STAGE_LABELS } from "@/lib/match-stage";

const LATEST_RESULTS_SHOWN = 4;

// Owner request (2026-12-06): "can we have the latest games below the
// live scores?" — the last few finished matches, newest first.
// Owner request (2026-12-11): "only show the latest game results in the
// certain category" — one category's own results, inside its tab, so a
// finished event's games are not what a visitor to another one sees.
// Same day: "in the phone, can we have like just a button for latest
// results then it will just expand" — phones get a closed button, wider
// screens keep the list open.
export function PublicLatestResults({
  matches,
  teamPoolNumbers,
}: {
  matches: MatchWithTeams[];
  teamPoolNumbers: Record<string, string | null>;
}) {
  const latest = matches
    .filter(
      (match) =>
        (match.status === "COMPLETED" || match.status === "WALKOVER") &&
        match.team2 !== null &&
        match.completedAt !== null,
    )
    .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0))
    .slice(0, LATEST_RESULTS_SHOWN);
  if (latest.length === 0) {
    return null;
  }

  const cards = (
    <div className="grid gap-3 sm:grid-cols-2">
      {latest.map((match) => (
        <div key={match.id} className="flex flex-col gap-1">
          <span className="font-jetbrains text-slate text-[10px] font-bold tracking-[0.14em] uppercase">
            {match.stage
              ? (STAGE_LABELS[match.stage] ?? match.stage)
              : match.poolLabel
                ? `Bracket ${match.poolLabel}`
                : "Elimination round"}
          </span>
          <PublicMatchCard match={match} teamPoolNumbers={teamPoolNumbers} />
        </div>
      ))}
    </div>
  );

  return (
    <div className="mt-6" aria-label="Latest results">
      <details className="group sm:hidden">
        <summary className="border-green text-green font-jetbrains flex cursor-pointer list-none items-center justify-between rounded-lg border px-4 py-3 text-xs font-bold tracking-[0.22em] uppercase [&::-webkit-details-marker]:hidden">
          <span>Latest results</span>
          <span
            aria-hidden
            className="text-base leading-none transition-transform group-open:rotate-180"
          >
            ▾
          </span>
        </summary>
        <div className="mt-4">{cards}</div>
      </details>
      <div className="hidden sm:block">
        <h3 className="font-jetbrains text-slate mb-3 text-[11px] font-bold tracking-[0.18em] uppercase">
          Latest results
        </h3>
        {cards}
      </div>
    </div>
  );
}
