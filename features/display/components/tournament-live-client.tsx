"use client";

import { isStillToPlay } from "@/features/display/lib/tournament-tv-slides";
import Image from "next/image";
import { useEffect, useState } from "react";

import { Logo } from "@/components/shared/logo";
import { pickNextUp } from "@/features/display/lib/tournament-tv-next-up";
import { cn } from "@/lib/utils";
import type {
  TournamentDisplayBoardMatch,
  TournamentDisplayCategoryBoard,
  TournamentDisplayData,
  TournamentDisplayMatch,
  TournamentDisplayResult,
} from "@/services/display/tournament-display.service";

// The phone page behind the QR code (/live): everything /tourtv takes
// turns showing, as one page to scroll. Reads the same public feed
// (/api/tournament-display) and refreshes itself, so nobody has to pull
// to reload. View only — there is nothing to tap that changes anything.

const NEXT_UP_COUNT = 6;
const RETRY_MS = 5_000;

const timeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

function timeOf(iso: string | null): string | null {
  return iso ? timeFormatter.format(new Date(iso)) : null;
}

function teamText(team: TournamentDisplayMatch["team1"]): string {
  return team.names.join(" / ");
}

// A schedule reads top to bottom by the clock; matches with no time yet
// go last, in the order they were made.
function byTime(matches: TournamentDisplayBoardMatch[]): TournamentDisplayBoardMatch[] {
  return matches
    .map((match, index) => ({ match, index }))
    .sort((a, b) => {
      const at = a.match.scheduledAt ? new Date(a.match.scheduledAt).getTime() : Infinity;
      const bt = b.match.scheduledAt ? new Date(b.match.scheduledAt).getTime() : Infinity;
      return at === bt ? a.index - b.index : at - bt;
    })
    .map((entry) => entry.match);
}

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2
      id={id}
      className="font-display text-green scroll-mt-28 text-2xl leading-none font-extrabold uppercase"
    >
      {children}
    </h2>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-slate text-sm">{children}</p>;
}

