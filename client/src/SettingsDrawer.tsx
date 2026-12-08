import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { popLastOutboxEntry, useOutbox } from "./offlineOutbox";

/**
 * Settings gear + left drawer (Derek's review changes, Nov 16, 2026).
 *
 * A gear button sits beside the app title in both the HIT and BIT
 * headers. The gear is pronounced — 48px, accent-filled, with a
 * slow stepped idle rotation and a fuller spin on tap (theme.css
 * .gear-icon) — and both header titles are enlarged to fill their
 * row, flexing/truncating before they could crowd the gear out.
 * Pressing it opens a panel that slides in from the LEFT
 * side of the screen — the app's settings tab. The controls that
 * used to live in the side strips and the BIT business box moved
 * here: the Accessibility page entry, Household Setup (HIT side),
 * the Switch to HIT / BIT control, and the Undo last action
 * button (Beta 0.15 — the app's only Undo, under Switch on both
 * sides). (The Recipe Videos section that also lived here was
 * removed from Settings on 2026-11-27.) Beta 0.19 moved two
 * more BIT controls in: the business switcher (under Switch to
 * HIT — the business box itself is gone) and the Connect Cloud
 * entry (out of the Inventory tab). Beta 0.33 replaced that
 * switcher dropdown with a Hall entry; Beta 0.35 split it into
 * two BIT-only controls — a Business entry (switch businesses)
 * and, only while TFS is the active business, a Hall entry
 * (pick the hall within TFS) — because the HIT and BIT settings
 * are separate and the hall/business switch belongs to BIT
 * only. Beta 0.37 nested the hall pick back inside the Business
 * entry: the drawer again carries ONE BIT business control, and
 * the Business page it opens holds the hall change inside the
 * TFS entry (and every other template specific's Change option
 * inside its own business's entry). What fills Inventory,
 * Inventory Checks and Requisition is the business (and, for
 * TFS, the hall) picked there.
 *
 * Dismissal follows the app's existing popup rules: a tap on the
 * backdrop (outside the panel) or Escape closes it. The drawer
 * holds no typed form input, so a backdrop tap can never discard
 * anything typed.
 *
 * In-panel pages (Derek, 2026-11-27): an entry that used to open
 * a page by replacing the whole app view (Accessibility,
 * Household Setup, Backups, Activity, Meal List, Analytics on
 * the HIT side; Accessibility, Backups and the Business page on
 * the BIT side) now fills THIS panel instead — the drawer swaps
 * its entry list for the page, widened, with a Back button in
 * the header, and the app screen behind it is left exactly as
 * it was. Both sides' entry lists are organised under titled
 * group headers (SettingsDrawerGroupLabel): on HIT, General,
 * Appearance & Accessibility, Data & Backup, Insights, App; on
 * BIT (grouped the same day, mirroring HIT), General,
 * Appearance & Accessibility, Data & Backup, App.
 *
 * Category flow (Derek, 2026-11-27): the group headers became
 * CATEGORY PAGES. The panel's first view is now just the
 * category rows (General, Appearance & Accessibility, Data &
 * Backup, Insights / App); tapping a category flows — the same
 * .settings-view-in slide the option pages use — to a page
 * listing that category's options, and tapping an option flows
 * on to the option's own page, the way Household Setup steps
 * through its pages. Back steps up one level at a time (option
 * page → its category page → the category list), and the
 * header's Back button names the level it returns to
 * (backLabel). The category state lives beside settingsPage in
 * App.tsx / BitApp.tsx; closing the panel resets both.
 */
export function GearButton({
  open,
  onClick,
}: {
  open: boolean;
  onClick: () => void;
}) {
  // A tap gives the gear a fuller spin while the drawer opens:
  // the spin class stays on for a beat after the press (and for
  // as long as the drawer is open), on top of the gear's slow
  // stepped idle rotation (see .gear-icon in theme.css).
  const [spinning, setSpinning] = useState(false);
  useEffect(() => {
    if (!spinning) return;
    const t = setTimeout(() => setSpinning(false), 900);
    return () => clearTimeout(t);
  }, [spinning]);
  return (
    <button
      type="button"
      aria-label="Settings"
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => {
        setSpinning(true);
        onClick();
      }}
      className="flex shrink-0 items-center justify-center rounded-full shadow-md"
      style={{
        width: 48,
        height: 48,
        backgroundColor: "var(--accent)",
        color: "var(--accent-text)",
      }}
    >
      <svg
        width="28"
        height="28"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className={
          spinning || open ? "gear-icon gear-icon-spin" : "gear-icon"
        }
      >
        <g>
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <rect
              key={deg}
              x="10.8"
              y="1.4"
              width="2.4"
              height="5.6"
              rx="1"
              transform={`rotate(${deg} 12 12)`}
            />
          ))}
          <circle cx="12" cy="12" r="6.8" />
          <circle cx="12" cy="12" r="3" fill="var(--accent)" />
        </g>
      </svg>
    </button>
  );
}

