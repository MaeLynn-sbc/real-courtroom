"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  completeMatchAction,
  markWalkoverAction,
  recordScoreAction,
} from "@/actions/tournament.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Owner request (2026-12-12): "can there be an option for me to encode
// the scores manually. so i dont have to put in the sched the ones who
// need to walkover or the cp of the umpire goes lowbat … option to encode
// it in the dashboard." Beside every game still to play on the tournament
// page: type the final score, or give the game to one team as a walkover
// — no court, no umpire phone. Same actions the category's score cards
// use, so the standings, the knockout rounds and the TV follow as usual.
export function ManualResultForm({
  tournamentId,
  categoryId,
  matchId,
  team1,
  team2,
  initialScore,
}: {
  tournamentId: string;
  categoryId: string;
  matchId: string;
  team1: { id: string; name: string };
  team2: { id: string; name: string };
  /** What is already saved for the game (an umpire's phone died mid-game). */
  initialScore: { team1: number; team2: number } | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [score1, setScore1] = useState(initialScore ? String(initialScore.team1) : "");
  const [score2, setScore2] = useState(initialScore ? String(initialScore.team2) : "");

  function run(action: () => Promise<{ error: string | null }>, done: string) {
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(done);
      setOpen(false);
      router.refresh();
    });
  }

  function save() {
    if (score1.trim() === "" || score2.trim() === "") {
      toast.error("Enter both scores.");
      return;
    }
    const team1Score = Number(score1);
    const team2Score = Number(score2);
    if (team1Score === team2Score) {
      toast.error("The scores are level — a game needs a winner.");
      return;
    }
    const winner = team1Score > team2Score ? team1.name : team2.name;
    if (
      !window.confirm(`Save ${team1Score}–${team2Score} and finish the game?\nWinner: ${winner}`)
    ) {
      return;
    }
    run(async () => {
      const saved = await recordScoreAction(tournamentId, categoryId, matchId, {
        setNumber: 1,
        team1Score,
        team2Score,
      });
      if (saved.error) {
        return saved;
      }
      return completeMatchAction(tournamentId, categoryId, matchId);
    }, "Result saved.");
  }

  function walkover(winner: { id: string; name: string }) {
    if (!window.confirm(`Walkover — ${winner.name} win without playing?`)) {
      return;
    }
    run(
      () => markWalkoverAction(tournamentId, categoryId, matchId, { winnerTeamId: winner.id }),
      "Walkover recorded.",
    );
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="ml-auto shrink-0"
        onClick={() => setOpen(true)}
      >
        Enter score
      </Button>
    );
  }

  return (
    <div className="bg-muted/40 flex basis-full flex-col gap-3 rounded-lg border p-3">
      {/* Owner request (2026-12-12): "make the box near their names so it
          would be easy to encode" — one line per team, its score box
          right after its name. */}
      <div className="flex flex-col gap-2">
        {(
          [
            { team: team1, value: score1, set: setScore1 },
            { team: team2, value: score2, set: setScore2 },
          ] as const
        ).map(({ team, value, set }) => (
          <label key={team.id} className="flex items-center gap-3">
            <Input
              type="number"
              min={0}
              inputMode="numeric"
              className="w-16 shrink-0"
              value={value}
              onChange={(event) => set(event.target.value)}
              aria-label={`Score, ${team.name}`}
            />
            <span className="min-w-0 font-medium">{team.name}</span>
          </label>
        ))}
        <div>
          <Button type="button" size="sm" disabled={isPending} onClick={save}>
            Save result
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground text-xs">Walkover, winner:</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={() => walkover(team1)}
        >
          {team1.name}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={() => walkover(team2)}
        >
          {team2.name}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto"
          disabled={isPending}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
