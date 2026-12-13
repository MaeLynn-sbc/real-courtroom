"use client";

import { useEffect, useState, type ReactNode } from "react";

export interface PublicCategoryTab {
  id: string;
  /** Short name on the button: "Men's", "Mixed". */
  label: string;
  /** The address fragment: "mens", "novice-knockout-mixed". */
  slug: string;
  /**
   * The event the category belongs to ("Novice Knockout"). When the tabs
   * have more than one, the events get their own row of buttons and only
   * the picked event's categories are listed under it.
   */
  group?: string;
  /**
   * A page of its own rather than a category (Game schedule, Results):
   * gets the first row, in its own colour, above the events.
   */
  standalone?: boolean;
  content: ReactNode;
}

const TONES = {
  // The public website (navy page).
  site: {
    nav: "border-line border-t px-6 pt-6",
    row: "mx-auto flex w-full max-w-5xl flex-wrap gap-2",
    button:
      "font-display min-h-11 shrink-0 rounded-lg border px-4 text-lg leading-none font-extrabold uppercase",
    on: "bg-green text-navy-900 border-green",
    off: "border-line bg-navy-800 text-bone",
    pageOn: "bg-green text-navy-900 border-green",
    pageOff: "bg-bone text-navy-900 border-bone",
  },
  // The staff dashboard.
  dashboard: {
    nav: "",
    row: "flex flex-wrap gap-2",
    button: "min-h-10 shrink-0 rounded-lg border px-4 text-sm font-semibold",
    on: "bg-primary text-primary-foreground border-primary",
    off: "border-border bg-background text-foreground",
    pageOn: "bg-primary text-primary-foreground border-primary",
    pageOff: "bg-foreground text-background border-foreground",
  },
} as const;

// Owner request (2026-12-06): "when u click on mixed category still go
// back to mens" — one category on screen at a time, picked with buttons,
// and the pick survives the page's own live refresh (it is kept here, in
// the browser, and in the address after #).
// Owner request (2026-12-11), with nine categories in three events: "in
// novice tab … if beginners are done u dont have to show it" — events
// first, then that event's categories.
export function PublicCategoryTabs({
  tabs,
  defaultId,
  tone = "site",
  syncAddress = true,
}: {
  tabs: PublicCategoryTab[];
  /** The category shown until the visitor picks one. */
  defaultId: string;
  tone?: keyof typeof TONES;
  /** Keep the pick in the address after #. Off where a page has its own anchors. */
  syncAddress?: boolean;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);

  useEffect(() => {
    if (!syncAddress) {
      return;
    }
    const fromAddress = tabs.find((tab) => tab.slug === window.location.hash.slice(1));
    if (fromAddress) {
      setPickedId(fromAddress.id);
    }
    // Only on first load: afterwards the buttons are in charge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active =
    tabs.find((tab) => tab.id === pickedId) ?? tabs.find((tab) => tab.id === defaultId) ?? tabs[0];
  if (!active) {
    return null;
  }

  function pick(tab: PublicCategoryTab) {
    setPickedId(tab.id);
    if (syncAddress) {
      window.history.replaceState(null, "", `#${tab.slug}`);
    }
  }

  // Owner request (2026-12-13): "can we have diff color for the game
  // sched and results. then the next line would be the categories" — the
  // pages of their own sit on the first row, filled in a bright colour
  // "to emphasize it" (green once picked, like every button); the
  // events (or the categories) start on the next line.
  const pages = tabs.filter((tab) => tab.standalone);
  const categories = tabs.filter((tab) => !tab.standalone);
  const groups = Array.from(new Set(categories.map((tab) => tab.group ?? "")));
  const grouped = groups.length > 1 && !groups.includes("");
  const shown = grouped
    ? active.standalone
      ? []
      : categories.filter((tab) => tab.group === active.group)
    : categories;
  const style = TONES[tone];
  const buttonClass = (isActive: boolean) => `${style.button} ${isActive ? style.on : style.off}`;

  return (
    <>
      {tabs.length > 1 ? (
        <nav aria-label="Categories" className={`flex flex-col gap-2 ${style.nav}`}>
          {pages.length > 0 ? (
            <div className={style.row}>
              {pages.map((tab) => {
                const isActive = tab.id === active.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => pick(tab)}
                    className={`${style.button} ${isActive ? style.pageOn : style.pageOff}`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : null}
          {grouped ? (
            <div className={style.row}>
              {groups.map((group) => {
                const isActive = !active.standalone && group === active.group;
                // Picking an event opens its first category.
                const first = categories.find((tab) => tab.group === group);
                return (
                  <button
                    key={group}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => (first && !isActive ? pick(first) : undefined)}
                    className={buttonClass(isActive)}
                  >
                    {group}
                  </button>
                );
              })}
            </div>
          ) : null}
          {shown.length > 1 || (!grouped && shown.length === 1 && pages.length > 0) ? (
            <div className={style.row}>
              {shown.map((tab) => {
                const isActive = tab.id === active.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => pick(tab)}
                    className={buttonClass(isActive)}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </nav>
      ) : null}
      {active.content}
    </>
  );
}
