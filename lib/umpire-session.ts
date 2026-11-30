import { createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";

import { env } from "@/lib/env";
import { prisma } from "@/lib/prisma";

// Sign-in for the umpire app (/umpire). Umpires are event-day volunteers,
// not employees — they have no User row and never touch the staff login.
// They type their name plus the tournament's umpire code
// (Tournament.umpireCode, set on the dashboard), and get this signed
// cookie.
//
// The cookie is bound to the code itself: the signature covers it, and
// every request re-reads the tournament and compares. So changing or
// clearing the code on the dashboard signs every umpire out on their next
// tap — the organiser's kill switch if a code leaks.

const COOKIE_NAME = "umpire_session";
const SESSION_HOURS = 24;

interface SessionPayload {
  /** tournamentId */
  t: string;
  /** umpire's name */
  n: string;
  /** expiry, epoch ms */
  e: number;
}

export interface UmpireSession {
  tournamentId: string;
  tournamentName: string;
  /** Used as the actor on audit-log rows, which need a real User. */
  tournamentCreatedById: string;
  umpireName: string;
}

function sign(body: string, code: string): string {
  return createHmac("sha256", env.AUTH_SECRET).update(`umpire:${body}:${code}`).digest("base64url");
}

export async function createUmpireSession(
  tournamentId: string,
  code: string,
  umpireName: string,
): Promise<void> {
  const payload: SessionPayload = {
    t: tournamentId,
    n: umpireName,
    e: Date.now() + SESSION_HOURS * 60 * 60 * 1000,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const store = await cookies();
  store.set(COOKIE_NAME, `${body}.${sign(body, code)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_HOURS * 60 * 60,
  });
}

export async function clearUmpireSession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function getUmpireSession(): Promise<UmpireSession | null> {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) {
    return null;
  }
  const [body, signature] = raw.split(".");
  if (!body || !signature) {
    return null;
  }

  let payload: SessionPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
  } catch {
    return null;
  }
  if (
    typeof payload.t !== "string" ||
    typeof payload.n !== "string" ||
    typeof payload.e !== "number"
  ) {
    return null;
  }
  if (payload.e < Date.now()) {
    return null;
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id: payload.t },
    select: {
      id: true,
      name: true,
      umpireCode: true,
      createdById: true,
      deletedAt: true,
      status: true,
    },
  });
  if (!tournament || tournament.deletedAt || !tournament.umpireCode) {
    return null;
  }
  if (tournament.status === "DRAFT" || tournament.status === "CANCELLED") {
    return null;
  }

  const expected = Buffer.from(sign(body, tournament.umpireCode));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  return {
    tournamentId: tournament.id,
    tournamentName: tournament.name,
    tournamentCreatedById: tournament.createdById,
    umpireName: payload.n,
  };
}
