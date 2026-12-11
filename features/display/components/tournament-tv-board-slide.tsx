import type { TvScheduleMatch, TvSlide } from "@/features/display/lib/tournament-tv-slides";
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
      <h2 className="font-display text-green shrink-0 text-[30px] leading-none font-extrabold uppercase 2xl:text-[38px]">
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

// Owner request (2026-12-04): "can we maximize the space in tour tv" —
// a screen with only a few matches used to show them as small as a full
// one. The fewer the matches, the bigger each one is drawn. Still fixed
// px with an ellipsis backstop (see the note at the top of this file).
type MatchCellSize = "md" | "lg" | "xl";

const MATCH_CELL_SIZES: Record<
  MatchCellSize,
  { box: string; when: string; whenText: string; court: string; team: string; score: string }
> = {
  md: {
    box: "gap-4 rounded-xl px-4 py-2",
    when: "w-[84px]",
    whenText: "text-[17px]",
    court: "text-[12px]",
    team: "gap-3 text-[21px] leading-snug",
    score: "w-[32px]",
  },
  lg: {
    box: "gap-6 rounded-2xl px-6 py-4",
    when: "w-[124px]",
    whenText: "text-[24px]",
    court: "text-[16px]",
    team: "gap-5 text-[30px] leading-snug",
    score: "w-[46px]",
  },
  xl: {
    box: "gap-8 rounded-2xl px-8 py-5",
    when: "w-[170px]",
    whenText: "text-[32px]",
    court: "text-[20px]",
    team: "gap-6 text-[40px] leading-snug",
    score: "w-[62px]",
  },
};

// How big to draw the matches of a screen that is `columns` wide and has
// at most `rows` matches in a column.
function matchCellSize(columns: number, rows: number): MatchCellSize {
  if (columns === 1) {
    return rows <= 3 ? "xl" : rows <= 4 ? "lg" : "md";
  }
  return columns === 2 && rows <= 2 ? "lg" : "md";
}

