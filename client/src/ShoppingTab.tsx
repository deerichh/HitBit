import {
Fragment,
useEffect,
useLayoutEffect,
useMemo,
useRef,
useState,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { fetchFullHitList } from "./pagedFetch";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
ReceiptScansSection,
SwipeDeleteRow,
} from "./ShoppingExtras";
import {
useVoiceSearch,
VoiceMicButton,
VoiceSearchStatus,
} from "./VoiceSearch";
import {
INFO_BUTTON_STYLE,
useHoldInfo,
useMenuDismiss,
} from "./popupHooks";
import { fmtDateTimeDMY } from "./dateFormat";
import { TopPopupShell } from "./TopPopup";
import { InfoButton, InfoText } from "./InfoButton";
import {
clearShoppingSectionRequest,
shoppingSectionDomId,
useShoppingSectionRequest,
type ShoppingSectionTarget,
} from "./shoppingNav";

const FIELDS = actionFields<typeof Actions>();

type ListData = ApiResponse<typeof api, "getList">;
type Item = ListData["items"][number];

// Recipe needs: a meal's ingredients cross-referenced with the HIT
// List (getRecipeNeeds). One "Recipe Needs" section sits under
// Membership Alternatives in the By section view. Nothing is listed
// by default: its search bar surfaces matching Meal List recipes as
// subsections over their still-needed ingredients — each need
// carrying its quick price check — covered recipes included.
type RecipeNeedsData = ApiResponse<typeof api, "getRecipeNeeds">;
type NeedsMeal = RecipeNeedsData["meals"][number];
type NeedsEntry = NeedsMeal["entries"][number];

// Sections are matched by MEANING, not by exact sheet title: the
// sheet's section headers have been renamed over time ("0 Stock" →
// "Out of Stock"; "Costco Alt." → "FFS (Frequent Flyer Alternatives)"
// → "Membership Alternatives"), and cached rows may carry any of
// those spellings. canonicalSection folds every known spelling into
// one of the three canonical sections below; a section title that
// matches none of them keeps its own title as a fallback group, so
// no rows ever vanish over a rename.
type CanonicalSection = "out" | "low" | "membership";

function canonicalSection(section: string): CanonicalSection | null {
  switch (section.trim().toLowerCase()) {
    case "0 stock":
    case "out of stock":
      return "out";
    case "low stock on sale now":
      return "low";
    case "costco alt.":
    case "ffs":
    case "ffs (frequent flyer alternatives)":
    case "membership alternatives":
      return "membership";
    default:
      return null;
  }
}

const SECTION_DEFS: { id: CanonicalSection; title: string }[] = [
  { id: "out", title: "Out of Stock" },
  { id: "low", title: "Low Stock on Sale Now" },
  { id: "membership", title: "Membership Alternatives" },
];

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

// FFS formal-name display: the sheet's Exact Product text reads like
// "Tinnel's Spicy Jamaican Beef Patties, 10-pack, 1.12 kg" — the
// FIRST comma (right after the product name, before the size/pack
// descriptor) is dropped for display only; later commas stay. The
// stored/sheet text is untouched.
function displayFormalName(name: string): string {
  const i = name.indexOf(",");
  return i === -1 ? name : name.slice(0, i) + name.slice(i + 1);
}

// The formal-name heading steps DOWN in size as it gets longer —
// same approach as the HIT List's long-name shrink. The title now
// spans the FULL row width on its own line (Derek, 2026-11-22 —
// it no longer shares the row with the price column), so the
// scale steps down later than it used to, and a name that still
// doesn't fit wraps to a second line instead of squeezing. The
// scale never steps below the app's 13px text floor (audit fix,
// 2026-11-26): the longest names sit at 13px and take their
// second line. Length counts the whole heading line (formal
// name + bracketed inventory name).
function ffsNameFontSize(totalLength: number): number {
  if (totalLength <= 32) return 14;
  if (totalLength <= 44) return 13.5;
  return 13;
}

// Collapsible group header titles — the By section headers and the
// By store group headers — all use ONE uniform font size (user
// request, Nov 13, 2026), instead of the old length-based step-down
// that made longer titles render smaller. 20px is the largest size
// at which the longest title, "Membership Alternatives" (23
// characters), still displays in full on a phone-width screen.
// Titles are NEVER truncated with an ellipsis: the full title
// always shows, wrapping to a second line if it still needs the
// room. That includes the Out of Stock section's display title,
// "Shopping List - N" (app display only — the sheet section the
// scans write stays "Out of Stock"), N the number of unpurchased
// items in the section (Alpha 0.99): it rendered at the same
// 20px as every other header until its banner gained the
// Purchased all pill (Derek, 2026-11-22), when it joined the
// auto-fit exceptions below. (It also carried an "N to get"
// label until Beta 0.01 removed it as redundant with the count
// in the title, and an info (ⓘ) button until 2026-11-22 — see
// below.)
// The exceptions step their font down as the title grows: the
// three pill-carrying banners — Low Stock on Sale Now (the Add
// all pill), the Shopping List (the Purchased all pill) and
// Membership Alternatives (its own Purchased all pill, Derek,
// 2026-11-22) — which start from a length-based estimate
// (lowStockTitleFontSize; membershipTitleFontSize for the
// Membership Alternatives title, which appends the NUMBER of
// items in its dropdown, "Membership Alternatives - 2")
// and are then auto-fitted UP by AutoFitBannerTitle to the
// largest size that keeps the whole title visible beside the
// pill, up to the full 20px group size. Of the banners'
// info (ⓘ) buttons, only Membership Alternatives' survives
// (Derek, 2026-11-22): its popup lists the membership names
// (Alpha 0.97); the Shopping List banner's item-name popup
// (Alpha 0.99) was removed with the other section headers'.
const GROUP_TITLE_FONT_SIZE = 20;

// The stores the household holds a membership with — alternatives
// are priced against these (Costco and Amazon; Amazon is treated
// exactly like Costco). The Membership Alternatives banner's
// ⓘ popup lists every one of these that appears among the HIT
// List inventory's usual stores, by name. (The banner's title
// count is the number of items in its dropdown — see the
// section-groups builder below.)
const MEMBERSHIP_STORES = ["Costco", "Amazon"];

// The Membership Alternatives title carries its item count
// ("Membership Alternatives - 2"), which can push it past the
// uniform 20px width once the ⓘ button beside the count is
// counted in. Its font steps DOWN as the full title gets longer —
// the same shrink-to-fit idea as the locked "Sales by Store"
// header — so the whole title always fits on one line. The plain
// title (23 chars, no count) keeps the uniform 20px. Since the
// banner gained its Purchased all pill (Derek, 2026-11-22) this
// scale is only the STARTING estimate: the title renders through
// AutoFitBannerTitle like the Low Stock title, auto-fitted UP to
// the largest size that keeps the whole title visible beside the
// pill and the ⓘ.
function membershipTitleFontSize(totalLength: number): number {
  if (totalLength <= 26) return GROUP_TITLE_FONT_SIZE;
  if (totalLength <= 32) return 17;
  if (totalLength <= 38) return 15;
  // The scale floors at the app's 13px text floor (audit fix,
  // 2026-11-26) — it used to step down to 10px.
  return 13;
}

// The Low Stock on Sale Now title ("Low Stock on Sale Now - N")
// shares its banner with the Add all button as well as the
// banner's other furniture, so it steps down SOONER than the
// Membership Alternatives title: at the uniform 20px the title
// plus the Add all pill overflowed a phone-width banner and the
// end of the title was squeezed out of view (Derek, 2026-11-22:
// the font is too large — make it fit so all the text shows;
// the Add all button itself stays exactly as styled). This
// length scale is only the STARTING estimate: the banner title
// itself is rendered by AutoFitBannerTitle, which measures the
// space the banner actually gives it (the toggle button shrinks
// when the Add all pill is present) and picks the LARGEST size,
// up to the full 20px group size, at which the whole title
// still fits (Derek, 2026-11-22: make it as large as possible
// while the entire header still fits).
function lowStockTitleFontSize(totalLength: number): number {
  if (totalLength <= 18) return GROUP_TITLE_FONT_SIZE;
  if (totalLength <= 24) return 17;
  if (totalLength <= 30) return 15;
  // The scale floors at the app's 13px text floor (audit fix,
  // 2026-11-26) — it used to step down to 10px.
  return 13;
}

/**
 * A banner title auto-fitted UP to fill its header
 * (Derek, 2026-11-22, for Low Stock on Sale Now): renders at
 * the largest size — from `minSize` up to `maxSize`, in half-
 * point steps — whose measured text width fits the space its
 * toggle button actually has (button width minus the chevron
 * and gap). Measuring runs in a layout effect, so the fitted
 * size is in place before paint, and re-runs whenever the
 * button resizes (the Add all pill appearing or disappearing,
 * a phone rotation) via a ResizeObserver on the button. Text
 * width is measured on a canvas with the title's own computed
 * font, so no trial layout ever overflows the banner. When
 * measurement is unavailable the starting estimate stands.
 */
