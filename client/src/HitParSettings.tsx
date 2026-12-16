import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { fetchFullHitList } from "./pagedFetch";
import { TopPopupShell } from "./TopPopup";
import { InfoButton, InfoText } from "./InfoButton";

/**
 * HIT item pars — Settings entry (Derek's request, 2026-11-19).
 *
 * The HIT Settings drawer carries a sliding on/off toggle
 * switch for Item Pars. Sliding it on saves the switch right away
 * and opens the par-setup pop-up at the top of the screen: the
 * full HIT List, grouped by category, where each item's par is
 * picked from a dropdown menu (No par, 1, 2, …). A category
 * dropdown at the top of the pop-up filters the list to one
 * category. The Done button auto-saves the whole setup against
 * the inventory list in one save (saveHitPars).
 *
 * Turning pars off hides them everywhere — the HIT List par
 * badges go away and below-par items stop joining the Shopping
 * List — but the stored values are kept, so turning pars back
 * on restores them exactly and the pop-up opens with them in
 * place.
 *
 * While pars are on, an inventory item whose stock is below its
 * par joins the Shopping List in "Out of Stock", treated exactly
 * like an out-of-stock item (that part lives in getList).
 */

const PAR_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50];

export function HitParSettingsItem() {
  const queryClient = useQueryClient();
  const [popupOpen, setPopupOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const pars = useQuery({
    queryKey: ["hitPars"],
    queryFn: async () => await api.getHitPars({}),
  });
  const hit = useQuery({
    queryKey: ["hitList"],
    queryFn: async () => await fetchFullHitList(),
  });
  const enabled = pars.data?.enabled ?? false;

  const setEnabled = useMutation({
    mutationFn: async (next: boolean) =>
      await api.setHitParsEnabled({ enabled: next }),
    onSuccess: (_res, next) => {
      setMsg(
        next
          ? "Item pars are on. Items below par join the Shopping List."
          : "Item pars are off. Your par values are remembered.",
      );
      void queryClient.invalidateQueries();
      if (next) setPopupOpen(true);
    },
    onError: () => setMsg("That change couldn't be saved. Try again."),
  });

  return (
    <div>
      <div className="flex w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5">
        {/* The Pars explanation lives in this ⓘ button beside
            the label (Derek, 2026-11-27, Info Button rule) —
            no loose explanatory text under the setting. The
            popup opens above the button, per the app-wide
            ⓘ spec. */}
        <span className="flex items-center gap-1.5">
          <span className="text-base font-semibold text-[var(--text)]">
            Item Pars
          </span>
          <InfoButton ariaLabel="About item pars">
            <InfoText>
              Set a par per item — the amount to keep on hand.
              Items below par join the Shopping List.
            </InfoText>
          </InfoButton>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="text-sm font-bold text-[var(--dim)]"
          >
            {setEnabled.isPending ? "Saving…" : enabled ? "On" : "Off"}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={enabled ? "Turn off Item Pars" : "Turn on Item Pars"}
            disabled={setEnabled.isPending || pars.isPending}
            onClick={() => setEnabled.mutate(!enabled)}
            className="flex shrink-0 items-center rounded-full p-1 disabled:opacity-50"
            style={{
              width: 60,
              minHeight: 36,
              backgroundColor: "transparent",
            }}
          >
            <span
              aria-hidden="true"
              className="relative block h-8 w-full rounded-full"
              style={{
                backgroundColor: enabled
                  ? "var(--accent)"
                  : "var(--surface-alt)",
                border: enabled
                  ? "1px solid var(--accent)"
                  : "1px solid var(--border)",
                transition:
                  "background-color 0.2s ease, border-color 0.2s ease",
              }}
            >
              <span
                className="par-toggle-knob absolute top-1/2 block h-6 w-6 rounded-full shadow"
                style={{
                  left: 3,
                  backgroundColor: enabled
                    ? "var(--accent-text)"
                    : "var(--surface)",
                  border: "1px solid var(--border)",
                  transform: enabled
                    ? "translate(26px, -50%)"
                    : "translate(0, -50%)",
                  transition: "transform 0.2s ease",
                }}
              />
            </span>
          </button>
        </span>
      </div>
      {enabled && (
        <button
          type="button"
          onClick={() => setPopupOpen(true)}
          className="hit24y mt-2 flex min-h-0 w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-left text-base font-semibold text-[var(--text)]"
        >
          <span>Set item pars</span>
          <span aria-hidden="true" className="text-[var(--dim)]">
            ›
          </span>
        </button>
      )}
      {msg && (
        <p className="px-1 pt-1 text-sm font-semibold text-[var(--accent)]" role="status">
          {msg}
        </p>
      )}
      {popupOpen && (
        <HitParSetupPopup
          items={hit.data?.items ?? []}
          initialPars={pars.data?.pars ?? []}
          loading={hit.isPending || pars.isPending}
          onClose={() => setPopupOpen(false)}
        />
      )}
    </div>
  );
}

function HitParSetupPopup({
  items,
  initialPars,
  loading,
  onClose,
}: {
  items: { item: string; category: string; stock: number; par: number }[];
  initialPars: { item: string; par: number }[];
  loading: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  // Draft pars by item name, seeded from the stored values (the
  // getHitList per-item par, falling back to the pars list), so
  // remembered pars show in place when pars are turned back on.
  const [draft, setDraft] = useState<Record<string, number>>(() => {
    const seed: Record<string, number> = {};
    for (const p of initialPars) seed[p.item] = p.par;
    for (const it of items) {
      if (seed[it.item] == null) seed[it.item] = it.par;
    }
    return seed;
  });

  const categories = useMemo(() => {
    const seen: string[] = [];
    for (const it of items) {
      if (!seen.includes(it.category)) seen.push(it.category);
    }
    return seen;
  }, [items]);

  const visibleItems = useMemo(
    () =>
      categoryFilter === "all"
        ? items
        : items.filter((it) => it.category === categoryFilter),
    [items, categoryFilter],
  );

  const save = useMutation({
    mutationFn: async () =>
      await api.saveHitPars({
        pars: items.map((it) => ({
          item: it.item,
          par: draft[it.item] ?? 0,
        })),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: () => setError("Those pars couldn't be saved. Try again."),
  });

  return (
    <TopPopupShell label="Set item pars" zIndex={70} onBackdropClick={onClose}>
      <div
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-base font-bold text-[var(--text)]">
              Set item pars
              <InfoButton ariaLabel="About item pars">
                <InfoText>
                  Pick a par for each item — the amount to keep
                  on hand. Items below par join the Shopping
                  List.
                </InfoText>
              </InfoButton>
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close the item pars pop-up"
            onClick={onClose}
            className="flex shrink-0 items-center justify-center rounded-full text-sm leading-none font-bold"
            style={{
              width: 32,
              height: 32,
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
          >
            ✕
          </button>
        </div>

        <div className="px-4 pb-2">
          <label
            htmlFor="hit-par-category"
            className="block text-sm font-bold text-[var(--text)]"
          >
            Category
          </label>
          <select
            id="hit-par-category"
            aria-label="Filter the par list by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm text-[var(--text)]"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">
          {loading ? (
            <p className="py-4 text-sm text-[var(--dim)]">
              Loading your HIT List…
            </p>
          ) : visibleItems.length === 0 ? (
            <p className="py-4 text-sm text-[var(--dim)]">
              No items on your HIT List yet.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
              {visibleItems.map((it) => {
                const value = draft[it.item] ?? 0;
                const below = value > 0 && it.stock < value;
                return (
                  <li
                    key={it.item}
                    className="flex items-center gap-2 py-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-[var(--text)]">
                        {it.item}
                      </span>
                      <span className="block text-[13px] text-[var(--dim)]">
                        {it.category} · Stock: {it.stock}
                        {below ? " · Below par" : ""}
                      </span>
                    </span>
                    <label className="flex shrink-0 flex-col gap-0.5 text-[13px] font-semibold text-[var(--dim)]">
                      Par
                      <select
                        aria-label={`Par for ${it.item}`}
                        value={String(value)}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            [it.item]: Math.max(
                              0,
                              Math.floor(Number(e.target.value) || 0),
                            ),
                          }))
                        }
                        className="rounded-lg border px-2 py-2 text-sm text-[var(--text)]"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                          minWidth: 92,
                        }}
                      >
                        {PAR_OPTIONS.map((n) => (
                          <option key={n} value={String(n)}>
                            {n === 0 ? "No par" : String(n)}
                          </option>
                        ))}
                        {value > 0 && !PAR_OPTIONS.includes(value) && (
                          <option value={String(value)}>{String(value)}</option>
                        )}
                      </select>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {error && (
          <p className="px-4 pb-1 text-sm font-semibold text-[var(--red)]" role="alert">
            {error}
          </p>
        )}
        <div className="flex gap-2 border-t px-4 py-3" style={{ borderColor: "var(--border)" }}>
          <button
            type="button"
            className="flex-1 rounded-full px-3 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="flex-1 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
            disabled={save.isPending || loading}
            onClick={() => {
              setError(null);
              save.mutate();
            }}
          >
            {save.isPending ? "Saving…" : "Done"}
          </button>
        </div>
      </div>
    </TopPopupShell>
  );
}
