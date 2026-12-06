"use client";

import { useEffect, useState, type ReactNode } from "react";

// Owner report (2026-12-06): "when u click on mixed category still go
// back to mens." The public page used to be every category stacked one
// under another, and it refreshes itself every few seconds — so a
// visitor who had scrolled down to Mixed kept finding Men's in front of
// them again whenever something above moved (a match going live, a
// result coming in).
//
// One category at a time now, chosen with the buttons, and the choice
// is kept in this component — the page's own refresh swaps in new
// scores underneath without touching it. It also goes in the address
// (#mixed), so a link to one category can be shared and survives a
// reload.
export interface PublicCategoryTab {
  id: string;
  /** Short name on the button: "Men's", "Mixed". */
  label: string;
  /** The address fragment: "mens", "mixed". */
  slug: string;
  content: ReactNode;
}

export function PublicCategoryTabs({
  tabs,
  defaultId,
}: {
  tabs: PublicCategoryTab[];
  /** The category shown until the visitor picks one. */
  defaultId: string;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);

  // A link straight to one category (#mixed).
  useEffect(() => {
    const fromAddress = tabs.find((tab) => tab.slug === window.location.hash.slice(1));
    if (fromAddress) {
      setPickedId(fromAddress.id);
    }
    // Read once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active =
    tabs.find((tab) => tab.id === pickedId) ?? tabs.find((tab) => tab.id === defaultId) ?? tabs[0];
  if (!active) {
    return null;
  }

  function pick(tab: PublicCategoryTab) {
    setPickedId(tab.id);
    window.history.replaceState(null, "", `#${tab.slug}`);
  }

  return (
    <>
      {tabs.length > 1 ? (
        <nav aria-label="Categories" className="border-line border-t px-6 pt-6">
          <div className="mx-auto flex max-w-5xl gap-2 overflow-x-auto">
            {tabs.map((tab) => {
              const isActive = tab.id === active.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => pick(tab)}
                  className={`font-display min-h-11 shrink-0 rounded-lg border px-4 text-lg leading-none font-extrabold uppercase ${
                    isActive
                      ? "bg-green text-navy-900 border-green"
                      : "border-line bg-navy-800 text-bone"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
      {active.content}
    </>
  );
}