/** One full-width entry row inside the settings drawer.
 *  Compact height (Derek, 2026-11-27): the drawer's entry boxes
 *  hug their text — py-1.5 with the global 48px button floor
 *  lifted via min-h-0 — so the border sits close above and
 *  below the label and the drawer fits more entries. The
 *  visible box stays that snug, but the tappable area does
 *  NOT shrink with it (fix, 2026-11-27): the .hit24y overlay
 *  (theme.css) grows the tappable height back to the app's
 *  full 48px standard, the same way the rest of the app keeps
 *  small-looking controls at a 48px tap target. The row is
 *  already full-width, so only the height needs the overlay. */
export function SettingsDrawerItem({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="hit24y flex min-h-0 w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-left text-base font-semibold text-[var(--text)]"
    >
      <span>{label}</span>
      <span aria-hidden="true" className="text-[var(--dim)]">
        ›
      </span>
    </button>
  );
}

/**
 * The app's ONE Undo (Beta 0.15): a drawer entry under the
 * Switch control on both sides. There are no per-record Undo
 * buttons anywhere anymore — this button reverts the LAST
 * action taken anywhere in the app (the newest undoable one,
 * under the undo policy), naming it underneath so it's clear
 * what a press will revert; pressing again reverts the action
 * before that. The result of a press is reported in place.
 */
export function UndoLastActionItem() {
  const queryClient = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [msgIsError, setMsgIsError] = useState(false);
  // Offline counting (2026-11-27 build): a count still waiting
  // in the on-device outbox IS the last action — newer than
  // anything the server has seen. Undoing it takes it back out
  // of the outbox: it never reaches the server, and the counts
  // fold back on every screen. Once everything has synced, the
  // server's Undo below is the last action again, and the
  // synced counts undo through the usual audit trail.
  const outbox = useOutbox();
  const newestWaiting =
    outbox.entries[outbox.entries.length - 1] ?? null;
  const undoWaiting = () => {
    const popped = popLastOutboxEntry();
    if (popped) {
      setMsg(
        `Undone — ${popped.label}. It hadn't synced yet, so it's simply gone.`,
      );
      setMsgIsError(false);
      void queryClient.invalidateQueries();
    }
  };
  const last = useQuery({
    queryKey: ["lastUndoableAction"],
    queryFn: async () => await api.getLastUndoableAction({}),
  });
  const undo = useMutation({
    mutationFn: async () => await api.undoLastAction({}),
    onSuccess: (res) => {
      if (res.ok) {
        setMsg(`Undone — ${res.label ?? "the last action"}.`);
        setMsgIsError(false);
      } else {
        setMsg(res.error ?? "That action couldn't be undone.");
        setMsgIsError(true);
      }
      void queryClient.invalidateQueries();
    },
    onError: () => {
      setMsg("That action couldn't be undone. Try again.");
      setMsgIsError(true);
    },
  });
  const label = last.data?.label ?? null;
  return (
    <div>
      <button
        type="button"
        disabled={
          newestWaiting != null
            ? outbox.flushing || undo.isPending
            : undo.isPending || last.isPending || label == null
        }
        onClick={() => {
          if (newestWaiting != null) undoWaiting();
          else undo.mutate();
        }}
        className="hit24y flex min-h-0 w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-left text-base font-semibold text-[var(--text)] disabled:opacity-50"
      >
        <span>{undo.isPending ? "Undoing…" : "↩ Undo last action"}</span>
      </button>
      <p className="px-1 pt-1.5 text-sm text-[var(--dim)]">
        {newestWaiting != null
          ? `Last action: ${newestWaiting.label} — saved on this device, not synced yet`
          : last.isPending
            ? "Checking the last action…"
            : label != null
              ? `Last action: ${label}`
              : "Nothing to undo right now."}
      </p>
      {msg && (
        <p
          className="px-1 pt-1 text-sm font-semibold"
          style={{ color: msgIsError ? "var(--red)" : "var(--accent)" }}
          role="status"
        >
          {msg}
        </p>
      )}
    </div>
  );
}