// One team per line with its score at the right; the winner (or nobody,
// while the match is undecided) stands out.
function TeamRows({
  teams,
  numbers,
  scores,
  winner,
  servingTeam,
  servingDots,
  live,
}: {
  teams: [string, string];
  numbers?: [string | null, string | null];
  scores: [number, number][];
  winner: 0 | 1 | null;
  servingTeam?: 0 | 1 | null;
  servingDots?: string | null;
  live?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      {teams.map((team, index) => {
        const won = winner === index;
        const lost = winner !== null && !won;
        return (
          <div
            key={index}
            className={cn(
              "flex items-start gap-3 text-[15px] leading-snug",
              won ? "text-green font-bold" : lost ? "text-slate" : "text-bone font-semibold",
            )}
          >
            <span className="min-w-0 flex-1 break-words">
              {numbers?.[index] ? (
                <span className="text-green mr-1.5">{numbers[index]}</span>
              ) : null}
              {team}
              {servingTeam === index ? (
                <span className="text-green ml-1.5 text-xs" aria-label="serving">
                  {servingDots ?? "●"}
                </span>
              ) : null}
            </span>
            {scores.length > 0 ? (
              <span className="font-jetbrains flex shrink-0 gap-2 tabular-nums">
                {scores.map((game, gameIndex) => {
                  const current = live && gameIndex === scores.length - 1;
                  return (
                    <span
                      key={gameIndex}
                      className={cn(
                        "min-w-[26px] text-center",
                        current && "bg-bone text-navy-900 rounded px-1 font-extrabold",
                      )}
                    >
                      {game[index]}
                    </span>
                  );
                })}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function Card({ children, live }: { children: React.ReactNode; live?: boolean }) {
  return (
    <div
      className={cn(
        "bg-navy-800 flex flex-col gap-2 rounded-xl border p-3.5",
        live ? "border-coral" : "border-line",
      )}
    >
      {children}
    </div>
  );
}

function Tag({ tone, children }: { tone: "live" | "time" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "font-jetbrains text-[11px] font-bold tracking-[0.12em] uppercase",
        tone === "live" ? "text-coral" : tone === "time" ? "text-green" : "text-slate",
      )}
    >
      {children}
    </span>
  );
}

function CourtCard({
  courtName,
  match,
}: {
  courtName: string;
  match: TournamentDisplayMatch | null;
}) {
  const live = match?.status === "IN_PROGRESS";
  return (
    <Card live={live}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-jetbrains text-bone text-sm font-extrabold tracking-widest uppercase">
          {courtName}
        </span>
        {match ? (
          live ? (
            <Tag tone="live">● Live</Tag>
          ) : (
            <Tag tone="time">
              Up now{timeOf(match.scheduledAt) ? ` · ${timeOf(match.scheduledAt)}` : ""}
            </Tag>
          )
        ) : (
          <Tag tone="muted">Available</Tag>
        )}
      </div>
      {match ? (
        <>
          <span className="text-slate text-xs">
            {match.stageLabel ? (
              <span className="text-green font-semibold">{match.stageLabel} · </span>
            ) : null}
            {match.categoryLabel}
          </span>
          <TeamRows
            teams={[teamText(match.team1), teamText(match.team2)]}
            numbers={[match.team1.number, match.team2.number]}
            scores={live ? match.scores : []}
            winner={null}
            servingTeam={match.servingTeam}
            servingDots={match.servingDots}
            live={live}
          />
          {/* Owner report (2026-12-11): "in the /live /illcity … the
              umpires doesnt show" — same line as the TV's court box. */}
          {live && match.umpireName ? (
            <span className="text-slate text-xs">
              Umpire: <span className="text-bone font-semibold">{match.umpireName}</span>
            </span>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

function UpcomingCard({ match, label }: { match: TournamentDisplayMatch; label: string }) {
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <Tag tone="muted">{label}</Tag>
        {timeOf(match.scheduledAt) ? <Tag tone="time">{timeOf(match.scheduledAt)}</Tag> : null}
      </div>
      <span className="text-slate text-xs">
        {match.stageLabel ? (
          <span className="text-green font-semibold">{match.stageLabel} · </span>
        ) : null}
        {match.categoryLabel}
      </span>
      <TeamRows
        teams={[teamText(match.team1), teamText(match.team2)]}
        numbers={[match.team1.number, match.team2.number]}
        scores={[]}
        winner={null}
      />
    </Card>
  );
}

function ResultCard({ result }: { result: TournamentDisplayResult }) {
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <span className="text-slate min-w-0 text-xs">{result.label}</span>
        <Tag tone="muted">{result.status === "WALKOVER" ? "Walkover" : "Final"}</Tag>
      </div>
      <TeamRows
        teams={[result.team1, result.team2]}
        scores={result.scores}
        winner={result.winner}
      />
    </Card>
  );
}

function ScheduleRow({ match }: { match: TournamentDisplayBoardMatch }) {
  const live = match.status === "IN_PROGRESS";
  const done = match.status === "COMPLETED" || match.status === "WALKOVER";
  const when = live
    ? "● Live"
    : match.status === "WALKOVER"
      ? "W/O"
      : done
        ? "Final"
        : (timeOf(match.scheduledAt) ?? "—");
  return (
    <div className={cn("flex gap-3 border-t py-2.5", live ? "border-coral" : "border-line")}>
      <div className="flex w-[68px] shrink-0 flex-col">
        <Tag tone={live ? "live" : done ? "muted" : "time"}>{when}</Tag>
        {match.courtName && !done ? (
          <span className="text-slate text-[11px]">{match.courtName}</span>
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <TeamRows
          teams={[match.team1, match.team2]}
          scores={match.scores}
          winner={match.winner}
          live={live}
        />
      </div>
    </div>
  );
}

function CategorySection({
  board,
  index,
}: {
  board: TournamentDisplayCategoryBoard;
  index: number;
}) {
  const pools = board.standings.filter((pool) => pool.rows.length > 0);
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle id={`category-${index}`}>{board.name}</SectionTitle>

      {board.podium ? (
        <div className="bg-navy-800 border-green rounded-xl border-2 p-3.5">
          <h3 className="font-jetbrains text-green mb-1 text-xs font-extrabold tracking-widest uppercase">
            Winners
          </h3>
          {board.podium.places.map((place, placeIndex) => (
            <div key={place.label} className="border-line border-t py-2 first:border-t-0">
              <p className="font-jetbrains text-slate text-[10px] font-bold tracking-widest uppercase">
                {place.label}
              </p>
              <p
                className={`leading-snug break-words ${
                  place.team
                    ? placeIndex === 0
                      ? "text-bone text-[18px] font-extrabold"
                      : "text-bone text-[15px] font-semibold"
                    : "text-slate text-[13px]"
                }`}
              >
                {place.team ?? "To be decided"}
              </p>
              {place.team && place.club ? (
                <p className="text-green text-[12px] font-semibold break-words">{place.club}</p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {board.rules?.length ? (
        <details className="bg-navy-800 border-line rounded-xl border p-3.5">
          <summary className="font-jetbrains text-bone cursor-pointer text-xs font-extrabold tracking-widest uppercase">
            How it works · rules
          </summary>
          <ul className="text-slate mt-2 flex list-disc flex-col gap-1.5 pl-4 text-[13px] leading-snug">
            {board.rules.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {pools.map((pool) => (
        <div key={pool.label ?? "all"} className="bg-navy-800 border-line rounded-xl border p-3.5">
          <h3 className="font-jetbrains text-bone mb-2 text-xs font-extrabold tracking-widest uppercase">
            Standings{pool.label ? ` · Bracket ${pool.label}` : ""}
          </h3>
          <table className="w-full text-[14px]">
            <thead>
              <tr className="font-jetbrains text-slate text-[10px] tracking-widest uppercase">
                <th className="w-6 pb-1 text-left font-bold">#</th>
                <th className="pb-1 text-left font-bold">Team</th>
                <th className="w-8 pb-1 text-right font-bold">W</th>
                <th className="w-8 pb-1 text-right font-bold">L</th>
                <th className="w-11 pb-1 text-right font-bold">+/-</th>
              </tr>
            </thead>
            <tbody>
              {pool.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-line border-t align-top">
                  <td className="text-slate py-1.5 font-bold">{rowIndex + 1}</td>
                  <td className="text-bone py-1.5 leading-snug font-semibold break-words">
                    {row.number ? <span className="text-green mr-1.5">{row.number}</span> : null}
                    {row.team}
                  </td>
                  <td className="font-jetbrains text-bone py-1.5 text-right font-extrabold tabular-nums">
                    {row.wins}
                  </td>
                  <td className="font-jetbrains text-slate py-1.5 text-right tabular-nums">
                    {row.losses}
                  </td>
                  <td className="font-jetbrains text-slate py-1.5 text-right tabular-nums">
                    {row.pointDifferential > 0
                      ? `+${row.pointDifferential}`
                      : row.pointDifferential}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {board.playoff ? (
        <div className="bg-navy-800 border-line rounded-xl border p-3.5">
          <h3 className="font-jetbrains text-bone mb-1 text-xs font-extrabold tracking-widest uppercase">
            {board.playoff.firstRound} ·{" "}
            {board.playoff.complete ? "who plays whom" : "how they are paired"}
          </h3>
          {board.playoff.complete ? null : (
            <p className="text-slate mb-2 text-[12px] leading-snug">
              The teams are filled in when every bracket match is finished.
            </p>
          )}
          {board.playoff.pairings.map((pairing) => (
            <div key={pairing.label} className="border-line border-t py-2">
              <p className="font-jetbrains text-green text-[10px] font-bold tracking-widest uppercase">
                {pairing.label}
                {pairing.time ? (
                  <span className="text-slate"> · about {timeOf(pairing.time)}</span>
                ) : null}
              </p>
              <p
                className={
                  board.playoff?.complete
                    ? "text-slate text-[11px]"
                    : "text-bone text-[14px] leading-snug font-semibold"
                }
              >
                {pairing.slot}
              </p>
              {board.playoff?.complete
                ? [pairing.team1, pairing.team2].map((team) => (
                    <div key={team.seed} className="mt-1">
                      <p className="text-bone text-[14px] leading-snug font-semibold break-words">
                        {team.number ? (
                          <span className="text-green mr-1.5">{team.number}</span>
                        ) : null}
                        {team.team}
                      </p>
                      <p className="text-slate text-[11px]">{team.via}</p>
                    </div>
                  ))
                : null}
            </div>
          ))}
          <div className="border-line border-t pt-2">
            {board.playoff.later.map((line, lineIndex) => {
              const time = board.playoff?.laterTimes?.[lineIndex] ?? null;
              return (
                <p key={line} className="text-slate py-0.5 text-[12px] leading-snug">
                  {time ? (
                    <span className="font-jetbrains text-green mr-1.5 font-bold">
                      {timeOf(time)}
                    </span>
                  ) : null}
                  {line}
                </p>
              );
            })}
          </div>
        </div>
      ) : null}

      {board.wildcards?.rows.length ? (
        <div className="bg-navy-800 border-line rounded-xl border p-3.5">
          <h3 className="font-jetbrains text-bone mb-1 text-xs font-extrabold tracking-widest uppercase">
            Wildcard race
          </h3>
          <p className="text-slate mb-2 text-[12px] leading-snug">
            Top 2 of each bracket advance, plus the {board.wildcards.spots} best third-placed teams:
            win %, then point difference per match.
          </p>
          <table className="w-full text-[14px]">
            <thead>
              <tr className="font-jetbrains text-slate text-[10px] tracking-widest uppercase">
                <th className="w-6 pb-1 text-left font-bold">#</th>
                <th className="pb-1 text-left font-bold">Third in bracket</th>
                <th className="w-10 pb-1 text-right font-bold">W-L</th>
                <th className="w-11 pb-1 text-right font-bold">Win</th>
                <th className="w-11 pb-1 text-right font-bold">+/-</th>
              </tr>
            </thead>
            <tbody>
              {board.wildcards.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-line border-t align-top">
                  <td className="text-slate py-1.5 font-bold">{rowIndex + 1}</td>
                  <td
                    className={`py-1.5 leading-snug font-semibold break-words ${
                      row.qualifies ? "text-bone" : "text-slate"
                    }`}
                  >
                    {row.number ? <span className="text-green mr-1.5">{row.number}</span> : null}
                    {row.team}
                    {row.tiedAtCut ? (
                      <span className="border-coral text-coral font-jetbrains ml-1.5 rounded border px-1 py-0.5 text-[9px] font-extrabold tracking-widest uppercase">
                        Tied
                      </span>
                    ) : row.qualifies ? (
                      <span className="bg-green text-navy-900 font-jetbrains ml-1.5 rounded px-1 py-0.5 text-[9px] font-extrabold tracking-widest uppercase">
                        Wildcard
                      </span>
                    ) : null}
                  </td>
                  <td className="font-jetbrains text-bone py-1.5 text-right font-extrabold tabular-nums">
                    {row.wins}-{row.losses}
                  </td>
                  <td className="font-jetbrains text-slate py-1.5 text-right tabular-nums">
                    {row.played > 0 ? `${row.winPct}%` : "—"}
                  </td>
                  <td className="font-jetbrains text-slate py-1.5 text-right tabular-nums">
                    {row.played > 0
                      ? `${row.pointDifferentialPerMatch > 0 ? "+" : ""}${row.pointDifferentialPerMatch.toFixed(1)}`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Only what is still to be played (owner request, 2026-12-05):
          finished matches are under Latest results. */}
      {board.groups
        .map((group) => ({ ...group, matches: group.matches.filter(isStillToPlay) }))
        .filter((group) => group.matches.length > 0)
        .map((group) => (
          <div
            key={group.label}
            className="bg-navy-800 border-line rounded-xl border px-3.5 pt-3.5 pb-1"
          >
            <h3 className="font-jetbrains text-bone mb-2 text-xs font-extrabold tracking-widest uppercase">
              {group.playoff ? group.label : `Schedule · ${group.label}`}
            </h3>
            {byTime(group.matches).map((match) => (
              <ScheduleRow key={match.id} match={match} />
            ))}
          </div>
        ))}
    </section>
  );
}

export function TournamentLiveClient({
  initialData,
  refreshIntervalSeconds,
}: {
  initialData: TournamentDisplayData;
  refreshIntervalSeconds: number;
}) {
  const [data, setData] = useState(initialData);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;
    const everyMs = Math.max(5, refreshIntervalSeconds) * 1000;

    async function poll() {
      // A phone in a pocket doesn't need to keep asking.
      if (document.visibilityState === "hidden") {
        timeoutId = setTimeout(poll, everyMs);
        return;
      }
      try {
        const response = await fetch("/api/tournament-display", { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const json = (await response.json()) as TournamentDisplayData;
        if (cancelled) return;
        setData(json);
        setStale(false);
        timeoutId = setTimeout(poll, everyMs);
      } catch {
        if (cancelled) return;
        setStale(true);
        timeoutId = setTimeout(poll, RETRY_MS);
      }
    }

    timeoutId = setTimeout(poll, everyMs);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [refreshIntervalSeconds]);

  const upcoming = pickNextUp(data.staged, data.unscheduled, NEXT_UP_COUNT);
  const results = (data.recentResults ?? []).filter((result) => !result.beyondLatest);
  const boards = data.boards ?? [];
  const nextLabels = ["Next up", "After that", "Then"];

  const links = [
    { href: "#courts", label: "Courts" },
    { href: "#next", label: "Next" },
    { href: "#results", label: "Results" },
    ...boards.map((board, index) => ({ href: `#category-${index}`, label: board.name })),
  ];

  return (
    <div className="bg-navy-900 text-bone min-h-svh">
      <header className="bg-navy-900/95 border-line sticky top-0 z-10 border-b backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center gap-3 px-4 pt-3 pb-2">
          {data.tournamentLogoUrl ? (
            <div className="relative h-9 w-24 shrink-0">
              <Image
                src={data.tournamentLogoUrl}
                alt={data.tournamentName ?? "Tournament logo"}
                fill
                className="object-contain object-left"
                unoptimized
                priority
              />
            </div>
          ) : null}
          <div className="min-w-0 flex-1">
            <h1 className="font-display truncate text-xl leading-none font-extrabold uppercase">
              {data.tournamentName ?? "Tournament"}
            </h1>
            <p
              className={cn(
                "font-jetbrains mt-1 text-[10px] font-bold tracking-widest uppercase",
                stale ? "text-coral" : "text-slate",
              )}
            >
              {stale ? "Reconnecting…" : "Live scores · updates by itself"}
            </p>
          </div>
          <Logo size="sm" />
        </div>
        <nav
          aria-label="Sections"
          className="mx-auto flex max-w-xl [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-2.5"
        >
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="border-line text-bone bg-navy-800 shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
            >
              {link.label}
            </a>
          ))}
        </nav>
      </header>

      <main className="mx-auto flex max-w-xl flex-col gap-8 px-4 pt-5 pb-16">
        <section className="flex flex-col gap-3">
          <SectionTitle id="courts">On court now</SectionTitle>
          {data.courts.length === 0 ? <Empty>No courts to show right now.</Empty> : null}
          {data.courts.map((court) => (
            <CourtCard
              key={court.courtName}
              courtName={court.courtName}
              match={court.matches[0] ?? null}
            />
          ))}
          {/* A match being scored that the desk never gave a court —
              still live, so still shown. */}
          {data.unscheduled
            .filter((match) => match.status === "IN_PROGRESS")
            .map((match) => (
              <CourtCard key={match.id} courtName="Court not set" match={match} />
            ))}
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle id="next">Next up</SectionTitle>
          {upcoming.length === 0 ? <Empty>No upcoming matches have a time yet.</Empty> : null}
          {upcoming.map((match, index) => (
            <UpcomingCard key={match.id} match={match} label={nextLabels[index] ?? "Coming up"} />
          ))}
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle id="results">Latest results</SectionTitle>
          {results.length === 0 ? <Empty>No finished matches yet.</Empty> : null}
          {results.map((result) => (
            <ResultCard key={result.id} result={result} />
          ))}
        </section>

        {boards.map((board, index) => (
          <CategorySection key={board.id} board={board} index={index} />
        ))}

        {boards.length === 0 ? (
          <Empty>Brackets and schedules appear here once the matchups are made.</Empty>
        ) : null}
      </main>
    </div>
  );
}