function AutoFitBannerTitle({
  text,
  maxSize,
  minSize,
  initialSize,
}: {
  text: string;
  maxSize: number;
  minSize: number;
  initialSize: number;
}) {
  const spanRef = useRef<HTMLSpanElement>(null);
  const [fontSize, setFontSize] = useState(initialSize);

  useLayoutEffect(() => {
    const span = spanRef.current;
    if (!span) return;
    const button = span.closest("button");
    if (!button) return;
    const measure = () => {
      // Chevron (20px) + the button's 6px gap + a 2px safety
      // margin are the title's only neighbours inside the button.
      const available = button.clientWidth - 28;
      if (available <= 0) return;
      const cs = window.getComputedStyle(span);
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return;
      let chosen = minSize;
      for (let s = maxSize; s >= minSize; s -= 0.5) {
        ctx.font = `${cs.fontWeight} ${s}px ${cs.fontFamily}`;
        if (ctx.measureText(text).width <= available) {
          chosen = s;
          break;
        }
      }
      setFontSize((prev) => (prev === chosen ? prev : chosen));
    };
    measure();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(button);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [text, maxSize, minSize]);

  return (
    <span
      ref={spanRef}
      className="whitespace-nowrap font-bold text-[var(--text)]"
      style={{ fontSize: `${fontSize}px`, lineHeight: 1.2 }}
    >
      {text}
    </span>
  );
}

// Sections whose items are on sale right now (as opposed to the
// Out of Stock priority section). A sale-watched item carries its
// ★ marker when it appears in one of these.
function isOnSaleSection(section: string): boolean {
  const c = canonicalSection(section);
  return c === "low" || c === "membership";
}

// Membership-store alternative rows compare the sale price against
// the membership store's price, which the sheet carries inside the
// Best Price bracket text.
function isMembershipSection(section: string): boolean {
  return canonicalSection(section) === "membership";
}

// Chevron for a collapsible section header — the same rotating
// chevron the HIT List category headers use (points down when
// expanded, sideways when collapsed).
function SectionChevron({ collapsed }: { collapsed: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center self-center text-[var(--dim)] transition-transform duration-200"
      style={{
        transform: collapsed ? "rotate(-90deg)" : "rotate(0deg)",
      }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M3 5.5L7 9.5L11 5.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/**
 * The small, visually quiet info (ⓘ) button that sits beside the
 * count in a section banner, with its popup listing — names only,
 * one per line, no heading — what the count counts. Shared by the
 * Membership Alternatives banner (the household's membership
 * stores; empty state "No stores") and the Shopping List
 * banner (the section's unpurchased item names; empty state
 * "No items"). The popup is anchored to the banner's right edge
 * and follows the app's one info-popup spec (popupHooks):
 * content past two rows is HOLD-TO-SHOW (Beta 0.04, audit #6) —
 * it appears while the ⓘ is held and fades away within 2
 * seconds of release — while two rows or fewer latch open on a
 * tap; the box is clamped inside the screen either way.
 * Holding the ⓘ never expands or collapses the section — the
 * banner title itself does that.
 */
function BannerInfoButton({
  names,
  emptyText,
  ariaLabel,
}: {
  names: string[];
  emptyText: string;
  ariaLabel: string;
}) {
  const hold = useHoldInfo();

  return (
    <span
      data-hold-info-root=""
      className="relative inline-flex shrink-0 items-center"
    >
      {hold.visible && (
        <span
          ref={hold.popupRef}
          role="tooltip"
          className="info-popover pointer-events-none absolute right-0 bottom-full z-50 mb-1 w-56 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            boxShadow: "var(--popup-shadow)",
            opacity: hold.fading ? 0 : 1,
            transition: "opacity 0.7s ease",
          }}
        >
          {names.length > 0 ? (
            names.map((name) => (
              <span
                key={name}
                className="block font-semibold break-words"
              >
                {name}
              </span>
            ))
          ) : (
            <span className="block font-semibold break-words">
              {emptyText}
            </span>
          )}
        </span>
      )}
      <button
        type="button"
        aria-label={ariaLabel}
        {...hold.buttonProps}
        className="hit24 inline-flex shrink-0 items-center justify-center rounded-full leading-none"
        style={{
          width: 18,
          height: 18,
          // Overrides the global 3rem button minimum in theme.css
          // so the button stays small and quiet beside the count.
          // The visible box stays 18×18; the .hit24 overlay
          // (theme.css, audit #10) grows the tappable area to
          // 48×48 without changing the layout.
          minHeight: 18,
          padding: 0,
          fontSize: 13,
          color: "var(--dim)",
          backgroundColor: "transparent",
          ...INFO_BUTTON_STYLE,
        }}
      >
        ⓘ
      </button>
    </span>
  );
}

/**
 * One Shopping List status update, as posted to the Sales by
 * Store header's notification bell (Derek, 2026-11-23): the
 * outcome of a sale search (finished / failed), with the time
 * it landed. The tab keeps the last few in a small log (see
 * the status state in the tab component); `at` is
 * preformatted for display.
 */
type StatusEntry = {
  id: number;
  kind: "done" | "failed" | "error";
  text: string;
  at: string;
  /** For an entry posted by a finished sale search, that
   * run's finishedAt — the durable identity of the update.
   * The bell's read state persists by this value (see
   * seenRunRef in the tab component), so an update the user
   * has already read stays read across relaunches, while a
   * later run — a different finishedAt — lights the dot
   * again. */
  runFinishedAt?: string | null;
};

/**
 * The notification bell in the Sales by Store title row
 * (Derek, 2026-11-23): EVERY status update for this page posts
 * here instead of printing as a note under the header. The
 * bell always sits in the header row; a dot badge shows while
 * an update is unseen — red when an unseen update is a
 * failure, the accent colour otherwise — and
 * tapping the bell opens a popup listing the recent updates,
 * newest first, each with its time. Opening (or closing) the
 * popup marks the updates seen, so the dot clears — and the
 * caller persists that read state (by the run's finishedAt),
 * so the dot stays cleared across relaunches for updates
 * already read; only a newer update lights it again. While a
 * sale search is running, the popup leads with the running
 * line. The popup is a tap-to-toggle panel, not one of the
 * ⓘ hold-to-show boxes: it stays open until it is tapped
 * shut or dismissed by an outside press / scroll / Escape
 * (the app's menu dismissal, useMenuDismiss). It renders
 * position:fixed under the bell, measured from the bell's
 * own rectangle at open time — the Sales by Store panel is
 * overflow-hidden, so an absolutely positioned popup would
 * be clipped by the panel; fixed positioning escapes the
 * clip while the popup stays inside this root element, so
 * the menu dismissal's inside/outside test still works.
 * Scroll dismisses it, so the measured spot never goes stale.
 */
function StatusBellButton({
  entries,
  running,
  unseen,
  unseenAlert,
  onSeen,
}: {
  entries: StatusEntry[];
  running: boolean;
  unseen: boolean;
  unseenAlert: boolean;
  onSeen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  useMenuDismiss(open, rootRef, () => {
    setOpen(false);
    onSeen();
  });

  const toggle = () => {
    if (!open) {
      const r = buttonRef.current?.getBoundingClientRect();
      if (r) {
        setAnchor({
          top: r.bottom + 4,
          right: Math.max(8, window.innerWidth - r.right),
        });
      }
    }
    // Opening shows the updates and closing means they've
    // been on screen — either way the log counts as seen.
    onSeen();
    setOpen(!open);
  };

  return (
    <div
      ref={rootRef}
      className="relative inline-flex shrink-0 items-center"
    >
      {open && (
        <div
          role="dialog"
          aria-label="Shopping list status updates"
          className="z-50 max-h-[calc(100dvh-1rem)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-lg border px-3 py-2 text-left shadow-lg [-webkit-overflow-scrolling:touch] [touch-action:pan-y]"
          style={{
            position: "fixed",
            top: anchor?.top ?? 0,
            right: anchor?.right ?? 8,
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            boxShadow: "var(--popup-shadow)",
          }}
        >
          <div className="flex flex-col gap-2">
            {running && (
              <span className="block font-semibold">
                Sale search running — checking Flipp and the web
                for current prices and sales…
              </span>
            )}
            {entries.map((entry) => (
              <span key={entry.id} className="block">
                <span className="block font-medium">{entry.text}</span>
                <span className="block text-[13px] text-[var(--dim)]">
                  {entry.at}
                </span>
              </span>
            ))}
            {!running && entries.length === 0 && (
              <span className="block">
                No status updates yet — sale search results will
                be posted here.
              </span>
            )}
          </div>
        </div>
      )}
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-label={
          unseen
            ? "Shopping list status updates — new update"
            : "Shopping list status updates"
        }
        onClick={toggle}
        className="hit24 inline-flex shrink-0 items-center justify-center rounded-full leading-none"
        style={{
          width: 18,
          height: 18,
          // Same small-and-quiet sizing as the ⓘ buttons: the
          // visible box stays 18×18 (overriding the global 3rem
          // button minimum) and the .hit24 overlay grows the
          // tappable area to 48×48 without changing the layout.
          minHeight: 18,
          padding: 0,
          color: unseen ? "var(--accent)" : "var(--dim)",
          backgroundColor: "transparent",
          ...INFO_BUTTON_STYLE,
        }}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13.73 21a2 2 0 0 1-3.46 0"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {unseen && (
          <span
            aria-hidden="true"
            className="absolute rounded-full"
            style={{
              top: -1,
              right: -1,
              width: 9,
              height: 9,
              backgroundColor: unseenAlert
                ? "var(--red)"
                : "var(--accent)",
              border: "1.5px solid var(--surface-alt)",
            }}
          />
        )}
      </button>
    </div>
  );
}

function ItemRow({
  item,
  showStore,
  priority,
  qty,
  matchedHit,
  liveStock,
  confirming,
  onToggle,
  onQtyChange,
  onConfirm,
  onRemove,
  removing,
  onShoppingList,
  upgrading,
  onUpgrade,
  onRemoveUpgrade,
  removingUpgrade,
  lowStockSelected,
  onToggleLowStockSelect,
}: {
  item: Item;
  showStore: boolean;
  priority: boolean;
  /** This row's −/+ counter value (shown beside the name while the
   * item is struck off and not yet confirmed). */
  qty: number;
  /** Whether the item matches a HIT List item by name; null while
   * the HIT List hasn't loaded yet. */
  matchedHit: boolean | null;
  /** The item's live stock count from the HIT List (effective
   * stock), or null while the inventory hasn't loaded or names
   * no such item. An upgraded row's name bracket shows this
   * count (Derek, 2026-11-22). */
  liveStock: number | null;
  /** True while this item's Purchased confirmation is saving. */
  confirming: boolean;
  onToggle: (item: Item) => void;
  onQtyChange: (qty: number) => void;
  onConfirm: (item: Item) => void;
  /** Purchased rows only (Derek, 2026-11-22): clears the bought
   * item off the list — the purchase stands in the inventory;
   * only the item's place on the list goes. */
  onRemove: (item: Item) => void;
  /** True while this row's Remove is saving. */
  removing: boolean;
  /** Low Stock on Sale Now rows only (Derek, 2026-11-22): whether
   * the item is already on the main Shopping List (the Out of
   * Stock section) — true shows the "On the shopping list" state
   * instead of the Add button, so an item is never added twice.
   * Null on every other section's rows, which show neither. */
  onShoppingList: boolean | null;
  /** True while this row's Add to shopping list is saving. */
  upgrading: boolean;
  onUpgrade: (item: Item) => void;
  /** Upgraded copies only (Derek, 2026-11-22): removes the item
   * from the main Shopping List by deleting its low-stock
   * upgrade record — the item stays in Low stock on Sale Now.
   * Wired on every row; the control renders only when
   * item.upgradedFromLowStock is set. */
  onRemoveUpgrade: (item: Item) => void;
  /** True while this row's upgrade Remove is saving. */
  removingUpgrade: boolean;
  /** Low Stock on Sale Now rows in the By section view only
   * (Derek, 2026-11-22): whether this addable row is currently
   * selected for the section's bulk "Add to shopping list" —
   * its bottom control renders as a selection checkbox instead
   * of the single-row Add button. Null on every other row
   * (store view included), which keeps the single-row Add. */
  lowStockSelected: boolean | null;
  /** Toggles this row's low-stock selection. Wired only where
   * lowStockSelected is non-null. */
  onToggleLowStockSelect: (item: Item) => void;
}) {
  // FFS rows are headed by the FORMAL product name of the
  // alternative on sale — the sheet's Exact Product text (e.g.
  // "Colgate or Crest Toothpaste, 50–100 mL", displayed with its
  // first comma dropped: "Colgate or Crest Toothpaste 50–100 mL")
  // — with the inventory item name in brackets right after it
  // ("… [Toothpaste]"). The title gets its OWN full row (Derek,
  // 2026-11-22): the whole width of the row to itself, wrapping
  // to a second line when it needs it — it used to share its row
  // with a shrink-wrapped price column pinned at the right, and
  // on the long formal names (the Palmolive dishwashing liquid
  // row was the reported case) the title, price, savings, source
  // and ⓘ congested and overlapped on the left. Now the price,
  // savings, source and ⓘ sit in their own elements row UNDER
  // the title — the same text-zone / controls-zone split as the
  // HIT List search dropdown rows. A row with no Exact Product
  // text falls back to the inventory name alone, no brackets.
  // The comparison details from the sheet's Best Price bracket,
  // e.g. "save $3.05, $2.50 vs $4.02/L, Costco $18.99", show as
  // plain text in the elements row (Derek, 2026-11-22: the
  // savings are information, not an action — no button, no
  // dropdown). The bracket is split here: the trailing
  // "Costco $…" / "Amazon $…" segment is the membership price,
  // shown first; the rest (the "save $…" and per-unit
  // comparison) is the savings detail, shown after it. Rows with
  // no bracket in the sheet text have no savingsNote and just
  // show the name with the plain price — nothing is invented
  // here.
  const isFfs = isMembershipSection(item.section);
  const formalName = isFfs
    ? item.exactProduct
      ? displayFormalName(item.exactProduct)
      : item.exactProduct
    : null;
  // Heading font size: only FFS rows headed by a formal name step
  // down by length; other rows keep the default text-sm.
  const headingFontSize = formalName
    ? ffsNameFontSize(formalName.length + item.item.length + 3)
    : undefined;
  const bracketNote = isFfs ? item.savingsNote : null;
  const bracketMatch = bracketNote
    ? bracketNote.match(
        /^(.*?)(?:,\s*)?((?:Costco|Amazon)\s+\$[\d,]+(?:\.\d{2})?)\s*$/,
      )
    : null;
  const membershipNote = bracketMatch?.[2] ?? null;
  const savingsDetail = bracketMatch
    ? bracketMatch[1]?.replace(/,\s*$/, "").trim() || null
    : bracketNote;
  const hasPrice = item.priceCents !== null;
  // Sale indication (Derek, 2026-11-22): a priced row whose
  // price is a recorded SALE — it carries the source link the
  // price was verified on, plus a sale signal (a Flipp flyer
  // price, a sale end date, or a savings note) — wears a
  // yellow SALE marker. A priced row with no sale behind it
  // shows "(lowest price found)" instead, so its price is
  // never mistaken for a sale price. No price, no marker
  // either way — and no sale without its source link, ever.
  // Label placement (Derek, 2026-11-22, standing rule): the
  // coloured status labels — the SALE pill, "(lowest price
  // found)", and any similar label added later — sit IN the
  // price line (the elements row below, right after the
  // price) whenever the row has a price. A row with NO price
  // has no price line, so its labels sit beside the item
  // name instead. This holds in every section this shared
  // ItemRow renders: the main Shopping List, Low stock on
  // sale now, and Membership Alternatives. (The red "Out of
  // stock" badge that used to be one of these labels was
  // removed, Derek, 2026-11-28: unnecessary — the row's
  // section already carries that meaning.)
  const hasSale =
    hasPrice &&
    item.source != null &&
    (item.source.sourceType === "flipp" ||
      item.endOfSale != null ||
      item.savingsNote != null);
  const showLowestFound = hasPrice && !hasSale;
  // The row's ⓘ info popup (useHoldInfo — the app's one info-box
  // spec: the box stays fully on screen; content past two rows
  // is press-and-hold, two rows or fewer latch open on a tap).
  const hold = useHoldInfo();
  // The item's extra information, held in the ⓘ popup instead
  // of cluttering the row (Derek, 2026-11-22): the exact product
  // text, how many are left, the buy-at store, and the end of
  // the sale. A priced row with no recorded source says so here
  // too — the absence is stated plainly, never papered over
  // with a guessed link.
  const extraInfoLines: {
    key: string;
    text: string;
    color?: string;
    href?: string;
  }[] = [];
  if (item.exactProduct && !formalName)
    extraInfoLines.push({ key: "exact", text: item.exactProduct });
  if (item.stock !== 0)
    extraInfoLines.push({ key: "stock", text: `${item.stock} left` });
  if (showStore && item.buyAt)
    extraInfoLines.push({ key: "store", text: item.buyAt });
  if (item.endOfSale)
    extraInfoLines.push({
      key: "sale",
      text: item.endOfSale,
      color: "var(--amber)",
    });
  if (item.priceTrend)
    extraInfoLines.push({
      key: "lowest",
      text: `Lowest seen ${money(item.priceTrend.lowestCents)} · ${item.priceTrend.lowestDate}${item.priceTrend.lowestStore ? ` at ${item.priceTrend.lowestStore}` : ""}`,
    });
  // The source link again inside the ⓘ, as a backup to the one
  // beside the price: the website's name as the link text, the
  // exact verified page behind it, opening in a new tab.
  if (item.source)
    extraInfoLines.push({
      key: "source",
      text:
        item.source.sourceType === "flipp"
          ? "Flipp"
          : (item.source.store ?? "store website"),
      href: item.source.url,
    });
  else if (hasPrice)
    extraInfoLines.push({
      key: "nosource",
      text: "No source recorded yet",
    });
  // Membership Alternatives savings live in the ⓘ (Derek,
  // 2026-11-22): on those rows the info box is where the
  // savings show — the membership price and the Save detail
  // join the extra info lines here instead of sitting as
  // on-row text beside the price (savingsLines below skips
  // Membership Alternatives rows for the same reason).
  if (isFfs) {
    if (membershipNote)
      extraInfoLines.push({
        key: "membership",
        text: membershipNote,
      });
    if (savingsDetail)
      extraInfoLines.push({
        key: "save",
        text: `Save ${savingsDetail.replace(/^save\s*/i, "")}`,
        color: "var(--accent)",
      });
  }
  // Savings as plain text (Derek, 2026-11-22): the savings are
  // information, not an action — no button, no dropdown. On
  // Membership Alternatives rows the sheet bracket splits into
  // the membership price and the savings detail, but those now
  // live inside the row's ⓘ (extraInfoLines above), so this
  // on-row list skips Membership Alternatives rows entirely;
  // other rows carry their "Save …" note directly.
  const savingsLines: { key: string; text: string; color: string }[] =
    [];
  if (bracketNote && !isFfs) {
    if (membershipNote)
      savingsLines.push({
        key: "membership",
        text: membershipNote,
        color: "var(--dim)",
      });
    if (savingsDetail)
      savingsLines.push({
        key: "save",
        text: `Save ${savingsDetail.replace(/^save\s*/i, "")}`,
        color: "var(--accent)",
      });
  } else if (item.savingsNote && !isFfs) {
    savingsLines.push({
      key: "save",
      text: `Save ${item.savingsNote.replace(/^save\s*/i, "")}`,
      color: "var(--accent)",
    });
  }
  // Two-step purchase: striking the item off alone changes nothing.
  // While it's struck and unconfirmed, the row grows a −/+ counter
  // beside the name and a Purchased button beside the price; tapping
  // Purchased opens the quantity popup, and only confirming THAT
  // records the quantity into the inventory.
  const showConfirmControls =
    item.checked && !item.restocked && matchedHit === true;
  // Purchased = the purchase has been confirmed into inventory
  // (checked AND restocked). Once an item is purchased its
  // checkbox is hidden (Derek's request) — there is nothing left
  // to check off — leaving an equal-width spacer so the item
  // names stay aligned down the list.
  const isPurchased = item.checked && item.restocked;
  return (
    <li
      className={`flex gap-[9px] px-3 py-[9px] ${
        item.checked && item.restocked && priority ? "opacity-45" : ""
      }`}
    >
      {isPurchased ? (
        <div aria-hidden="true" className="mt-0.5 h-12 w-12 shrink-0" />
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={item.checked}
          aria-label={
            priority
              ? `Mark ${item.item} as purchased`
              : `Mark ${item.item} as picked up`
          }
          onClick={() => onToggle(item)}
          className="mt-0.5 flex aspect-square h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 text-base font-bold"
          style={{
            // A true circle: equal width and height, pinned with
            // explicit min/max sizes so the global 48px button
            // min-height in theme.css can no longer stretch the
            // old 33px box into a 33×48 oval (Derek reported the
            // checkboxes rendering as ovals, not circles).
            minWidth: "48px",
            maxWidth: "48px",
            minHeight: "48px",
            maxHeight: "48px",
            borderRadius: "9999px",
            borderColor: item.checked ? "var(--accent)" : "var(--border)",
            backgroundColor: item.checked ? "var(--accent)" : "transparent",
            color: item.checked ? "var(--accent-text)" : "transparent",
          }}
        >
          ✓
        </button>
      )}
      <div className="min-w-0 flex-1">
        {/* Label placement (Derek, 2026-11-22, standing
            rule): there is NO badge row above the name any
            more. The coloured status labels — the yellow
            SALE pill and "(lowest price found)" — sit IN the
            price line (the elements row below, right after
            the price) whenever the row has a price, in every
            section. A row with NO price has no price line,
            so its labels sit beside the item name in the
            title below instead. The "Lowest seen" text line
            that used to share the old badge row stays REMOVED
            (Derek, 2026-11-22): the lowest-seen figure lives
            only inside the item's ⓘ info box (the "lowest"
            entry in extraInfoLines above). */}
        {/* Title zone (Derek, 2026-11-22): the item title on
            its own line across the FULL width of the row — the
            same text-zone / controls-zone split as the HIT List
            search dropdown rows. It used to share this row with
            a shrink-wrapped price column pinned at the right;
            on Membership Alternatives rows, whose headings are
            long formal product names, the two sides congested
            and overlapped (the Palmolive row). The price,
            savings, source and ⓘ now sit in the elements row
            underneath, and the row's actions in the action row
            under that. */}
        <p
          className={`min-w-0 text-sm font-semibold leading-snug text-[var(--text)] ${
            item.checked ? "line-through" : ""
          }`}
          style={headingFontSize ? { fontSize: headingFontSize } : undefined}
        >
              {formalName ?? item.item}
              {formalName && (
                <span className="font-medium text-[var(--dim)]">
                  {" "}
                  [{item.item}]
                </span>
              )}
              {item.upgradedFromLowStock && (
                // Stock-count bracket (Derek, 2026-11-22): an
                // item that reached the Shopping List by an
                // upgrade from Low stock on sale now carries its
                // ACTUAL STOCK COUNT in brackets beside its name
                // — the HIT List's live effective count, so the
                // number moves as the count changes (the row's
                // own stock figure stands in until the inventory
                // loads). The bracket lasts exactly as long as
                // the upgrade stands — the flag comes from the
                // low_stock_upgrades record itself, so items
                // upgraded earlier carry it too, and removing or
                // undoing the upgrade takes the row (and the
                // bracket) off the list with the record. (It
                // briefly read "(Low stock on sale now)" before
                // Derek asked for the count instead.)
                <span className="font-medium text-[var(--dim)]">
                  {" "}
                  ({liveStock ?? item.stock})
                </span>
              )}
              {item.watched && isOnSaleSection(item.section) && (
                <span
                  className="ml-1.5 inline-block rounded-full px-1.5 py-0.5 align-middle text-[13px] font-bold"
                  style={{
                    backgroundColor: "var(--amber-soft)",
                    color: "var(--amber)",
                  }}
                  aria-label="Watched for sales"
                  title="Watched for sales"
                >
                  ★ Watched
                </span>
              )}
              {/* No red "Out of stock" badge beside the name
                  (removed, Derek, 2026-11-28): the badge was
                  unnecessary — the section the row sits in
                  already says whether the item is out of
                  stock. */}
            </p>
        {/* Elements row (Derek, 2026-11-22): directly under the
            title, the row's price, source, savings and ⓘ in one
            wrapping row of their own — nothing here competes
            with the title for width any more. The row's actions
            (the −/+ counter, the Purchased buttons, Remove)
            sit in the action row below this one. Membership
            Alternatives rows lay out differently (Derek,
            2026-11-22): title on its own line, then the price
            on its own line (basis-full below), then ONE row
            holding the source link and the ⓘ together — and
            their savings live inside the ⓘ (extraInfoLines),
            not as on-row text. The coloured status labels sit
            in THIS row, right after the price (Derek,
            2026-11-22, standing rule — see hasSale above):
            the row wraps, so at phone width the labels wrap
            within the price row group and never push the
            price itself off-screen. */}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {item.priceCents !== null ? (
            <p
              className={`shrink-0 whitespace-nowrap text-base font-bold tabular-nums text-[var(--text)] ${isFfs ? "basis-full" : ""}`}
            >
              {money(item.priceCents)}
            </p>
          ) : (
            // No price (re-added, Derek, 2026-11-28): the row
            // says plainly that no sale was found for this
            // item — no verified sale price has been recorded,
            // so there is no price to show. Neutral dim text,
            // not red. (The flyer-check status lines stay
            // removed — see the note below the elements row.)
            <p className="shrink-0 text-[13px] font-medium text-[var(--dim)]">
              no sales found for this item
            </p>
          )}
          {/* The coloured status labels, IN the price line
              (Derek, 2026-11-22, standing rule): on a priced
              row the yellow SALE pill and "(lowest price
              found)" sit here, right after the price, in
              every section — Membership Alternatives
              included. The price above is shrink-0, so at
              phone width these labels wrap within this row
              group instead of pushing the price off-screen.
              An unpriced row renders none of these here. */}
          {/* No red "Out of stock" badge in the price line
              either (removed, Derek, 2026-11-28): unnecessary —
              the row's section already carries that meaning. */}
          {hasPrice && hasSale && (
            <span
              className="rounded-full px-2 py-0.5 text-[13px] font-bold"
              style={{
                // Token colours (audit fix, 2026-11-26): the
                // sale yellow lives in theme.css (--sale-bg /
                // --sale-text) so Day and Night each define it
                // in one place.
                backgroundColor: "var(--sale-bg)",
                color: "var(--sale-text)",
              }}
            >
              SALE
            </span>
          )}
          {hasPrice && showLowestFound && (
            <span className="text-[13px] font-medium text-[var(--dim)]">
              (lowest price found)
            </span>
          )}
          {/* Source, savings and ⓘ continue the elements row
              (Derek, 2026-11-22): the Source (the store-name
              hyperlink to the exact page the price was verified
              on — no Source button, no dropdown, the full URL
              never shown as text), the savings as plain text,
              and the ⓘ button holding the item's extra
              information, pinned to the row's right end. The ⓘ
              popup follows the app's info-box spec (useHoldInfo):
              fully on screen, legible contained text,
              press-and-hold past two rows. The .hit24y overlay
              gives the Source text link a full 48px tappable
              height. */}
                {item.source && (
                  <a
                    href={item.source.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open the ${
                      item.source.sourceType === "flipp"
                        ? "Flipp"
                        : item.source.store
                          ? `${item.source.store} website`
                          : "store website"
                    } page for ${item.item}`}
                    className="hit24y inline-flex items-center py-0.5 text-[13px] font-bold underline"
                    style={{ color: "var(--accent)" }}
                  >
                    {item.source.sourceType === "flipp"
                      ? "Flipp"
                      : item.source.store
                        ? item.source.store
                        : "store website"}
                  </a>
                )}
                {savingsLines.length > 0 && (
                  <span className="flex flex-wrap items-center gap-x-2">
                    {savingsLines.map((line) => (
                      <span
                        key={line.key}
                        className="text-[13px] font-semibold"
                        style={{ color: line.color }}
                      >
                        {line.text}
                      </span>
                    ))}
                  </span>
                )}
                {extraInfoLines.length > 0 && (
                  <span
                    data-hold-info-root=""
                    className="relative ml-auto inline-flex shrink-0 items-center"
                  >
                    {hold.visible && (
                      <span
                        ref={hold.popupRef}
                        role="tooltip"
                        className="info-popover absolute right-0 bottom-full z-50 mb-1 w-56 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg"
                        style={{
                          backgroundColor: "var(--surface)",
                          color: "var(--text)",
                          borderColor: "var(--border)",
                          fontSize: 13,
                          boxShadow: "var(--popup-shadow)",
                          opacity: hold.fading ? 0 : 1,
                          transition: "opacity 0.7s ease",
                        }}
                      >
                        {extraInfoLines.map((line) =>
                          line.href ? (
                            <a
                              key={line.key}
                              href={line.href}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open the source page for ${item.item}`}
                              className="block font-semibold break-words underline"
                              style={{ color: "var(--accent)" }}
                            >
                              {line.text}
                            </a>
                          ) : (
                            <span
                              key={line.key}
                              className="block font-semibold break-words"
                              style={
                                line.color
                                  ? { color: line.color }
                                  : undefined
                              }
                            >
                              {line.text}
                            </span>
                          ),
                        )}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`More information about ${item.item}`}
                      {...hold.buttonProps}
                      className="hit24 inline-flex shrink-0 items-center justify-center rounded-full leading-none"
                      style={{
                        width: 18,
                        height: 18,
                        // Same quiet 18×18 visual as the banner
                        // ⓘ buttons; the .hit24 overlay grows
                        // the tappable area to 48×48.
                        minHeight: 18,
                        padding: 0,
                        fontSize: 13,
                        color: "var(--dim)",
                        backgroundColor: "transparent",
                        ...INFO_BUTTON_STYLE,
                      }}
                    >
                      ⓘ
                    </button>
                  </span>
                )}
        </div>
        {/* No flyer-check status text on the row (removed,
            Derek, 2026-11-28): the quick flyer scan still runs
            for out-of-stock items and its result still lands as
            the price above (or a Membership Alternatives row),
            but neither the "Checking the current flyers…"
            running line nor the "Flyer check didn't finish"
            failed line is shown any more. */}
        {/* Action row (Derek, 2026-11-22): the row's actions on
            their own row under the elements row — the −/+
            counter and the Purchased button while a struck-off
            item waits to be confirmed, the Purchased ✓ badge
            and Remove once it is purchased, and Remove for an
            item that arrived by a low-stock upgrade. They used
            to crowd the title row and the old price column;
            down here they have the full width and wrap when
            they need it. */}
        {(showConfirmControls ||
          isPurchased ||
          !!item.upgradedFromLowStock) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {showConfirmControls && (
              <span className="inline-flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-label={`One fewer of ${item.item}`}
                  disabled={qty <= 1}
                  onClick={() => onQtyChange(Math.max(1, qty - 1))}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-medium disabled:opacity-40"
                >
                  −
                </button>
                <span className="min-w-6 text-center text-sm font-medium tabular-nums">
                  {qty}
                </span>
                <button
                  type="button"
                  aria-label={`One more of ${item.item}`}
                  onClick={() => onQtyChange(qty + 1)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-medium"
                >
                  +
                </button>
              </span>
            )}
            {showConfirmControls && (
              <button
                type="button"
                aria-label={`Confirm ${item.item} as purchased`}
                disabled={confirming}
                onClick={() => onConfirm(item)}
                className="shrink-0 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                {confirming ? "Adding…" : "Purchased"}
              </button>
            )}
            {isPurchased && (
              <button
                type="button"
                disabled
                aria-label={`${item.item} purchase confirmed into the inventory`}
                className="shrink-0 rounded-full px-3 py-1 text-xs font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                Purchased ✓
              </button>
            )}
            {isPurchased && (
              // Remove (Derek, 2026-11-22): a purchased item
              // had no way off the list — its checkbox is
              // hidden and Purchased ✓ is a dead end. Remove
              // clears the bought item off the list; the
              // purchase itself stays recorded in the
              // inventory.
              <button
                type="button"
                aria-label={`Remove ${item.item} from the shopping list`}
                disabled={removing}
                onClick={() => onRemove(item)}
                className="shrink-0 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                  border: "1px solid var(--border)",
                }}
              >
                {removing ? "Removing…" : "Remove"}
              </button>
            )}
            {item.upgradedFromLowStock && !isPurchased && (
              // Remove (low-stock upgrades, Derek, 2026-11-22):
              // an item on the list only because it was upgraded
              // from Low stock on sale now gets the way back off,
              // in the same action row as a purchased item's
              // Remove. It deletes the upgrade record only —
              // inventory, check-off state and the item's
              // low-stock row are untouched. (A purchased
              // upgraded item shows the purchased Remove above
              // instead; removeListItem clears the upgrade
              // record too.)
              <button
                type="button"
                aria-label={`Remove ${item.item} from the shopping list — it stays in Low stock on sale now`}
                disabled={removingUpgrade}
                onClick={() => onRemoveUpgrade(item)}
                className="shrink-0 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                  border: "1px solid var(--border)",
                }}
              >
                {removingUpgrade ? "Removing…" : "Remove"}
              </button>
            )}
          </div>
        )}
        {item.checked && !item.restocked && matchedHit === false && (
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            Not on the HIT List — not added
          </p>
        )}
        {/* The row's small print — exact product, stock left,
            buy-at store, end of sale — no longer sits here
            (Derek, 2026-11-22): it lives in the ⓘ popup in the
            elements row (extraInfoLines above), and the savings
            show as plain text beside that ⓘ. */}
        {/* Low Stock on Sale Now rows (Derek, 2026-11-22): the
            way up to the main Shopping List. "Add to shopping
            list" upgrades the item — it appears on the Shopping
            List with this row's sale price and store carried
            over (see getList's upgraded copies). A row already
            on the list says so instead of offering the button,
            so nothing is ever added twice. */}
        {onShoppingList !== null && (
          <div className="mt-1.5">
            {onShoppingList ? (
              <span
                className="text-[13px] font-semibold"
                style={{ color: "var(--accent)" }}
              >
                On the shopping list ✓
              </span>
            ) : lowStockSelected !== null ? (
              // Selection checkbox (Derek, 2026-11-22): in the
              // Low Stock section's own dropdown, an addable
              // row is SELECTED here — the section's top bar
              // carries the Select all and Add to shopping
              // list buttons, and Add sends everything
              // selected. The checkbox is the round style the
              // app's other checkboxes use.
              <button
                type="button"
                role="checkbox"
                aria-checked={lowStockSelected}
                aria-label={`Select ${item.item} to add to the shopping list`}
                onClick={() => onToggleLowStockSelect(item)}
                // .hit24y (audit fix, 2026-11-26): the visible
                // toggle stays compact (24px circle, 24px row),
                // but its tappable height grows to the app's
                // 48px standard via the invisible overlay, like
                // the other small pills.
                className="hit24y flex items-center gap-1.5 text-[13px] font-bold text-[var(--accent)]"
                style={{ minHeight: "1.5rem" }}
              >
                <span
                  aria-hidden="true"
                  className="flex aspect-square h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[13px] font-bold"
                  style={{
                    borderRadius: "9999px",
                    borderColor: lowStockSelected
                      ? "var(--accent)"
                      : "var(--border)",
                    backgroundColor: lowStockSelected
                      ? "var(--accent)"
                      : "transparent",
                    color: lowStockSelected
                      ? "var(--accent-text)"
                      : "transparent",
                  }}
                >
                  ✓
                </span>
                Add to shopping list
              </button>
            ) : (
              <button
                type="button"
                aria-label={`Add ${item.item} to the shopping list`}
                disabled={upgrading}
                onClick={() => onUpgrade(item)}
                className="rounded-full px-3 py-1 text-[13px] font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--surface)",
                  color: "var(--accent)",
                  border: "1.5px solid var(--accent)",
                }}
              >
                {upgrading ? "Adding…" : "Add to shopping list"}
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * One still-needed ingredient in a Recipe Needs section: the
 * ingredient, how it falls short, and its quick price check (sale
 * price + store + end of sale when on sale, otherwise the lowest
 * verified regular price). The round check-off works like the sheet
 * rows' but is display-only — checking a needs row never records a
 * purchase or changes inventory.
 */
function RecipeNeedRow({
  meal,
  entry,
  onToggle,
}: {
  meal: NeedsMeal;
  entry: NeedsEntry;
  onToggle: (meal: NeedsMeal, entry: NeedsEntry) => void;
}) {
  const price = entry.price;
  const donePrice = price?.status === "done" ? price : null;
  const onSale = donePrice != null && donePrice.salePriceCents != null;
  const shownCents = donePrice
    ? (donePrice.salePriceCents ?? donePrice.regularPriceCents)
    : null;
  const shownStore = donePrice
    ? onSale
      ? donePrice.saleStore
      : donePrice.regularStore
    : null;
  const saleEnd = onSale && donePrice ? donePrice.saleEnd : null;
  const detailParts: string[] = [];
  if (entry.quantity != null) {
    detailParts.push(
      `Recipe needs ${entry.quantity}${entry.unit ? ` ${entry.unit}` : ""}`,
    );
  }
  if (entry.status === "short") {
    detailParts.push(
      `have ${entry.have ?? 0}${entry.matchedItem ? ` of ${entry.matchedItem}` : ""} — short ${entry.shortfall ?? ""}`.trim(),
    );
  } else if (entry.matchedItem) {
    detailParts.push(`${entry.matchedItem} is out of stock`);
  } else {
    detailParts.push("Not on the HIT List");
  }
  return (
    <li className="flex gap-[9px] px-3 py-[9px]">
      <button
        type="button"
        role="checkbox"
        aria-checked={entry.checked}
        aria-label={`Mark ${entry.name} for ${meal.mealName} as picked up`}
        onClick={() => onToggle(meal, entry)}
        className="mt-0.5 flex aspect-square h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 text-base font-bold"
        style={{
          // True circle, same fix as the main Shopping List rows:
          // equal, pinned 48×48 size so the global button
          // min-height cannot stretch it into an oval.
          minWidth: "48px",
          maxWidth: "48px",
          minHeight: "48px",
          maxHeight: "48px",
          borderRadius: "9999px",
          borderColor: entry.checked ? "var(--accent)" : "var(--border)",
          backgroundColor: entry.checked ? "var(--accent)" : "transparent",
          color: entry.checked ? "var(--accent-text)" : "transparent",
        }}
      >
        ✓
      </button>
      <div className="min-w-0 flex-1">
        {/* Title zone, then the price / source row underneath
            (Derek, 2026-11-22): the same split as the main
            Shopping List rows above — the ingredient name gets
            its own full-width line instead of sharing its row
            with a shrink-wrapped price column, so a long name
            can never be squeezed or overlapped by the price and
            its Source dropdown. */}
        <p
          className={`min-w-0 text-sm leading-snug font-semibold text-[var(--text)] ${
            entry.checked ? "line-through" : ""
          }`}
        >
          {entry.name}
        </p>
        {/* Price line (audit fix, 2026-11-26): ONE verified-
            source presentation across the whole tab — the same
            as the main ItemRow above. The coloured status
            labels sit IN this line, right after the price (the
            yellow SALE pill from the --sale tokens, or
            "(lowest price found)"), and the source is the plain
            store-name hyperlink to the exact page the price was
            verified on — no Source button, no dropdown, the
            full URL never shown as text. Recipe Needs rows used
            to render both differently (a Source ▾ dropdown and
            a green "On sale" pill on their own row below). */}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          {shownCents != null ? (
            <p className="shrink-0 whitespace-nowrap text-base font-bold tabular-nums text-[var(--text)]">
              {money(shownCents)}
            </p>
          ) : price?.status === "pending" ? (
            <p className="shrink-0 text-xs whitespace-nowrap text-[var(--dim)] italic">
              Checking prices…
            </p>
          ) : (
            // No price (re-added, Derek, 2026-11-28): same
            // wording as the main Shopping List rows — no
            // verified sale was found for this ingredient.
            <p className="shrink-0 text-[13px] font-medium text-[var(--dim)]">
              no sales found for this item
            </p>
          )}
          {donePrice && onSale && (
            <span
              className="rounded-full px-2 py-0.5 text-[13px] font-bold"
              style={{
                backgroundColor: "var(--sale-bg)",
                color: "var(--sale-text)",
              }}
            >
              SALE
            </span>
          )}
          {donePrice && !onSale && (
            <span className="text-[13px] font-medium text-[var(--dim)]">
              (lowest price found)
            </span>
          )}
          {price?.sourceUrl && (
            <a
              href={price.sourceUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open the ${
                price.sourceType === "flipp"
                  ? "Flipp"
                  : shownStore
                    ? `${shownStore} website`
                    : "store website"
              } page for ${entry.name}`}
              className="hit24y inline-flex items-center py-0.5 text-[13px] font-bold underline"
              style={{ color: "var(--accent)" }}
            >
              {price.sourceType === "flipp"
                ? "Flipp"
                : shownStore
                  ? shownStore
                  : "store website"}
            </a>
          )}
        </div>
        <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">
          {detailParts.join(" · ")}
        </p>
        {donePrice && (shownStore || (onSale && saleEnd)) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
            {shownStore && (
              <span className="font-semibold text-[var(--text)]">
                {shownStore}
              </span>
            )}
            {onSale && saleEnd && (
              <span
                className="font-semibold"
                style={{ color: "var(--amber)" }}
              >
                {saleEnd}
              </span>
            )}
          </div>
        )}
        {price?.status === "failed" && price.note && (
          // A failed check shows its real note here in
          // addition to the "no sales found for this item"
          // line in the price row above (re-added, Derek,
          // 2026-11-28).
          <p className="mt-0.5 text-xs text-[var(--dim)] italic">
            {price.note}
          </p>
        )}
        {donePrice?.note && (
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {donePrice.note}
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * One recipe's subsection inside the "Recipe Needs" section: the
 * recipe's name as a subheading with its own Recheck prices button,
 * over its still-needed ingredients. A recipe with nothing needed
 * (reachable through the section's search) shows an "all
 * ingredients on hand" line and no ingredient rows.
 */
function RecipeNeedsSubsection({
  meal,
  rechecking,
  onRecheck,
  onToggleNeed,
}: {
  meal: NeedsMeal;
  rechecking: boolean;
  onRecheck: () => void;
  onToggleNeed: (meal: NeedsMeal, entry: NeedsEntry) => void;
}) {
  const needs = meal.entries.filter((e) => e.status !== "covered");
  // "To get" (Beta 0.02, audit #2): the needs not yet picked up.
  // When every need is checked this is 0 and the label below reads
  // "0 to get" — it never falls back to the full needs count.
  const remaining = needs.filter((e) => !e.checked).length;
  const anyPending = needs.some((e) => e.price?.status === "pending");
  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-3 pt-2.5 pb-1">
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="text-base font-bold text-[var(--text)]">
            {meal.mealName}
          </span>
          <span className="text-xs font-medium text-[var(--dim)]">
            {needs.length === 0
              ? "all ingredients on hand"
              : `${remaining} to get`}
          </span>
        </p>
        {needs.length > 0 && (
          <button
            type="button"
            aria-label={`Recheck prices for ${meal.mealName}`}
            disabled={rechecking || anyPending}
            onClick={onRecheck}
            className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-bold text-[var(--accent)] disabled:opacity-50"
          >
            {rechecking || anyPending ? "Checking…" : "Recheck prices"}
          </button>
        )}
      </div>
      {needs.length === 0 ? (
        <p className="px-3 pb-2.5 text-sm text-[var(--dim)]">
          ✓ All ingredients on hand — you have {meal.coveredCount} of{" "}
          {meal.totalCount} ingredients for this recipe.
        </p>
      ) : (
        <ul className="divide-y">
          {needs.map((entry) => (
            <RecipeNeedRow
              key={entry.name}
              meal={meal}
              entry={entry}
              onToggle={onToggleNeed}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The single "Recipe Needs" section: the pronounced group bar (same
 * treatment as the other By section headers) over a search bar. No
 * recipes are listed by default — the section sits at just its bar,
 * the search bar, and a hint. Typing in the search bar filters the
 * Meal List's recipes by partial name and surfaces matching
 * subsections (name header + still-needed ingredients, coverage
 * derived fresh on every read, so a restocked ingredient drops
 * off); a fully covered match shows as all on hand, with no
 * ingredient rows. Clearing the search returns the section to its
 * empty, search-only state.
 */
function RecipeNeedsSection({
  allMeals,
  collapsed,
  search,
  recheckingMealId,
  onToggleSection,
  onSearchChange,
  onRecheck,
  onToggleNeed,
}: {
  allMeals: NeedsMeal[];
  collapsed: boolean;
  search: string;
  recheckingMealId: number | null;
  onToggleSection: () => void;
  onSearchChange: (value: string) => void;
  onRecheck: (meal: NeedsMeal) => void;
  onToggleNeed: (meal: NeedsMeal, entry: NeedsEntry) => void;
}) {
  const query = search.trim().toLowerCase();
  const searching = query.length > 0;
  // Voice search (the standing search-bar rule): the same
  // microphone option BIT Inventory Checks has — tap to talk
  // where speech recognition exists; in the in-app view the
  // tap focuses the bar and its placeholder switches to
  // "Activate mic on keyboard (bottom right)". The matching
  // recipes already populate under the bar, live as each
  // word lands.
  const recipeVoice = useVoiceSearch({
    onText: (text) => onSearchChange(text),
  });
  // Nothing is listed until the user searches: matches come from the
  // Meal List's recipes (allMeals), partial-name matched.
  const shown = searching
    ? allMeals.filter((m) => m.mealName.toLowerCase().includes(query))
    : [];
  const panelId = "shop-group-recipe-needs";
  return (
    <section className="mt-2">
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={panelId}
        aria-label={`${collapsed ? "Expand" : "Collapse"} Recipe Needs section`}
        onClick={onToggleSection}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left"
        style={{
          backgroundColor: "var(--accent-soft)",
          border: "2px solid var(--accent)",
        }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <SectionChevron collapsed={collapsed} />
          <span
            className="font-bold text-[var(--text)]"
            style={{
              fontSize: `${GROUP_TITLE_FONT_SIZE}px`,
              lineHeight: 1.2,
            }}
          >
            Recipe Needs
          </span>
        </span>
      </button>
      {!collapsed && (
        <div
          id={panelId}
          className="mt-1.5 overflow-hidden rounded-2xl"
          style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        >
          <div className="px-3 pt-3">
            <label className="sr-only" htmlFor="recipe-needs-search">
              Search for a recipe
            </label>
            <div className="flex items-stretch gap-2">
              <input
                ref={recipeVoice.inputRef}
                id="recipe-needs-search"
                type="search"
                value={search}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  recipeVoice.clearHint();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    onSearchChange("");
                    recipeVoice.clearHint();
                  }
                }}
                placeholder={recipeVoice.placeholder(
                  "Search for a recipe…",
                )}
                className="no-callout min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-sm text-[var(--text)]"
              />
              <VoiceMicButton
                listening={recipeVoice.listening}
                onToggle={recipeVoice.toggle}
                subject="a recipe name"
              />
            </div>
            <VoiceSearchStatus
              listening={recipeVoice.listening}
              note={recipeVoice.note}
            />
          </div>
          {shown.length === 0 ? (
            <p className="px-3 py-3 text-sm text-[var(--dim)]">
              {searching
                ? `No recipe matches “${search.trim()}”.`
                : "Search for a recipe to see what it needs."}
            </p>
          ) : (
            <div className="divide-y">
              {shown.map((meal) => (
                <RecipeNeedsSubsection
                  key={meal.mealId}
                  meal={meal}
                  rechecking={recheckingMealId === meal.mealId}
                  onRecheck={() => onRecheck(meal)}
                  onToggleNeed={onToggleNeed}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function ShoppingTab() {
  const queryClient = useQueryClient();
  // Display preferences are REMEMBERED (Derek, 2026-11-22: the
  // app opens with the settings put in place applied): the
  // By section / By store view and the per-section Hide
  // purchased choices persist in localStorage, in the same
  // style as the Day/Night mode (themeMode.ts), and are read
  // back on launch. (The collapsible groups below are the one
  // deliberate exception — they start collapsed on launch by
  // design, and the low-stock selection is a transient
  // in-progress selection, not a preference.)
  const [view, setView] = useState<"section" | "store">(() => {
    try {
      return window.localStorage.getItem("hitbit-shopping-view") ===
        "store"
        ? "store"
        : "section";
    } catch {
      return "section";
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("hitbit-shopping-view", view);
    } catch {
      // Storage unavailable: the choice still applies this session.
    }
  }, [view]);
  // "Hide purchased" lives inside the purchasable sections'
  // dropdowns now (Derek, 2026-11-22): the Shopping List and
  // Membership Alternatives sections each carry their own
  // checkbox under their title, above their items, and each
  // hides only its own confirmed purchases. The state tracks
  // which section group keys ("section:out" /
  // "section:membership") have it on — and it is remembered
  // across launches (localStorage, above).
  const [hidePurchasedSections, setHidePurchasedSections] = useState<
    ReadonlySet<string>
  >(() => {
    try {
      const raw = window.localStorage.getItem(
        "hitbit-shopping-hide-purchased",
      );
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(
            parsed.filter(
              (x): x is string => typeof x === "string",
            ),
          );
        }
      }
    } catch {
      // Unreadable stored value: start with nothing hidden.
    }
    return new Set();
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "hitbit-shopping-hide-purchased",
        JSON.stringify([...hidePurchasedSections]),
      );
    } catch {
      // Storage unavailable: the choice still applies this session.
    }
  }, [hidePurchasedSections]);
  const toggleHidePurchased = (key: string) =>
    setHidePurchasedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  // Low Stock on Sale Now selection (Derek, 2026-11-22): the
  // section's "Add all" banner pill is gone; instead each
  // addable low-stock row carries a selection checkbox, the
  // dropdown's top bar carries Select all and Add to shopping
  // list buttons, and Add sends exactly the selected items.
  // The state holds the selected item NAMES (the upgrade
  // actions key on names). View-local state only.
  const [lowStockSelected, setLowStockSelected] = useState<
    ReadonlySet<string>
  >(new Set());
  const toggleLowStockSelect = (name: string) =>
    setLowStockSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  // Collapsible groups start COLLAPSED when the app launches —
  // every By section group (Out of Stock, Low Stock on Sale Now,
  // Membership Alternatives, Recipe Needs) and every By store
  // group. The state tracks which groups the user has EXPANDED;
  // tapping a group header toggles just that group. View-local
  // state only — no data changes, and it resets on relaunch.
  // The one exception (Derek, 2026-11-24): the Sales by Store
  // panel starts EXPANDED on open, so its key is seeded into
  // the initial set; the user can still collapse it by tapping
  // its header as usual.
  const [expandedSections, setExpandedSections] = useState<
    ReadonlySet<string>
  >(new Set(["sales-by-store"]));
  const toggleSection = (key: string) =>
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  // Dashboard jump-to-section (Derek, 2026-11-28): the
  // pending shoppingNav request state lives here; its
  // consumption effects sit just below the list query.
  // An on-demand sale search (Derek, 2026-11-22) is a fresh
  // search of Flipp and the wider internet for the current
  // price / sale status of every item on the list, between
  // the recurring scheduled updates. It is started from the
  // Refresh button in HIT Settings (Sale Search Area — the
  // button moved there from this header on 2026-11-27). The
  // run's state comes back on getList (saleSearch): the tab
  // polls while it says "running", and the run completing —
  // not any sheet re-read — is what ends the run and advances
  // the Updated stamp (shown beside the Settings Refresh
  // button). A failed run carries its real reason, posted to
  // the Sales by Store header's notification bell (the status
  // log below); a run whose task never reports back is
  // settled to failed server-side, so there is no silent
  // timeout anymore.
  const list = useQuery({
    queryKey: ["list"],
    queryFn: () => api.getList({}),
    // Poll while a sale search is running so its landing (or
    // its failure) shows up on its own — and while any Out of
    // Stock item's quick flyer scan is running, so its price
    // (or its membership alternative) lands on its own too.
    refetchInterval: (query) =>
      query.state.data?.saleSearch?.status === "running" ||
      (query.state.data?.items ?? []).some(
        (i) => i.flyerScan?.status === "running",
      )
        ? 4000
        : false,
  });

  // Dashboard jump-to-section consumption (Derek,
  // 2026-11-28): a pending shoppingNav request (the
  // Dashboard's Out of stock / Running low rows) is consumed
  // once the list data is in — the view switches to By
  // section, the target section expands, and the scroll
  // effect lands on it. The target is remembered in a ref so
  // the scroll can wait for the section to render expanded;
  // an empty section renders no group, in which case the
  // tab itself is the landing and the target simply never
  // matches an element.
  const pendingShoppingSection = useShoppingSectionRequest();
  const shoppingScrollTargetRef =
    useRef<ShoppingSectionTarget | null>(null);
  useEffect(() => {
    if (!pendingShoppingSection || !list.data) return;
    shoppingScrollTargetRef.current = pendingShoppingSection;
    setView("section");
    setExpandedSections((prev) => {
      const key = `section:${pendingShoppingSection}`;
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    clearShoppingSectionRequest();
  }, [pendingShoppingSection, list.data]);
  useEffect(() => {
    const target = shoppingScrollTargetRef.current;
    if (!target || view !== "section") return;
    if (!expandedSections.has(`section:${target}`)) return;
    const el = document.getElementById(shoppingSectionDomId(target));
    if (!el) return;
    shoppingScrollTargetRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [view, expandedSections, list.data]);

  const saleSearch = list.data?.saleSearch ?? null;
  const searchRunning = saleSearch?.status === "running";
  // Status updates post to the notification bell in the Sales
  // by Store header (Derek, 2026-11-23): every finished or
  // failed sale search appends one entry to this log (newest
  // first, last five kept) instead of printing a note under
  // the header. (A Refresh that couldn't start reports inside
  // Settings, where the button now lives.) The bell carries
  // an unseen dot until its popup is opened.
  // View-local state: the log starts empty on relaunch and
  // the finished-run effect below re-posts the latest run's
  // outcome, so the bell always holds the most recent update.
  // READ STATE PERSISTS (Derek, 2026-11-24): the finishedAt
  // of the latest run the user has read in the bell is kept
  // in localStorage (the same remembered-preference pattern
  // as the view / Hide purchased choices above). On relaunch
  // the effect still re-posts that run's outcome — the popup
  // keeps listing it — but if its finishedAt matches the
  // stored one it is posted already-seen, so the dot does
  // NOT come back for an update already read. A later run
  // carries a new finishedAt, which no longer matches, so
  // its entry posts unseen and the dot lights again.
  const BELL_SEEN_RUN_KEY = "hitbit-shopping-bell-seen-run";
  const seenRunRef = useRef<string | null>((() => {
    try {
      return window.localStorage.getItem(BELL_SEEN_RUN_KEY);
    } catch {
      return null;
    }
  })());
  const [statusLog, setStatusLog] = useState<StatusEntry[]>([]);
  const statusIdRef = useRef(0);
  const [seenStatusId, setSeenStatusId] = useState(0);
  const pushStatus = (
    kind: StatusEntry["kind"],
    text: string,
    at: string,
    runFinishedAt?: string | null,
  ): number => {
    statusIdRef.current += 1;
    const entry: StatusEntry = {
      id: statusIdRef.current,
      kind,
      text,
      at,
      runFinishedAt: runFinishedAt ?? null,
    };
    setStatusLog((prev) => [entry, ...prev].slice(0, 5));
    return entry.id;
  };
  // Opening the bell marks the updates seen (StatusBellButton
  // calls this on open, on close, and on dismissal): the
  // in-session seen id advances as before, and the latest
  // run's finishedAt is stored, so the read state survives a
  // relaunch instead of the dot returning for the same run.
  const markStatusSeen = () => {
    setSeenStatusId(statusIdRef.current);
    const latestRun =
      saleSearch?.finishedAt ??
      statusLog.find((e) => e.runFinishedAt)?.runFinishedAt ??
      null;
    if (latestRun) {
      seenRunRef.current = latestRun;
      try {
        window.localStorage.setItem(BELL_SEEN_RUN_KEY, latestRun);
      } catch {
        // Storage unavailable: the read state still applies
        // this session via seenStatusId above.
      }
    }
  };
  // The last finished run this tab has already reported, so the
  // done / failed updates post once per run, not on every poll.
  const reportedRunRef = useRef<string | null>(null);

  useEffect(() => {
    if (!saleSearch || !saleSearch.finishedAt) return;
    if (saleSearch.status !== "done" && saleSearch.status !== "failed")
      return;
    if (reportedRunRef.current === saleSearch.finishedAt) return;
    reportedRunRef.current = saleSearch.finishedAt;
    // Both views update on a search's completion (Derek,
    // 2026-11-22): the By section groups, the By store groups
    // and the Sales by Store header counts ALL derive from
    // this one query's items (the groups and storeCounts
    // memos below read the same `items` array — there is no
    // separate store-view cache or snapshot). Re-reading the
    // list the moment a run is first seen finished makes that
    // guarantee explicit rather than resting it on whichever
    // poll response carried the status flip: every view
    // re-renders from the same post-search rows, so no stale
    // store grouping, price or sale row can survive a search
    // in either view — whether the run was started by the
    // Refresh button in Settings or by the daily scheduled
    // refresh.
    void queryClient.invalidateQueries({ queryKey: ["list"] });
    // A run the user already read in the bell (its finishedAt
    // is the persisted seen marker) posts already-seen, so a
    // relaunch never brings its dot back; any other run posts
    // unseen as usual.
    const alreadyRead = seenRunRef.current === saleSearch.finishedAt;
    if (saleSearch.status === "done") {
      const updated = saleSearch.updatedCount ?? 0;
      const searched = saleSearch.searchedCount ?? 0;
      const entryId = pushStatus(
        "done",
        updated > 0
          ? `Sale search finished — ${updated} ${updated === 1 ? "price" : "prices"} updated from Flipp and the web.`
          : searched > 0
            ? "Sale search finished — no price changes this time."
            : "Sale search finished.",
        fmtDateTimeDMY(saleSearch.finishedAt),
        saleSearch.finishedAt,
      );
      if (alreadyRead) setSeenStatusId(entryId);
    } else {
      const entryId = pushStatus(
        "failed",
        `Sale search failed — ${saleSearch.error ?? "The sale search failed before it could finish."}`,
        fmtDateTimeDMY(saleSearch.finishedAt),
        saleSearch.finishedAt,
      );
      if (alreadyRead) setSeenStatusId(entryId);
    }
  }, [saleSearch]);

  // Quick flyer scans (Derek, 2026-11-28): an item that goes
  // onto the list out of stock gets a scan of just that item
  // against the current flyer update — the server starts it
  // itself the moment the count hits zero. An item that was
  // already at zero before the scan existed (or whose run-out
  // the trigger didn't see) carries no scan state on its row;
  // the tab asks for its scan here, once per item per visit —
  // the server declines politely when a scan is already
  // running or already done for this out-of-stock episode, so
  // the ask is safe to repeat on the next visit. (The same
  // trigger pattern as the recipe-needs price checks below.)
  // A failed start is not surfaced as a page notice: the
  // scan's state lands on the item's row instead, where the
  // failure's reason shows.
  const scanOutOfStock = useMutation({
    mutationFn: async (args: { item: string }) =>
      await api.scanOutOfStockItem(args),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["list"] }),
    onError: () => {},
  });
  const triggeredScanRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!list.data) return;
    for (const item of list.data.items) {
      if (canonicalSection(item.section) !== "out") continue;
      if (item.flyerScan) continue;
      const nameKey = item.item.trim().toLowerCase();
      if (triggeredScanRef.current.has(nameKey)) continue;
      triggeredScanRef.current.add(nameKey);
      scanOutOfStock.mutate({ item: item.item });
    }
    // scanOutOfStock is a stable mutation object; the guard
    // ref above keeps this from looping.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data]);

  const toggle = useMutation({
    mutationFn: async (item: Item) =>
      await api.setChecked({ key: item.key, checked: !item.checked }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["list"] }),
  });

  // Low Stock on Sale Now → Shopping List upgrades (Derek,
  // 2026-11-22): a row's "Add to shopping list" records the
  // upgrade server-side; getList then shows the item on the
  // main Shopping List as a copy of its low-stock row, sale
  // price and store carried over. In the Low Stock section's
  // own dropdown the rows are selected by checkbox instead
  // and the section's Add to shopping list button sends the
  // selected names through upgradeAll (the old banner "Add
  // all" pill is gone).
  // After either one, a message with an Undo option appears
  // (upgradeUndo below): it carries the exact item names that
  // tap added, so one tap on Undo deletes precisely those
  // upgrade records — the accident recovery for a bulk add
  // tap, without disturbing upgrades that were already there.
  const [upgradeUndo, setUpgradeUndo] = useState<{
    text: string;
    items: string[];
  } | null>(null);
  // The post-"Purchased all" message with Undo (Derek,
  // 2026-11-22), parallel to upgradeUndo above: it carries the
  // exact purchase-log ids that tap recorded, so one tap on
  // Undo reverses precisely those purchases — no others.
  const [purchaseAllUndo, setPurchaseAllUndo] = useState<{
    text: string;
    ids: number[];
  } | null>(null);
  const upgradeItem = useMutation({
    mutationFn: async (item: Item) =>
      await api.upgradeLowStockItem({ item: item.item }),
    onSuccess: (_res, item) => {
      setUpgradeUndo({
        text: `${item.item} added to the shopping list.`,
        items: [item.item],
      });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
  });
  const upgradeAll = useMutation({
    mutationFn: async (names: string[]) =>
      await api.upgradeAllLowStockItems({ items: names }),
    onSuccess: (res, names) => {
      if (res.added > 0) {
        setUpgradeUndo({
          text: `Added ${res.added} ${res.added === 1 ? "item" : "items"} to the shopping list.`,
          items: names,
        });
      }
      // The sent items leave the selection (Derek,
      // 2026-11-22): they're on the shopping list now, so
      // their checkboxes clear with the add.
      setLowStockSelected((prev) => {
        const next = new Set(prev);
        for (const name of names) next.delete(name);
        return next;
      });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
  });

  // ---- Recipe needs ---------------------------------------------------
  // Derived from the Meal Planner's meals + the HIT List: one
  // "Recipe Needs" section (By section view, under Membership
  // Alternatives) lists nothing by default; its search bar surfaces
  // matching recipes' subsections, covered ones included. When needs
  // show up without a fresh price, a
  // quick price check starts on its own (the server only re-checks
  // what's actually stale); while any price is pending the query
  // polls for the result.
  const [needsSearch, setNeedsSearch] = useState("");
  const needsQuery = useQuery({
    queryKey: ["recipe-needs"],
    queryFn: () => api.getRecipeNeeds({}),
    refetchInterval: (q) =>
      q.state.data?.meals.some((m) =>
        m.entries.some((e) => e.price?.status === "pending"),
      )
        ? 4000
        : false,
  });
  const needsMeals = (needsQuery.data?.meals ?? []).filter((m) =>
    m.entries.some((e) => e.status !== "covered"),
  );

  const checkNeeds = useMutation({
    mutationFn: async (args: { mealId: number; force?: boolean }) =>
      await api.checkRecipeNeeds({
        mealId: args.mealId,
        force: args.force,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["recipe-needs"] }),
  });
  const triggeredNeedsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!needsQuery.data) return;
    const WEEK_MS = 7 * 86_400_000;
    const DAY_MS = 86_400_000;
    for (const m of needsQuery.data.meals) {
      const mealNeeds = m.entries.filter((e) => e.status !== "covered");
      if (mealNeeds.length === 0) continue;
      const anyStale = mealNeeds.some((e) => {
        const p = e.price;
        if (!p) return true;
        if (p.status === "pending") return false;
        if (!p.checkedAt) return true;
        const age = Date.now() - new Date(p.checkedAt).getTime();
        return p.status === "failed" ? age > DAY_MS : age > WEEK_MS;
      });
      if (!anyStale) continue;
      const signature = `${m.mealId}|${mealNeeds.map((e) => e.name).join("|")}`;
      if (triggeredNeedsRef.current.has(signature)) continue;
      triggeredNeedsRef.current.add(signature);
      checkNeeds.mutate({ mealId: m.mealId });
    }
    // checkNeeds is a stable mutation object; the guard ref above
    // keeps this from looping.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsQuery.data]);

  const toggleNeed = useMutation({
    mutationFn: async (args: {
      mealId: number;
      ingredient: string;
      checked: boolean;
    }) => await api.setRecipeNeedChecked(args),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["recipe-needs"] }),
  });

  const allNeedsMeals = needsQuery.data?.meals ?? [];
  const needsSection =
    view === "section" && allNeedsMeals.length > 0 ? (
      <RecipeNeedsSection
        allMeals={allNeedsMeals}
        collapsed={!expandedSections.has("recipe-needs")}
        search={needsSearch}
        recheckingMealId={
          checkNeeds.isPending
            ? (checkNeeds.variables?.mealId ?? null)
            : null
        }
        onToggleSection={() => toggleSection("recipe-needs")}
        onSearchChange={setNeedsSearch}
        onRecheck={(meal) =>
          checkNeeds.mutate({ mealId: meal.mealId, force: true })
        }
        onToggleNeed={(m, entry) =>
          toggleNeed.mutate({
            mealId: m.mealId,
            ingredient: entry.name,
            checked: !entry.checked,
          })
        }
      />
    ) : null;

  // ---- Purchased confirmations --------------------------------------
  // Two-step purchase, like a two-factor check: striking an item off
  // the list changes nothing in the inventory. A struck-off item
  // grows a −/+ quantity counter beside its name and a "Purchased"
  // button beside its price, right on its row. Tapping Purchased
  // opens a popup window asking how many were bought (Alpha 0.91):
  // the quantity starts at the row's counter value — the quantity
  // the row calls for, or 1 when it was never adjusted — and only
  // CONFIRMING the popup records a pending +quantity stock
  // adjustment for the HIT List item it matches. Cancelling the
  // popup changes nothing. Once confirmed, the button flips to a
  // disabled "Purchased ✓", and the confirmation survives
  // un-striking and re-striking the item, so it can't be recorded
  // twice. The sheet itself is read-only — the auto-scan writes
  // the adjustments to it later; the app's stock counts include
  // them right away.
  // (This inventory read also feeds the Membership Alternatives
  // banner's ⓘ list — see membershipStores.
  // The Shopping List banner's count and ⓘ list come from the
  // section's own rows.)
  const hit = useQuery({
    queryKey: ["hit"],
    queryFn: () => fetchFullHitList(),
  });
  const [quantities, setQuantities] = useState<Record<string, number>>(
    {},
  );
  const [confirmNote, setConfirmNote] = useState<string | null>(null);
  // The Purchased quantity popup: the item awaiting confirmation
  // and the quantity typed/stepped inside the popup.
  const [purchasePrompt, setPurchasePrompt] = useState<Item | null>(
    null,
  );
  const [promptQty, setPromptQty] = useState(1);
  // The one surviving section-banner ⓘ popup (the Membership
  // Alternatives membership stores, Alpha 0.97) is
  // self-contained — see BannerInfoButton. The Shopping List
  // banner's ⓘ (Alpha 0.99) was removed with the other section
  // headers' info buttons (Derek, 2026-11-22).

  const hitNameByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of hit.data?.items ?? []) {
      map.set(i.item.trim().toLowerCase(), i.item);
    }
    return map;
  }, [hit.data]);

  // Each HIT List item's live stock count (the inventory's
  // effective stock — sheet count plus in-app adjustments), by
  // lowercased name. An upgraded item's bracket beside its name
  // on the Shopping List shows this count (Derek, 2026-11-22),
  // so the bracket moves as the count changes; a row whose item
  // isn't matched yet falls back to its own stock figure.
  const hitStockByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of hit.data?.items ?? []) {
      map.set(i.item.trim().toLowerCase(), i.stock);
    }
    return map;
  }, [hit.data]);

  // Remove a purchased item from the list (Derek, 2026-11-22):
  // the row's Remove button clears the bought item off the list
  // through removeListItem; the purchase stands in the inventory.
  const removeItem = useMutation({
    mutationFn: async (item: Item) =>
      await api.removeListItem({ item: item.item }),
    onSuccess: (_res, item) => {
      setConfirmNote(`${item.item} removed from the list.`);
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () =>
      setConfirmNote("That item couldn't be removed. Try again."),
  });

  // Low-stock upgrade removal (Derek, 2026-11-22): the way
  // back off the Shopping List for items that got there by an
  // upgrade from Low stock on sale now. Each path deletes only
  // low_stock_upgrades records — the items stay in Low stock
  // on sale now, and inventory and check-off state are never
  // touched.
  // - removeUpgrade: one row's Remove control.
  // - undoUpgrade: the Undo on the post-Add message, removing
  //   exactly the records that Add / Add all tap created.
  // (The bulk "Remove all added from Low stock on sale" button
  // was removed at Derek's request, 2026-11-22; the per-item
  // Remove and the Undo above are the ways back off the list.)
  const removeUpgrade = useMutation({
    mutationFn: async (item: Item) =>
      await api.removeLowStockUpgrade({ item: item.item }),
    onSuccess: (_res, item) => {
      setUpgradeUndo(null);
      setConfirmNote(
        `${item.item} removed from the shopping list — it's still in Low stock on sale now.`,
      );
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () =>
      setConfirmNote("That item couldn't be removed. Try again."),
  });
  const undoUpgrade = useMutation({
    mutationFn: async (names: string[]) =>
      await api.removeLowStockUpgrades({ items: names }),
    onSuccess: (res) => {
      setUpgradeUndo(null);
      setConfirmNote(
        res.removed > 0
          ? `Undone — ${res.removed} ${res.removed === 1 ? "item" : "items"} taken back off the shopping list.`
          : "Nothing to undo.",
      );
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () =>
      setConfirmNote("Undo couldn't be completed. Try again."),
  });

  // Purchased all (Derek, 2026-11-22): the button in each
  // purchasable section's Hide purchased row marks every
  // unpurchased item in that section as purchased in one tap
  // — each at the quantity its row's counter currently shows,
  // the same default the row's own Purchased popup starts
  // from — through the server's batch action, which runs the
  // very same confirmation path as a single row's Purchased
  // tap (strike-off, +quantity stock adjustment, Purchased ✓
  // stamp). Items with no HIT List match are left untouched
  // and named in the result. The Shopping List and Membership
  // Alternatives buttons both run through this mutation with
  // their own section's unpurchased items, so they share the
  // one confirmation path and the one Undo message below.
  // (The button started life as a banner pill; it moved into
  // the Hide purchased row later the same day.)
  const purchaseAll = useMutation({
    mutationFn: async (
      batch: { key: string; item: string; quantity: number }[],
    ) => await api.confirmPurchasedAll({ items: batch }),
    onSuccess: (res) => {
      if (res.purchased > 0) {
        setPurchaseAllUndo({
          text:
            `Marked ${res.purchased} ${res.purchased === 1 ? "item" : "items"} as purchased.` +
            (res.unmatched.length > 0
              ? ` ${res.unmatched.length} ${res.unmatched.length === 1 ? "item isn't" : "items aren't"} on the HIT List, so ${res.unmatched.length === 1 ? "it wasn't" : "they weren't"} marked.`
              : ""),
          ids: res.purchaseIds,
        });
      } else if (res.unmatched.length > 0) {
        setConfirmNote(
          "None of those items are on the HIT List, so nothing was marked as purchased.",
        );
      } else {
        setConfirmNote("Everything on the list was already purchased.");
      }
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () =>
      setConfirmNote("Purchased all couldn't be saved. Try again."),
  });
  const undoPurchaseAll = useMutation({
    mutationFn: async (ids: number[]) =>
      await api.undoPurchasedAll({ ids }),
    onSuccess: (res) => {
      setPurchaseAllUndo(null);
      setConfirmNote(
        res.undone > 0
          ? `Undone — ${res.undone} ${res.undone === 1 ? "item is" : "items are"} back on the list to get.`
          : "Nothing to undo.",
      );
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () =>
      setConfirmNote("Undo couldn't be completed. Try again."),
  });

  const confirmPurchase = useMutation({
    mutationFn: async (args: { item: Item; quantity: number }) =>
      await api.confirmPurchased({
        key: args.item.key,
        item: args.item.item,
        quantity: args.quantity,
      }),
    onSuccess: (res, args) => {
      const { item } = args;
      setPurchasePrompt(null);
      if (res.recorded) {
        setConfirmNote(
          `${item.item} × ${args.quantity} added to the inventory — counts are updated here now.`,
        );
        setQuantities((prev) => {
          const next = { ...prev };
          delete next[item.key];
          return next;
        });
      } else if (res.alreadyConfirmed) {
        setConfirmNote(
          `${item.item} was already confirmed — it wasn't added twice.`,
        );
      } else {
        setConfirmNote(
          `${item.item} isn't on the HIT List, so it wasn't added to the inventory.`,
        );
      }
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () =>
      setConfirmNote("That purchase couldn't be saved. Try again."),
  });

  // Escape closes the quantity popup under the same guard as its
  // backdrop (Beta 0.04, audit #6): only while nothing is pending.
  useEffect(() => {
    if (!purchasePrompt) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !confirmPurchase.isPending)
        setPurchasePrompt(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [purchasePrompt, confirmPurchase.isPending]);

  const items = list.data?.items ?? [];
  // Grouping starts from the full list: "Hide purchased" is a
  // per-section filter now (applied in the groups memo below) —
  // a section whose own checkbox is on hides only its CONFIRMED
  // purchases (Purchased ✓); an item merely struck off but not
  // yet confirmed stays visible — it still needs its Purchased
  // tap.
  const visible = items;
  // Which items are on the main Shopping List (the Out of Stock
  // section — a sheet row there, or an upgraded low-stock copy),
  // and which Low Stock on Sale Now items can still be added to
  // it. A low-stock row whose name is already on the list shows
  // "On the shopping list" instead of its Add button (see
  // ItemRow), so an item is never added twice. Computed from
  // the full list, not the purchased-filtered view: an item
  // hidden by "Hide purchased" is still on the list.
  const shoppingListNames = useMemo(
    () =>
      new Set(
        items
          .filter((i) => canonicalSection(i.section) === "out")
          .map((i) => i.item.trim().toLowerCase()),
      ),
    [items],
  );
  const lowStockAddable = useMemo(
    () =>
      items.filter(
        (i) =>
          canonicalSection(i.section) === "low" &&
          !shoppingListNames.has(i.item.trim().toLowerCase()),
      ),
    [items, shoppingListNames],
  );
  // The selected low-stock items that can still be added —
  // the selection intersected with what's addable right now,
  // so a stale name (already added, or gone from the list)
  // never gets sent. The Low Stock dropdown's top bar reads
  // these: Select all fills the selection with every addable
  // name; Add to shopping list sends exactly these names.
  const lowStockSelectedAddable = useMemo(
    () => lowStockAddable.filter((i) => lowStockSelected.has(i.item)),
    [lowStockAddable, lowStockSelected],
  );
  const lowStockAllSelected =
    lowStockAddable.length > 0 &&
    lowStockSelectedAddable.length === lowStockAddable.length;
  // The Shopping List section's unpurchased items — the ones
  // the banner's "Purchased all" pill (Derek, 2026-11-22) marks
  // as purchased in one tap. Unpurchased has the app's one
  // meaning: not settled via the Purchased confirmation
  // (restocked). Computed from the full list, not the
  // purchased-filtered view, matching the banner's own count.
  // The pill shows only while this is non-empty.
  const shoppingListUnpurchased = useMemo(
    () =>
      items.filter(
        (i) => canonicalSection(i.section) === "out" && !i.restocked,
      ),
    [items],
  );
  // The Membership Alternatives section's unpurchased items —
  // the ones that banner's "Purchased all" pill (Derek,
  // 2026-11-22) marks as purchased in one tap, through the
  // same purchaseAll mutation and Undo message as the
  // Shopping List pill. Same meaning of unpurchased (not
  // restocked), computed from the full list. The pill shows
  // only while this is non-empty.
  const membershipUnpurchased = useMemo(
    () =>
      items.filter(
        (i) =>
          canonicalSection(i.section) === "membership" && !i.restocked,
      ),
    [items],
  );
  // Header: every store on the list with how many items are at it,
  // under the title "Sales by Store". Counts cover the whole list
  // (checked-off items included) — the out-of-stock count now lives
  // on the HIT List tab. Items with no buy-at store yet don't appear
  // in the header at all.
  // The panel is COMPACT (Derek, 2026-11-22): it used to be locked
  // at 132px with the store rows stretched (flex-1) to fill it,
  // which left a short store list looking far too spread out. The
  // rows now sit at their natural height with slim vertical
  // padding and the panel wraps them — it is exactly as tall as
  // the title row plus the rows it holds, no taller. The
  // font-shrink logic below stays as a compactness aid for long
  // lists: past the baseline row count the store fonts scale down
  // proportionally (never below the app's 13px text floor — audit
  // fix, 2026-11-26), so a long list stays tight instead of
  // sprawling.
  const STORE_HEADER_BASE_ROWS = 4;
  const storeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (!item.buyAt) continue;
      const store = item.buyAt;
      counts.set(store, (counts.get(store) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([store, count]) => ({ store, count }))
      .sort(
        (a, b) => b.count - a.count || a.store.localeCompare(b.store),
      );
  }, [items]);

  // Font scale for the header: full size (16px / 14px) up to the
  // baseline 4 row units, then proportionally smaller as the
  // content grows, keeping a long store list compact — floored
  // at the app's 13px text floor (audit fix, 2026-11-26; the
  // floor used to be 10px, so a long store list now stays
  // legible and the panel simply grows a little taller instead).
  // The "Sales by Store" title counts as one row unit, so the
  // store fonts shrink a step sooner than they otherwise would.
  const storeHeaderUnits = storeCounts.length + 1;
  const storeHeaderScale =
    storeHeaderUnits > STORE_HEADER_BASE_ROWS
      ? STORE_HEADER_BASE_ROWS / storeHeaderUnits
      : 1;
  const storeNameFontSize = Math.max(13, 16 * storeHeaderScale);
  const storeCountFontSize = Math.max(13, 14 * storeHeaderScale);

  // The household's membership stores, listed by name in the
  // Membership Alternatives banner's ⓘ popup: EVERY membership
  // store represented in the HIT List inventory — the distinct
  // membership stores (MEMBERSHIP_STORES) among the inventory
  // items' usual stores, in canonical order — whether or not an
  // alternative for that store happens to be on the Shopping List
  // right now. (For this household: Costco and Amazon, since
  // Amazon items are tracked in the inventory too.) While the
  // inventory hasn't loaded, or holds no membership-store items,
  // fall back to the usual stores of the items sitting in the
  // Membership Alternatives section, as before. Empty only when
  // neither source names a store, in which case the popup says
  // "No stores". (This list fed the banner's title count until
  // 2026-11-27; the title now counts the dropdown's items.)
  const membershipStores = useMemo(() => {
    const inventoryStores = new Set(
      (hit.data?.items ?? []).map((i) => i.store.trim().toLowerCase()),
    );
    const fromInventory = MEMBERSHIP_STORES.filter((s) =>
      inventoryStores.has(s.toLowerCase()),
    );
    if (fromInventory.length > 0) return fromInventory;
    const stores: string[] = [];
    for (const item of items) {
      if (canonicalSection(item.section) !== "membership") continue;
      const store = item.usualStore.trim();
      if (store && !stores.includes(store)) stores.push(store);
    }
    return stores;
  }, [hit.data, items]);

  const groups = useMemo(() => {
    if (view === "store") {
      const byStore = new Map<string, Item[]>();
      // Items with no buy-at store yet get their own group at the
      // end (Beta 0.05, audit #7) instead of vanishing from this
      // view, so every row appears somewhere and the per-store
      // counts plus this group sum to the list total.
      const noStoreItems: Item[] = [];
      for (const item of visible) {
        if (!item.buyAt) {
          noStoreItems.push(item);
          continue;
        }
        const store = item.buyAt;
        const arr = byStore.get(store) ?? [];
        arr.push(item);
        byStore.set(store, arr);
      }
      const storeGroup = (title: string, groupItems: Item[], key: string) => {
        // "To get" has ONE meaning app-wide (Beta 0.02, audit #2):
        // unpurchased — not settled via the Purchased confirmation
        // (restocked), matching the Shopping List banner's count.
        // A struck-but-not-Purchased row still counts as to get.
        const remaining = groupItems.filter((i) => !i.restocked);
        return {
          key,
          title,
          titleFontSize: null,
          // Plain count only — no descriptive text beside the
          // store name: how many items are still to get at this
          // store, or the plain item count when all are purchased.
          countLabel:
            remaining.length > 0
              ? `${remaining.length} to get`
              : `${groupItems.length}`,
          items: groupItems,
          showStore: false,
          membership: false,
          infoNames: null as string[] | null,
          infoEmptyText: "",
          infoAriaLabel: "",
          collapsible: true,
          // Store groups never carry a Hide purchased checkbox —
          // it lives only in the two purchasable section
          // dropdowns (see the section branch below).
          hidePurchasedControl: false,
          hidePurchasedOn: false,
        };
      };
      const storeGroups = Array.from(byStore.entries()).map(
        ([title, groupItems]) =>
          storeGroup(title, groupItems, `store:${title}`),
      );
      if (noStoreItems.length > 0) {
        storeGroups.push(
          storeGroup("No store yet", noStoreItems, "store:__none__"),
        );
      }
      return storeGroups;
    }
    // By section: group by canonical section (matched by meaning —
    // see canonicalSection), displayed under the current titles.
    const sectionGroups = SECTION_DEFS.map((def) => {
      const allGroupItems = visible.filter(
        (i) => canonicalSection(i.section) === def.id,
      );
      // This section's own "Hide purchased" checkbox (the
      // Shopping List and Membership Alternatives sections
      // only): while it is on, the section's confirmed
      // purchases drop out of its own list — no other section
      // is affected.
      const hideHere =
        (def.id === "out" || def.id === "membership") &&
        hidePurchasedSections.has(`section:${def.id}`);
      const groupItems = hideHere
        ? allGroupItems.filter((i) => !i.restocked)
        : allGroupItems;
      // Three banners carry a COUNT in their title, with the
      // counted names listed in the banner's ⓘ popup
      // (BannerInfoButton) — the one header spec app-wide
      // (Beta 0.05, audit #9): the Out of Stock section's title
      // is "Shopping List - N" (Alpha 0.99) and Low Stock on
      // Sale Now and Membership Alternatives follow the same
      // shape ("Low Stock on Sale Now - N", "Membership
      // Alternatives - N"), N in all three cases the number of
      // UNPURCHASED items in the section — items not settled
      // via the Purchased confirmation (restocked). (The
      // Membership Alternatives title carried the NUMBER of
      // the household's membership stores until 2026-11-27,
      // when Derek pointed out that number didn't match the
      // items in its dropdown; the membership stores are
      // still the ⓘ popup's list.) A
      // merely struck-off row still counts as unpurchased:
      // striking changes nothing until Purchased is confirmed
      // (update 92). Only the Membership Alternatives banner
      // still shows its counted names in an ⓘ popup (Derek,
      // 2026-11-22); the Shopping List and Low Stock banners
      // keep their counts in the title only. All three banner
      // titles auto-fit UP through AutoFitBannerTitle to the
      // largest size that keeps the whole title visible beside
      // the banner's pill: Low Stock and the Shopping List
      // start from lowStockTitleFontSize (the Shopping List
      // since its banner gained the Purchased all pill), and
      // Membership Alternatives starts from
      // membershipTitleFontSize since its banner gained its
      // own Purchased all pill (all Derek, 2026-11-22).
      const unpurchased =
        def.id === "out" || def.id === "low"
          ? groupItems.filter((i) => !i.restocked)
          : groupItems;
      const title =
        def.id === "out"
          ? `Shopping List - ${unpurchased.length}`
          : def.id === "low"
            ? `Low Stock on Sale Now - ${unpurchased.length}`
            : def.id === "membership"
              ? `Membership Alternatives - ${unpurchased.length}`
              : def.title;
      return {
        key: `section:${def.id}`,
        title,
        titleFontSize:
          def.id === "membership"
            ? membershipTitleFontSize(title.length)
            : def.id === "low" || def.id === "out"
              ? lowStockTitleFontSize(title.length)
              : null,
        // No count label on any section header: the Shopping List
        // section's count lives in its title ("Shopping List - N"),
        // so the old "N to get" label beside it was redundant and
        // was removed (Beta 0.01); the other sections carried
        // descriptive text only, so they show no label either.
        countLabel: null,
        items: groupItems,
        // The section's size BEFORE its Hide purchased filter,
        // so a section whose items are all purchased (and
        // hidden) still renders — its checkbox has to stay
        // reachable to turn the hiding back off.
        totalCount: allGroupItems.length,
        hidePurchasedControl:
          def.id === "out" || def.id === "membership",
        hidePurchasedOn: hideHere,
        showStore: true,
        membership: def.id === "membership",
        // A non-null infoNames also marks the group for the
        // count-banner layout above; since 2026-11-22 only the
        // Membership Alternatives banner actually renders the
        // ⓘ (with the membership stores as its names) — the
        // Shopping List and Low Stock values are layout markers
        // only now, their counts living in their titles alone.
        infoNames:
          def.id === "out" || def.id === "low"
            ? unpurchased.map((i) => i.item)
            : def.id === "membership"
              ? membershipStores
              : null,
        // The two ⓘ wordings are parallel (Beta 0.05, audit #1):
        // "Show the items in this section" / "No items" for the
        // item banners, "Show the stores in this section" /
        // "No stores" for Membership Alternatives.
        infoEmptyText:
          def.id === "membership" ? "No stores" : "No items",
        infoAriaLabel:
          def.id === "membership"
            ? "Show the stores in this section"
            : "Show the items in this section",
        collapsible: true,
      };
    }).filter((g) => g.totalCount > 0);
    // Fallback: rows whose section title matches no known section
    // keep their own title as a group, so a sheet rename can never
    // make rows disappear from this view.
    const knownTitles = new Set(
      visible
        .filter((i) => canonicalSection(i.section) !== null)
        .map((i) => i.section),
    );
    const extraTitles: string[] = [];
    for (const i of visible) {
      if (!knownTitles.has(i.section) && !extraTitles.includes(i.section)) {
        extraTitles.push(i.section);
      }
    }
    for (const title of extraTitles) {
      const extraItems = visible.filter((i) => i.section === title);
      sectionGroups.push({
        key: `section:extra:${title}`,
        title,
        titleFontSize: null,
        countLabel: null,
        items: extraItems,
        totalCount: extraItems.length,
        hidePurchasedControl: false,
        hidePurchasedOn: false,
        showStore: true,
        membership: false,
        infoNames: null as string[] | null,
        infoEmptyText: "",
        infoAriaLabel: "",
        collapsible: true,
      });
    }
    return sectionGroups;
  }, [view, visible, membershipStores, hidePurchasedSections]);

  // Sales by Store dropdown (Derek, 2026-11-22): the panel is a
  // collapsible section like the Shopping List groups below —
  // it rides the same expandedSections state under its own key,
  // and its title row (below) is the dropdown header that
  // toggles it. Since 2026-11-24 it starts EXPANDED on open
  // (its key is seeded into the initial expandedSections set
  // above); tapping the header still collapses it as usual.
  // The title row carries the toggle and the status bell; the
  // Refresh button and the Updated stamp that used to sit in
  // it moved into HIT Settings (Sale Search Area) on
  // 2026-11-27.
  // The header bell's unseen state: any log entry past the
  // last one the bell's popup has shown is unseen; an unseen
  // failure / couldn't-start entry makes the dot red.
  const unseenStatus = statusLog.some((e) => e.id > seenStatusId);
  const unseenStatusAlert = statusLog.some(
    (e) => e.id > seenStatusId && e.kind !== "done",
  );

  const salesByStoreKey = "sales-by-store";
  const salesByStoreCollapsed = !expandedSections.has(salesByStoreKey);
  const salesByStorePanelId = "shop-group-sales-by-store";

  return (
    <div>
      {/* Stores on this list */}
      <section className="pt-2">
        <div
          className="overflow-hidden rounded-2xl px-4 py-2"
          style={{
            backgroundColor: "var(--surface-alt)",
            color: "var(--text)",
          }}
        >
          <div className="flex flex-col">
            {/* Title row (Derek, 2026-11-22): the "Sales by
                Store" title and the status bell share this one
                row — the title at the left, the bell at the
                right end. The row still counts as the header's
                one title row unit for the store-font scaling.
                DROPDOWN (Derek, 2026-11-22, later): this row is
                also the panel's dropdown header, like the
                Shopping List section banners below — the
                chevron + title form the collapse toggle (same
                SectionChevron, same expandedSections state).
                The store rows (with their tightened spacing)
                collapse and expand under this header.
                STATUS BELL (Derek, 2026-11-23): the row's right
                end carries the notification bell — every status
                update for this page (a sale search finished or
                failed) posts to it as a tappable icon with an
                unseen dot, instead of printing as a note under
                the header. See StatusBellButton.
                REFRESH + STAMP MOVED (Derek, 2026-11-27): the
                Refresh button and the Updated stamp that used
                to share this row now live in HIT Settings,
                inside the Sale Search Area entry — Refresh runs
                the on-demand sale search from there, and the
                updated date shows beside it. The bell stays
                here beside the title. */}
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                aria-expanded={!salesByStoreCollapsed}
                aria-controls={salesByStorePanelId}
                aria-label={`${salesByStoreCollapsed ? "Expand" : "Collapse"} Sales by Store section`}
                onClick={() => toggleSection(salesByStoreKey)}
                // -my-2 py-2: the toggle's tappable area fills
                // the header row's full height, like the section
                // banner toggles below; the negative margins
                // cancel the extra padding in layout.
                className="-my-2 flex min-w-0 shrink-0 items-center gap-1 py-2 text-left"
              >
                <SectionChevron collapsed={salesByStoreCollapsed} />
                <span className="shrink-0 text-[15px] leading-tight font-bold whitespace-nowrap text-[var(--text)] underline">
                  Sales by Store
                </span>
              </button>
              {/* The bell sits at the row's right end
                  (ml-auto pushes it there): -mr-3 lets it sit
                  partly in the panel's right padding. The
                  Refresh button and the Updated stamp that
                  used to share this row moved into HIT
                  Settings (Sale Search Area) on 2026-11-27 —
                  the bell stays here beside the title. */}
              <span className="ml-auto -mr-3 inline-flex shrink-0 items-center">
                <StatusBellButton
                  entries={statusLog}
                  running={searchRunning}
                  unseen={unseenStatus}
                  unseenAlert={unseenStatusAlert}
                  onSeen={markStatusSeen}
                />
              </span>
            </div>
            {!salesByStoreCollapsed &&
              (storeCounts.length === 0 ? (
              <div id={salesByStorePanelId} className="mt-1 flex items-center">
                <p className="text-sm font-medium text-[var(--dim)]">
                  No stores yet — the list is empty.
                </p>
              </div>
            ) : (
              <ul id={salesByStorePanelId} className="mt-1 flex flex-col">
              {storeCounts.map(({ store, count }) => (
                <li
                  key={store}
                  className="flex items-center justify-between gap-3 py-0.5"
                >
                  <span
                    className="min-w-0 truncate font-semibold"
                    style={{
                      fontSize: `${storeNameFontSize}px`,
                      lineHeight: 1.25,
                    }}
                  >
                    {store}
                  </span>
                  <span
                    className="shrink-0 font-medium tabular-nums text-[var(--dim)]"
                    style={{
                      fontSize: `${storeCountFontSize}px`,
                      lineHeight: 1.25,
                    }}
                  >
                    {count} {count === 1 ? "item" : "items"}
                  </span>
                </li>
                ))}
              </ul>
              ))}
          </div>
        </div>
        {/* The updated stamp used to sit on its own row here,
            then in the Sales by Store title row beside the
            Refresh button; both moved into HIT Settings (Sale
            Search Area) on 2026-11-27. The status notes used
            to print here too — the "Sale search finished /
            failed" lines; they post to the notification bell
            in the title row (Derek, 2026-11-23), so nothing
            renders under the header anymore. */}
      </section>

      {/* View controls (Derek, 2026-11-22): this row holds the
          By section / By store toggle. ("Hide purchased" used
          to sit at this row's right end; it lives inside the
          Shopping List and Membership Alternatives dropdowns,
          under each section's own title.) The Generate recipe
          button and its generator panel sat beside the toggle
          here from 2026-11-27 until 2026-11-28, when Derek
          retired the separate generator from this tab: its
          strengths — the reserve rotation and matching from
          what's on hand — now live in the Suggested recipes
          (Recipe Swipe) flow instead. */}
      <section className="mt-2 flex items-center gap-1.5">
        <div
          className="flex shrink-0 rounded-full p-1"
          style={{ backgroundColor: "var(--surface)" }}
          role="group"
          aria-label="Group list by"
        >
          {(
            [
              ["section", "By section"],
              ["store", "By store"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className="whitespace-nowrap rounded-full px-2 py-1 text-[13px] font-bold"
              style={
                view === value
                  ? {
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }
                  : { color: "var(--dim)" }
              }
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {confirmNote && (
        <p className="mt-2 text-sm text-[var(--dim)]">{confirmNote}</p>
      )}

      {/* Post-upgrade message with Undo (Derek, 2026-11-22):
          after an Add from Low stock on sale now (a row's own
          button, or the section's Add to shopping list with
          its selected rows), this names what was added and
          offers a one-tap Undo that removes exactly those
          upgrade records. */}
      {upgradeUndo && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--dim)]">
          <span>{upgradeUndo.text}</span>
          <button
            type="button"
            aria-label="Undo adding the low stock items to the shopping list"
            disabled={undoUpgrade.isPending}
            onClick={() => undoUpgrade.mutate(upgradeUndo.items)}
            className="font-bold underline disabled:opacity-50"
            style={{ color: "var(--accent)" }}
          >
            {undoUpgrade.isPending ? "Undoing…" : "Undo"}
          </button>
          <button
            type="button"
            aria-label="Dismiss this message"
            onClick={() => setUpgradeUndo(null)}
            className="px-1 font-bold text-[var(--dim)]"
          >
            ✕
          </button>
        </p>
      )}

      {/* Post-"Purchased all" message with Undo (Derek,
          2026-11-22): after a Purchased all tap in a section's
          Hide purchased row, this names how many items were
          marked and offers a one-tap Undo that reverses
          exactly the purchases that tap recorded. */}
      {purchaseAllUndo && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--dim)]">
          <span>{purchaseAllUndo.text}</span>
          <button
            type="button"
            aria-label="Undo marking the items as purchased"
            disabled={undoPurchaseAll.isPending}
            onClick={() => undoPurchaseAll.mutate(purchaseAllUndo.ids)}
            className="font-bold underline disabled:opacity-50"
            style={{ color: "var(--accent)" }}
          >
            {undoPurchaseAll.isPending ? "Undoing…" : "Undo"}
          </button>
          <button
            type="button"
            aria-label="Dismiss this message"
            onClick={() => setPurchaseAllUndo(null)}
            className="px-1 font-bold text-[var(--dim)]"
          >
            ✕
          </button>
        </p>
      )}

      {/* A section whose own "Hide purchased" is on with
          everything in it purchased says so inside its own
          dropdown (see the group rendering below) instead of a
          global note here. */}

      {/* List */}
      {list.isPending ? (
        <p className="py-12 text-center text-sm text-[var(--dim)]">
          Loading your list…
        </p>
      ) : list.error ? (
        <p className="py-12 text-center text-sm text-[var(--dim)]">
          The list couldn’t be loaded. Try again in a moment.
        </p>
      ) : items.length === 0 && needsMeals.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-base font-semibold text-[var(--text)]">
            Nothing on the list right now
          </p>
          <p className="mx-auto mt-2 max-w-xs text-sm text-[var(--dim)]">
            When the next sale scan adds items to the Shopping List tab,
            they’ll show up here. Refresh sales in Settings (Sale Search
            Area) searches Flipp and the web for current sales and
            prices.
          </p>
        </div>
      ) : (
        groups.map((group) => {
          const isCollapsed =
            group.collapsible && !expandedSections.has(group.key);
          const panelId = `shop-group-${group.key.replace(/[^a-z0-9]+/gi, "-")}`;
          return (
          <Fragment key={group.key}>
          <section
            className="mt-2"
            id={
              group.key === "section:out"
                ? shoppingSectionDomId("out")
                : group.key === "section:low"
                  ? shoppingSectionDomId("low")
                  : undefined
            }
          >
            {group.infoNames !== null ? (
              // Count banner (Membership Alternatives, the
              // Shopping List section, and Low Stock on Sale Now):
              // the section title spans the
              // top of the box on one line, carrying a COUNT after
              // the title ("Membership Alternatives - 2",
              // "Shopping List - 4"); all three titles auto-fit
              // through AutoFitBannerTitle to the largest size
              // that keeps the whole title visible beside the
              // banner's pill. The title is
              // the collapse toggle. Only the Membership
              // Alternatives banner still carries an info (ⓘ)
              // button beside the count, whose popup lists what
              // the count counts, names only — tapping it never
              // toggles the section (Derek, 2026-11-22: the
              // Shopping List and Low Stock banners lost theirs).
              <div
                className="flex w-full items-center rounded-xl px-3 py-2"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  border: "2px solid var(--accent)",
                }}
              >
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  aria-controls={panelId}
                  aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${group.title} section`}
                  onClick={() => toggleSection(group.key)}
                  // -my-2 py-2 (audit #10): the toggle's tappable
                  // area fills the banner's full height, like the
                  // whole-banner toggles — the negative margins
                  // cancel the extra padding in layout, so the
                  // banner itself doesn't grow.
                  className="-my-2 flex min-w-0 flex-1 items-center gap-1.5 py-2 text-left"
                >
                  <SectionChevron collapsed={isCollapsed} />
                  {group.key === "section:low" ||
                  group.key === "section:out" ||
                  group.key === "section:membership" ? (
                    // Low Stock on Sale Now, the Shopping List
                    // and Membership Alternatives: auto-fit UP
                    // to the largest size that keeps the whole
                    // title visible in the banner — see
                    // AutoFitBannerTitle. (The banners carried
                    // action pills when this fitting was added;
                    // the pills have since moved into the
                    // dropdowns, Derek, 2026-11-22, and the
                    // fitting stays.) Membership Alternatives'
                    // starting estimate is
                    // membershipTitleFontSize.
                    <AutoFitBannerTitle
                      text={group.title}
                      maxSize={GROUP_TITLE_FONT_SIZE}
                      minSize={13}
                      initialSize={
                        group.titleFontSize ?? GROUP_TITLE_FONT_SIZE
                      }
                    />
                  ) : (
                    <span
                      className="whitespace-nowrap font-bold text-[var(--text)]"
                      style={{
                        fontSize: `${group.titleFontSize ?? GROUP_TITLE_FONT_SIZE}px`,
                        lineHeight: 1.2,
                      }}
                    >
                      {group.title}
                    </span>
                  )}
                </button>
                {group.countLabel && (
                  <span className="mr-2 shrink-0 text-xs font-medium text-[var(--dim)]">
                    {group.countLabel}
                  </span>
                )}
                {/* The banners carry no action pills anymore
                    (Derek, 2026-11-22): Low Stock's "Add all"
                    was removed in favour of the Select all /
                    Add to shopping list bar at the top of its
                    dropdown, and the Shopping List's "Purchased
                    all" moved into its dropdown's Hide purchased
                    row. The banner is title (and, on Membership
                    Alternatives, the ⓘ) only. */}
                {/* The banner ⓘ survives ONLY on Membership
                    Alternatives (Derek, 2026-11-22): the other
                    section banners — Shopping List and Low Stock
                    on Sale Now — no longer carry one. */}
                {group.membership && (
                  <BannerInfoButton
                    names={group.infoNames}
                    emptyText={group.infoEmptyText}
                    ariaLabel={group.infoAriaLabel}
                  />
                )}
                {/* Membership Alternatives' "Purchased all"
                    moved into its dropdown's Hide purchased row
                    too (Derek, 2026-11-22), beside the Shopping
                    List's — the banner keeps only its ⓘ. */}
              </div>
            ) : group.collapsible ? (
              <button
                type="button"
                aria-expanded={!isCollapsed}
                aria-controls={panelId}
                aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${group.title} section`}
                onClick={() => toggleSection(group.key)}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  border: "2px solid var(--accent)",
                }}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <SectionChevron collapsed={isCollapsed} />
                  <span
                    className="font-bold text-[var(--text)]"
                    style={{
                      fontSize: `${GROUP_TITLE_FONT_SIZE}px`,
                      lineHeight: 1.2,
                    }}
                  >
                    {group.title}
                  </span>
                </span>
                {group.countLabel && (
                  <span className="shrink-0 text-xs font-medium text-[var(--dim)]">
                    {group.countLabel}
                  </span>
                )}
              </button>
            ) : (
              <div
                className="flex items-center justify-between gap-3 rounded-xl px-3 py-2"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  border: "2px solid var(--accent)",
                }}
              >
                <h2 className="text-xl font-bold text-[var(--text)]">
                  {group.title}
                </h2>
                {group.countLabel && (
                  <p className="shrink-0 text-xs font-medium text-[var(--dim)]">
                    {group.countLabel}
                  </p>
                )}
              </div>
            )}
            {!isCollapsed && (
            <>
            {/* "Hide purchased" row (Derek, 2026-11-22): the
                checkbox sits under the section's title, above
                its items list, in the same round-checkbox style
                the control has always had; each section's
                checkbox hides only that section's confirmed
                purchases. The row is exactly as tall as the
                checkbox (h-6) — the old 48px row left dead
                space above and below it. "Purchased all" now
                shares this row (moved out of the banner): it
                marks every unpurchased item in the section as
                purchased in one tap (each at its row counter's
                quantity) through the purchaseAll mutation,
                with the Undo offered in the message that
                follows (purchaseAllUndo above). It shows only
                while the section has something unpurchased.
                Its visible height matches the row; the .hit24y
                overlay keeps its tappable height at the 48px
                standard without growing the row. */}
            {group.hidePurchasedControl && (
              <div className="mt-1 flex h-6 items-center justify-between gap-2 px-1">
                <label className="flex h-6 cursor-pointer items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                  <input
                    type="checkbox"
                    aria-label={
                      group.key === "section:membership"
                        ? "Hide purchased in Membership Alternatives"
                        : "Hide purchased in Shopping List"
                    }
                    checked={group.hidePurchasedOn}
                    onChange={() => toggleHidePurchased(group.key)}
                    className="aspect-square h-6 w-6 shrink-0 rounded-full"
                    style={{ accentColor: "var(--accent)" }}
                  />
                  Hide purchased
                </label>
                {(group.key === "section:out"
                  ? shoppingListUnpurchased
                  : membershipUnpurchased
                ).length > 0 && (
                  <button
                    type="button"
                    aria-label={
                      group.key === "section:membership"
                        ? "Mark every item in Membership Alternatives as purchased"
                        : "Mark every item on the shopping list as purchased"
                    }
                    disabled={purchaseAll.isPending}
                    onClick={() => {
                      setConfirmNote(null);
                      setPurchaseAllUndo(null);
                      const unpurchased =
                        group.key === "section:out"
                          ? shoppingListUnpurchased
                          : membershipUnpurchased;
                      purchaseAll.mutate(
                        unpurchased.map((i) => ({
                          key: i.key,
                          item: i.item,
                          quantity: Math.min(
                            999,
                            Math.max(1, quantities[i.key] ?? 1),
                          ),
                        })),
                      );
                    }}
                    className="hit24y shrink-0 rounded-full px-2 py-0.5 text-xs font-bold disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--text)",
                      border: "1.5px solid var(--accent)",
                      minHeight: "1.5rem",
                    }}
                  >
                    {purchaseAll.isPending ? "Marking…" : "Purchased all"}
                  </button>
                )}
              </div>
            )}
            {/* Low Stock on Sale Now top bar (Derek,
                2026-11-22): at the top of the section's
                dropdown, under the title and above the items —
                two buttons. "Select all" selects every addable
                row (tapping it again with everything selected
                clears the selection); "Add to shopping list"
                sends exactly the selected rows through
                upgradeAll. Shown only while there is something
                addable; Add stays disabled until at least one
                row is selected. */}
            {group.key === "section:low" &&
              lowStockAddable.length > 0 && (
                <div className="mt-1 flex items-center gap-2 px-1">
                  <button
                    type="button"
                    aria-label={
                      lowStockAllSelected
                        ? "Deselect all low stock on sale items"
                        : "Select all low stock on sale items"
                    }
                    aria-pressed={lowStockAllSelected}
                    onClick={() => {
                      setConfirmNote(null);
                      setLowStockSelected(
                        lowStockAllSelected
                          ? new Set()
                          : new Set(
                              lowStockAddable.map((i) => i.item),
                            ),
                      );
                    }}
                    // .hit24y (audit fix, 2026-11-26): the pill
                    // keeps its compact 32px visual height; the
                    // invisible overlay grows its tappable height
                    // to the app's 48px standard.
                    className="hit24y rounded-full px-3 py-1 text-[13px] font-bold"
                    style={{
                      backgroundColor: "var(--surface)",
                      color: "var(--accent)",
                      border: "1.5px solid var(--accent)",
                      minHeight: "2rem",
                    }}
                  >
                    {lowStockAllSelected ? "Deselect all" : "Select all"}
                  </button>
                  <button
                    type="button"
                    aria-label={
                      lowStockSelectedAddable.length > 0
                        ? `Add ${lowStockSelectedAddable.length} selected low stock item${lowStockSelectedAddable.length === 1 ? "" : "s"} to the shopping list`
                        : "Add the selected low stock items to the shopping list"
                    }
                    disabled={
                      upgradeAll.isPending ||
                      lowStockSelectedAddable.length === 0
                    }
                    onClick={() => {
                      setConfirmNote(null);
                      upgradeAll.mutate(
                        lowStockSelectedAddable.map((i) => i.item),
                      );
                    }}
                    // .hit24y: same 48px tappable-height fix as
                    // the Select all pill beside it (audit fix,
                    // 2026-11-26); the visual height stays 32px.
                    className="hit24y rounded-full px-3 py-1 text-[13px] font-bold disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                      border: "1.5px solid var(--accent)",
                      minHeight: "2rem",
                    }}
                  >
                    {upgradeAll.isPending
                      ? "Adding…"
                      : "Add to shopping list"}
                  </button>
                  {lowStockSelectedAddable.length > 0 && (
                    <span className="text-[13px] font-medium text-[var(--dim)]">
                      {lowStockSelectedAddable.length} selected
                    </span>
                  )}
                </div>
              )}
            {group.items.length === 0 && group.hidePurchasedOn ? (
              // This section's Hide purchased is on and every
              // item in it is purchased: say so in the section
              // itself (the per-section form of the old global
              // note) instead of an empty list box.
              <p
                className="mt-1.5 rounded-2xl px-4 py-6 text-center text-sm text-[var(--dim)]"
                style={{
                  backgroundColor: "var(--surface)",
                  border: "1px solid var(--border)",
                }}
              >
                Everything in this section is purchased — nothing
                left to get. Turn off “Hide purchased” to see the
                items again.
              </p>
            ) : (
            <ul
              id={group.collapsible ? panelId : undefined}
              className="mt-1.5 divide-y rounded-2xl"
              style={{
                backgroundColor: "var(--surface)",
                border: "1px solid var(--border)",
                ["--tw-divide-opacity" as string]: "1",
              }}
            >
              {group.items.map((item) => (
                <SwipeDeleteRow
                  key={item.key}
                  deleteLabel={`Remove ${item.item} from the shopping list`}
                  layerBackground="var(--surface)"
                  onDelete={() => {
                    // Swipe-delete (Derek, 2026-11-23): the same
                    // gesture as the Receipt log's entries — slide
                    // the row left, tap the red Delete box. An
                    // upgraded copy leaves by its upgrade record
                    // (the item stays in Low Stock on Sale Now);
                    // every other row leaves through
                    // removeListItem, which clears its rows,
                    // check-off state, upgrade marker and flag.
                    setConfirmNote(null);
                    if (item.upgradedFromLowStock)
                      removeUpgrade.mutate(item);
                    else removeItem.mutate(item);
                  }}
                >
                <ItemRow
                  item={item}
                  showStore={group.showStore}
                  priority={item.stock === 0}
                  qty={quantities[item.key] ?? 1}
                  matchedHit={
                    hit.data == null
                      ? null
                      : hitNameByKey.has(item.item.trim().toLowerCase())
                  }
                  liveStock={
                    hitStockByKey.get(item.item.trim().toLowerCase()) ??
                    null
                  }
                  confirming={
                    confirmPurchase.isPending &&
                    confirmPurchase.variables?.item.key === item.key
                  }
                  onToggle={(i) => toggle.mutate(i)}
                  onQtyChange={(q) =>
                    setQuantities((prev) => ({ ...prev, [item.key]: q }))
                  }
                  onConfirm={(i) => {
                    // Tapping Purchased opens the quantity popup;
                    // nothing is recorded until it is confirmed.
                    setConfirmNote(null);
                    setPromptQty(quantities[i.key] ?? 1);
                    setPurchasePrompt(i);
                  }}
                  removing={
                    removeItem.isPending &&
                    removeItem.variables?.item === item.item
                  }
                  onRemove={(i) => {
                    setConfirmNote(null);
                    removeItem.mutate(i);
                  }}
                  onShoppingList={
                    canonicalSection(item.section) === "low"
                      ? shoppingListNames.has(
                          item.item.trim().toLowerCase(),
                        )
                      : null
                  }
                  upgrading={
                    upgradeItem.isPending &&
                    upgradeItem.variables?.item === item.item
                  }
                  onUpgrade={(i) => {
                    setConfirmNote(null);
                    upgradeItem.mutate(i);
                  }}
                  removingUpgrade={
                    removeUpgrade.isPending &&
                    removeUpgrade.variables?.item === item.item
                  }
                  onRemoveUpgrade={(i) => {
                    setConfirmNote(null);
                    removeUpgrade.mutate(i);
                  }}
                  lowStockSelected={
                    group.key === "section:low" &&
                    canonicalSection(item.section) === "low" &&
                    !shoppingListNames.has(
                      item.item.trim().toLowerCase(),
                    )
                      ? lowStockSelected.has(item.item)
                      : null
                  }
                  onToggleLowStockSelect={(i) =>
                    toggleLowStockSelect(i.item)
                  }
                />
                </SwipeDeleteRow>
              ))}
            </ul>
            )}
            </>
            )}
          </section>
          {/* The Recipe Needs section sits directly below Membership
              Alternatives (the last sheet section). */}
          {group.key === "section:membership" && needsSection}
          </Fragment>
          );
        })
      )}
      {view === "section" &&
        !groups.some((g) => g.key === "section:membership") &&
        needsSection}

      {/* Receipt scans — receipt-photo purchased-item proposals to review */}
      <ReceiptScansSection />

      {items.length > 0 && (
        <p className="mt-4 text-center">
          <InfoButton ariaLabel="About the Shopping List">
            <InfoText>
              Striking an item off here is just for this run —
              the inventory doesn&rsquo;t change until you press
              Purchased on the item itself. Tapping Purchased
              opens a window asking how many you bought;
              confirming adds them to the inventory right away.
              To take an item off the list, swipe its row left
              and tap the red Delete box.
            </InfoText>
          </InfoButton>
        </p>
      )}

      {/* Purchased quantity popup (Alpha 0.91): opened by a row's
          Purchased button. Confirming records the entered quantity
          into the inventory and completes the row as purchased;
          cancelling — or tapping the backdrop — changes nothing. */}
      {purchasePrompt && (
        <TopPopupShell
          label={`How many ${purchasePrompt.item} did you buy?`}
          onBackdropClick={() => {
            if (!confirmPurchase.isPending) setPurchasePrompt(null);
          }}
        >
          <div
            className="w-full max-w-xs rounded-2xl p-4"
            style={{
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-bold text-[var(--text)]">
              {purchasePrompt.item}
            </h2>
            <p className="mt-1 text-sm text-[var(--dim)]">
              How many did you buy? Confirming adds them to the
              inventory and marks this item purchased.
            </p>
            <div className="mt-3 flex items-center justify-center gap-2">
              <button
                type="button"
                aria-label="One fewer"
                disabled={promptQty <= 1 || confirmPurchase.isPending}
                onClick={() => setPromptQty(Math.max(1, promptQty - 1))}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-medium disabled:opacity-40"
              >
                −
              </button>
              <input
                {...FIELDS.confirmPurchased.quantity}
                type="number"
                inputMode="numeric"
                aria-label={`Quantity of ${purchasePrompt.item} purchased`}
                value={promptQty}
                onChange={(e) => {
                  const n = Math.floor(Number(e.target.value));
                  setPromptQty(
                    Number.isFinite(n) ? Math.min(999, Math.max(1, n)) : 1,
                  );
                }}
                className="w-20 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-center text-base font-semibold tabular-nums text-[var(--text)]"
              />
              <button
                type="button"
                aria-label="One more"
                disabled={confirmPurchase.isPending}
                onClick={() => setPromptQty(Math.min(999, promptQty + 1))}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-medium disabled:opacity-40"
              >
                +
              </button>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={confirmPurchase.isPending}
                onClick={() => setPurchasePrompt(null)}
                className="flex-1 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--surface-alt)",
                  color: "var(--text)",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmPurchase.isPending}
                onClick={() =>
                  confirmPurchase.mutate({
                    item: purchasePrompt,
                    quantity: promptQty,
                  })
                }
                className="flex-1 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                {confirmPurchase.isPending
                  ? "Adding…"
                  : "Confirm purchase"}
              </button>
            </div>
          </div>
        </TopPopupShell>
      )}
    </div>
  );
}
