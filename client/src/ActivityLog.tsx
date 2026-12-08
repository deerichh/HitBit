import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { ActorTag } from "./AccountPolicy";
import { fmtDateTimeDMY } from "./dateFormat";
import { InfoButton, InfoText } from "./InfoButton";

/**
 * The Activity log page (Derek's request): the log used to sit
 * at the bottom of the HIT List tab; its button now lives in
 * Settings (the HIT settings drawer's "Activity" entry opens
 * this page inside the settings panel itself, like
 * Accessibility and Backups & safeguards — the app screen
 * behind the panel is never replaced).
 *
 * The log keeps only the 15 most recent entries — getActivityLog
 * returns exactly those, newest first; older entries drop off
 * the log, oldest first, as new ones arrive.
 */
export function ActivityPage() {
  const activity = useQuery({
    queryKey: ["activity"],
    queryFn: () => api.getActivityLog({}),
  });
  const entries = activity.data?.entries ?? [];
  return (
    <div className="pt-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xl font-extrabold">
          Activity
          <InfoButton ariaLabel="About the Activity log">
            <InfoText>
              The 15 most recent entries — meals marked “Eaten
              ✓”, purchases confirmed on the Shopping List, and
              stock changes from the steppers, a stocktake or a
              confirmed voice update. Older entries drop off as
              new ones arrive.
            </InfoText>
          </InfoButton>
        </h2>
        {/* No Back button of its own (Derek, 2026-11-28): the
            Settings panel header's Back button above this page
            does the same job. */}
      </div>
      <div
        className="mt-3 overflow-hidden rounded-2xl"
        style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
        }}
      >
        {activity.isPending ? (
          <p className="px-4 py-4 text-sm text-[var(--dim)]">
            Loading…
          </p>
        ) : entries.length === 0 ? (
          <p className="px-4 py-4 text-sm text-[var(--dim)]">
            Nothing yet. Meals marked “Eaten ✓” on the Meal Planner
            calendar, purchases confirmed on the Shopping List, and
            stock changes from the steppers, a stocktake or a
            confirmed voice update will show up here.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {entries.map((e) => (
              <li
                key={e.key}
                className={`flex items-start justify-between gap-3 px-4 py-2.5 ${e.undone ? "opacity-55" : ""}`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text)]">
                    <span
                      className="mr-2 rounded-full px-1.5 py-0.5 align-middle text-[13px] font-bold leading-none"
                      style={
                        e.kind === "purchased"
                          ? {
                              backgroundColor: "var(--ok-bg)",
                              color: "var(--ok-text)",
                            }
                          : e.kind === "adjusted"
                            ? {
                                backgroundColor: "var(--accent-soft)",
                                color: "var(--accent)",
                              }
                            : {
                                backgroundColor: "var(--amber-soft)",
                                color: "var(--amber)",
                              }
                      }
                    >
                      {e.kind === "purchased"
                        ? "Purchased"
                        : e.kind === "adjusted"
                          ? e.source === "Stocktake"
                            ? "Stocktake"
                            : "Adjusted"
                          : "Used"}
                    </span>
                    {e.item}
                    <span className="ml-2 font-normal text-[var(--dim)]">
                      {e.kind === "purchased"
                        ? `+${e.quantity}`
                        : e.kind === "adjusted"
                          ? e.quantity >= 0
                            ? `+${e.quantity}`
                            : `−${Math.abs(e.quantity)}`
                          : e.usedSome
                            ? "used some"
                            : `−${e.quantity}`}
                    </span>
                    {e.undone && (
                      <span className="ml-2 text-xs font-bold text-[var(--dim)]">
                        Undone
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    {e.kind === "used" && e.source === "manual"
                      ? "Quick use"
                      : e.source}
                    {" · "}
                    {fmtDateTimeDMY(e.createdAt)}
                    {/* Attribution (audit #5): the role that
                        performed this entry, and "Permanent"
                        when its action type is set Permanent. */}
                    <ActorTag actor={e.actor} permanent={e.permanent} />
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
