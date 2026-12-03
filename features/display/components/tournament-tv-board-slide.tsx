import type { TvSlide } from "@/features/display/lib/tournament-tv-slides";
import { cn } from "@/lib/utils";
import type {
  TournamentDisplayBoardMatch,
  TournamentDisplayResult,
  TournamentDisplayStandingRow,
} from "@/services/display/tournament-display.service";

// The non-court screens /tourtv takes turns showing (owner request,
// 2026-12-02): standings — "the points system" — and the matches of each
// category with their times and scores.
//
// Sizing follows the rule learned live on 2026-08-15 (see TeamsLine in
// tournament-tv-display-client.tsx): FIXED px text, a definite width and
// an ellipsis backstop on every name — never vw/dvh, which overflowed
// the real TV. How much goes on one screen is capped upstream, in
// tournament-tv-slides.ts.

const timeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

function SlideHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex items-baseline gap-4 overflow-hidden">
      <h2 className="font-display text-green shrink-0 text-[30px] leading-none font-extrabold uppercase">
        {subtitle}
      </h2>
      <span className="text-slate overflow-hidden text-[20px] leading-none text-ellipsis whitespace-nowrap">
        {title}
      </span>
    </div>
  );
}

function StandingsTable({
  label,
  rows,
}: {
  label: string | null;
  rows: TournamentDisplayStandingRow[];
}) {
  return (
    <div className="border-line bg-navy-800 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border p-5">
      {label ? (
        <h3 className="font-jetbrains mb-2 text-[18px] font-extrabold tracking-widest uppercase">
          Bracket {label}
        </h3>
      ) : null}
      <table className="w-full table-fixed">
        <thead>
          <tr className="font-jetbrains text-slate text-[14px] tracking-widest uppercase">
            <th className="w-[44px] pb-2 text-left font-bold">#</th>
            <th className="pb-2 text-left font-bold">Team</th>
            <th className="w-[56px] pb-2 text-right font-bold">W</th>
            <th className="w-[56px] pb-2 text-right font-bold">L</th>
            <th className="w-[120px] pb-2 text-right font-bold">Pts +/-</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-line/60 border-t text-[24px] leading-tight">
              <td className="text-slate py-2 font-bold">{index + 1}</td>
              {/* One player per line: a doubles pair on a single line
                  is the first thing to get cut off in a half-width
                  table. */}
              <td className="py-2 font-bold">
                <div className="flex items-center gap-2">
                  {row.number ? <span className="text-green shrink-0">{row.number}</span> : null}
                  <div className="min-w-0 flex-1 text-[21px] leading-snug">
                    {row.team.split(" / ").map((name, nameIndex) => (
                      <span
                        key={nameIndex}
                        className="block w-full overflow-hidden text-ellipsis whitespace-nowrap"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                </div>
              </td>
              <td className="font-jetbrains py-2 text-right font-extrabold tabular-nums">
                {row.wins}
              </td>
              <td className="font-jetbrains text-slate py-2 text-right tabular-nums">
                {row.losses}
              </td>
              <td className="font-jetbrains text-slate py-2 text-right tabular-nums">
                {row.pointDifferential > 0 ? `+${row.pointDifferential}` : row.pointDifferential}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MatchCell({ match }: { match: TournamentDisplayBoardMatch }) {
  const isLive = match.status === "IN_PROGRESS";
  const isDone = match.status === "COMPLETED" || match.status === "WALKOVER";
  const when = isLive
    ? "Live"
    : match.status === "WALKOVER"
      ? "W/O"
      : isDone
        ? "Final"
        : match.scheduledAt
          ? timeFormatter.format(new Date(match.scheduledAt))
          : "—";

  return (
    <div
      className={cn(
        "bg-navy-800 flex min-w-0 items-center gap-4 rounded-xl border px-4 py-2",
        isLive ? "border-coral" : "border-line",
      )}
    >
      <div className="flex w-[84px] shrink-0 flex-col">
        <span
          className={cn(
            "font-jetbrains text-[17px] leading-tight font-extrabold whitespace-nowrap",
            isLive ? "text-coral" : isDone ? "text-slate" : "text-green",
          )}
        >
          {when}
        </span>
        {match.courtName && !isDone ? (
          <span className="text-slate overflow-hidden text-[12px] text-ellipsis whitespace-nowrap">
            {match.courtName}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {([match.team1, match.team2] as const).map((team, index) => (
          <div
            key={index}
            className={cn(
              "flex items-center gap-3 text-[21px] leading-snug",
              // Owner request (2026-12-02): the winner's names and
              // score stand out in green once a match is over.
              isDone
                ? match.winner === index
                  ? "text-green font-extrabold"
                  : "text-slate"
                : "text-bone font-bold",
            )}
          >
            <span className="block min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
              {team}
            </span>
            <span className="font-jetbrains flex shrink-0 gap-3 tabular-nums">
              {match.scores.map((game, gameIndex) => (
                <span key={gameIndex} className="w-[26px] text-right">
                  {game[index]}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// One finished match: the winner in green with its score, the loser in
// grey underneath. `size` "lg" is the full-screen flash shown the moment
// a match ends; "md" is a row of the Latest results screen.
export function ResultRow({
  result,
  size,
}: {
  result: TournamentDisplayResult;
  size: "md" | "lg";
}) {
  const large = size === "lg";
  return (
    <div
      className={cn(
        "border-line bg-navy-800 flex min-w-0 flex-col rounded-2xl border",
        large ? "gap-4 px-10 py-8" : "gap-1 px-5 py-3",
      )}
    >
      <span
        className={cn(
          "font-jetbrains text-slate block w-full overflow-hidden font-bold tracking-widest text-ellipsis whitespace-nowrap uppercase",
          large ? "text-[20px]" : "text-[13px]",
        )}
      >
        {result.label}
        {result.status === "WALKOVER" ? " · Walkover" : ""}
      </span>
      {([result.team1, result.team2] as const).map((team, index) => {
        const won = result.winner === index;
        return (
          <div
            key={index}
            className={cn(
              "flex items-center gap-4 leading-tight",
              large ? "text-[44px]" : "text-[24px]",
              won ? "text-green font-extrabold" : "text-slate font-bold",
            )}
          >
            <span className="block min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
              {team}
            </span>
            {won && large ? (
              <span
                className={cn(
                  "bg-green text-navy-900 font-jetbrains shrink-0 rounded font-extrabold tracking-widest uppercase",
                  large ? "px-3 py-1 text-[18px]" : "px-2 py-0.5 text-[12px]",
                )}
              >
                Winner
              </span>
            ) : null}
            <span
              className={cn("font-jetbrains flex shrink-0 tabular-nums", large ? "gap-6" : "gap-4")}
            >
              {result.scores.map((game, gameIndex) => (
                <span key={gameIndex} className={cn("text-right", large ? "w-[64px]" : "w-[36px]")}>
                  {game[index]}
                </span>
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function TournamentTvBoardSlide({ slide }: { slide: Exclude<TvSlide, { kind: "courts" }> }) {
  if (slide.kind === "results") {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
        <SlideHeading title="Newest first" subtitle="Latest results" />
        {/* Two across: five rows stacked run off the bottom of a 720p
            TV, and a cut-off row hides a whole match. */}
        <div className="grid grid-cols-2 content-start gap-3">
          {slide.results.map((result) => (
            <ResultRow key={result.id} result={result} size="md" />
          ))}
        </div>
      </div>
    );
  }

  if (slide.kind === "standings") {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
        <SlideHeading title={slide.title} subtitle="Standings" />
        <div className="flex min-h-0 flex-1 items-start gap-4">
          {slide.pools.map((pool) => (
            <StandingsTable key={pool.label ?? "all"} label={pool.label} rows={pool.rows} />
          ))}
        </div>
      </div>
    );
  }

  if (slide.kind === "matches") {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
        <SlideHeading title={slide.title} subtitle={slide.subtitle} />
        <div className="grid grid-cols-2 content-start gap-3">
          {slide.matches.map((match) => (
            <MatchCell key={match.id} match={match} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
      <SlideHeading title={slide.title} subtitle="Playoffs" />
      <div className="flex min-h-0 flex-1 items-start gap-4">
        {slide.columns.map((column) => (
          <div key={column.label} className="flex min-w-0 flex-1 flex-col gap-3">
            <h3 className="font-jetbrains text-[16px] font-extrabold tracking-widest uppercase">
              {column.label}
            </h3>
            {column.matches.map((match) => (
              <MatchCell key={match.id} match={match} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