/** A titled group header inside the settings entry list
 *  (Derek, 2026-11-27): both drawers are organised the way
 *  normal apps organise Settings — titled groups, most-used
 *  first. Since the category flow landed (same day) it heads
 *  each CATEGORY PAGE, naming the category whose options are
 *  listed under it. The label is a plain section heading; the
 *  entries under it are the usual drawer items. */
export function SettingsDrawerGroupLabel({ label }: { label: string }) {
  return (
    <h3 className="px-1 pt-4 text-[13px] font-bold tracking-[0.08em] text-[var(--dim)] uppercase first:pt-1">
      {label}
    </h3>
  );
}

export function SettingsDrawer({
  open,
  onClose,
  viewKey = "list",
  subView = false,
  onBack,
  backLabel = "Settings",
  wide = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Identifies the panel's current view: when it changes, the
      panel scrolls back to the top and the incoming view plays
      the view-in motion (.settings-view-in in theme.css). */
  viewKey?: string;
  /** True while the panel is showing a chosen entry's page
      instead of the entry list (Derek, 2026-11-27): the chosen
      option populates the Settings panel itself — the app
      screen behind the panel is never replaced, so the user
      stays on the tab they were on. The header swaps its
      "Settings" title for a Back button, and Escape goes back
      to the list instead of closing. The header's Back button
      is the ONLY back control (Derek, 2026-11-28): the pages
      that fill the panel carry no Back button of their own,
      because this one (labelled "Settings" on a category page)
      does the same job. There is NO X close button either
      (Derek, 2026-11-28): closing Settings completely is a
      tap on the backdrop outside the panel, from any view. */
  subView?: boolean;
  onBack?: () => void;
  /** The name shown on the header's Back button (Derek,
      2026-11-27): the view one step up the panel's navigation
      — "Settings" on a category page (back to the category
      list), the category's own name on an option page (back
      to that category's options). */
  backLabel?: string;
  /** Widens the panel while a full page fills it, so pages
      built for the main view (Meal List, Analytics, Backups,
      Household Setup, the BIT Business page) stay readable.
      The entry list keeps the narrower width. */
  wide?: boolean;
  children: ReactNode;
}) {
  // Escape closes the drawer — the same dismissal the app's other
  // menus and popups use. While a page fills the panel, Escape
  // goes back to the entry list instead.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (subView && onBack) onBack();
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, subView, onBack]);

  // A new view starts at the top of the panel, never halfway
  // down the previous view's scroll.
  const panelRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) panelRef.current?.scrollTo(0, 0);
  }, [open, viewKey]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      {/* Backdrop: a tap outside the panel closes the drawer
          COMPLETELY (Derek, 2026-11-28) — this is the panel's
          only close, from the list and from any sub-page alike;
          there is no X button. onClose resets the panel to the
          category list for next time. */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="settings-drawer-backdrop absolute inset-0"
        style={{ backgroundColor: "rgba(0, 0, 0, 0.45)" }}
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="settings-drawer-panel absolute top-0 left-0 flex h-full flex-col overflow-y-auto shadow-2xl"
        style={{
          width: wide ? "min(600px, 96vw)" : "min(330px, 88vw)",
          backgroundColor: "var(--surface)",
          color: "var(--text)",
          paddingTop: "env(safe-area-inset-top)",
        }}
      >
        {/* Header: on a sub-view, the Back button (its snug
            visible box keeps a full 48px tappable height via
            .hit24y); on the list, just the title. NO X close
            button (Derek, 2026-11-28) — tapping outside the
            panel closes Settings completely. */}
        <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
          {subView ? (
            <button
              type="button"
              aria-label={`Back to ${backLabel}`}
              onClick={onBack}
              className="hit24y flex min-h-0 shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-sm font-bold"
              style={{
                backgroundColor: "var(--surface-alt)",
                color: "var(--text)",
              }}
            >
              <span aria-hidden="true">‹</span> {backLabel}
            </button>
          ) : (
            <h2 className="text-xl font-bold">Settings</h2>
          )}
        </div>
        <div
          key={viewKey}
          className={`flex flex-col gap-2 px-4 pt-2 pb-6${subView ? " settings-view-in" : ""}`}
        >
          {children}
        </div>
      </aside>
    </div>
  );
}
