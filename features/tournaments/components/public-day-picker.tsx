"use client";

import { useState, type ReactNode } from "react";

// The days of a tournament as buttons, one day's games on screen at a
// time. The pick is kept in the browser, so the page's own live refresh
// does not jump back to another day.
export function PublicDayPicker({
  days,
  defaultId,
}: {
  days: { id: string; label: string; content: ReactNode }[];
  /** The day shown until the visitor picks one. */
  defaultId: string;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const active =
    days.find((day) => day.id === pickedId) ?? days.find((day) => day.id === defaultId) ?? days[0];
  if (!active) {
    return null;
  }
  return (
    <>
      {days.length > 1 ? (
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Days">
          {days.map((day) => {
            const isActive = day.id === active.id;
            return (
              <button
                key={day.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setPickedId(day.id)}
                className={`font-display min-h-11 shrink-0 rounded-lg border px-4 text-base leading-none font-extrabold uppercase ${
                  isActive
                    ? "bg-green text-navy-900 border-green"
                    : "border-line bg-navy-800 text-bone"
                }`}
              >
                {day.label}
              </button>
            );
          })}
        </div>
      ) : null}
      {active.content}
    </>
  );
}
