"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { updateTournamentStatusAction } from "@/actions/tournament.actions";
import { ConfirmActionButton } from "@/components/shared/confirm-action-button";
import { Button } from "@/components/ui/button";
import type { TournamentStatus } from "@/lib/generated/prisma/enums";
// Only the pure state-machine module is imported here (no lib/env.ts /
// lib/prisma.ts in its dependency chain) — never import
// tournament.service.ts itself from a "use client" file.
import { TOURNAMENT_STATUS_TRANSITIONS } from "@/services/tournaments/tournament-status";

const STATUS_ACTION_LABELS: Record<TournamentStatus, string> = {
  DRAFT: "Mark draft",
  REGISTRATION_OPEN: "Open registration",
  REGISTRATION_CLOSED: "Close registration",
  IN_PROGRESS: "Start tournament",
  COMPLETED: "Mark complete",
  CANCELLED: "Cancel tournament",
};

interface TournamentStatusActionsProps {
  tournamentId: string;
  currentStatus: TournamentStatus;
}

export function TournamentStatusActions({
  tournamentId,
  currentStatus,
}: TournamentStatusActionsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const availableTransitions = TOURNAMENT_STATUS_TRANSITIONS[currentStatus];

  function handleTransition(status: TournamentStatus) {
    startTransition(async () => {
      const result = await updateTournamentStatusAction(tournamentId, { status });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("Tournament updated.");
      router.refresh();
    });
  }

  if (availableTransitions.length === 0) {
    return null;
  }

  // Straight from draft to live is the "registration happened somewhere
  // else" path — named for what it does, not "Start tournament", which
  // would read as "the matches are starting now".
  const labelFor = (status: TournamentStatus) =>
    currentStatus === "DRAFT" && status === "IN_PROGRESS"
      ? "Publish — no registration"
      : STATUS_ACTION_LABELS[status];

  return (
    <div className="flex flex-col gap-2">
      {currentStatus === "DRAFT" ? (
        <p className="text-muted-foreground text-sm">
          A draft is hidden from the website. If the organizer already took the entries, use{" "}
          <strong>Publish — no registration</strong>: the tournament goes live and you add the teams
          yourself in each category.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {availableTransitions.map((status) =>
          status === "CANCELLED" ? (
            <ConfirmActionButton
              key={status}
              title="Cancel this tournament?"
              description="This cancels the tournament for every registered team. This can't be undone."
              confirmLabel={STATUS_ACTION_LABELS[status]}
              cancelLabel="Keep tournament"
              disabled={isPending}
              onConfirm={() => handleTransition(status)}
            >
              {STATUS_ACTION_LABELS[status]}
            </ConfirmActionButton>
          ) : status === "COMPLETED" ? (
            // Final — a completed tournament has no further status buttons.
            <ConfirmActionButton
              key={status}
              title="Mark this tournament complete?"
              description="It stays on the website with its results, and stops showing on /tourtv. This can't be undone."
              confirmLabel={STATUS_ACTION_LABELS[status]}
              cancelLabel="Not yet"
              variant="outline"
              disabled={isPending}
              onConfirm={() => handleTransition(status)}
            >
              {STATUS_ACTION_LABELS[status]}
            </ConfirmActionButton>
          ) : (
            <Button
              key={status}
              type="button"
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={() => handleTransition(status)}
            >
              {labelFor(status)}
            </Button>
          ),
        )}
      </div>
    </div>
  );
}
