"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setTournamentUmpireCodeAction } from "@/actions/tournament.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// No 0/O or 1/I — the code gets read out loud and typed on phones.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(): string {
  const values = new Uint32Array(6);
  crypto.getRandomValues(values);
  return Array.from(values, (value) => CODE_ALPHABET[value % CODE_ALPHABET.length]).join("");
}

// Owner request (2026-11-30): "a web page app where the umpire can log
// in." Same small, live-saving control shape as TournamentSlugForm beside
// it. Changing or clearing the code signs out every umpire using the old
// one, which is the point: it's the off switch if the code gets around.
export function TournamentUmpireCodeForm({
  tournamentId,
  umpireCode,
}: {
  tournamentId: string;
  umpireCode: string | null;
}) {
  const router = useRouter();
  const [value, setValue] = useState(umpireCode ?? "");
  const [isPending, startTransition] = useTransition();

  const normalized = value.trim().toUpperCase();
  const isDirty = normalized !== (umpireCode ?? "");

  function save(code: string) {
    if (umpireCode && code !== umpireCode) {
      const confirmed = window.confirm(
        code
          ? "Change the umpire code?\n\nEvery umpire signed in with the old code will be signed out and will need the new one."
          : "Turn umpire scoring off?\n\nEvery umpire will be signed out. Matches already scored keep their results.",
      );
      if (!confirmed) {
        return;
      }
    }
    startTransition(async () => {
      const result = await setTournamentUmpireCodeAction(tournamentId, code);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      setValue(code);
      toast.success(code ? "Umpire code saved." : "Umpire scoring turned off.");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="tournament-umpire-code">Umpire code</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="tournament-umpire-code"
          value={value}
          onChange={(event) => setValue(event.target.value.toUpperCase())}
          disabled={isPending}
          placeholder="Not set — umpire scoring is off"
          autoComplete="off"
          className="w-64 font-mono tracking-widest"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={() => setValue(randomCode())}
        >
          Generate
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!isDirty || isPending || normalized.length === 0}
          onClick={() => save(normalized)}
        >
          {isPending ? "Saving…" : "Save code"}
        </Button>
        {umpireCode ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isPending}
            onClick={() => save("")}
          >
            Turn off
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground text-xs">
        4 to 12 letters or numbers. Give it only to your umpires.
        {umpireCode ? " Umpire scoring is ON for this tournament." : ""}
      </p>
    </div>
  );
}
