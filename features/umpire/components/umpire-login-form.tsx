"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { umpireLoginAction } from "@/actions/umpire.actions";

const FIELD =
  "border-line bg-navy-800 text-bone placeholder:text-slate/60 focus:border-green h-14 w-full rounded-xl border px-4 text-lg outline-none";

export function UmpireLoginForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await umpireLoginAction({ name, code });
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1.5">
        <span className="font-jetbrains text-slate text-[11px] font-bold tracking-[0.18em] uppercase">
          Your name
        </span>
        <input
          className={FIELD}
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="name"
          placeholder="e.g. Juan Dela Cruz"
          required
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-jetbrains text-slate text-[11px] font-bold tracking-[0.18em] uppercase">
          Umpire code
        </span>
        <input
          className={`${FIELD} font-jetbrains tracking-[0.3em] uppercase`}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="CODE"
          required
        />
      </label>
      {error ? (
        <p role="alert" className="text-coral text-sm">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={isPending}
        className="bg-green text-navy-900 h-14 rounded-xl text-lg font-bold disabled:opacity-60"
      >
        {isPending ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-slate text-center text-sm">The tournament desk has the umpire code.</p>
    </form>
  );
}