function MatchCell({
  match,
  size = "md",
  stackNames = false,
  grow = false,
}: {
  match: TournamentDisplayBoardMatch;
  size?: MatchCellSize;
  // One player per line — for big text in a half-width column, where a
  // doubles pair on one line would be cut off.
  stackNames?: boolean;
  // Share the height of the screen with the other matches (up to a cap).
  grow?: boolean;
}) {
  const sizes = MATCH_CELL_SIZES[size];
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
        "bg-navy-800 flex min-w-0 items-center border",
        sizes.box,
        grow ? "max-h-[240px] min-h-0 flex-1" : null,
        isLive ? "border-coral" : "border-line",
      )}
    >
      <div className={cn("flex shrink-0 flex-col", sizes.when)}>
        <span
          className={cn(
            "font-jetbrains leading-tight font-extrabold whitespace-nowrap",
            sizes.whenText,
            isLive ? "text-coral" : isDone ? "text-slate" : "text-green",
          )}
        >
          {when}
        </span>
        {match.courtName && !isDone ? (
          <span
            className={cn(
              "text-slate overflow-hidden text-ellipsis whitespace-nowrap",
              sizes.court,
            )}
          >
            {match.courtName}
          </span>
        ) : null}
      </div>
      {/* Owner request (2026-12-04): "make sure the score is big and not
          too far away from the name." Two columns that are only as wide
          as they need to be — names, then scores right beside them
          (lined up under each other) — instead of the score pushed to
          the far edge of the box. */}
      <div
        className={cn(
          "grid min-w-0 flex-1 grid-cols-[minmax(0,auto)_auto] content-center items-center justify-start gap-x-6",
          stackNames ? "gap-y-2" : null,
        )}
      >
        {([match.team1, match.team2] as const).map((team, index) => (
          <div
            key={index}
            className={cn(
              "contents",
              sizes.team,
              // Owner request (2026-12-02): the winner's names and
              // score stand out in green once a match is over.
              isDone
                ? match.winner === index
                  ? "text-green font-extrabold"
                  : "text-slate"
                : "text-bone font-bold",
            )}
          >
            {stackNames ? (
              <span className="block min-w-0 leading-tight">
                {team.split(" / ").map((name, nameIndex) => (
                  <span
                    key={nameIndex}
                    className="block w-full overflow-hidden text-ellipsis whitespace-nowrap"
                  >
                    {name}
                  </span>
                ))}
              </span>
            ) : (
              <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                {team}
              </span>
            )}
            <span className="font-jetbrains flex shrink-0 gap-3 text-[1.2em] font-extrabold tabular-nums">
              {match.scores.map((game, gameIndex) => (
                <span key={gameIndex} className={cn("text-right", sizes.score)}>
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

// Owner request (2026-12-08): "in /ttv /tourtv can it be in 1 spacing
// only, the schedules and the rankings." On the scrolling screen every
// team of the rankings and every match of the schedule takes ONE line,
// close together — a doubles pair on one line, both pairs of a match on
// one line — instead of two or four. The tables go full width, one
// under another, so a line that long has room. Still fixed px with an
// ellipsis backstop (see the note at the top of this file).
function CompactStandingsTable({
  label,
  rows,
}: {
  label: string | null;
  rows: TournamentDisplayStandingRow[];
}) {
  return (
    <div className="border-line bg-navy-800 min-w-0 rounded-xl border px-4 py-2">
      <table className="w-full table-fixed">
        <thead>
          <tr className="font-jetbrains text-slate text-[13px] tracking-widest uppercase">
            <th className="w-[40px] text-left font-bold">#</th>
            <th className="text-bone text-left text-[17px] font-extrabold 2xl:text-[21px]">
              {label ? `Bracket ${label}` : "Team"}
            </th>
            <th className="w-[56px] text-right font-bold">W</th>
            <th className="w-[56px] text-right font-bold">L</th>
            <th className="w-[110px] text-right font-bold">Pts +/-</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={index}
              className="border-line/60 border-t text-[26px] leading-[1.3] 2xl:text-[34px]"
            >
              <td className="text-slate font-bold">{index + 1}</td>
              <td className="font-bold">
                <span className="block w-full overflow-hidden text-ellipsis whitespace-nowrap">
                  {row.number ? <span className="text-green mr-2">{row.number}</span> : null}
                  {row.team}
                </span>
              </td>
              <td className="font-jetbrains text-right font-extrabold tabular-nums">{row.wins}</td>
              <td className="font-jetbrains text-slate text-right tabular-nums">{row.losses}</td>
              <td className="font-jetbrains text-slate text-right tabular-nums">
                {row.pointDifferential > 0 ? `+${row.pointDifferential}` : row.pointDifferential}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// One match on one line: time, court, "pair v pair".
function CompactMatchRow({ match }: { match: TvScheduleMatch }) {
  const isLive = match.status === "IN_PROGRESS";
  const when = isLive
    ? "Live"
    : match.scheduledAt
      ? timeFormatter.format(new Date(match.scheduledAt))
      : "—";
  return (
    <div
      className={cn(
        "flex min-w-0 items-baseline gap-4 border-t px-4 text-[23px] leading-[1.35] first:border-t-0 2xl:text-[30px]",
        isLive ? "border-coral" : "border-line/60",
      )}
    >
      <span
        className={cn(
          "font-jetbrains w-[100px] shrink-0 text-[20px] font-extrabold whitespace-nowrap 2xl:w-[130px] 2xl:text-[26px]",
          isLive ? "text-coral" : "text-green",
        )}
      >
        {when}
      </span>
      {/* Owner report (2026-12-11): "the spacing is too wide after the
          bracket names." In the by-time list the bracket takes the place
          of the court column; a court, once given, sits in front of the
          names. */}
      {match.groupLabel ? (
        <span className="text-slate w-[92px] shrink-0 overflow-hidden text-[17px] font-bold text-ellipsis whitespace-nowrap 2xl:w-[118px] 2xl:text-[22px]">
          {match.groupLabel}
        </span>
      ) : (
        <span className="text-slate w-[84px] shrink-0 overflow-hidden text-[17px] text-ellipsis whitespace-nowrap 2xl:w-[110px] 2xl:text-[22px]">
          {match.courtName ?? ""}
        </span>
      )}
      <span className="text-bone block min-w-0 flex-1 overflow-hidden font-bold text-ellipsis whitespace-nowrap">
        {match.groupLabel && match.courtName ? (
          <span className="text-slate mr-3 text-[0.75em] font-normal">{match.courtName}</span>
        ) : null}
        {match.team1}
        <span className="text-slate mx-3 text-[0.8em] font-normal">v</span>
        {match.team2}
      </span>
    </div>
  );
}

function CompactMatchList({ label, matches }: { label?: string; matches: TvScheduleMatch[] }) {
  return (
    <div className="border-line bg-navy-800 min-w-0 rounded-xl border py-1">
      {label ? (
        <h3 className="font-jetbrains border-line/60 border-b px-4 pb-1 text-[17px] font-extrabold tracking-widest uppercase 2xl:text-[21px]">
          {label}
        </h3>
      ) : null}
      {matches.map((match) => (
        <CompactMatchRow key={match.id} match={match} />
      ))}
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
      {/* Names, then the score right beside them, then the Winner tag
          (owner, 2026-12-04: the score was "so far away" at the right
          edge). Columns only as wide as their contents, so the scores
          line up under each other next to the longer name. */}
      <div
        className={cn(
          "grid min-w-0 grid-cols-[minmax(0,auto)_auto_auto] items-center justify-start leading-tight",
          large ? "gap-x-8 gap-y-4 text-[44px]" : "gap-x-5 gap-y-1 text-[24px]",
        )}
      >
        {([result.team1, result.team2] as const).map((team, index) => {
          const won = result.winner === index;
          return (
            <div
              key={index}
              className={cn("contents", won ? "text-green font-extrabold" : "text-slate font-bold")}
            >
              <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                {team}
              </span>
              <span
                className={cn(
                  "font-jetbrains flex shrink-0 text-[1.15em] font-extrabold tabular-nums",
                  large ? "gap-6" : "gap-4",
                )}
              >
                {result.scores.map((game, gameIndex) => (
                  <span
                    key={gameIndex}
                    className={cn("text-right", large ? "w-[72px]" : "w-[40px]")}
                  >
                    {game[index]}
                  </span>
                ))}
              </span>
              {won && large ? (
                <span className="bg-green text-navy-900 font-jetbrains shrink-0 rounded px-3 py-1 text-[18px] font-extrabold tracking-widest uppercase">
                  Winner
                </span>
              ) : (
                <span />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TournamentTvBoardSlide({
  slide,
  compact = false,
}: {
  slide: Exclude<TvSlide, { kind: "courts" }>;
  // The scrolling screen: rankings and schedules one line per entry.
  compact?: boolean;
}) {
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

  if (slide.kind === "podium") {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
        <SlideHeading title={slide.title} subtitle="Winners" />
        <div className="flex flex-col gap-3">
          {slide.podium.places.map((place, index) => (
            <div
              key={place.label}
              className={cn(
                "bg-navy-800 flex min-w-0 items-center gap-6 rounded-2xl border px-6",
                index === 0 ? "border-green py-5" : "border-line py-3",
              )}
            >
              <span
                className={cn(
                  "font-jetbrains w-[230px] shrink-0 font-extrabold tracking-widest uppercase",
                  index === 0 ? "text-green text-[24px]" : "text-slate text-[18px]",
                )}
              >
                {place.label}
              </span>
              <div
                className={cn(
                  "min-w-0 flex-1 leading-tight font-extrabold",
                  index === 0 ? "text-bone text-[40px]" : "text-bone text-[28px]",
                  place.team ? null : "text-slate font-normal",
                )}
              >
                {place.team ? (
                  <>
                    {place.team.split(" / ").map((name, nameIndex) => (
                      <span
                        key={nameIndex}
                        className="block w-full overflow-hidden text-ellipsis whitespace-nowrap"
                      >
                        {name}
                      </span>
                    ))}
                    {place.club ? (
                      <span className="text-green block w-full overflow-hidden text-[0.6em] font-bold text-ellipsis whitespace-nowrap">
                        {place.club}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="text-[20px]">To be decided</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (slide.kind === "playoff") {
    const { playoff } = slide;
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
        <SlideHeading
          title={`${slide.title} · ${playoff.complete ? "who plays whom" : "decided when the bracket matches finish"}`}
          subtitle={playoff.firstRound}
        />
        <div className="grid grid-cols-2 content-start gap-3">
          {playoff.pairings.map((pairing) => (
            <div
              key={pairing.label}
              className="border-line bg-navy-800 flex min-w-0 flex-col gap-1 rounded-2xl border px-5 py-3"
            >
              <span className="font-jetbrains text-green block w-full overflow-hidden text-[14px] font-extrabold tracking-widest text-ellipsis whitespace-nowrap uppercase">
                {pairing.label}
                {pairing.time ? (
                  <span className="text-bone">
                    {" "}
                    · {timeFormatter.format(new Date(pairing.time))}
                  </span>
                ) : null}
                {playoff.complete ? <span className="text-slate"> · {pairing.slot}</span> : null}
              </span>
              {playoff.complete ? (
                [pairing.team1, pairing.team2].map((team) => (
                  <div
                    key={team.seed}
                    className="flex items-center gap-3 text-[22px] leading-snug font-bold"
                  >
                    {team.number ? (
                      <span className="text-green shrink-0">{team.number}</span>
                    ) : null}
                    <span className="block min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
                      {team.team}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-bone text-[24px] leading-snug font-bold">{pairing.slot}</p>
              )}
            </div>
          ))}
        </div>
        <div className="text-slate flex flex-col gap-0.5 text-[17px] leading-snug">
          {playoff.later.map((line, lineIndex) => {
            const time = playoff.laterTimes?.[lineIndex] ?? null;
            return (
              <p
                key={line}
                className="block w-full overflow-hidden text-ellipsis whitespace-nowrap"
              >
                {time ? (
                  <span className="font-jetbrains text-green mr-2 font-bold">
                    {timeFormatter.format(new Date(time))}
                  </span>
                ) : null}
                {line}
              </p>
            );
          })}
        </div>
      </div>
    );
  }

  if (slide.kind === "wildcards") {
    const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
        <SlideHeading title={slide.title} subtitle="Wildcard race" />
        <div className="border-line bg-navy-800 overflow-hidden rounded-2xl border p-5">
          <table className="w-full table-fixed">
            <thead>
              <tr className="font-jetbrains text-slate text-[14px] tracking-widest uppercase">
                <th className="w-[44px] pb-2 text-left font-bold">#</th>
                <th className="pb-2 text-left font-bold">Third in bracket</th>
                <th className="w-[100px] pb-2 text-right font-bold">W-L</th>
                <th className="w-[110px] pb-2 text-right font-bold">Win %</th>
                <th className="w-[170px] pb-2 text-right font-bold">+/- per match</th>
                <th className="w-[170px] pb-2" />
              </tr>
            </thead>
            <tbody>
              {slide.wildcards.rows.map((row, index) => (
                <tr
                  key={index}
                  className={cn(
                    "border-line/60 border-t text-[26px] leading-tight",
                    row.qualifies ? "text-bone" : "text-slate",
                  )}
                >
                  <td className="py-3 font-bold">{index + 1}</td>
                  <td className="py-3 font-bold">
                    <div className="flex items-center gap-3">
                      {row.number ? (
                        <span className="text-green shrink-0">{row.number}</span>
                      ) : null}
                      <div className="min-w-0 flex-1 text-[23px] leading-snug">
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
                  <td className="font-jetbrains py-3 text-right font-extrabold tabular-nums">
                    {row.wins}-{row.losses}
                  </td>
                  <td className="font-jetbrains py-3 text-right tabular-nums">
                    {row.played > 0 ? `${row.winPct}%` : "—"}
                  </td>
                  <td className="font-jetbrains py-3 text-right tabular-nums">
                    {row.played > 0 ? signed(row.pointDifferentialPerMatch) : "—"}
                  </td>
                  <td className="py-3 text-right">
                    {row.tiedAtCut ? (
                      <span className="border-coral text-coral font-jetbrains rounded border px-2 py-1 text-[14px] font-extrabold tracking-widest uppercase">
                        Tied
                      </span>
                    ) : row.qualifies ? (
                      <span className="bg-green text-navy-900 font-jetbrains rounded px-2 py-1 text-[14px] font-extrabold tracking-widest uppercase">
                        Wildcard
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-slate text-[16px]">
          Top 2 of each bracket advance, plus the {slide.wildcards.spots} best third-placed teams:
          win %, then point difference per match. Final once all bracket matches are played.
        </p>
      </div>
    );
  }

  if (slide.kind === "standings" && compact) {
    return (
      <div className="flex flex-col gap-2">
        <SlideHeading title={slide.title} subtitle="Rankings" />
        {slide.pools.map((pool) => (
          <CompactStandingsTable key={pool.label ?? "all"} label={pool.label} rows={pool.rows} />
        ))}
      </div>
    );
  }

  if (slide.kind === "matches" && compact) {
    return (
      <div className="flex flex-col gap-2">
        <SlideHeading title={`${slide.title} · ${slide.subtitle}`} subtitle="Game schedule" />
        <CompactMatchList matches={slide.matches} />
      </div>
    );
  }

  if (slide.kind === "bracket" && compact) {
    return (
      <div className="flex flex-col gap-2">
        <SlideHeading title={slide.title} subtitle="Game schedule" />
        {slide.columns.map((column) => (
          <CompactMatchList key={column.label} label={column.label} matches={column.matches} />
        ))}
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
    // Up to four matches get the full width, one under another.
    const single = slide.matches.length <= 4;
    const rows = single ? slide.matches.length : Math.ceil(slide.matches.length / 2);
    const size = matchCellSize(single ? 1 : 2, rows);
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
        <SlideHeading title={slide.title} subtitle={slide.subtitle} />
        {single ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            {slide.matches.map((match) => (
              <MatchCell key={match.id} match={match} size={size} grow />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 content-start gap-3">
            {slide.matches.map((match) => (
              <MatchCell key={match.id} match={match} size={size} stackNames={size !== "md"} />
            ))}
          </div>
        )}
      </div>
    );
  }

  const columnCount = slide.columns.length;
  const size = matchCellSize(
    columnCount,
    Math.max(...slide.columns.map((column) => column.matches.length)),
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
      <SlideHeading title={slide.title} subtitle="Playoffs" />
      <div className="flex min-h-0 flex-1 items-stretch gap-4">
        {slide.columns.map((column) => (
          <div key={column.label} className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            <h3
              className={cn(
                "font-jetbrains font-extrabold tracking-widest uppercase",
                size === "md" ? "text-[16px]" : "text-[22px]",
              )}
            >
              {column.label}
            </h3>
            {column.matches.map((match) => (
              <MatchCell
                key={match.id}
                match={match}
                size={size}
                stackNames={columnCount > 1 && size !== "md"}
                grow={size !== "md"}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
