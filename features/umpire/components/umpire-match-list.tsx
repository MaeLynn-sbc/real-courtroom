"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";

import { umpireLogoutAction } from "@/actions/umpire.actions";
import { FullscreenButton } from "@/features/umpire/components/fullscreen-button";
import { matchRoundLabel, teamName } from "@/features/umpire/lib/match-label";
import type { UmpireMatchView } from "@/services/tournaments/umpire.service";

const REFRESH_MS = 10_000;

// Venue time, whatever the umpire's phone is set to.
const timeFormatter = new Intl.DateTimeFormat("en-PH", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

function MatchRow({ match }: { match: UmpireMatchView }) {
  const isLive = match.status === "IN_PROGRESS";
  const isDone = match.status === "COMPLETED" || match.status === "WALKOVER";
  return (
    <Link
      href={`/umpire/match/${match.id}`}
      className={`bg-navy-800 flex flex-col gap-2 rounded-xl border p-4 active:opacity-80 ${
        isLive ? "border-coral" : "border-line"
      }`}
    >
      <div className="font-jetbrains flex items-center justify-between gap-2 text-[11px] font-bold tracking-[0.14em] uppercase">
        <span className="text-slate">
          {match.categoryName} · {matchRoundLabel(match)}
        </span>
        <span className={isLive ? "text-coral" : isDone ? "text-slate" : "text-green"}>
          {isLive
            ? "● Live"
            : match.status === "WALKOVER"
              ? "Walkover"
              : isDone
                ? "Final"
                : [
                    match.scheduledAt ? timeFormatter.format(new Date(match.scheduledAt)) : null,
                    match.courtName ?? (match.scheduledAt ? null : "No court yet"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
        </span>
      </div>
      {match.teams.map((team, index) => {
        const isWinner = match.winnerTeamIndex === index;
        return (
          <div
            key={index}
            className={`flex items-center justify-between gap-3 text-base ${
              isDone && !isWinner ? "text-slate" : "text-bone font-semibold"
            }`}
          >
            <span>{teamName(team)}</span>
            {match.scores.length > 0 ? (
              <span className="font-jetbrains tabular-nums">
                {match.scores.map((score) => score[index]).join(" · ")}
              </span>
            ) : null}
          </div>
        );
      })}
      {isLive && match.umpireName ? (
        <span className="text-slate text-xs">Being scored by {match.umpireName}</span>
      ) : null}
    </Link>
  );
}

function Section({ title, matches }: { title: string; matches: UmpireMatchView[] }) {
  if (matches.length === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-jetbrains text-slate text-[11px] font-bold tracking-[0.18em] uppercase">
        {title} · {matches.length}
      </h2>
      {matches.map((match) => (
        <MatchRow key={match.id} match={match} />
      ))}
    </section>
  );
}

export function UmpireMatchList({
  tournamentName,
  umpireName,
  matches,
}: {
  tournamentName: string;
  umpireName: string;
  matches: UmpireMatchView[];
}) {
  const router = useRouter();
  const [category, setCategory] = useState<string>("all");
  const [showFinished, setShowFinished] = useState(false);
  const [isPending, startTransition] = useTransition();

  // New matches (a semifinal created when the quarters finish, a court
  // assignment from the desk) should appear without a manual reload.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [router]);

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const match of matches) {
      if (match.categoryId) {
        seen.set(match.categoryId, match.categoryName);
      }
    }
    return Array.from(seen.entries());
  }, [matches]);

  const playable = matches.filter(
    (match) => match.teams[1] !== null && (category === "all" || match.categoryId === category),
  );
  const live = playable.filter((match) => match.status === "IN_PROGRESS");
  // Earliest estimated start first; matches the desk gave no time keep
  // their bracket order, after the timed ones.
  const scheduled = playable
    .filter((match) => match.status === "SCHEDULED")
    .map((match, index) => ({ match, index }))
    .sort(
      (a, b) =>
        (a.match.scheduledAt ? Date.parse(a.match.scheduledAt) : Infinity) -
          (b.match.scheduledAt ? Date.parse(b.match.scheduledAt) : Infinity) || a.index - b.index,
    )
    .map(({ match }) => match);
  // Matches the desk has already put on a court come first — those are
  // the ones an umpire is about to be sent to.
  const onCourt = scheduled.filter((match) => match.courtName !== null);
  const waiting = scheduled.filter((match) => match.courtName === null);
  const finished = playable.filter(
    (match) => match.status === "COMPLETED" || match.status === "WALKOVER",
  );

  function handleSignOut() {
    startTransition(async () => {
      await umpireLogoutAction();
      router.refresh();
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <span className="font-jetbrains text-green text-[11px] font-bold tracking-[0.22em] uppercase">
            Umpire
          </span>
          <h1 className="font-display text-bone text-3xl leading-none font-extrabold uppercase">
            {tournamentName}
          </h1>
          <p className="text-slate mt-1 text-sm">Signed in as {umpireName}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <button
            type="button"
            onClick={handleSignOut}
            disabled={isPending}
            className="border-line text-slate rounded-lg border px-3 py-2 text-sm"
          >
            Sign out
          </button>
          <FullscreenButton />
        </div>
      </header>

      {categories.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {[["all", "All"] as [string, string], ...categories].map(([id, name]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCategory(id)}
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${
                category === id ? "bg-bone text-navy-900 border-bone" : "border-line text-slate"
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}

      {playable.length === 0 ? (
        <p className="text-slate text-sm">
          No matches yet. They appear here as soon as the tournament desk creates the matchups.
        </p>
      ) : null}

      <Section title="Live now" matches={live} />
      <Section title="On court — ready to start" matches={onCourt} />
      <Section title="Waiting for a court" matches={waiting} />

      {finished.length > 0 ? (
        showFinished ? (
          <Section title="Finished" matches={finished} />
        ) : (
          <button
            type="button"
            onClick={() => setShowFinished(true)}
            className="border-line text-slate rounded-xl border py-3 text-sm"
          >
            Show {finished.length} finished
          </button>
        )
      ) : null}
    </div>
  );
}
