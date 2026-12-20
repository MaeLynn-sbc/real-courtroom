"use client";

import { useId, useState } from "react";

import {
  searchPlayers,
  type PlayerSearchEntry,
  type PlayerSearchGame,
} from "@/features/tournaments/lib/player-search";

// Owner request (2026-12-20): "in every tournament can u make player
// search by name … then the suggested names will appear." Type part of a
// name — first name, last name or just a first letter — pick one of the
// suggestions, and that player's teams and games show here: what is
// still to play (time, court) and what is finished (score, won or lost).

const timeFormatter = new Intl.DateTimeFormat("en-PH", {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

function GameRow({ game }: { game: PlayerSearchGame }) {
  const finished = game.status === "COMPLETED" || game.status === "WALKOVER";
  const live = game.status === "IN_PROGRESS";
  return (
    <li className="border-line flex flex-col gap-1 border-b px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex shrink-0 items-baseline gap-2 sm:w-44 sm:flex-col sm:gap-0">
        <span
          className={`font-jetbrains text-sm font-bold tabular-nums ${live ? "text-coral" : "text-bone"}`}
        >
          {live ? "● Live" : game.at ? timeFormatter.format(new Date(game.at)) : "Time to be set"}
        </span>
        <span className="text-slate text-xs">
          {finished
            ? game.status === "WALKOVER"
              ? "Walkover"
              : "Finished"
            : (game.court ?? "Court to be set")}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-jetbrains text-slate mb-1 text-[10px] font-bold tracking-[0.14em] uppercase">
          {[game.categoryName, game.round].filter(Boolean).join(" · ")}
        </p>
        <p className="text-bone text-sm">
          vs <span className="font-semibold">{game.opponent}</span>
        </p>
      </div>
      {finished && game.won !== null ? (
        <span
          className={`font-jetbrains shrink-0 text-sm font-bold tabular-nums ${game.won ? "text-green" : "text-slate"}`}
        >
          {game.won ? "Won" : "Lost"}
          {game.myScore !== null && game.opponentScore !== null
            ? ` ${game.myScore}–${game.opponentScore}`
            : ""}
        </span>
      ) : null}
    </li>
  );
}

export function PublicPlayerSearch({ players }: { players: PlayerSearchEntry[] }) {
  const [query, setQuery] = useState("");
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const listId = useId();

  const picked = players.find((player) => player.key === pickedKey) ?? null;
  const suggestions = picked ? [] : searchPlayers(players, query);
  const typed = query.trim().length > 0;

  function pick(player: PlayerSearchEntry) {
    setPickedKey(player.key);
    setQuery(player.name);
  }

  // Games still to play first, earliest first; then finished, latest first.
  const games = picked
    ? [...picked.games].sort((a, b) => {
        const doneA = a.status === "COMPLETED" || a.status === "WALKOVER";
        const doneB = b.status === "COMPLETED" || b.status === "WALKOVER";
        if (doneA !== doneB) return doneA ? 1 : -1;
        const atA = a.at ? Date.parse(a.at) : Number.POSITIVE_INFINITY;
        const atB = b.at ? Date.parse(b.at) : Number.POSITIVE_INFINITY;
        return doneA ? atB - atA : atA - atB;
      })
    : [];

  return (
    <section className="border-line border-t px-6 py-[clamp(28px,4vw,44px)]">
      <div className="mx-auto max-w-5xl">
        <label
          htmlFor={`${listId}-input`}
          className="font-jetbrains text-green text-[11px] font-bold tracking-[0.22em] uppercase"
        >
          Find a player
        </label>
        <div className="relative mt-3 max-w-xl">
          <input
            id={`${listId}-input`}
            type="search"
            autoComplete="off"
            placeholder="Type a first name, last name or first letter"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPickedKey(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && suggestions[0]) {
                event.preventDefault();
                pick(suggestions[0]);
              }
            }}
            role="combobox"
            aria-expanded={suggestions.length > 0}
            aria-controls={`${listId}-list`}
            aria-autocomplete="list"
            className="border-line bg-navy-800 text-bone placeholder:text-slate focus:border-green w-full rounded-xl border px-4 py-3 text-base outline-none"
          />
          {suggestions.length > 0 ? (
            <ul
              id={`${listId}-list`}
              role="listbox"
              className="border-line bg-navy-800 absolute top-full right-0 left-0 z-20 mt-1 flex max-h-80 flex-col overflow-y-auto rounded-xl border shadow-lg"
            >
              {suggestions.map((player) => (
                <li key={player.key} role="option" aria-selected={false}>
                  <button
                    type="button"
                    onClick={() => pick(player)}
                    className="hover:bg-navy-900 focus:bg-navy-900 flex w-full flex-col items-start px-4 py-2.5 text-left outline-none"
                  >
                    <span className="text-bone font-semibold">{player.name}</span>
                    <span className="text-slate text-xs">
                      {player.teams.map((team) => team.categoryName).join(" · ")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : typed && !picked ? (
            <p className="text-slate mt-2 text-sm">No player with that name.</p>
          ) : null}
        </div>

        {picked ? (
          <div className="mt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-bone text-2xl font-extrabold uppercase">
                {picked.name}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setPickedKey(null);
                  setQuery("");
                }}
                className="text-slate hover:text-bone text-sm underline"
              >
                Clear
              </button>
            </div>
            <ul className="mt-2 flex flex-col gap-1">
              {picked.teams.map((team) => (
                <li key={`${team.categoryName}-${team.label}`} className="text-slate text-sm">
                  <span className="text-bone font-medium">{team.categoryName}</span> · {team.label}
                  {team.club ? (
                    <span className="text-green font-semibold"> · {team.club}</span>
                  ) : null}
                </li>
              ))}
            </ul>
            {games.length === 0 ? (
              <p className="text-slate mt-4 text-sm">No games yet.</p>
            ) : (
              <ul className="border-line bg-navy-800 mt-4 flex flex-col rounded-xl border">
                {games.map((game) => (
                  <GameRow key={game.id} game={game} />
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
