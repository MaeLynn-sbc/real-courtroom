"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { toActionError } from "@/lib/errors";
import { checkRateLimit } from "@/lib/rate-limit";
import { clearUmpireSession, createUmpireSession, getUmpireSession } from "@/lib/umpire-session";
import { umpireService, type UmpireOpResult } from "@/services/tournaments/umpire.service";

// Server actions for the umpire app (/umpire). None of these use the
// staff session — an umpire signs in with a name and the tournament's
// umpire code (lib/umpire-session.ts), and every action below re-checks
// that cookie before touching anything.

const SIGNED_OUT: UmpireOpResult = {
  ok: false,
  conflict: false,
  error: "You've been signed out. Sign in again with the umpire code.",
};

const teamIndex = z.union([z.literal(0), z.literal(1)]);

const startGameSchema = z.object({
  type: z.literal("START_GAME"),
  servingTeam: teamIndex,
  firstServers: z.tuple([teamIndex, teamIndex]),
  leftTeam: teamIndex,
});

const eventSchema = z.discriminatedUnion("type", [
  startGameSchema,
  z.object({ type: z.literal("RALLY"), winner: teamIndex }),
  z.object({ type: z.literal("TIMEOUT"), team: teamIndex, at: z.number() }),
  z.object({ type: z.literal("END_TIMEOUT") }),
  z.object({ type: z.literal("SWITCH_ENDS") }),
  z.object({
    type: z.literal("ADJUST"),
    score: z.tuple([z.number().int().min(0).max(99), z.number().int().min(0).max(99)]),
    servingTeam: teamIndex,
    serverNumber: z.union([z.literal(1), z.literal(2)]),
    serverPlayer: teamIndex,
  }),
]);

const configSchema = z.object({
  pointsToWin: z.number().refine((value) => [11, 15, 21].includes(value)),
  winBy: z.union([z.literal(1), z.literal(2)]),
  bestOf: z.number().refine((value) => [1, 3, 5].includes(value)),
  timeoutsPerGame: z.number().int().min(0).max(5),
  timeoutSeconds: z.number().int().min(15).max(300).optional(),
  doubles: z.boolean(),
});

const startSchema = z.object({
  config: configSchema,
  start: startGameSchema,
  opId: z.string().min(1).max(64),
});

const opSchema = z.object({
  opId: z.string().min(1).max(64),
  baseRev: z.number().int().min(0),
  op: z.union([
    z.object({ kind: z.literal("event"), event: eventSchema }),
    z.object({ kind: z.literal("undo") }),
  ]),
});

const loginSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(60),
  code: z.string().trim().min(1, "Enter the umpire code.").max(20),
});

export async function umpireLoginAction(input: {
  name: string;
  code: string;
}): Promise<{ error: string | null }> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your name and code." };
  }

  // The code is short and shared, so guessing has to be slow: 8 tries per
  // 10 minutes per address.
  const requestHeaders = await headers();
  const ip = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limit = checkRateLimit(`umpire-login:${ip}`, 8, 10 * 60 * 1000);
  if (!limit.allowed) {
    return { error: "Too many tries. Wait a few minutes, then try again." };
  }

  try {
    const tournament = await umpireService.findTournamentByCode(parsed.data.code);
    if (!tournament?.umpireCode) {
      return { error: "That code isn't right. Ask the tournament desk for the umpire code." };
    }
    await createUmpireSession(tournament.id, tournament.umpireCode, parsed.data.name);
    return { error: null };
  } catch (error) {
    return { error: toActionError(error, { action: "umpireLoginAction" }) };
  }
}

export async function umpireLogoutAction(): Promise<void> {
  await clearUmpireSession();
}

async function run(
  action: string,
  work: (
    session: NonNullable<Awaited<ReturnType<typeof getUmpireSession>>>,
  ) => Promise<UmpireOpResult>,
): Promise<UmpireOpResult> {
  const session = await getUmpireSession();
  if (!session) {
    return SIGNED_OUT;
  }
  try {
    return await work(session);
  } catch (error) {
    return { ok: false, conflict: false, error: toActionError(error, { action }) };
  }
}

export async function umpireStartScoringAction(
  matchId: string,
  input: z.input<typeof startSchema>,
): Promise<UmpireOpResult> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, conflict: false, error: "Check the match setup and try again." };
  }
  return run("umpireStartScoringAction", (session) =>
    umpireService.startScoring(session, matchId, parsed.data),
  );
}

export async function umpireApplyOpAction(
  matchId: string,
  input: z.input<typeof opSchema>,
): Promise<UmpireOpResult> {
  const parsed = opSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, conflict: false, error: "That action wasn't understood. Try again." };
  }
  return run("umpireApplyOpAction", (session) =>
    umpireService.applyOp(session, matchId, parsed.data),
  );
}

export async function umpireFinishMatchAction(matchId: string): Promise<UmpireOpResult> {
  return run("umpireFinishMatchAction", (session) => umpireService.finishMatch(session, matchId));
}

export async function umpireForfeitAction(matchId: string, winner: 0 | 1): Promise<UmpireOpResult> {
  if (winner !== 0 && winner !== 1) {
    return { ok: false, conflict: false, error: "Choose the winning team." };
  }
  return run("umpireForfeitAction", (session) => umpireService.forfeit(session, matchId, winner));
}

export async function umpireCancelScoringAction(matchId: string): Promise<UmpireOpResult> {
  return run("umpireCancelScoringAction", (session) =>
    umpireService.cancelScoring(session, matchId),
  );
}

/** The umpire screen polls this so a second phone, or a staff correction, shows up. */
export async function umpireGetMatchAction(matchId: string): Promise<UmpireOpResult> {
  return run("umpireGetMatchAction", async (session) => {
    const view = await umpireService.getMatch(session, matchId);
    return view
      ? { ok: true, view }
      : { ok: false, conflict: false, error: "That match no longer exists." };
  });
}
