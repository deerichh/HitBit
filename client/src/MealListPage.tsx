import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { fetchFullHitList } from "./pagedFetch";
import { MealIdeas, ScanRecipePanel } from "./MealPlannerTab";

/**
 * The Meal List page (Derek, 2026-11-27): the Meal List moved
 * out of the Meal Planner tab into HIT Settings. The settings
 * drawer's "Meal List" entry opens this page INSIDE the
 * settings panel itself — the panel fills with it, like
 * Accessibility and Backups & safeguards, and the app screen
 * behind the panel is never replaced. It slides in from the
 * right as it opens (.meal-list-page in theme.css).
 *
 * All the user's meals list at the top, always open — there is
 * no collapse toggle anymore. The Add and Scan buttons from
 * the old Meal Planner banner row are kept, in a slim row
 * under the header: Add opens the add-meal form in place of
 * the list (closing it, or saving, brings the list back), and
 * Scan opens the scan-recipe panel under the list. The two
 * panels stay mutually exclusive, exactly as they were in the
 * banner. The list body, the form, and the scan panel are the
 * same MealIdeas / ScanRecipePanel components the Meal
 * Planner used — same meals, same editing, same saves.
 */
export function MealListPage() {
  // Same query keys the Meal Planner uses, so the two views
  // share one cache: a meal added here is already in the
  // planner's picker when the user goes back to it.
  const planner = useQuery({
    queryKey: ["planner"],
    queryFn: () => api.getPlanner({}),
  });
  // HIT List item names feed the add-meal form's item
  // suggestions, as they did in the Meal Planner.
  const hit = useQuery({
    queryKey: ["hit"],
    queryFn: () => fetchFullHitList(),
  });
  const meals = planner.data?.meals ?? [];
  const knownItems = (hit.data?.items ?? []).map((i) => i.item);

  // The two action panels are mutually exclusive: at most one
  // of "add" | "scan" is open at a time, and tapping the open
  // panel's button closes it (back to none).
  const [openPanel, setOpenPanel] = useState<"add" | "scan" | null>(
    null,
  );
  const addOpen = openPanel === "add";
  const scanOpen = openPanel === "scan";
  const togglePanel = (panel: "add" | "scan") =>
    setOpenPanel((cur) => (cur === panel ? null : panel));

  const pillClass = (open: boolean) =>
    open
      ? "rounded-full bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-text)]"
      : "rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text)]";

  return (
    <div className="meal-list-page pt-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-extrabold">
          Meal List
          {planner.data && (
            <span className="ml-2 text-sm font-semibold text-[var(--dim)]">
              {meals.length} {meals.length === 1 ? "meal" : "meals"}
            </span>
          )}
        </h2>
        {/* No Back button of its own (Derek, 2026-11-28): the
            Settings panel header's Back button above this page
            does the same job. */}
      </div>

      {/* The Add and Scan buttons, kept from the old Meal
          Planner banner row. */}
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          aria-expanded={addOpen}
          onClick={() => togglePanel("add")}
          className={pillClass(addOpen)}
        >
          {addOpen ? "Close" : "Add"}
        </button>
        <button
          type="button"
          aria-expanded={scanOpen}
          aria-controls="scan-recipe-panel"
          onClick={() => togglePanel("scan")}
          className={pillClass(scanOpen)}
        >
          {scanOpen ? "Close" : "Scan"}
        </button>
      </div>

      {planner.isPending ? (
        <p className="py-8 text-sm text-[var(--dim)]">Loading…</p>
      ) : planner.isError ? (
        <p className="py-8 text-sm text-[var(--out-text)]">
          The meal list couldn&apos;t load. Check your connection
          and reopen it.
        </p>
      ) : (
        <>
          {meals.length === 0 && !addOpen && (
            <p className="py-8 text-center text-sm text-[var(--dim)]">
              No meals yet — tap Add to add your first meal, or
              Scan to scan a recipe in.
            </p>
          )}
          {/* The meals list sits at the top, always open; while
              the add form is open it takes the list's place, and
              saving or closing brings the list back (MealIdeas
              closes the form itself on a save). */}
          <MealIdeas
            meals={meals}
            knownItems={knownItems}
            listOpen={!addOpen}
            formOpen={addOpen}
            onFormOpenChange={(open) =>
              setOpenPanel(open ? "add" : null)
            }
            onListOpenChange={() => {}}
          />
          {/* The scan panel stays mounted while collapsed
              (hidden) so collapsing it never discards its
              state: a file scan keeps polling in the background
              and its draft still lands, and a half-filled form
              survives. A saved scan lands in the list above via
              the shared planner query, so onSaved has nothing
              extra to open here. */}
          <div id="scan-recipe-panel" hidden={!scanOpen}>
            <ScanRecipePanel onSaved={() => {}} />
          </div>
        </>
      )}
    </div>
  );
}
