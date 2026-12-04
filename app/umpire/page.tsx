import { InstallAppButton } from "@/features/umpire/components/install-app-button";
import { UmpireLoginForm } from "@/features/umpire/components/umpire-login-form";
import { UmpireMatchList } from "@/features/umpire/components/umpire-match-list";
import { getUmpireSession } from "@/lib/umpire-session";
import { umpireService } from "@/services/tournaments/umpire.service";

export const dynamic = "force-dynamic";

// The umpire app's front door (owner request, 2026-11-30). Not behind the
// staff login — umpires sign in with their name and the tournament's
// umpire code. Signed out: the sign-in form. Signed in: that tournament's
// matches.
export default async function UmpirePage() {
  const session = await getUmpireSession();

  if (!session) {
    return (
      <main className="flex min-h-svh flex-col items-center justify-center gap-8 px-6 py-10">
        <div className="text-center">
          <span className="font-jetbrains text-green text-[11px] font-bold tracking-[0.22em] uppercase">
            The Courtroom
          </span>
          <h1 className="font-display text-bone text-5xl leading-none font-extrabold uppercase">
            Umpire sign-in
          </h1>
        </div>
        <UmpireLoginForm />
        <InstallAppButton />
      </main>
    );
  }

  const matches = await umpireService.listMatches(session);
  return (
    <main>
      <UmpireMatchList
        tournamentName={session.tournamentName}
        umpireName={session.umpireName}
        matches={matches}
      />
    </main>
  );
}
