import {
useEffect,
useLayoutEffect,
useMemo,
useRef,
useState,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { fetchFullHitList } from "./pagedFetch";
import {
enqueueOutbox,
hitOutboxFold,
mintOpId,
outboxPendingCount,
useOutbox,
} from "./offlineOutbox";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
BARCODE_VIEWFINDER,
barcodeCameraSupported,
digitalZoomRegion,
startLiveBarcodeDecode,
type BarcodeBox,
} from "./barcodeDecode";
import {
CameraZoomControls,
useCameraZoom,
} from "./cameraZoom";
import { fileToBase64 } from "@hatch/space-sdk/client";
import { RingWheel } from "./RingWheel";
import { StarterPacks } from "./StarterPacks";
import { InfoButton, InfoText } from "./InfoButton";
import {
useVoiceSearch,
VoiceMicButton,
VoiceSearchStatus,
} from "./VoiceSearch";
import {
devicePermissionDeniedMessage,
devicePermissionState,
} from "./devicePermissions";
import {
bestVoiceMatch,
parseVoiceUpdate,
VoiceUpdateConfirmCard,
VoiceUpdateTopPopup,
wordMatchScore,
} from "./voiceUpdate";
import {
INFO_BUTTON_STYLE,
useHoldInfo,
useTapAwayDismiss,
} from "./popupHooks";
import { fmtDateDMY, todayKeyInZone } from "./dateFormat";
import {
clearStocktakeRequest,
useStocktakeRequested,
} from "./stocktakeRequest";
import { FitItemName } from "./FitItemName";
import { AnimatedDropdown } from "./AnimatedDropdown";
import { BarcodeContributeCard } from "./BarcodeContribute";
import { TopPopupShell } from "./TopPopup";

const FIELDS = actionFields<typeof Actions>();

type HitData = ApiResponse<typeof api, "getHitList">;
type HitItem = HitData["items"][number];
type PriceInfo = NonNullable<HitItem["priceInfo"]>;

// Category accents, cycled in sheet order (Kitchen Cleaning, Kitchen
// Cooking, Gen Cleaning, Outdoors, Freezer, Misc., then anything new)
// through the ONE unified category palette (theme.css --cat-1..6):
// six capped, muted slots shared with the business side, which
// re-declares the same slots hue-shifted to blue. A category's name
// in text always accompanies its colour.
const CATEGORY_SLOTS = 6;

function categorySlot(index: number): number {
  return (index % CATEGORY_SLOTS) + 1;
}

function categoryHue(index: number): string {
  return `var(--cat-${categorySlot(index)}-dot)`;
}

function categorySoft(index: number): string {
  return `var(--cat-${categorySlot(index)}-bg)`;
}

function categoryText(index: number): string {
  return `var(--cat-${categorySlot(index)}-fg)`;
}

function stockPill(stock: number) {
  // The box always reads "Stock: X" — only the colours change with
  // the level: red at 0, amber at 1, and at 2+ the accent tint
  // returned here is the fallback — the item row overrides it with
  // the item's CATEGORY colours (categorySoft / categoryText), so in
  // the list a 2+ box wears its category's colour.
  if (stock === 0)
    return {
      label: `Stock: ${stock}`,
      style: { backgroundColor: "var(--red-soft)", color: "var(--red)" },
    };
  if (stock === 1)
    return {
      label: `Stock: ${stock}`,
      style: {
        backgroundColor: "var(--amber-soft)",
        color: "var(--amber)",
      },
    };
  return {
    label: `Stock: ${stock}`,
    style: {
      backgroundColor: "var(--accent-soft)",
      color: "var(--accent)",
    },
  };
}

/**
 * The pending-delta chip on an item's row ("+2" / "−1"): it
 * pops up when stock is changed from the items list / search
 * dropdown steppers. While a press flash is active (see
 * flashPress in HitListTab) it shows that press's change — a
 * plus number for + presses, a negative number for − presses;
 * otherwise it shows how much is waiting for the sheet to
 * catch up. Derek's request: the number fades away after
 * five seconds. The fade is visual only — the pending change
 * itself still stands and still syncs; a new change to the
 * item brings the chip back and restarts the five seconds.
 *
 * The fade itself is the pure CSS animation .pending-delta-chip
 * (theme.css): Derek reported the earlier JS-timer + opacity
 * version never faded on his phone, so the visual fade no
 * longer depends on a timer or a state flip. The timer below
 * only cleans up afterwards — it unmounts the chip just after
 * the animation ends (and is the removal path under
 * prefers-reduced-motion, where the animation is off). The
 * parent keys the chip by its delta, so a new change remounts
 * it and both the animation and the timer restart.
 */
function PendingDeltaChip({
  delta,
  title,
}: {
  delta: number;
  title: string;
}) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
    const t = window.setTimeout(() => setGone(true), 5100);
    return () => window.clearTimeout(t);
  }, [delta]);
  if (gone) return null;
  return (
    <span
      className="pending-delta-chip shrink-0 rounded-full px-1.5 py-0.5 text-[13px] font-bold leading-none"
      style={{
        backgroundColor: "var(--amber-soft)",
        color: "var(--amber)",
      }}
      title={title}
    >
      {delta > 0 ? `+${delta}` : delta}
    </span>
  );
}

// Item names are sized to their row via FitItemName
// (FitItemName.tsx): the name shares its line with the store
// label and its font grows up to 18px (a bit under the category font size)
// at most, shrinking when needed so it always fits the width
// it's given in full — never truncated (Derek's request).

// Store names get the same shrink-to-fit treatment as item names:
// the standard size is 13px (the row's text-xs), and longer store
// names step down so the FULL store name shows on the one-line row
// instead of being truncated with an ellipsis (e.g. "Real Canadian
// Superstore" in search results at phone width).
function storeFontSize(store: string): number {
  const len = store.length;
  if (len <= 14) return 13;
  if (len <= 18) return 12;
  if (len <= 22) return 11;
  if (len <= 26) return 10.5;
  return 10;
}

// The acronym fallback's size ladder: the acronym is the primary
// label and the bracketed full name sits beside it faded. The
// largest size whose minimum footprint (acronym + "(...)") fits
// the label's space is used, stepping down when space is tight so
// the fallback itself never spills past the star / stock stepper.
const FALLBACK_SIZES = [12, 11, 10, 9];

/** The store name's acronym: the first letter of each word,
    uppercased ("Real Canadian Superstore" → "RCS"). A single-word
    name has no useful acronym and returns "". */
function storeAcronym(store: string): string {
  const words = store.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return "";
  return words.map((w) => (w[0] ?? "").toUpperCase()).join("");
}

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, font: string): number {
  if (!measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d");
  }
  if (!measureCtx) return text.length * 7;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/**
 * The row's store label. It sits on the item name's line, in a
 * box capped at half that line (the name takes the rest).
 * Starts at the length-based tier above, then measures the label
 * against the space its box actually gives it and steps the font
 * down in half-pixel decrements until it fits — so the complete
 * store name is always visible on the one line, never ellipsized
 * and never spilling over the item name beside it. Re-fits when
 * the box resizes. 6.5px is the floor: below that the label
 * would be unreadable.
 *
 * If the name STILL cannot fit at the 6.5px floor (the extreme
 * corner: a very long item name plus chips plus the longest store
 * label), the label falls back to the store's acronym at a
 * readable size, followed by the full name in brackets, faded,
 * cut off to whatever fits in the remaining space and finished
 * with "..." before the closing bracket — "RCS (Real Canadian
 * Supersto...)". The bracketed part is kept ONLY when at least
 * the first 3 letters of the name fit inside it ("RCS (Rea...)");
 * if fewer than 3 letters would fit — including the zero-room
 * "RCS (...)" case — the brackets are removed altogether and
 * just the acronym shows. A single-word store has no acronym, so
 * it shows just the faded bracketed name, cut off the same way
 * (and subject to the same 3-letter rule). Rows that fit at any
 * size down to the floor never see the fallback.
 *
 * A small, visually quiet info (ⓘ) button sits beside the label
 * inside the label's own space — the fitting below measures the
 * label INCLUDING the button, so the row stays one line with
 * nothing clipped and the star / stock stepper unmoved. The ⓘ is
 * HOLD-TO-SHOW (Beta 0.04, audit #6): pressing it opens a small
 * popup anchored to the label showing the complete store name at
 * readable size, the popup stays up while the button is held,
 * and on release it fades away, gone within 2 seconds. The
 * button is a real <button> with text selection and the OS touch
 * callout disabled (popupHooks), so holding it can never summon
 * the phone's copy/paste menu — the updates 95–97 failure came
 * from holding selectable TEXT, not a button.
 */
function StoreName({ store, fitKey }: { store: string; fitKey: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [size, setSize] = useState<number>(() => storeFontSize(store));
  const [fallback, setFallback] = useState(false);
  // In fallback mode: how many leading characters of the full name
  // the bracketed part shows before the "...", and the ladder size
  // the fallback renders at.
  const [shown, setShown] = useState(store.length);
  const [fbSize, setFbSize] = useState(FALLBACK_SIZES[0] ?? 12);
  const acronym = storeAcronym(store);
  // Full-name popup: the app's one info-popup spec on the info
  // button beside the label (popupHooks) — a one-line name
  // latches open on a tap; a name long enough to wrap past two
  // rows is hold-to-show.
  const hold = useHoldInfo();

  const infoButton = (
    <button
      type="button"
      data-store-info-btn=""
      aria-label={`Show full store name: ${store}`}
      {...hold.buttonProps}
      className="hit24 inline-flex shrink-0 items-center justify-center rounded-full leading-none"
      style={{
        width: 18,
        height: 18,
        // Overrides the global 3rem button minimum in theme.css so
        // the button stays small enough to live inside the label's
        // existing space. The visible box — and so the label-fit
        // measurement, which includes this button — stays 18×18;
        // the .hit24 overlay (theme.css) grows the tappable area
        // to the 48px standard without touching the layout, so
        // the row stays one line at the same height.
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
  );

  const fullNamePopup = hold.visible ? (
    <span
      ref={hold.popupRef}
      role="tooltip"
      data-store-full-name=""
      className="info-popover pointer-events-none absolute bottom-full left-0 z-50 mb-1 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 font-semibold break-words shadow-lg"
      style={{
        backgroundColor: "var(--surface)",
        color: "var(--text)",
        borderColor: "var(--border)",
        fontSize: 13,
        boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
        opacity: hold.fading ? 0 : 1,
        transition: "opacity 0.7s ease",
      }}
    >
      {store}
    </span>
  ) : null;

  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    let cancelled = false;
    const fit = () => {
      const groupRight = parent.getBoundingClientRect().right;
      const rect = el.getBoundingClientRect();
      const available = groupRight - rect.left;
      if (!fallback) {
        // Measure with layout boxes, not scrollWidth: a flex row's
        // scrollWidth does not reliably include content that its
        // items overflow with. The space this label may use is from
        // its own left edge to the group's right edge; scale the
        // font by the overflow ratio (converges in a step or two),
        // with small decrements as a fallback.
        let s = storeFontSize(store);
        el.style.fontSize = `${s}px`;
        for (let guard = 0; guard < 12 && s > 6.5; guard++) {
          const r = el.getBoundingClientRect();
          const avail = groupRight - r.left;
          if (r.width <= avail + 1) break;
          const scaled = Math.floor(s * (avail / r.width) * 2) / 2;
          s = Math.max(6.5, scaled < s ? scaled : s - 0.5);
          el.style.fontSize = `${s}px`;
        }
        const endRect = el.getBoundingClientRect();
        const endAvail = groupRight - endRect.left;
        if (!cancelled) {
          if (endRect.width > endAvail + 1) {
            // Even the 6.5px floor overflows: switch to the
            // acronym + faded bracketed-name fallback.
            setFallback(true);
          } else {
            setSize(s);
          }
        }
        return;
      }
      // Fallback mode. The info button lives inside this label's
      // space, so reserve its width (plus the flex gap before it)
      // from everything the fallback renders.
      const btnEl = el.querySelector("[data-store-info-btn]");
      const btnReserve = btnEl
        ? btnEl.getBoundingClientRect().width + 4
        : 0;
      const textAvail = Math.max(0, available - btnReserve);
      // First, if the full name would now fit at the floor (the
      // group gained room), drop back to it.
      const family = getComputedStyle(el).fontFamily;
      if (
        textWidth(store, `400 6.5px ${family}`) <= textAvail + 1 &&
        textAvail > 0
      ) {
        if (!cancelled) setFallback(false);
        return;
      }
      // Pick the largest ladder size whose minimum footprint —
      // acronym + the 4px flex gap + "(...)" — fits the space
      // this label has, so the fallback itself stays inside the
      // group and never spills past the star / stock stepper.
      // Then show the longest prefix of the full name whose
      // "(prefix...)" fits what remains after the acronym; if the
      // whole name fits inside the brackets, it shows in full
      // with no "...".
      let chosen = FALLBACK_SIZES[FALLBACK_SIZES.length - 1] ?? 9;
      let bracketAvail = 0;
      for (const s of FALLBACK_SIZES) {
        const acronymW = acronym
          ? textWidth(acronym, `600 ${s}px ${family}`) + 4
          : 0;
        bracketAvail = Math.max(0, textAvail - acronymW);
        chosen = s;
        if (acronymW + textWidth("(...)", `400 ${s}px ${family}`) <= textAvail)
          break;
      }
      const font = `400 ${chosen}px ${family}`;
      let n = 0;
      if (textWidth(`(${store})`, font) <= bracketAvail) {
        n = store.length;
      } else {
        let lo = 0;
        let hi = store.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (textWidth(`(${store.slice(0, mid)}...)`, font) <= bracketAvail)
            lo = mid;
          else hi = mid - 1;
        }
        n = lo;
      }
      if (!cancelled) {
        if (n !== shown) setShown(n);
        if (chosen !== fbSize) setFbSize(chosen);
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(parent);
    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [store, fitKey, fallback, shown, fbSize, acronym]);

  if (fallback) {
    const truncated = shown < store.length;
    // Bracket rule: keep the faded bracketed name only when the
    // whole name fits inside it or at least its first 3 letters
    // fit before the "...". Fewer than 3 letters (including 0 —
    // the "(...)" case) drops the brackets altogether, leaving
    // just the acronym (for a single-word store, just nothing
    // beyond what the info button's popup reveals).
    const showBracket = !truncated || shown >= 3;
    return (
      <span
        ref={ref}
        data-hold-info-root=""
        className="relative flex min-w-0 select-none items-center gap-1 whitespace-nowrap"
        title={store}
      >
        {fullNamePopup}
        {acronym && (
          <span
            data-acronym=""
            className="shrink-0 font-semibold text-[var(--text)]"
            style={{ fontSize: fbSize }}
          >
            {acronym}
          </span>
        )}
        {showBracket && (
          <span
            data-bracketed-name=""
            className="shrink-0 text-[var(--dim)]"
            style={{ fontSize: fbSize, opacity: 0.6 }}
          >
            ({store.slice(0, shown)}
            {truncated ? "...)" : ")"}
          </span>
        )}
        {infoButton}
      </span>
    );
  }

  return (
    <span
      ref={ref}
      data-hold-info-root=""
      className="relative inline-flex select-none items-center gap-1 whitespace-nowrap text-[var(--dim)]"
      style={{ fontSize: size }}
    >
      {fullNamePopup}
      {store}
      {infoButton}
    </span>
  );
}

function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Whole days from today (local) until an expiry date key
 * ("YYYY-MM-DD"): negative when the date has passed, 0 for today.
 */
function daysUntilExpiry(dateKey: string): number {
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  const target = new Date(y, m - 1, d).getTime();
  // "Today" is the app zone's today (the one app-wide clock).
  const [ty = 1970, tm = 1, td = 1] = todayKeyInZone().split("-").map(Number);
  const today = new Date(ty, tm - 1, td).getTime();
  return Math.round((target - today) / 86_400_000);
}

/**
 * The compact "use soon" chip for a HIT row: shown ONLY when an
 * expiry is set and is within 3 days or already past — amber within
 * 3 days, red when past. Items without a near expiry get no chip and
 * their row looks exactly as it always has.
 */
function expiryChip(
  expiry: string | null,
): { label: string; style: { backgroundColor: string; color: string } } | null {
  if (!expiry) return null;
  const days = daysUntilExpiry(expiry);
  if (days < 0) {
    return {
      label: "⚠ expired",
      style: { backgroundColor: "var(--red-soft)", color: "var(--red)" },
    };
  }
  if (days <= 3) {
    return {
      label: `⚠ ${days}d`,
      style: {
        backgroundColor: "var(--amber-soft)",
        color: "var(--amber)",
      },
    };
  }
  return null;
}

/** "2026-11-20" -> "[20/11/26]" (the app's date setup) for the
    Expiring soon panel. */
function formatExpiryDate(dateKey: string): string {
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  return fmtDateDMY(new Date(y, m - 1, d));
}

const recheckButtonClass =
  "rounded-full px-2.5 py-0.5 text-[13px] font-bold disabled:opacity-50";

function PriceInfoBlock({
  itemName,
  info,
}: {
  itemName: string;
  info: PriceInfo;
}) {
  const queryClient = useQueryClient();
  const recheck = useMutation({
    mutationFn: async () => await api.recheckItemPrice({ item: itemName }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hit"] });
    },
  });

  if (info.status === "pending") {
    return (
      <p className="mt-1 text-xs text-[var(--dim)]">
        Price check running — searching this week&rsquo;s flyers and store
        sites…
      </p>
    );
  }

  if (info.status === "failed") {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <p className="text-xs" style={{ color: "var(--red)" }}>
          The price check didn&rsquo;t finish.
        </p>
        <button
          type="button"
          aria-label={`Run the price check for ${itemName} again`}
          onClick={() => recheck.mutate()}
          disabled={recheck.isPending}
          className={recheckButtonClass}
          style={{
            backgroundColor: "var(--surface-alt)",
            color: "var(--accent)",
            border: "1px solid var(--accent)",
          }}
        >
          Check again
        </button>
      </div>
    );
  }

  return (
    <div className="mt-1">
      {info.salePriceCents != null ? (
        <p
          className="text-xs font-semibold"
          style={{ color: "var(--ok-text)" }}
        >
          On sale {formatMoney(info.salePriceCents)}
          {info.saleStore ? ` at ${info.saleStore}` : ""}
          {info.saleEnd ? ` · ${info.saleEnd}` : ""}
        </p>
      ) : info.regularPriceCents != null ? (
        <p className="text-xs text-[var(--text)]">
          Regular price {formatMoney(info.regularPriceCents)}
          {info.regularStore ? ` at ${info.regularStore}` : ""}
        </p>
      ) : (
        <p className="text-xs text-[var(--dim)]">No verified price found yet</p>
      )}
      {info.altName && info.altPriceCents != null && (
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          Cheaper alternative: {info.altName} —{" "}
          {formatMoney(info.altPriceCents)}
          {info.altStore ? ` at ${info.altStore}` : ""}
        </p>
      )}
      {info.note && (
        <p className="mt-0.5 text-xs text-[var(--dim)]">{info.note}</p>
      )}
      <button
        type="button"
        aria-label={`Recheck prices for ${itemName}`}
        onClick={() => recheck.mutate()}
        disabled={recheck.isPending}
        className={`${recheckButtonClass} mt-1`}
        style={{
          backgroundColor: "var(--surface-alt)",
          color: "var(--accent)",
          border: "1px solid var(--border)",
        }}
      >
        {recheck.isPending ? "Starting…" : "Recheck prices"}
      </button>
    </div>
  );
}

const NEW_OPTION = "__new__";

const fieldLabelClass =
  "block text-xs font-bold uppercase tracking-wide text-[var(--dim)]";
const fieldInputClass =
  "mt-1 w-full rounded-xl px-3 py-2 text-sm text-[var(--text)]";
const fieldInputStyle = {
  backgroundColor: "var(--surface)",
  border: "1px solid var(--border)",
} as const;

function AddItemForm({
  categories,
  stores,
  existingItems,
  onClose,
  onAdded,
}: {
  categories: string[];
  stores: string[];
  /** The items already on the HIT List, for the manual-entry
      back search (see backSearchMatches below). */
  existingItems: HitItem[];
  onClose: () => void;
  onAdded: (category: string) => void;
}) {
  const queryClient = useQueryClient();
  const [categoryChoice, setCategoryChoice] = useState(
    categories[0] ?? NEW_OPTION,
  );
  const [newCategory, setNewCategory] = useState("");
  const [itemName, setItemName] = useState("");
  const [stockText, setStockText] = useState("1");
  const [storeChoice, setStoreChoice] = useState(stores[0] ?? NEW_OPTION);
  const [newStore, setNewStore] = useState("");
  const [formalName, setFormalName] = useState("");
  const [sku, setSku] = useState("");
  const [error, setError] = useState<string | null>(null);

  // ---- Barcode scan-to-add -----------------------------------------
  // A scanned or typed code fills the SKU field and is looked up:
  // a code that matches an item already on the list surfaces that
  // item (with a stock bump instead of a duplicate add); a code that
  // resolves to a product pre-fills the formal name; an unresolved
  // code still lands in the SKU field for a manual name. A scan
  // never saves anything by itself.
  //
  // The camera scan is NUMBERS-FOCUSED (Derek, 2026-11-19):
  // decoding the bars kept failing to lock on on his phone, so
  // the camera now reads the digits printed UNDER the barcode
  // instead — a captured frame (or a picked photo) goes to
  // scanHitBarcodePhoto, which reads the digit strip, and the
  // digits are used only when they pass the barcode check
  // digit, so a misread digit can't become a wrong lookup.
  type ScanState =
    | { kind: "pending"; code: string }
    | { kind: "existing"; item: string }
    | { kind: "found"; formalName: string; note: string | null }
    | { kind: "unresolved" }
    | { kind: "failed"; message: string };
  const [barcode, setBarcode] = useState("");
  const [scan, setScan] = useState<ScanState | null>(null);
  const [bumped, setBumped] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Pattern locator (Derek's direction, 2026-11-19): while
  // the camera is up, the shared live decoder scans the WHOLE
  // view for a barcode pattern — the phone stays at a normal,
  // focusable distance instead of being pushed close to fit
  // the small guide frame. When a pattern is located, its box
  // (display fractions) shows as the lock-on highlight, and
  // once it has held for the decoder's lock-on moment the
  // numbers read fires on its own, cropped to the located
  // pattern plus the digit strip under it. The decoded bars
  // themselves are never used here — the numbers read stays
  // the read, exactly as established; the locator only aims
  // it. The manual "Read the numbers" button remains for a
  // label the locator keeps missing.
  const [locatedBox, setLocatedBox] = useState<BarcodeBox | null>(
    null,
  );
  const locatedBoxRef = useRef<BarcodeBox | null>(null);
  const locatorStopRef = useRef<(() => void) | null>(null);
  const autoReadRef = useRef(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  // Camera zoom (Derek, 2026-11-19): pinch on the viewfinder
  // or the slider under it; the camera's own zoom where the
  // device offers it, digital centre-zoom otherwise — and
  // the captured frame is cropped to the framed, zoomed
  // region, so the zoomed view is what gets read.
  const zoomCtl = useCameraZoom();
  // The camera block, scrolled into view when the camera
  // opens (Derek, 2026-11-19) so the capture area is on
  // screen without hunting for it.
  const finderRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!cameraOn) return;
    const t = window.setTimeout(() => {
      finderRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 80);
    return () => window.clearTimeout(t);
  }, [cameraOn]);

  const lookup = useMutation({
    mutationFn: async (code: string) =>
      await api.lookupBarcode({ code }),
    onSuccess: (res) => {
      setSku(res.code);
      setBumped(false);
      if (res.outcome === "existing") {
        setScan({ kind: "existing", item: res.matchedItem ?? "" });
      } else {
        setScan({ kind: "pending", code: res.code });
      }
    },
    onError: () =>
      setScan({
        kind: "failed",
        message: "The lookup couldn't start — the code is in the SKU field either way.",
      }),
  });

  const pendingCode = scan?.kind === "pending" ? scan.code : null;
  const barcodeResult = useQuery({
    queryKey: ["barcode", pendingCode],
    queryFn: () => api.getBarcodeLookup({ code: pendingCode ?? "" }),
    enabled: pendingCode != null,
    refetchInterval: (q) =>
      q.state.data?.status === "pending" ? 3000 : false,
  });
  useEffect(() => {
    if (!pendingCode || !barcodeResult.data) return;
    const d = barcodeResult.data;
    if (d.status === "done") {
      if (d.matchedItem) {
        // The resolved product name-matches an item already on the
        // HIT List (sheet items included): offer the stock bump
        // instead of a duplicate add.
        setScan({ kind: "existing", item: d.matchedItem });
      } else if (d.formalName) {
        setFormalName(d.formalName);
        setScan({ kind: "found", formalName: d.formalName, note: d.note });
      } else {
        setScan({ kind: "unresolved" });
      }
    } else if (d.status === "failed") {
      setScan({
        kind: "failed",
        message:
          d.note ??
          "The lookup didn't finish — the code is in the SKU field either way.",
      });
    }
  }, [pendingCode, barcodeResult.data]);

  // The barcode stock-bump (+1 to an item already on the
  // list): online it lands at once; with no connection the +1
  // is recorded in the on-device outbox under the op id minted
  // for the attempt and syncs when the connection returns —
  // the bump counts either way, so the "Added 1" state shows
  // the same. A server refusal (the item is gone) shows
  // nothing, as before.
  const [bumpBusy, setBumpBusy] = useState(false);
  const bumpExistingItem = (item: string, after?: () => void) => {
    const opId = mintOpId();
    const queueBump = () =>
      enqueueOutbox({
        id: opId,
        kind: "hitStock",
        via: "adjust",
        item,
        delta: 1,
        viaVoice: false,
        label: `${item} +1 — count`,
      });
    const done = () => {
      setBumped(true);
      if (after) after();
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      // A +1 restock can lift the item out of the Shopping
      // List's Out of Stock section — refresh the list too.
      queryClient.invalidateQueries({ queryKey: ["list"] });
    };
    if (navigator.onLine === false || outboxPendingCount() > 0) {
      queueBump();
      done();
      return;
    }
    setBumpBusy(true);
    void api
      .adjustStock({ item, delta: 1, clientOpId: opId })
      .then((res) => {
        if (res.ok) done();
      })
      .catch(() => {
        queueBump();
        done();
      })
      .finally(() => setBumpBusy(false));
  };

  // Back search (Derek, 2026-11-19): when a scan missed and
  // the item's details are being typed in by hand, what was
  // typed is searched back against the HIT List before
  // anything is added. If the typed name matches an item
  // already on the list (the same every-word matching the
  // list's own search uses, against the item's name and its
  // formal product name), or a corrected SKU now matches one
  // exactly, the scan most likely just misread the barcode —
  // the existing item is offered with its stock bump instead
  // of a duplicate being added. Only runs in the unresolved
  // (scan-missed) state; a plain manual add with no scan
  // behind it is untouched.
  const [backBumped, setBackBumped] = useState<string | null>(null);
  const backSearchMatches = useMemo(() => {
    if (scan?.kind !== "unresolved") return [];
    type Hit = { item: HitItem; skuExact: boolean };
    const found = new Map<string, Hit>();
    const typedSku = sku.trim().toLowerCase();
    if (typedSku) {
      for (const it of existingItems) {
        if ((it.sku ?? "").trim().toLowerCase() === typedSku)
          found.set(it.item, { item: it, skuExact: true });
      }
    }
    const q = itemName.trim().toLowerCase();
    if (q.length >= 3) {
      const words = q.split(/\s+/).filter(Boolean);
      const scored = existingItems
        .filter((it) => !found.has(it.item))
        .map((it) => ({
          it,
          score: Math.max(
            wordMatchScore(q, it.item),
            it.formalName ? wordMatchScore(q, it.formalName) : 0,
          ),
        }))
        .filter((s) => s.score >= words.length)
        .sort((a, b) => b.score - a.score);
      for (const s of scored.slice(0, 3))
        found.set(s.it.item, { item: s.it, skuExact: false });
    }
    return [...found.values()].slice(0, 3);
  }, [scan, itemName, sku, existingItems]);

  // An unresolved code's contribution now lives in the shared
  // BarcodeContributeCard (client/src/BarcodeContribute.tsx),
  // rendered in the unresolved block below: the user is the
  // authority on the product in their hand (Derek, 2026-11-19 —
  // his Purell hand sanitizer, code 073852043433, is a Canadian
  // product the crowdsourced library doesn't carry and no
  // Canadian page lists by code, so neither confirmation source
  // could ever name it). The card saves the contribution through
  // confirmBarcodeProduct, and its onSaved turns this scan into
  // the "found" state with the contributed name.

  const stopCamera = () => {
    locatorStopRef.current?.();
    locatorStopRef.current = null;
    locatedBoxRef.current = null;
    setLocatedBox(null);
    autoReadRef.current = false;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    zoomCtl.detach();
    setCameraOn(false);
  };
  useEffect(() => stopCamera, []);

  const startCamera = async () => {
    // Only a device with no camera API at all is truly
    // unavailable: the camera just has to show the barcode's
    // numbers — reading them happens from a captured frame
    // (scanHitBarcodePhoto), not from decoding the bars, so no
    // platform barcode support is needed at all.
    if (!barcodeCameraSupported()) {
      setScan({
        kind: "failed",
        message:
          "Camera scanning isn't available here — type or paste the code instead.",
      });
      return;
    }
    // Camera permission is ask-once-and-remember (Derek,
    // 2026-11-28): a grant already in place opens the camera
    // with no prompt at all (getUserMedia just returns the
    // stream), and a never-asked permission gets the
    // platform's own one-time prompt below. Only a grant
    // revoked in the phone's settings is stopped here, with
    // the reason said plainly instead of a generic failure.
    if ((await devicePermissionState("camera")) === "denied") {
      setScan({
        kind: "failed",
        message: devicePermissionDeniedMessage(
          "camera",
          "type or paste the code instead",
        ),
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          // Ask for the camera's higher resolutions: pattern
          // detection now reads the whole view from a normal
          // holding distance, so the label's pixels come from
          // the sensor, not from moving in close.
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      streamRef.current = stream;
      // The stream is attached by the effect below once the
      // viewfinder has mounted — not from here.
      setCameraOn(true);
    } catch (e) {
      setScan({
        kind: "failed",
        message:
          e instanceof DOMException && e.name === "NotAllowedError"
            ? devicePermissionDeniedMessage(
                "camera",
                "type or paste the code instead",
              )
            : "The camera couldn't be opened — type or paste the code instead.",
      });
    }
  };

  // Attach the stream once the viewfinder is on screen. This
  // effect runs after the <video> element has mounted, so the
  // element is always there to receive the stream. The first
  // version attached from a requestAnimationFrame callback in
  // startCamera instead: the frame could fire before the
  // element mounted — most reliably on the first ever run,
  // while the phone was still coming back from the system
  // camera-permission prompt — and the attach then found no
  // element and silently stopped the camera it had just
  // started, so after permission was granted "Scan with
  // camera" appeared to do nothing at all (Derek's phone
  // report). If the element or stream is somehow missing
  // here, the failure is said out loud, never silent.
  useEffect(() => {
    if (!cameraOn) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) {
      stopCamera();
      setScan({
        kind: "failed",
        message:
          "The camera couldn't be opened — type or paste the code instead.",
      });
      return;
    }
    video.srcObject = stream;
    zoomCtl.attachStream(stream);
    void video.play().catch(() => undefined);
    // Start the pattern locator over the whole view: it
    // reports the located pattern's box for the highlight,
    // and once a pattern has held for its lock-on moment it
    // fires the numbers read cropped to that pattern (the
    // decoded code itself is deliberately not used — see the
    // locator state above). captureNumbersFrame and
    // stopCamera are component-scope closures; the locator
    // starts once per camera opening.
    locatorStopRef.current = startLiveBarcodeDecode(
      video,
      () => {
        if (autoReadRef.current) return;
        autoReadRef.current = true;
        void captureNumbersFrame(locatedBoxRef.current);
      },
      (box) => {
        locatedBoxRef.current = box;
        setLocatedBox(box);
      },
      { getDigitalZoom: () => zoomCtl.digitalZoom },
    );
    return () => {
      locatorStopRef.current?.();
      locatorStopRef.current = null;
    };
    // zoomCtl is the camera-zoom hook object; attachStream is
    // stable across renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOn]);

  // The numbers read itself: a captured frame or a picked photo
  // goes to the server, which reads the digit strip under the
  // barcode. A code comes back only when the digits pass the
  // barcode check digit — then the usual lookup runs on it.
  // Digits that fail the check land in the code box, shown with
  // the failure, so a misread digit can be fixed by hand.
  const readNumbers = useMutation({
    mutationFn: async (image: {
      dataBase64: string;
      mimeType: string;
    }) => await api.scanHitBarcodePhoto({ image }),
    onSuccess: (res) => {
      if (!res.ok) {
        setScan({
          kind: "failed",
          message:
            res.error ?? "The barcode numbers couldn't be read.",
        });
        return;
      }
      if (res.code) {
        stopCamera();
        setBarcode(res.code);
        lookup.mutate(res.code);
        return;
      }
      if (res.digitsRead) setBarcode(res.digitsRead);
      setScan({
        kind: "failed",
        message: `The numbers read as ${res.digitsRead ?? "—"}, but they don't pass the barcode check digit — a digit was likely misread. Fix the code in the box above, or line the numbers up and read them again.`,
      });
    },
    onError: () =>
      setScan({
        kind: "failed",
        message:
          "The numbers couldn't be read — try again, or type the code.",
      }),
  });

  /** The capture region for a located barcode pattern: the
      pattern's box widened a little and extended downward,
      because the digits the read needs are printed directly
      UNDER the bars — the crop has to carry the bars and the
      digit strip together. Display fractions, clamped to the
      frame. */
  const numbersRegionForBox = (box: BarcodeBox): BarcodeBox => {
    const x = Math.max(0, box.x - box.w * 0.08);
    const y = Math.max(0, box.y - box.h * 0.2);
    const right = Math.min(1, box.x + box.w * 1.08);
    const bottom = Math.min(1, box.y + box.h * 2.3);
    return { x, y, w: right - x, h: bottom - y };
  };

  /** Capture the current camera frame as a JPEG for the
      numbers read: only the relevant region is captured, at
      up to 1600px wide — the located pattern's region (see
      numbersRegionForBox) when the locator found one, mapped
      through the current zoom, or the guide frame's region
      for a manual read. (With the camera's own zoom the
      frame arrives zoomed and the digital factor is 1, so
      the same crop is just the framed area.) */
  const captureNumbersFrame = async (
    located?: BarcodeBox | null,
  ) => {
    const video = videoRef.current;
    if (!video) {
      setScan({
        kind: "failed",
        message:
          "The camera isn't ready yet — give it a moment and try again.",
      });
      return;
    }
    // Nothing in here may fail silently (Derek's phone report,
    // 2026-11-19: the read simply never happened): a capture
    // that throws says so, like every other failure here.
    try {
      // A view the webview left paused (it can refuse the
      // attach effect's play call, which isn't tied to a tap)
      // would capture a frozen or black frame — nudge it
      // playing from this tap, a real user gesture, and give
      // a stream that has only just opened a moment to deliver
      // its first frame before its size is read.
      await video.play().catch(() => undefined);
      if (video.videoWidth === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
      }
      if (video.videoWidth === 0) {
        setScan({
          kind: "failed",
          message:
            "The camera isn't ready yet — give it a moment and try again.",
        });
        return;
      }
      const region = digitalZoomRegion(
        located ? numbersRegionForBox(located) : BARCODE_VIEWFINDER,
        zoomCtl.digitalZoom,
      );
      const sx = region.x * video.videoWidth;
      const sy = region.y * video.videoHeight;
      const sw = region.w * video.videoWidth;
      const sh = region.h * video.videoHeight;
      const scale = Math.min(1, 1600 / sw);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(sw * scale));
      canvas.height = Math.max(1, Math.round(sh * scale));
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) {
        setScan({
          kind: "failed",
          message:
            "The photo couldn't be taken — try again, or type the code.",
        });
        return;
      }
      ctx2d.drawImage(
        video,
        sx,
        sy,
        sw,
        sh,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.85),
      );
      if (!blob) {
        setScan({
          kind: "failed",
          message:
            "The photo couldn't be taken — try again, or type the code.",
        });
        return;
      }
      readNumbers.mutate(await fileToBase64(blob));
    } catch {
      setScan({
        kind: "failed",
        message:
          "The photo couldn't be taken — try again, or type the code.",
      });
    }
  };

  /** A picked photo for the numbers read, downscaled before
      upload (phone photos are several megabytes; the reader
      needs the digits legible, not the full resolution). */
  const readNumbersFromPhoto = async (file: File) => {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(
        1,
        2000 / Math.max(bitmap.width, bitmap.height),
      );
      if (scale >= 1 && file.type === "image/jpeg") {
        bitmap.close();
        readNumbers.mutate(await fileToBase64(file));
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) throw new Error("no 2d context");
      ctx2d.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.85),
      );
      if (!blob) throw new Error("encode failed");
      readNumbers.mutate(await fileToBase64(blob));
    } catch {
      // A photo that can't be resized still gets its read from
      // the original bytes when they're a supported type.
      if (file.type === "image/jpeg" || file.type === "image/png") {
        readNumbers.mutate(await fileToBase64(file));
      } else {
        setScan({
          kind: "failed",
          message:
            "That photo couldn't be used — pick a JPEG or PNG photo of the barcode numbers.",
        });
      }
    }
  };

  const category =
    categoryChoice === NEW_OPTION ? newCategory.trim() : categoryChoice;
  const store = storeChoice === NEW_OPTION ? newStore.trim() : storeChoice;
  const stock = Number(stockText);
  const valid =
    category.length > 0 &&
    itemName.trim().length > 0 &&
    store.length > 0 &&
    stockText.trim() !== "" &&
    Number.isInteger(stock) &&
    stock >= 0 &&
    stock <= 9999;

  const add = useMutation({
    mutationFn: async () =>
      await api.addHitItem({
        category,
        item: itemName.trim(),
        stock,
        store,
        formalName: formalName.trim() ? formalName.trim() : null,
        sku: sku.trim() ? sku.trim() : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        queryClient.invalidateQueries({ queryKey: ["hit"] });
        onAdded(category);
      } else {
        setError(res.error ?? "That item couldn't be added.");
      }
    },
    onError: () => setError("That item couldn't be added. Try again."),
  });

  return (
    // noValidate (Derek, 2026-12-11): the form's own `valid`
    // check below is the only gate on adding — the browser's
    // native validation must never block it. It did: the barcode
    // box carried the lookup schema's `required` (via the FIELDS
    // spread), so a name-only add silently failed on the empty
    // barcode field — a barcode read as REQUIRED to add an item.
    // A barcode is an opportunity for specificity (it can fill in
    // the product name and SKU), never a requirement.
    <form
      noValidate
      className="mt-2 rounded-2xl px-4 py-4"
      style={{
        backgroundColor: "var(--surface)",
        border: "1px solid var(--border)",
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) {
          setError(
            "Add a category, an item name, a store and a stock count (a whole number from 0 to 9999) first.",
          );
          return;
        }
        if (!add.isPending) add.mutate();
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[var(--text)]">
          Add an item
        </h2>
        <button
          type="button"
          aria-label="Cancel adding an item"
          onClick={onClose}
          className="rounded-full px-3 py-1 text-sm font-bold text-[var(--dim)]"
        >
          Cancel
        </button>
      </div>

      <div
        className="mt-3 rounded-xl px-3 py-3"
        style={{ backgroundColor: "var(--surface-alt)" }}
      >
        <p className={fieldLabelClass}>
          Scan a barcode <span className="normal-case">(optional)</span>
        </p>
        <p className="mt-1 text-xs text-[var(--dim)]">
          A scan or lookup can fill in the product name and SKU
          for you — or skip it and just type the item&rsquo;s
          details below. A barcode is never required to add an
          item.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            // The spread stamps this box `required` (the lookup
            // schema's code is a required, min-4 field) — inert
            // here because the form is noValidate (see the form
            // above): the box is a lookup convenience, and an
            // empty one must never block adding the item by
            // hand. The Look up button keeps its own guard.
            {...FIELDS.lookupBarcode.code}
            type="text"
            inputMode="numeric"
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            placeholder="Barcode / UPC"
            aria-label="Barcode or UPC code"
            className="min-w-40 flex-1 rounded-xl px-3 py-2 text-sm text-[var(--text)]"
            style={fieldInputStyle}
          />
          <button
            type="button"
            onClick={() => {
              const code = barcode.trim();
              if (code) lookup.mutate(code);
            }}
            disabled={!barcode.trim() || lookup.isPending}
            className="rounded-full px-4 py-1 text-sm font-bold disabled:opacity-50"
            style={{
              backgroundColor: "var(--surface)",
              color: "var(--accent)",
              border: "1.5px solid var(--accent)",
            }}
          >
            {lookup.isPending ? "Looking up…" : "Look up"}
          </button>
          <button
            type="button"
            aria-label={cameraOn ? "Stop the barcode camera" : "Scan the barcode numbers with the camera"}
            onClick={() => (cameraOn ? stopCamera() : void startCamera())}
            className="rounded-full px-4 py-1 text-sm font-bold"
            style={{
              backgroundColor: "var(--surface)",
              color: "var(--accent)",
              border: "1.5px solid var(--accent)",
            }}
          >
            {cameraOn ? "Stop camera" : "Scan the numbers"}
          </button>
          <button
            type="button"
            aria-label="Read the barcode numbers from a photo"
            onClick={() => photoInputRef.current?.click()}
            disabled={readNumbers.isPending}
            className="rounded-full px-4 py-1 text-sm font-bold disabled:opacity-50"
            style={{
              backgroundColor: "var(--surface)",
              color: "var(--accent)",
              border: "1.5px solid var(--accent)",
            }}
          >
            {readNumbers.isPending ? "Reading…" : "Photo of the numbers"}
          </button>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            aria-label="Photo of the barcode numbers"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void readNumbersFromPhoto(file);
            }}
          />
        </div>
        {cameraOn && (
          <div className="mt-2" ref={finderRef}>
            <div
              className="relative overflow-hidden rounded-xl"
              style={{ touchAction: "none" }}
              {...zoomCtl.pinchProps}
            >
              <video
                ref={videoRef}
                muted
                playsInline
                aria-label="Barcode camera view — hold the barcode anywhere in the view; the camera finds its pattern and reads the numbers under it"
                className="block w-full"
                style={zoomCtl.videoStyle}
              />
              {/* Viewfinder: the guide frame. While the camera
                  is looking it pulses in the vivid orange
                  .scanner-looking-frame (theme.css) — the old
                  looking colour was the muted --amber token,
                  which vanished against the live feed on
                  Derek's phone. The frame is a guide only:
                  detection scans the whole view, and when a
                  pattern is located the green highlight below
                  locks onto the pattern itself, wherever it
                  sits, and the numbers read fires from there. */}
              <div
                aria-hidden="true"
                className="scanner-looking-frame pointer-events-none absolute rounded-lg border-[3px]"
                style={{
                  left: `${BARCODE_VIEWFINDER.x * 100}%`,
                  top: `${BARCODE_VIEWFINDER.y * 100}%`,
                  width: `${BARCODE_VIEWFINDER.w * 100}%`,
                  height: `${BARCODE_VIEWFINDER.h * 100}%`,
                }}
              />
              {/* The lock-on highlight around the located
                  pattern. */}
              {locatedBox && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute rounded-md"
                  style={{
                    left: `${locatedBox.x * 100}%`,
                    top: `${locatedBox.y * 100}%`,
                    width: `${locatedBox.w * 100}%`,
                    height: `${locatedBox.h * 100}%`,
                    border: "3px solid #4ade80",
                    boxShadow: "0 0 0 2px rgba(0, 0, 0, 0.35)",
                  }}
                />
              )}
              {/* The looking / found state, said on the view
                  itself so it can't be missed. */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold"
                style={{
                  backgroundColor: locatedBox ? "#4ade80" : "#ff9f0a",
                  color: "#1a1200",
                }}
              >
                {readNumbers.isPending
                  ? "Reading the numbers…"
                  : locatedBox
                    ? "Barcode found — reading its numbers…"
                    : "Looking for a barcode…"}
              </div>
            </div>
            <CameraZoomControls ctl={zoomCtl} />
            <p
              className="mt-1.5 text-xs font-semibold text-[var(--dim)]"
              role="status"
            >
              {readNumbers.isPending
                ? "Reading the numbers…"
                : locatedBox
                  ? "Barcode found — reading the numbers printed under it…"
                  : "Hold the barcode anywhere in the view, at a comfortable distance — the camera looks for its pattern across the whole view and reads the numbers under it on its own when it locks on. It opens zoomed in so the label is big without moving close; pinch or use the slider to adjust, and tap the view to refocus. Or line the numbers up in the frame and tap Read the numbers."}
            </p>
            <button
              type="button"
              aria-label="Read the numbers in the frame"
              disabled={readNumbers.isPending}
              onClick={() =>
                void captureNumbersFrame(locatedBoxRef.current)
              }
              className="mt-1 rounded-full px-4 py-1.5 text-sm font-bold disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {readNumbers.isPending
                ? "Reading the numbers…"
                : "Read the numbers"}
            </button>
          </div>
        )}
        {scan?.kind === "pending" && (
          <p className="mt-2 text-xs text-[var(--dim)]">
            Looking that code up — the crowdsourced barcode library
            (Canadian products) first, then Canadian websites only…
          </p>
        )}
        {scan?.kind === "found" && (
          <p className="mt-2 text-xs font-semibold" style={{ color: "var(--ok-text)" }}>
            Found: {scan.formalName} — filled in below. Check it over,
            then add.
            {scan.note ? (
              <span className="block font-normal text-[var(--dim)]">
                {scan.note}
              </span>
            ) : null}
          </p>
        )}
        {scan?.kind === "unresolved" && (
          <div className="mt-2">
            <p className="text-xs font-bold text-[var(--text)]">
              Not in the database
            </p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              That code didn&rsquo;t match a product confirmed as
              Canadian — checked in the crowdsourced barcode library
              and on Canadian websites only. No problem: add it to
              the inventory yourself. The code is already in the SKU
              field below — just fill in the item&rsquo;s details
              by hand and tap Add to HIT List.
            </p>
            <button
              type="button"
              aria-label="Add this item to the inventory manually — go to the item details below"
              onClick={() => {
                const el = document.getElementById("add-item");
                el?.scrollIntoView({ behavior: "smooth", block: "center" });
                el?.focus({ preventScroll: true });
              }}
              className="mt-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              Add to inventory manually — fill in the details below
            </button>
            {sku.trim() && (
              <BarcodeContributeCard
                code={sku.trim()}
                initialName={formalName.trim() || itemName.trim() || undefined}
                onSaved={(savedName) => {
                  setFormalName(savedName);
                  setScan({
                    kind: "found",
                    formalName: savedName,
                    note: "Contributed by you as a Canadian product — saved to HitBit's barcode database for future scans.",
                  });
                }}
              />
            )}
          </div>
        )}
        {scan?.kind === "existing" && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-xs text-[var(--text)]">
              That code is <strong>{scan.item}</strong> — already on
              the HIT List.
            </p>
            {bumped ? (
              <p className="text-xs font-semibold" style={{ color: "var(--ok-text)" }}>
                Added 1 to its stock.
              </p>
            ) : (
              <button
                type="button"
                aria-label={`Add one to the stock of ${scan.item} instead of adding a duplicate`}
                disabled={bumpBusy}
                onClick={() => bumpExistingItem(scan.item)}
                className="rounded-full px-3 py-0.5 text-xs font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                Add 1 to its stock instead
              </button>
            )}
          </div>
        )}
        {scan?.kind === "failed" && (
          <p className="mt-2 text-xs" style={{ color: "var(--red)" }}>
            {scan.message}
          </p>
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="add-category" className={fieldLabelClass}>
            Category
          </label>
          <select
            id="add-category"
            value={categoryChoice}
            onChange={(e) => setCategoryChoice(e.target.value)}
            className={fieldInputClass}
            style={fieldInputStyle}
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            <option value={NEW_OPTION}>New category…</option>
          </select>
          {categoryChoice === NEW_OPTION && (
            <input
              {...FIELDS.addHitItem.category}
              type="text"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="Category name"
              aria-label="New category name"
              className={`${fieldInputClass} mt-2`}
              style={fieldInputStyle}
            />
          )}
        </div>

        <div>
          <label htmlFor="add-item" className={fieldLabelClass}>
            Item name
          </label>
          <input
            {...FIELDS.addHitItem.item}
            id="add-item"
            type="text"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="e.g. Dish Soap"
            className={fieldInputClass}
            style={fieldInputStyle}
          />
        </div>

        <div>
          <label htmlFor="add-stock" className={fieldLabelClass}>
            Stock count
          </label>
          <input
            {...FIELDS.addHitItem.stock}
            id="add-stock"
            type="number"
            inputMode="numeric"
            value={stockText}
            onChange={(e) => setStockText(e.target.value)}
            className={fieldInputClass}
            style={fieldInputStyle}
          />
        </div>

        <div>
          <label htmlFor="add-store" className={fieldLabelClass}>
            Store
          </label>
          <select
            id="add-store"
            value={storeChoice}
            onChange={(e) => setStoreChoice(e.target.value)}
            className={fieldInputClass}
            style={fieldInputStyle}
          >
            {stores.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            <option value={NEW_OPTION}>Another store…</option>
          </select>
          {storeChoice === NEW_OPTION && (
            <input
              {...FIELDS.addHitItem.store}
              type="text"
              value={newStore}
              onChange={(e) => setNewStore(e.target.value)}
              placeholder="Store name"
              aria-label="Other store name"
              className={`${fieldInputClass} mt-2`}
              style={fieldInputStyle}
            />
          )}
        </div>

        <div>
          <label htmlFor="add-formal" className={fieldLabelClass}>
            Formal item name <span className="normal-case">(optional)</span>
          </label>
          <input
            {...FIELDS.addHitItem.formalName}
            id="add-formal"
            type="text"
            value={formalName}
            onChange={(e) => setFormalName(e.target.value)}
            placeholder="Full product name, brand & size"
            className={fieldInputClass}
            style={fieldInputStyle}
          />
        </div>

        <div>
          <label htmlFor="add-sku" className={fieldLabelClass}>
            SKU <span className="normal-case">(if available)</span>
          </label>
          <input
            {...FIELDS.addHitItem.sku}
            id="add-sku"
            type="text"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="Store SKU / item number"
            className={fieldInputClass}
            style={fieldInputStyle}
          />
        </div>
      </div>

      {backSearchMatches.length > 0 && (
        <div
          className="mt-3 rounded-xl border px-3 py-2"
          style={{
            borderColor: "var(--amber)",
            backgroundColor: "var(--amber-soft)",
          }}
        >
          <p className="text-xs font-bold">
            Wait — this may already be on your HIT List
          </p>
          <p className="mt-0.5 text-xs">
            What you typed matches{" "}
            {backSearchMatches.length === 1 ? "an item" : "items"}{" "}
            already on the list — the scan may have just misread
            the barcode. Add to the existing item instead of
            adding a duplicate:
          </p>
          <div className="mt-1.5 flex flex-col gap-1">
            {backSearchMatches.map(({ item, skuExact }) => (
              <div
                key={item.item}
                className="flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold leading-tight">
                    {item.item}
                  </span>
                  <span className="block text-xs text-[var(--dim)]">
                    {item.category}
                    {item.sku ? ` · SKU ${item.sku}` : ""}
                    {skuExact
                      ? " · the SKU you typed matches this item exactly"
                      : ""}
                  </span>
                </span>
                {backBumped === item.item ? (
                  <span
                    className="shrink-0 text-xs font-semibold"
                    style={{ color: "var(--ok-text)" }}
                  >
                    Added 1 to its stock
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={`Add one to the stock of ${item.item} instead of adding a duplicate`}
                    disabled={bumpBusy}
                    onClick={() =>
                      bumpExistingItem(item.item, () =>
                        setBackBumped(item.item),
                      )
                    }
                    className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }}
                  >
                    Add 1 to its stock instead
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p className="mt-3 text-sm" style={{ color: "var(--red)" }}>
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!valid || add.isPending}
        className="mt-4 w-full rounded-full py-2 text-sm font-bold disabled:opacity-50"
        style={{
          backgroundColor: "var(--accent)",
          color: "var(--accent-text)",
        }}
      >
        {add.isPending ? "Adding…" : "Add to HIT List"}
      </button>
      <p className="mt-2 text-center">
        <InfoButton ariaLabel="About adding an item">
          <InfoText>
            The item appears right away and a price check starts
            automatically.
          </InfoText>
        </InfoButton>
      </p>
    </form>
  );
}

function fractionBoxStyle(inStock: number, total: number) {
  const pct = total > 0 ? (inStock / total) * 100 : 0;
  if (pct >= 75) {
    return {
      backgroundColor: "var(--ok-bg)",
      color: "var(--ok-text)",
      border: "1px solid var(--ok-text)",
    };
  }
  if (pct >= 25) {
    return {
      backgroundColor: "var(--amber-soft)",
      color: "var(--amber)",
      border: "1px solid var(--amber)",
    };
  }
  return {
    backgroundColor: "var(--red-soft)",
    color: "var(--red)",
    border: "1px solid var(--red)",
  };
}

/** The counted-last stamp (audit #16) for the HIT List page:
    "Last counted: [15/11/26] · today" / "· yesterday" /
    "· 3 days ago", from the most recent daily stock snapshot
    date ("YYYY-MM-DD"); "Not counted yet" when no snapshot
    exists yet. */
function hitCountedLabel(dateKey: string | null): string {
  if (!dateKey) return "Not counted yet";
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return "Not counted yet";
  const startOfDay = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round(
    (startOfDay(new Date()) - startOfDay(date)) / 86_400_000,
  );
  const rel =
    days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return `Last counted: ${fmtDateDMY(date)} · ${rel}`;
}

/**
 * Count stock as a Settings Refresh item (Derek, 2026-11-28):
 * the HIT List stocktake counts as a refresh-type action, so
 * it lives in HIT Settings → Refresh beside the sales
 * Refresh and the Calendar refresh, in the same bordered-box
 * shape — and it is the ONLY Count stock control now: the
 * HIT List header's own Count stock button and counted-last
 * stamp were removed later the same day at Derek's ask, now
 * that this item is set up. The stocktake itself is HIT List tab state, so this
 * button goes through onCountStock: the App raises the shared
 * stocktake request (stocktakeRequest.ts), closes Settings,
 * and jumps to the HIT List tab, which starts the stocktake
 * on arrival. The stamp underneath is the counted-last line
 * that used to sit under the header's Count stock button,
 * from the same ["hit"] query.
 */
export function CountStockItem({
  onCountStock,
}: {
  /** Closes Settings, jumps to the HIT List tab, and raises
      the stocktake request the tab consumes on arrival. */
  onCountStock: () => void;
}) {
  const hit = useQuery({
    queryKey: ["hit"],
    queryFn: () => fetchFullHitList(),
  });
  return (
    <div>
      <div className="flex w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5">
        <span className="text-base font-semibold text-[var(--text)]">
          Count stock
        </span>
        <button
          type="button"
          aria-label="Count stock — go to the HIT List and start a stocktake of the whole list"
          onClick={onCountStock}
          className="shrink-0 rounded-full px-3 py-1.5 text-sm font-bold whitespace-nowrap"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--accent)",
            border: "1.5px solid var(--accent)",
          }}
        >
          Start
        </button>
      </div>
      <p className="px-1 pt-1.5 text-sm text-[var(--dim)]">
        {hitCountedLabel(hit.data?.lastCountedDate ?? null)}
      </p>
    </div>
  );
}

/**
 * The edit-item pop-up (Derek's request): every item listed in
 * the HIT inventory — its category-group rows and the rows of
 * the search dropdown — carries a small Edit button that opens
 * this form, so the item's own contents can be fixed in place:
 * category, store, formal product name and SKU. Saving calls
 * updateHitItem (app-added items are updated on their own
 * record; sheet items keep the edit in the app, applied over
 * the sheet on every read). The item's name and stock are not
 * here — stock has its own steppers and the stocktake.
 *
 * The SKU field also carries a "Find the SKU in the barcode
 * library" search (Derek, 2026-11-28): for an item with no SKU
 * recorded, the user searches the barcode libraries by name
 * (searchBarcodeLibraryByName — Canadian products only, the
 * scanner's rule), taps a candidate to see its picture and
 * details, and confirming fills the SKU field; this same Save
 * changes then applies it. The search narrows with the item's
 * picked store when there is one (name + store searched
 * together) and broadens in steps — name alone, then its word
 * groups — until at least three candidates show (Derek,
 * 2026-11-28).
 *
 * The pop-up shows at the TOP of the screen (Derek's standing
 * rule for pop-ups, 2026-11-18: any pop-up created from now on
 * opens at the top, this one included — it used to be a bottom
 * sheet). It also carries the Delete option: "Delete item"
 * swaps the card to an "are you sure" confirmation, in the
 * same top-of-screen pop-up, and only confirming there calls
 * deleteHitItem.
 */
function EditHitItemPopup({
  item,
  categories,
  stores,
  onClose,
}: {
  item: HitItem;
  categories: string[];
  stores: string[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState(item.category);
  const [store, setStore] = useState(item.store);
  const [formalName, setFormalName] = useState(item.formalName ?? "");
  const [sku, setSku] = useState(item.sku ?? "");
  const [error, setError] = useState<string | null>(null);
  // Delete flow: "Delete item" first swaps the card to its
  // "are you sure" confirmation; only the confirmation's Delete
  // button calls deleteHitItem.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: async () => await api.deleteHitItem({ item: item.item }),
    onSuccess: (res) => {
      if (res.ok) {
        void queryClient.invalidateQueries({ queryKey: ["hit"] });
        onClose();
      } else {
        setDeleteError(res.error ?? "That item couldn't be deleted.");
      }
    },
    onError: () => setDeleteError("That item couldn't be deleted. Try again."),
  });
  const save = useMutation({
    mutationFn: async () =>
      await api.updateHitItem({
        item: item.item,
        category: category.trim(),
        store: store.trim(),
        formalName: formalName.trim() ? formalName.trim() : null,
        sku: sku.trim() ? sku.trim() : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        void queryClient.invalidateQueries({ queryKey: ["hit"] });
        onClose();
      } else {
        setError(res.error ?? "That item couldn't be saved.");
      }
    },
    onError: () => setError("That item couldn't be saved. Try again."),
  });
  const canSave =
    category.trim().length > 0 &&
    store.trim().length > 0 &&
    !save.isPending;
  // Find-the-SKU search (Derek, 2026-11-28): an item with no
  // SKU recorded can be searched by name in the barcode
  // libraries from here; a candidate (Canadian products only —
  // the scanner's rule, enforced server-side) shows its
  // picture and details for confirmation, and confirming fills
  // the SKU field above — the item's own Save changes then
  // applies it like any typed SKU.
  type SkuCandidate =
    ApiResponse<typeof api, "searchBarcodeLibraryByName">["candidates"][number];
  const [skuSearchOpen, setSkuSearchOpen] = useState(false);
  const [skuQuery, setSkuQuery] = useState(item.formalName ?? item.item);
  const [skuResults, setSkuResults] = useState<SkuCandidate[] | null>(
    null,
  );
  // The searches the server actually ran for the results on
  // show, in order — more than one means the first search
  // didn't fill the list and the search broadened in steps.
  const [skuSearchedQueries, setSkuSearchedQueries] = useState<
    string[]
  >([]);
  const [skuSearchError, setSkuSearchError] = useState<string | null>(
    null,
  );
  const [skuPick, setSkuPick] = useState<SkuCandidate | null>(null);
  const [skuAppliedNote, setSkuAppliedNote] = useState<string | null>(
    null,
  );
  const skuSearch = useMutation({
    mutationFn: async (args: { query: string; store: string }) =>
      await api.searchBarcodeLibraryByName({
        query: args.query,
        store: args.store,
      }),
    onSuccess: (res) => {
      setSkuResults(res.candidates);
      setSkuSearchedQueries(res.searchedQueries);
      setSkuPick(null);
    },
    onError: () =>
      setSkuSearchError("That search couldn't run just now. Try again."),
  });
  const runSkuSearch = () => {
    if (skuQuery.trim().length < 2 || skuSearch.isPending) return;
    setSkuSearchError(null);
    setSkuResults(null);
    setSkuSearchedQueries([]);
    setSkuPick(null);
    // The store picked in this same pop-up rides along so the
    // server can narrow the search with it (Derek, 2026-11-28).
    skuSearch.mutate({ query: skuQuery.trim(), store: store.trim() });
  };
  const fieldCls =
    "mt-1 w-full rounded-lg border px-3 py-2 text-sm text-[var(--text)]";
  const fieldStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;
  const labelCls = "mt-2 block text-sm font-bold text-[var(--text)]";
  return (
    <>
    <TopPopupShell label={`Edit ${item.item}`} onBackdropClick={onClose}>
      <div
        className="w-full max-w-sm rounded-2xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-bold text-[var(--text)]">
            Edit item
          </h3>
          {/* Small ✕ in the pop-up's top-right corner (Derek's
              request): closes the pop-up, same as Cancel or a
              tap outside. */}
          <button
            type="button"
            aria-label={`Close the edit pop-up for ${item.item}`}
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
        <p className="mt-1 text-sm font-semibold text-[var(--text)]">
          {item.item}
        </p>
        <div>
          <label htmlFor="edit-hit-category" className={labelCls}>
            Category
          </label>
          <input
            {...FIELDS.updateHitItem.category}
            id="edit-hit-category"
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
            autoComplete="off"
            list="edit-hit-categories"
          />
          <datalist id="edit-hit-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor="edit-hit-store" className={labelCls}>
            Store
          </label>
          <input
            {...FIELDS.updateHitItem.store}
            id="edit-hit-store"
            type="text"
            value={store}
            onChange={(e) => setStore(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
            autoComplete="off"
            list="edit-hit-stores"
          />
          <datalist id="edit-hit-stores">
            {stores.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor="edit-hit-formal" className={labelCls}>
            Formal product name
          </label>
          <input
            {...FIELDS.updateHitItem.formalName}
            id="edit-hit-formal"
            type="text"
            value={formalName}
            onChange={(e) => setFormalName(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="edit-hit-sku" className={labelCls}>
            SKU
          </label>
          <input
            {...FIELDS.updateHitItem.sku}
            id="edit-hit-sku"
            type="text"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
            autoComplete="off"
          />
        </div>
        {skuAppliedNote && (
          <p className="mt-2 text-sm font-semibold text-[var(--accent)]">
            {skuAppliedNote}
          </p>
        )}
        <button
          type="button"
          aria-expanded={skuSearchOpen}
          aria-label={`Search the barcode library for the SKU of ${item.item}`}
          onClick={() => setSkuSearchOpen((v) => !v)}
          className="mt-2 w-full rounded-full px-3 py-2 text-sm font-bold"
          style={{
            backgroundColor: "var(--surface-alt)",
            color: "var(--accent)",
            border: "1px solid var(--border)",
          }}
        >
          {skuSearchOpen ? "Close the SKU search" : "Find the SKU in the barcode library"}
        </button>
        {skuSearchOpen && (
          <div className="mt-2 rounded-xl border p-2" style={fieldStyle}>
            <label htmlFor="edit-hit-sku-search" className="block text-sm font-bold text-[var(--text)]">
              Search the barcode library
            </label>
            <div className="mt-1 flex gap-2">
              <input
                {...FIELDS.searchBarcodeLibraryByName.query}
                id="edit-hit-sku-search"
                type="text"
                value={skuQuery}
                onChange={(e) => setSkuQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    runSkuSearch();
                  }
                }}
                className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm text-[var(--text)]"
                style={fieldStyle}
                autoComplete="off"
              />
              <button
                type="button"
                aria-label="Search the barcode library by that name"
                disabled={skuQuery.trim().length < 2 || skuSearch.isPending}
                onClick={runSkuSearch}
                className="shrink-0 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                {skuSearch.isPending ? "Searching…" : "Search"}
              </button>
            </div>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Canadian products only — the same rule the scanner follows.
            </p>
            {store.trim() && (
              <p className="mt-1 text-sm text-[var(--dim)]">
                The store “{store.trim()}” is added to the search to
                narrow it; if too little matches, the search broadens
                step by step until at least three candidates show.
              </p>
            )}
            {skuSearchError && (
              <p className="mt-2 text-sm font-semibold text-[var(--red)]">
                {skuSearchError}
              </p>
            )}
            {skuSearch.isPending && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                Searching the barcode libraries…
              </p>
            )}
            {skuResults != null &&
              !skuPick &&
              skuSearchedQueries.length > 1 && (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  The first search didn’t fill the list, so it
                  broadened — it also tried{" "}
                  {skuSearchedQueries
                    .slice(1)
                    .map((q) => `“${q}”`)
                    .join(", ")}
                  .
                </p>
              )}
            {skuPick ? (
              <div className="mt-2">
                {skuPick.imageUrl && (
                  <img
                    src={skuPick.imageUrl}
                    alt={`Product photo of ${skuPick.formalName}`}
                    loading="lazy"
                    decoding="async"
                    className="h-36 w-full rounded-lg object-contain"
                    style={{ backgroundColor: "var(--surface-alt)" }}
                  />
                )}
                <p className="mt-2 text-sm font-bold text-[var(--text)]">
                  {skuPick.formalName}
                </p>
                {skuPick.brand && (
                  <p className="text-sm text-[var(--dim)]">
                    Brand: {skuPick.brand}
                  </p>
                )}
                {skuPick.quantity && (
                  <p className="text-sm text-[var(--dim)]">
                    Size: {skuPick.quantity}
                  </p>
                )}
                {skuPick.categories && (
                  <p className="text-sm text-[var(--dim)]">
                    {skuPick.categories}
                  </p>
                )}
                <p className="mt-1 text-sm text-[var(--text)]">
                  Barcode / SKU:{" "}
                  <span className="font-bold">{skuPick.code}</span>
                </p>
                <p className="text-sm text-[var(--dim)]">
                  {skuPick.source} · sold in Canada
                </p>
                <p className="mt-2 text-sm text-[var(--text)]">
                  Is this your item? Using it fills in the SKU above —
                  tap Save changes to keep it.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    aria-label={`Use barcode ${skuPick.code} as the SKU for ${item.item}`}
                    onClick={() => {
                      setSku(skuPick.code);
                      setSkuAppliedNote(
                        `SKU filled in from “${skuPick.formalName}” — tap Save changes to keep it.`,
                      );
                      setSkuPick(null);
                      setSkuSearchOpen(false);
                    }}
                    className="flex-1 rounded-full px-3 py-2 text-sm font-bold"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }}
                  >
                    Use this SKU
                  </button>
                  <button
                    type="button"
                    aria-label="Go back to the SKU search results"
                    onClick={() => setSkuPick(null)}
                    className="flex-1 rounded-full px-3 py-2 text-sm font-bold"
                    style={{
                      backgroundColor: "var(--surface-alt)",
                      color: "var(--text)",
                    }}
                  >
                    Not this one
                  </button>
                </div>
              </div>
            ) : skuResults != null ? (
              skuResults.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  No Canadian product in the barcode libraries matches
                  that search.
                </p>
              ) : (
                <div className="mt-2 flex flex-col gap-2">
                  {skuResults.map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      aria-label={`Check the match ${c.formalName}, barcode ${c.code}`}
                      onClick={() => setSkuPick(c)}
                      className="flex items-center gap-2 rounded-lg border px-2 py-2 text-left"
                      style={fieldStyle}
                    >
                      {c.imageUrl ? (
                        <img
                          src={c.imageUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-12 w-12 shrink-0 rounded object-contain"
                          style={{ backgroundColor: "var(--surface-alt)" }}
                        />
                      ) : null}
                      <span className="min-w-0">
                        <span className="block text-sm font-bold break-words text-[var(--text)]">
                          {c.formalName}
                        </span>
                        <span className="block text-sm text-[var(--dim)]">
                          Barcode: {c.code}
                        </span>
                        <span className="block text-sm text-[var(--dim)]">
                          {c.source} · sold in Canada
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )
            ) : null}
          </div>
        )}
        {error && (
          <p className="mt-2 text-sm font-semibold text-[var(--red)]">
            {error}
          </p>
        )}
        <div className="mt-4 flex gap-2">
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
            disabled={!canSave}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving…" : "Save changes"}
          </button>
        </div>
        <button
          type="button"
          className="mt-3 w-full rounded-full px-3 py-2 text-sm font-bold"
          style={{
            backgroundColor: "transparent",
            color: "var(--red)",
            border: "1px solid var(--red)",
          }}
          onClick={() => {
            setDeleteError(null);
            setConfirmingDelete(true);
          }}
        >
          Delete item
        </button>
      </div>
    </TopPopupShell>
    {confirmingDelete && (
      <TopPopupShell
        label={`Delete ${item.item}`}
        role="alertdialog"
        zIndex={60}
        onBackdropClick={() => setConfirmingDelete(false)}
      >
        <div
          className="w-full max-w-sm rounded-2xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-base font-bold text-[var(--text)]">
              Delete this item?
            </h3>
            <button
              type="button"
              aria-label={`Close the delete confirmation for ${item.item}`}
              onClick={() => setConfirmingDelete(false)}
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
          <p className="mt-1 text-sm text-[var(--text)]">
            Are you sure you want to delete{" "}
            <span className="font-bold">{item.item}</span> from your
            HIT List? It comes off the list right away — adding it
            again later brings it back.
          </p>
          {deleteError && (
            <p className="mt-2 text-sm font-semibold text-[var(--red)]">
              {deleteError}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              className="flex-1 rounded-full px-3 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--surface-alt)",
                color: "var(--text)",
              }}
              onClick={() => setConfirmingDelete(false)}
            >
              Keep item
            </button>
            <button
              type="button"
              className="flex-1 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
              style={{
                backgroundColor: "var(--red)",
                color: "#ffffff",
              }}
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      </TopPopupShell>
    )}
    </>
  );
}

export function HitListTab() {
  const [query, setQuery] = useState("");
  // Search dropdown + voice search (Derek's request): the same
  // option BIT Inventory Checks has, brought to the HIT List
  // search — a microphone button beside the bar (tap to talk
  // where speech recognition exists; in the in-app view the tap
  // focuses the bar and its placeholder switches to "Activate
  // mic on keyboard (bottom right)"), and the matches populate
  // LIVE in a dropdown from the search bar as each word lands,
  // typed or dictated, while the category groups stay put
  // underneath. Enter or the arrow button commits the search:
  // the dropdown closes, the keyboard closes, and the first
  // match in the groups below scrolls into view, with a
  // match-count line under the bar.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchSubmittedFor, setSearchSubmittedFor] = useState<
    string | null
  >(null);
  // Voice update (Derek's request): when the search text reads
  // as an item + an amount ("green box bags plus two"), a
  // confirmation card proposes the edit and NOTHING changes
  // until Confirm is tapped. voiceOrigin records how the text
  // arrived — true when it came through the microphone
  // (recognition, or keyboard dictation after the mic button
  // armed the hint) — so the confirmed entry is logged as a
  // "Voice entry"; typed text confirms as a "Manual entry".
  const [voiceOrigin, setVoiceOrigin] = useState(false);
  const [voiceDismissedFor, setVoiceDismissedFor] = useState<
    string | null
  >(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  // "Did you mean…?": when the item words don't match one
  // item unambiguously, the closest items are offered as
  // suggestions; picking one aims the proposal (and its
  // confirmation card) at that item for this exact text.
  const [voicePicked, setVoicePicked] = useState<{
    text: string;
    item: string;
  } | null>(null);
  // The item whose Edit pop-up is open (Derek's request):
  // picked from an Edit button on the item's group row or on
  // its row in the search dropdown.
  const [editItem, setEditItem] = useState<HitItem | null>(null);
  const scrollToFirstHitMatch = () => {
    requestAnimationFrame(() => {
      document
        .querySelector("[data-hit-first-match='true']")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  const voice = useVoiceSearch({
    onText: (text) => {
      setVoiceOrigin(true);
      setQuery(text);
      setSearchOpen(true);
      setSearchSubmittedFor(null);
    },
    onCommit: (text) => {
      setSearchSubmittedFor(text);
      setSearchOpen(false);
      scrollToFirstHitMatch();
    },
  });
  const runHitSearch = () => {
    const text = query.trim();
    setSearchSubmittedFor(text ? text : null);
    setSearchOpen(false);
    voice.inputRef.current?.blur();
    if (text) scrollToFirstHitMatch();
  };
  // End the voice session completely (Derek, 2026-11-28):
  // stop the recognizer where this view has one — the hook's
  // stop also freezes the bar's text, discarding any dictation
  // still in flight — and blur the search bar, which is what
  // ends the phone keyboard's own dictation in the in-app view
  // (dictation only writes into the focused bar). Derek's
  // report: the confirmation pop-up appeared while dictation
  // was still live, so it kept listening and kept searching
  // what he said, Cancel only dismissed the pop-up for the
  // text as it stood that instant, and the next dictated words
  // brought it straight back — he couldn't get out of it. The
  // still-focused bar was also why the pop-up's scroll stuck
  // with the keyboard open: the phone keeps a focused bar in
  // view and fights the pop-up layer's own scrolling. Popping
  // the voice off ends both. This full end runs on the
  // pop-up's own Confirm / Cancel — the pop-up's APPEARANCE
  // pops the voice off without the blur (see the effect at
  // voicePopupShown): blurring mid-dictation kills the
  // dictation session before its text commits, which is why
  // the first version of this fix left the bar empty on a
  // fresh mic press (Derek's retest, 2026-11-28).
  const endVoiceSession = () => {
    voice.stop();
    voice.inputRef.current?.blur();
  };
  const [showForm, setShowForm] = useState(false);
  // Every way the Add item form closes goes through here — its
  // Cancel button, the "Close" toggle above it, or a saved
  // item. (The "added" argument used to report the close to
  // the App for the receipt-line detour's return trip; receipt
  // items are added as counts in place now, so nothing outside
  // this tab needs the word any more.)
  const closeAddForm = (_added: boolean) => {
    setShowForm(false);
  };
  // Categories start collapsed; this set holds the ones the user has
  // manually expanded. While a search is active, any category with a
  // matching item is force-expanded regardless of this set.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expiringOpen, setExpiringOpen] = useState(false);
  // Stocktake mode: while on, each row shows an editable counted
  // value (drafts keyed by item name, seeded from effective stock
  // when the mode starts). "editing" shows the rows; "review" shows
  // the differences-only summary before anything is recorded.
  const [stocktakeOn, setStocktakeOn] = useState(false);
  const [stocktakeStage, setStocktakeStage] = useState<
    "editing" | "review"
  >("editing");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [stocktakeError, setStocktakeError] = useState<string | null>(
    null,
  );
  // Add-expiry row in the Expiring soon panel.
  const [newExpiryItem, setNewExpiryItem] = useState("");
  const [newExpiryDate, setNewExpiryDate] = useState("");

  const toggleCategory = (category: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  };

  const hit = useQuery({
    queryKey: ["hit"],
    queryFn: () => fetchFullHitList(),
    // Poll while any added item's automatic price check is still
    // running.
    refetchInterval: (queryArg) => {
      const pricePending = (queryArg.state.data?.items ?? []).some(
        (i) => i.priceInfo?.status === "pending",
      );
      return pricePending ? 4000 : false;
    },
  });

  const queryClient = useQueryClient();
  // Starter-pack confirmation (Smoother Inventory Input, slice
  // S1): the empty state offers starter packs; when one is added
  // the empty state gives way to the new list, so the "added /
  // skipped" confirmation is lifted here and stays visible above
  // the inventory until dismissed.
  const [packNote, setPackNote] = useState<string | null>(null);
  // Batched stock steppers (Derek's request): − / + taps no
  // longer save one at a time, one Activity log entry per tap.
  // Taps accumulate in a per-item queue — the count on the row
  // moves with every tap — and the whole run commits as ONE
  // stock update (a single Activity log entry) once the
  // tapping pauses. A run that nets to zero commits nothing
  // and logs nothing.
  // Offline counting (2026-11-27 build): counts that can't
  // reach the server wait in the on-device outbox. The count
  // shown on every row folds the waiting entries over the
  // server's number, so a count made with no connection is
  // simply the count — here, in the stocktake, in the voice
  // proposal — until it syncs and the server's number becomes
  // the same number.
  const outbox = useOutbox();
  const outboxFold = useMemo(
    () => hitOutboxFold(outbox.entries),
    [outbox.entries],
  );
  const effectiveStockOf = (i: HitItem): number => {
    const f = outboxFold.get(i.item.trim().toLowerCase());
    return f ? (f.base ?? i.stock) + f.delta : i.stock;
  };
  const BATCH_COMMIT_MS = 1600;
  const [queuedDeltas, setQueuedDeltas] = useState<
    Record<string, number>
  >({});
  const queuedRef = useRef<Record<string, number>>({});
  const commitTimersRef = useRef<Record<string, number>>({});
  // Mirror of each item's saved stock, read by pressAdjust to
  // keep a queued run from going below zero (filled in by the
  // allItems effect below, beside pendingByItemRef).
  const stockByItemRef = useRef<ReadonlyMap<string, number>>(
    new Map(),
  );
  const [batchError, setBatchError] = useState<string | null>(null);
  const commitQueuedRef = useRef<(item: string) => void>(() => {});
  const scheduleCommit = (
    item: string,
    delay: number = BATCH_COMMIT_MS,
  ) => {
    const timers = commitTimersRef.current;
    if (timers[item] != null) window.clearTimeout(timers[item]);
    timers[item] = window.setTimeout(() => {
      delete timers[item];
      commitQueuedRef.current(item);
    }, delay);
  };
  // The ONE commit for a whole run of taps (or one direct
  // number edit, or one confirmed voice update): online, the
  // delta goes straight to applyStockUpdate, which applies it
  // at once and records it as a single 'quick-adjust' audit
  // entry — the Activity log's "Manual entry" (a voice update
  // records "Voice entry"). With no connection — or a send
  // that dies on the way — the SAME action is recorded in the
  // on-device outbox under the op id minted for this attempt
  // and replays when the connection returns; the rows keep
  // showing the count because the display folds the outbox in
  // (see effectiveStockOf above), and the sync bar at the
  // bottom of the screen says it's saved on this device. A
  // server refusal (the item is gone, the count would go below
  // zero) is reported and never queued — replaying a refusal
  // would only be refused again.
  type StockCommitResult =
    | { status: "done" }
    | { status: "queued" }
    | { status: "refused"; error: string };
  const commitStockCount = async (
    item: string,
    delta: number,
    viaVoice: boolean,
  ): Promise<StockCommitResult> => {
    const opId = mintOpId();
    // While anything is still waiting in the outbox, a new
    // count queues behind it — the replay order stays the
    // order the counts were made in.
    if (navigator.onLine !== false && outboxPendingCount() === 0) {
      try {
        const res = await api.applyStockUpdate({
          item,
          delta,
          viaVoice,
          clientOpId: opId,
        });
        if (res.ok) {
          setBatchError(null);
          queryClient.invalidateQueries({ queryKey: ["hit"] });
          queryClient.invalidateQueries({ queryKey: ["planner"] });
          queryClient.invalidateQueries({ queryKey: ["activity"] });
          // A count change can move the item into or out of
          // the Shopping List's Out of Stock section (getList
          // derives it from this same stock), so the list is
          // refreshed too — without this the Shopping tab
          // kept serving its cached copy after a HIT List
          // update (Derek, 2026-11-28).
          queryClient.invalidateQueries({ queryKey: ["list"] });
          return { status: "done" };
        }
        return {
          status: "refused",
          error: res.error ?? "That stock change couldn't be saved.",
        };
      } catch {
        // The send failed — keep the count on the device
        // instead of losing it.
      }
    }
    enqueueOutbox({
      id: opId,
      kind: "hitStock",
      via: "update",
      item,
      delta,
      viaVoice,
      label: `${item} ${delta > 0 ? `+${delta}` : `−${-delta}`} — count`,
    });
    return { status: "queued" };
  };
  const commitQueued = (item: string) => {
    const delta = queuedRef.current[item] ?? 0;
    if (delta === 0) return;
    const rest = { ...queuedRef.current };
    delete rest[item];
    queuedRef.current = rest;
    setQueuedDeltas(rest);
    void commitStockCount(item, delta, false).then((r) => {
      if (r.status === "refused") setBatchError(r.error);
    });
  };
  commitQueuedRef.current = commitQueued;
  // Leaving the tab mid-run must not lose the taps: whatever is
  // still queued goes into the on-device outbox on the way out,
  // where it survives the tab (and the app) closing, and syncs
  // when the connection returns.
  useEffect(
    () => () => {
      for (const t of Object.values(commitTimersRef.current))
        window.clearTimeout(t);
      for (const [item, delta] of Object.entries(queuedRef.current)) {
        if (delta !== 0)
          enqueueOutbox({
            kind: "hitStock",
            via: "update",
            item,
            delta,
            viaVoice: false,
            label: `${item} ${delta > 0 ? `+${delta}` : `−${-delta}`} — count`,
          });
      }
    },
    [],
  );
  // Direct stock edit (Derek's request): tapping the stock
  // number between − and + swaps it for a number field seeded
  // with the count as shown (saved count plus any queued
  // taps), so a bigger correction is typed instead of tapped
  // out one by one. Saving folds any queued taps into the one
  // edit — a single commit, a single Activity log entry.
  const [stockEdit, setStockEdit] = useState<{
    item: string;
    text: string;
  } | null>(null);
  const openStockEdit = (it: HitItem) => {
    const shown = Math.max(
      0,
      effectiveStockOf(it) + (queuedRef.current[it.item] ?? 0),
    );
    setStockEdit({ item: it.item, text: String(shown) });
  };
  const saveStockEdit = (it: HitItem) => {
    if (!stockEdit || stockEdit.item !== it.item) return;
    const target =
      stockEdit.text.trim() === ""
        ? 0
        : Math.max(
            0,
            Math.min(9999, Math.trunc(Number(stockEdit.text) || 0)),
          );
    // The edit is measured from the saved count, so it already
    // includes any queued taps — drop the queue and its timer
    // and let the edit be the one commit.
    const timers = commitTimersRef.current;
    if (timers[it.item] != null) {
      window.clearTimeout(timers[it.item]);
      delete timers[it.item];
    }
    if (it.item in queuedRef.current) {
      const rest = { ...queuedRef.current };
      delete rest[it.item];
      queuedRef.current = rest;
      setQueuedDeltas(rest);
    }
    setStockEdit(null);
    // Measured from the count as shown (server + waiting
    // outbox entries), so the edit lands on the number the
    // user saw once everything syncs.
    const delta = target - effectiveStockOf(it);
    if (delta === 0) return;
    flashPress(it.item, delta);
    void commitStockCount(it.item, delta, false).then((r) => {
      if (r.status === "refused") setBatchError(r.error);
    });
  };
  // Press flash (Derek's rule): the pop-up chip beside an item's
  // name shows the change from the +/− button just pressed — a
  // PLUS number after + presses, a NEGATIVE number after −
  // presses — and fades away after five seconds. It must NOT
  // simply show the item's net pending delta: with +2 already
  // pending, one − press used to leave the chip reading "+1",
  // and a − press that cancelled a pending +1 made the chip
  // vanish with no negative pop-up at all. Consecutive presses
  // in the same direction add up (+1, +1 → +2); a press in the
  // opposite direction starts the pop-up over at that press's
  // sign, so the number on screen always matches the last
  // button pressed. When a pop-up's five seconds run out, the
  // net pending value it covered is remembered (coveredPending)
  // so the pending chip doesn't pop up a second time for the
  // same change; a pending delta that arrives any other way (a
  // stocktake, a change synced in) still shows its own chip,
  // with its own sign. coveredPending is also seeded at open
  // time with the pending values already waiting then (see the
  // seeding effect below), so a change left over from an
  // earlier session never greets the user with a chip — the
  // chip only appears for edits made while the list is open.
  const [pressFlash, setPressFlash] = useState<
    Record<string, { delta: number; seq: number }>
  >({});
  const [coveredPending, setCoveredPending] = useState<
    Record<string, number>
  >({});
  const flashTimersRef = useRef<Record<string, number>>({});
  const pendingByItemRef = useRef<ReadonlyMap<string, number>>(
    new Map(),
  );
  useEffect(
    () => () => {
      for (const t of Object.values(flashTimersRef.current))
        window.clearTimeout(t);
    },
    [],
  );
  const flashPress = (item: string, delta: number) => {
    setPressFlash((prev) => {
      const cur = prev[item];
      const base =
        cur && Math.sign(cur.delta) === Math.sign(delta)
          ? cur.delta
          : 0;
      return {
        ...prev,
        [item]: { delta: base + delta, seq: (cur?.seq ?? 0) + 1 },
      };
    });
    const timers = flashTimersRef.current;
    if (timers[item] != null) window.clearTimeout(timers[item]);
    timers[item] = window.setTimeout(() => {
      delete timers[item];
      setPressFlash((prev) => {
        if (!(item in prev)) return prev;
        const next = { ...prev };
        delete next[item];
        return next;
      });
      const pending = pendingByItemRef.current.get(item);
      if (pending != null && pending !== 0) {
        setCoveredPending((prev) =>
          prev[item] === pending
            ? prev
            : { ...prev, [item]: pending },
        );
      }
    }, 5200);
  };
  const pressAdjust = (item: string, delta: number) => {
    flashPress(item, delta);
    // Queue the tap instead of saving it on its own: the run
    // commits as one stock update when the tapping pauses
    // (see the batching block above). A run can never queue
    // the count below zero.
    const serverStock = stockByItemRef.current.get(item) ?? 0;
    const current = queuedRef.current[item] ?? 0;
    const next = Math.max(current + delta, -serverStock);
    if (next === current) return;
    queuedRef.current = { ...queuedRef.current, [item]: next };
    setQueuedDeltas(queuedRef.current);
    if (next === 0) {
      const timers = commitTimersRef.current;
      if (timers[item] != null) {
        window.clearTimeout(timers[item]);
        delete timers[item];
      }
      return;
    }
    scheduleCommit(item);
  };
  // Voice update confirm: applies the ONE proposed edit the
  // confirmation card showed — the full delta in a single
  // adjustment, recorded as a voice entry when the text
  // arrived by voice and a manual (quick-adjust) entry when
  // it was typed. The signed pop-up chip flashes for it just
  // as for a stepper press, with the sign of the change made.
  // A confirmed voice update commits through the same path as
  // the steppers (commitStockCount): online it lands at once;
  // with no connection it is saved on the device and syncs
  // later — either way the confirmed proposal is done, so the
  // card closes the same way. Only a server refusal keeps the
  // card up, with the reason.
  const [voiceBusy, setVoiceBusy] = useState(false);
  const applyVoiceAdjust = (args: {
    item: string;
    delta: number;
    viaVoice: boolean;
  }) => {
    setVoiceBusy(true);
    void commitStockCount(args.item, args.delta, args.viaVoice)
      .then((r) => {
        if (r.status === "refused") {
          setVoiceError(r.error);
          return;
        }
        flashPress(args.item, args.delta);
        // The confirmed proposal is done — the voice session
        // ends with it, so a still-live recognizer or keyboard
        // dictation can't write the next words into the bar
        // and propose all over again.
        endVoiceSession();
        setQuery("");
        setSearchOpen(false);
        setSearchSubmittedFor(null);
        setVoiceOrigin(false);
        setVoiceDismissedFor(null);
        setVoiceError(null);
        setVoicePicked(null);
      })
      .finally(() => setVoiceBusy(false));
  };
  // Sale-watch stars: watched items get sale-checked regardless of
  // stock, and show a ★ marker when they land on the Shopping List
  // on sale.
  const toggleWatch = useMutation({
    mutationFn: async (args: { item: string; watched: boolean }) =>
      await api.toggleItemWatch(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
  });

  // The Activity log itself moved into Settings (Derek's
  // request): the ActivityPage there runs the ["activity"]
  // query; this tab only invalidates that key after changes.
  // Stocktake confirm: records the differences as pending stock
  // adjustments (source "stocktake") for the auto-scan to apply.
  // Stocktake confirm: online, the counted values record at
  // once. With no connection, the whole stocktake is recorded
  // in the on-device outbox (under the op id minted for the
  // attempt) and replays in order — after any counts queued
  // before it, so the differences the server records are the
  // ones confirmed here. Either way the stocktake is done and
  // the mode closes; the sync bar says it's saved on this
  // device while it waits.
  const [stocktakeSaving, setStocktakeSaving] = useState(false);
  const confirmStocktake = (
    diffs: { item: string; counted: number }[],
  ) => {
    const finishUp = () => {
      setStocktakeOn(false);
      setStocktakeStage("editing");
      setCounts({});
      setStocktakeError(null);
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      queryClient.invalidateQueries({ queryKey: ["planner"] });
      queryClient.invalidateQueries({ queryKey: ["activity"] });
      // The stocktake is the Count stock refresh (it also
      // starts from Settings → Refresh): items it counted to
      // zero join the Shopping List's Out of Stock section
      // and items it restocked leave it, so the Shopping
      // List is refreshed with the counts (Derek, 2026-11-28
      // — the moved Count stock seemed to do nothing because
      // this refresh never reached the list).
      queryClient.invalidateQueries({ queryKey: ["list"] });
    };
    const opId = mintOpId();
    const queueIt = () => {
      enqueueOutbox({
        id: opId,
        kind: "hitStocktake",
        counts: diffs,
        label: `Stocktake — ${diffs.length} ${diffs.length === 1 ? "item" : "items"} counted`,
      });
      finishUp();
    };
    if (navigator.onLine === false || outboxPendingCount() > 0) {
      queueIt();
      return;
    }
    setStocktakeSaving(true);
    void api
      .recordStocktake({ counts: diffs, clientOpId: opId })
      .then((res) => {
        if (res.ok) finishUp();
        else
          setStocktakeError(
            res.error ?? "The stocktake couldn't be recorded.",
          );
      })
      .catch(() => queueIt())
      .finally(() => setStocktakeSaving(false));
  };
  const setExpiry = useMutation({
    mutationFn: async (args: { item: string; date: string | null }) =>
      await api.setItemExpiry(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hit"] });
    },
  });

  const allItems = hit.data?.items ?? [];
  // Mirror of each item's net pending delta, read by the press
  // flash timer when a pop-up expires (see flashPress above).
  useEffect(() => {
    pendingByItemRef.current = new Map(
      allItems.map((i) => [i.item, i.pendingDelta]),
    );
    stockByItemRef.current = new Map(
      allItems.map((i) => [i.item, effectiveStockOf(i)]),
    );
    // effectiveStockOf reads only outboxFold + the item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allItems, outboxFold]);
  // Pending deltas already waiting when the list opens are NOT
  // news: Derek reported the Green Box Bags row greeting him
  // with a "+1" chip that faded away every time he opened the
  // HIT List — a change from an earlier session still waiting
  // on the sheet, replayed on every mount because coveredPending
  // started empty. Seed coveredPending once, from the first
  // loaded data, with each item's pending value at open time,
  // so the chip stays down for those. It still pops the moment
  // a pending delta CHANGES while the list is open (a +/− press
  // expiring its flash, a stocktake, a change synced in),
  // because the new value no longer matches the seeded one.
  const pendingSeededRef = useRef(false);
  // A layout effect, so the seed lands before the first paint
  // of the loaded rows — the chip never flashes for one frame.
  useLayoutEffect(() => {
    if (pendingSeededRef.current || !hit.data) return;
    pendingSeededRef.current = true;
    setCoveredPending((prev) => {
      const next = { ...prev };
      for (const i of allItems)
        if (!(i.item in next)) next[i.item] = i.pendingDelta;
      return next;
    });
  }, [hit.data, allItems]);
  const formCategories = useMemo(
    () => [...new Set(allItems.map((i) => i.category))].filter(Boolean),
    [allItems],
  );
  const formStores = useMemo(
    () =>
      [...new Set(allItems.map((i) => i.store))].filter(Boolean).sort(),
    [allItems],
  );
  const q = query.trim().toLowerCase();
  // The voice-update parse of the current search text,
  // declared ahead of the filter because the filter searches
  // by its item phrase: when the text reads as an item plus
  // an amount ("green box bags add two", "dish soap subtract
  // one"), the dropdown and the groups below populate with
  // the ITEM the words name, while the confirmation card
  // (voiceProposal, below) proposes the edit — the search
  // does both, per Derek's request. Matching is word by
  // word, with the same prefix tolerance the proposal
  // scorer uses: every search word must match a word of
  // the item's name, in any order. (The old whole-string
  // substring test matched nothing at all for an
  // add/subtract utterance, so the list reported "Nothing
  // matches" underneath its own confirmation card.)
  const voiceParse = useMemo(() => parseVoiceUpdate(query), [query]);
  const searchText = voiceParse?.phrase ?? q;
  const searchWords = searchText.split(/\s+/).filter(Boolean);
  const filtered = allItems.filter((i) => {
    if (searchWords.length === 0) return true;
    return wordMatchScore(searchText, i.item) >= searchWords.length;
  });

  const groups = useMemo(() => {
    const order: string[] = [];
    const byCategory = new Map<string, HitItem[]>();
    for (const item of allItems) {
      if (!byCategory.has(item.category)) {
        byCategory.set(item.category, []);
        order.push(item.category);
      }
    }
    for (const item of filtered) {
      byCategory.get(item.category)?.push(item);
    }
    return order
      .map((category, index) => {
        const catAll = allItems.filter((i) => i.category === category);
        const totalInCat = catAll.length;
        const inStockInCat = catAll.filter((i) => i.stock > 0).length;
        return {
          category,
          index,
          items: byCategory.get(category) ?? [],
          totalInCat,
          inStockInCat,
        };
      })
      .filter((g) => g.items.length > 0);
  }, [allItems, filtered]);

  // The voice-update proposal for the current search text:
  // an unambiguous item + amount parse becomes ONE proposed
  // stock edit, shown on the confirmation card — the edit
  // itself happens only in applyVoiceAdjust, after Confirm. A
  // dismissed proposal stays down for that exact text, and
  // no proposal is offered mid-stocktake (its counts own the
  // rows then).
  const voiceProposal = useMemo(() => {
    if (!voiceParse || stocktakeOn) return null;
    if (voiceDismissedFor != null && voiceDismissedFor === query)
      return null;
    const picked =
      voicePicked && voicePicked.text === query
        ? (allItems.find((i) => i.item === voicePicked.item) ?? null)
        : null;
    const item =
      picked ??
      bestVoiceMatch(voiceParse.phrase, allItems, (p, i) =>
        wordMatchScore(p, i.item),
      );
    if (!item) return null;
    // The proposal is measured from the count as shown —
    // the server's number plus any counts still waiting in
    // the on-device outbox.
    const fold = outboxFold.get(item.item.trim().toLowerCase());
    const current = fold
      ? (fold.base ?? item.stock) + fold.delta
      : item.stock;
    const target =
      voiceParse.mode === "add"
        ? current + voiceParse.amount
        : voiceParse.mode === "subtract"
          ? current - voiceParse.amount
          : voiceParse.amount;
    return {
      item,
      current,
      target,
      delta: target - current,
      mode: voiceParse.mode,
      amount: voiceParse.amount,
    };
  }, [
    voiceParse,
    allItems,
    voiceDismissedFor,
    query,
    stocktakeOn,
    voicePicked,
    outboxFold,
  ]);
  // The "Did you mean…?" suggestions behind a parse whose
  // item words matched nothing unambiguously: the closest
  // items by matched words, best first.
  const voiceSuggestions = useMemo(() => {
    if (!voiceParse || voiceProposal || stocktakeOn) return [];
    if (voiceDismissedFor != null && voiceDismissedFor === query)
      return [];
    return allItems
      .map((i) => ({
        item: i,
        score: wordMatchScore(voiceParse.phrase, i.item),
      }))
      .filter((s) => s.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score || a.item.item.localeCompare(b.item.item),
      )
      .slice(0, 3)
      .map((s) => s.item);
  }, [
    voiceParse,
    voiceProposal,
    allItems,
    voiceDismissedFor,
    query,
    stocktakeOn,
  ]);

  // The moment a voice pop-up shows — the confirmation card
  // or the "Did you mean…?" picker in front of it — the voice
  // session pops off (Derek, 2026-11-28: "once a pop up shows
  // up, let's pop off the voice so that it doesn't continue to
  // record"). Edge-triggered: it fires on the pop-up's
  // appearance, not on every render while it stays up, and
  // the picker handing over to the confirmation card is one
  // continuous showing, so the session ends once, at the
  // first pop-up.
  //
  // The pop-off here deliberately does NOT blur the search
  // bar (Derek's retest, 2026-11-28: after the first version
  // of this fix, a fresh mic press captured nothing at all —
  // the bar never populated). The pop-up appears the instant
  // the dictated phrase parses, which is while the phone's
  // dictation is still live and its text not yet committed:
  // blurring at that moment kills the dictation session
  // outright and the utterance that summoned the pop-up is
  // lost with it. So appearance only stops the recognizer
  // (the hook's stop, which also freezes its in-flight
  // results) and freezes the bar against any further voice
  // input (voiceFreeze below); the text already delivered
  // stands exactly as it was. The full end — blur included —
  // happens on the pop-up's own Confirm / Cancel
  // (endVoiceSession), when the utterance is complete and
  // ending capture can lose nothing.
  const voicePopupShown =
    voiceProposal != null ||
    (voiceParse != null &&
      !stocktakeOn &&
      voiceDismissedFor !== query &&
      voiceSuggestions.length > 0);
  const voicePopupWasShown = useRef(false);
  useEffect(() => {
    if (voicePopupShown && !voicePopupWasShown.current) {
      voice.stop();
    }
    voicePopupWasShown.current = voicePopupShown;
    // voice.stop is stable in effect (it ends the current
    // session whatever render captured it); the pop-up's
    // appearance edge is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voicePopupShown]);
  // While a voice pop-up is up over text that arrived by
  // voice, the bar is frozen: read-only, and its onChange
  // stands down, so dictation still in flight when the
  // pop-up appeared can write nothing more into it — the
  // text freezes exactly as it stood when the session
  // popped off, and no late words re-search or re-summon
  // the pop-up. Manual text (voiceOrigin false) never
  // freezes: a typed proposal is dismissed by editing the
  // text, as always.
  const voiceFreeze = voicePopupShown && voiceOrigin;

  // Tap-away dismissal for the search results dropdown
  // (Derek's request): tapping anywhere outside the search
  // row — bar, buttons, microphone and the dropdown itself —
  // closes the dropdown. Gated off while a voice-counting
  // confirmation card or its "Did you mean…?" picker is
  // showing: that card closes only on its own Confirm or
  // Cancel, never on a tap away.
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  useTapAwayDismiss(
    searchOpen &&
      !voiceProposal &&
      !(voiceParse && voiceSuggestions.length > 0),
    searchWrapRef,
    () => setSearchOpen(false),
  );

  const total = hit.data?.totalItems ?? 0;
  const out = hit.data?.outOfStock ?? 0;
  const health =
    total > 0 ? Math.round(((hit.data?.inStock ?? 0) / total) * 1000) / 10 : 0;

  // ---- Stocktake ---------------------------------------------------
  const countedOf = (item: HitItem): number =>
    counts[item.item] ?? effectiveStockOf(item);
  const stocktakeDiffs = stocktakeOn
    ? allItems
        .filter((i) => countedOf(i) !== effectiveStockOf(i))
        .map((i) => ({
          item: i.item,
          from: effectiveStockOf(i),
          to: countedOf(i),
          delta: countedOf(i) - effectiveStockOf(i),
        }))
    : [];
  const startStocktake = () => {
    // Seed every count from the current effective stock (the
    // server's number plus any counts still waiting in the
    // on-device outbox), and open every category so the whole
    // list can be walked.
    setCounts(
      Object.fromEntries(
        allItems.map((i) => [i.item, effectiveStockOf(i)]),
      ),
    );
    setExpanded(
      new Set(
        [...new Set(allItems.map((i) => i.category))].filter(Boolean),
      ),
    );
    setStocktakeStage("editing");
    setStocktakeError(null);
    setStocktakeOn(true);
  };
  const cancelStocktake = () => {
    setStocktakeOn(false);
    setStocktakeStage("editing");
    setCounts({});
    setStocktakeError(null);
  };
  // A stocktake is started from HIT Settings → Refresh →
  // Count stock (Derek, 2026-11-28): that item raises the
  // shared stocktake request and jumps to this tab; once the
  // list data is in, the request starts the stocktake. The
  // flag is consumed either way, so it can't fire twice — or
  // restart a stocktake that's already running.
  const stocktakeRequested = useStocktakeRequested();
  useEffect(() => {
    if (!stocktakeRequested || !hit.data) return;
    clearStocktakeRequest();
    if (!stocktakeOn) startStocktake();
  }, [stocktakeRequested, hit.data, stocktakeOn]);
  // ---- Expiry --------------------------------------------------------
  // ONE "expiring soon" set (Beta 0.03, audit #4): the header count
  // and the panel list are exactly the items the row ⚠ chip flags —
  // an expiry within 3 days or already past (expiryChip is the one
  // definition) — ordered soonest-expiry first. Items with later
  // dates are not counted or listed here; their dates still show on
  // their own rows (see the row's "Expires …" line below).
  const expiringItems = allItems
    .filter((i) => expiryChip(i.expiry) != null)
    .sort((a, b) => (a.expiry ?? "").localeCompare(b.expiry ?? ""));
  const datedItems = allItems.filter((i) => i.expiry != null);
  // The Add-or-change picker's current selection's existing date,
  // so the picker can offer Clear for an already-dated item.
  const newExpiryCurrent = newExpiryItem
    ? (allItems.find((i) => i.item === newExpiryItem)?.expiry ?? null)
    : null;
  // The first search match in the groups below: committing the
  // search (Enter, the arrow, or a finished dictation) scrolls
  // to it, and its row carries the marker the scroll looks for.
  const firstMatchKey =
    q && filtered[0]
      ? `${filtered[0].category}-${filtered[0].item}`
      : null;

  return (
    <div>
      {/* Inventory summary */}
      <section className="pt-2">
        <div
          className="flex items-start justify-between gap-3 rounded-2xl px-5 py-4"
          style={{ backgroundColor: "var(--surface-alt)" }}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <p className="text-4xl font-bold tabular-nums leading-none text-[var(--text)]">
                {out}
              </p>
              <p className="pt-1 text-[17.5px] font-medium leading-tight text-[var(--dim)]">
                {out === 1 ? "item" : "items"} out of stock
              </p>
            </div>
            <div className="mt-2 flex items-start gap-2">
              <p className="text-4xl font-bold tabular-nums leading-none text-[var(--text)]">
                {total}
              </p>
              <p className="pt-1 text-[17.5px] font-medium leading-tight text-[var(--dim)]">
                tracked items
              </p>
            </div>
          </div>
          {/* Inventory health (Derek, 2026-11-22; moved to
              this top-right corner 2026-11-28, taking the slot
              the Add item button used to hold — the button now
              sits under the tracked items): the in-stock
              percentage in the SAME wheel (ring gauge) as the
              Analytics Budget & payday card's budget fill —
              the shared RingWheel component — with the
              percentage in the middle of the ring and the
              label "Inventory health" under it (the corner is
              too narrow for the beside-the-ring layout it had
              under the counts). The colour logic is unchanged
              from the colour-coded box this replaced: 86% and
              up green, 76–85% yellow, 75% and below red — now
              carried by the wheel's arc and the label text. */}
          <div className="flex shrink-0 flex-col items-center gap-1">
            <RingWheel
              frac={health / 100}
              centerText={`${health}%`}
              ariaLabel={`Inventory health: ${health}% in stock`}
              arcColor={
                health >= 86
                  ? "var(--ok-text)"
                  : health >= 76
                    ? "var(--amber)"
                    : "var(--out-text)"
              }
            />
            <p
              className="text-center text-lg font-extrabold leading-tight"
              style={{
                color:
                  health >= 86
                    ? "var(--ok-text)"
                    : health >= 76
                      ? "var(--amber)"
                      : "var(--out-text)",
              }}
            >
              Inventory health
            </p>
          </div>
        </div>
      </section>

      {/* Stocktake bar / review summary */}
      {stocktakeOn && (
        <section
          className="mt-2 rounded-2xl px-4 py-3"
          style={{
            backgroundColor: "var(--surface)",
            border: "1.5px solid var(--accent)",
          }}
        >
          {stocktakeStage === "editing" ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 text-sm text-[var(--text)]">
                <strong>Stocktake.</strong> Set each item&rsquo;s
                counted amount to what&rsquo;s actually on the shelf —{" "}
                {stocktakeDiffs.length === 0
                  ? "nothing differs yet."
                  : `${stocktakeDiffs.length} ${stocktakeDiffs.length === 1 ? "item differs" : "items differ"} so far.`}
              </p>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  aria-label="Cancel the stocktake and record nothing"
                  onClick={cancelStocktake}
                  className="rounded-full px-3 py-1 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--dim)",
                    border: "1px solid var(--border)",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  aria-label="Finish the stocktake and review the differences"
                  onClick={() => setStocktakeStage("review")}
                  className="rounded-full px-4 py-1 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--accent)",
                    color: "var(--accent-text)",
                  }}
                >
                  Finish stocktake
                </button>
              </div>
            </div>
          ) : (
            <div>
              <p className="text-sm font-bold text-[var(--text)]">
                {stocktakeDiffs.length === 0
                  ? "Everything matches"
                  : `Record ${stocktakeDiffs.length} ${stocktakeDiffs.length === 1 ? "change" : "changes"}?`}
              </p>
              {stocktakeDiffs.length === 0 ? (
                <p className="mt-1 text-sm text-[var(--dim)]">
                  Every counted amount matches the stock on record, so
                  there is nothing to record.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--border)]">
                  {stocktakeDiffs.map((d) => (
                    <li
                      key={d.item}
                      className="flex items-center justify-between gap-3 py-1.5 text-sm"
                    >
                      <span className="min-w-0 truncate font-semibold text-[var(--text)]">
                        {d.item}
                      </span>
                      <span className="shrink-0 tabular-nums text-[var(--dim)]">
                        {d.from} →{" "}
                        <strong className="text-[var(--text)]">
                          {d.to}
                        </strong>{" "}
                        (
                        <span
                          style={{
                            color:
                              d.delta > 0
                                ? "var(--ok-text)"
                                : "var(--red)",
                          }}
                        >
                          {d.delta > 0 ? `+${d.delta}` : d.delta}
                        </span>
                        )
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2">
                <InfoButton ariaLabel="About confirming a stocktake">
                  <InfoText>
                    Confirming records the differences as stock
                    changes, like the +/− steppers and purchases.
                  </InfoText>
                </InfoButton>
              </p>
              {stocktakeError && (
                <p
                  className="mt-2 text-sm"
                  style={{ color: "var(--red)" }}
                >
                  {stocktakeError}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-label="Back to counting without recording"
                  onClick={() => setStocktakeStage("editing")}
                  className="rounded-full px-3 py-1 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--dim)",
                    border: "1px solid var(--border)",
                  }}
                >
                  Back
                </button>
                <button
                  type="button"
                  aria-label="Cancel the stocktake and record nothing"
                  onClick={cancelStocktake}
                  className="rounded-full px-3 py-1 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--dim)",
                    border: "1px solid var(--border)",
                  }}
                >
                  Cancel
                </button>
                {stocktakeDiffs.length > 0 && (
                  <button
                    type="button"
                    aria-label="Confirm the stocktake changes"
                    disabled={stocktakeSaving}
                    onClick={() =>
                      confirmStocktake(
                        stocktakeDiffs.map((d) => ({
                          item: d.item,
                          counted: d.to,
                        })),
                      )
                    }
                    className="rounded-full px-4 py-1 text-sm font-bold disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }}
                  >
                    {stocktakeSaving
                      ? "Recording…"
                      : "Confirm changes"}
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Find: the search bar, its results dropdown and the
          microphone button. Typing
          — or dictating with the device keyboard's own
          microphone key, or the mic button's speech recognition
          where the view offers it — updates the dropdown LIVE
          as the text lands; the category groups underneath stay
          put. */}
      <section className="mt-2">
        <div className="flex items-center gap-2" ref={searchWrapRef}>
          <div className="relative min-w-0 flex-1">
            <div className="no-callout flex w-full items-stretch gap-2">
              <input
                ref={voice.inputRef}
                type="search"
                enterKeyHint="search"
                value={query}
                readOnly={voiceFreeze}
                onChange={(e) => {
                  // Frozen while a voice pop-up is up (see
                  // voiceFreeze): dictation still in flight
                  // when the session popped off writes nothing
                  // more — the bar's text stands as it was.
                  if (voiceFreeze) return;
                  // Text landing while the mic hint is armed is
                  // the phone keyboard's dictation — a voice
                  // entry. Once a query is under way by voice
                  // it stays a voice entry until it is cleared
                  // or confirmed; plain typing never sets this.
                  if (voice.hint) setVoiceOrigin(true);
                  if (e.target.value === "") setVoiceOrigin(false);
                  setQuery(e.target.value);
                  setSearchOpen(true);
                  setSearchSubmittedFor(null);
                  voice.clearHint();
                }}
                onFocus={() => {
                  if (query.trim()) setSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    runHitSearch();
                  } else if (e.key === "Escape") {
                    setQuery("");
                    setSearchOpen(false);
                    setSearchSubmittedFor(null);
                    setVoiceOrigin(false);
                    voice.clearHint();
                  }
                }}
                placeholder={voice.placeholder(
                  "Search the inventory…",
                )}
                aria-label="Search the inventory"
                aria-expanded={q.length > 0 && searchOpen}
                className="no-callout min-w-0 flex-1 rounded-full px-4 py-2 text-sm text-[var(--text)]"
                style={{
                  backgroundColor: "var(--surface)",
                  border: "1px solid var(--border)",
                }}
              />
              <button
                type="button"
                onClick={runHitSearch}
                aria-label="Search"
                title="Search"
                className="flex min-w-12 shrink-0 items-center justify-center rounded-full border px-3"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--dim)",
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <polyline points="13 5 20 12 13 19" />
                </svg>
              </button>
            </div>
            <AnimatedDropdown
              open={q.length > 0 && searchOpen && !voiceProposal}
            >
              <div
                role="region"
                aria-label="Search results"
                className="absolute inset-x-0 top-full z-30 mt-1 flex max-h-[50dvh] flex-col gap-1 overflow-y-auto overscroll-contain rounded-xl border p-2 pb-3 shadow-lg [-webkit-overflow-scrolling:touch] [touch-action:pan-y] [&>*]:shrink-0"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
              >
                <p className="px-1 text-sm font-bold text-[var(--dim)]">
                  {`Search results (${filtered.length} matches)`}
                </p>
                {filtered.length === 0 ? (
                  <p className="mt-1 px-1 text-sm font-semibold text-[var(--dim)]">
                    {`Nothing matches “${query.trim()}”.`}
                  </p>
                ) : (
                  <>
                    {filtered.slice(0, 40).map((item) => {
                      // The count as shown: the saved stock,
                      // plus any counts waiting in the
                      // on-device outbox, plus any taps still
                      // queued to commit as one entry (see the
                      // batching block).
                      const displayStock = Math.max(
                        0,
                        effectiveStockOf(item) +
                          (queuedDeltas[item.item] ?? 0),
                      );
                      const pill = stockPill(displayStock);
                      const catIdx = formCategories.indexOf(
                        item.category,
                      );
                      return (
                        <div
                          key={`${item.category}-${item.item}`}
                          className="flex flex-col gap-1.5 rounded-lg border px-2 py-2"
                          style={{
                            borderColor: "var(--border)",
                            backgroundColor: "var(--surface)",
                          }}
                        >
                          {/* Text zone (Derek's request): the
                              item's text gets its own dedicated
                              lines at the top of the result box —
                              the name on its own line, the store
                              and category on the line below — never
                              squeezed beside the controls, which
                              live on their own row underneath.
                              Fixed 15px name, wrapping when long
                              (the BIT dropdowns' plainName
                              pattern): FitItemName shrank names to
                              illegible sizes in narrow rows —
                              Derek's report. The main list rows
                              keep FitItemName unchanged. */}
                          <span className="block min-w-0">
                            <span className="block text-[15px] leading-snug font-semibold break-words text-[var(--text)]">
                              {item.item}
                            </span>
                            <span className="block text-sm break-words text-[var(--dim)]">
                              {item.store
                                ? `${item.store} · ${item.category}`
                                : item.category}
                            </span>
                          </span>
                          {/* Controls zone: the stock counter
                              (−, stock pill, +) and the Edit
                              button on their own row, clear of
                              the item text. */}
                          <span className="flex items-center gap-2">
                          {stockEdit?.item === item.item ? (
                            <>
                              <input
                                type="number"
                                inputMode="numeric"
                                aria-label={`Stock for ${item.item} — type the exact count`}
                                value={stockEdit.text}
                                autoFocus
                                onChange={(e) =>
                                  setStockEdit({
                                    item: item.item,
                                    text: e.target.value
                                      .replace(/[^0-9]/g, "")
                                      .slice(0, 4),
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter")
                                    saveStockEdit(item);
                                  if (e.key === "Escape")
                                    setStockEdit(null);
                                }}
                                className="h-12 w-16 shrink-0 rounded-full px-1 text-center text-base font-bold tabular-nums text-[var(--text)]"
                                style={{
                                  backgroundColor: "var(--surface)",
                                  border: "1.5px solid var(--accent)",
                                }}
                              />
                              <button
                                type="button"
                                aria-label={`Save stock for ${item.item}`}
                                onClick={() => saveStockEdit(item)}
                                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-bold"
                                style={{
                                  backgroundColor: "var(--accent)",
                                  color: "var(--accent-text)",
                                }}
                              >
                                ✓
                              </button>
                              <button
                                type="button"
                                aria-label={`Cancel editing stock for ${item.item}`}
                                onClick={() => setStockEdit(null)}
                                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-bold"
                                style={{
                                  backgroundColor: "var(--surface-alt)",
                                  color: "var(--text)",
                                }}
                              >
                                ✕
                              </button>
                            </>
                          ) : (
                            <>
                          <button
                            type="button"
                            aria-label={`Use one ${item.item}`}
                            disabled={displayStock <= 0}
                            onClick={() => pressAdjust(item.item, -1)}
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-bold disabled:opacity-40"
                            style={{
                              backgroundColor: "var(--surface-alt)",
                              color: "var(--text)",
                            }}
                          >
                            −
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit the stock count for ${item.item}, currently ${displayStock}`}
                            title="Tap to type the exact stock"
                            onClick={() => openStockEdit(item)}
                            className="flex min-h-12 shrink-0 items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[13px] font-bold leading-none"
                            style={{
                              ...pill.style,
                              ...(displayStock >= 2 && catIdx >= 0
                                ? {
                                    backgroundColor:
                                      categorySoft(catIdx),
                                    color: categoryText(catIdx),
                                  }
                                : {}),
                            }}
                          >
                            {pill.label}
                          </button>
                          <button
                            type="button"
                            aria-label={`Add one ${item.item}`}
                            onClick={() => pressAdjust(item.item, 1)}
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-bold disabled:opacity-40"
                            style={{
                              backgroundColor: "var(--surface-alt)",
                              color: "var(--text)",
                            }}
                          >
                            +
                          </button>
                            </>
                          )}
                          <button
                            type="button"
                            aria-label={`Edit ${item.item}`}
                            title={`Edit ${item.item}`}
                            onClick={() => setEditItem(item)}
                            className="ml-auto flex min-w-12 shrink-0 items-center justify-center rounded-full px-3 py-1 text-sm font-bold"
                            style={{
                              backgroundColor: "var(--surface-alt)",
                              color: "var(--accent)",
                              border: "1px solid var(--border)",
                            }}
                          >
                            Edit
                          </button>
                          </span>
                        </div>
                      );
                    })}
                    {filtered.length > 40 && (
                      <p className="mt-1 text-sm text-[var(--dim)]">
                        Showing the first 40 of {filtered.length}{" "}
                        matches — keep typing to narrow it down.
                      </p>
                    )}
                  </>
                )}
              </div>
            </AnimatedDropdown>
          </div>
          <VoiceMicButton
            listening={voice.listening}
            onToggle={voice.toggle}
            subject="an item name"
          />
        </div>
        <VoiceSearchStatus
          listening={voice.listening}
          note={voice.note}
        />
        {searchSubmittedFor != null &&
          searchSubmittedFor === query.trim() &&
          query.trim().length > 0 && (
            <p
              role="status"
              className="mt-1 text-xs font-semibold text-[var(--dim)]"
            >
              {filtered.length === 0
                ? `No items match “${searchSubmittedFor}”.`
                : `${filtered.length} ${
                    filtered.length === 1
                      ? "item matches"
                      : "items match"
                  } “${searchSubmittedFor}”.`}
            </p>
          )}
        {/* Voice update (Derek's request): an item + amount in
            the search bar proposes ONE edit on this card, and
            the inventory changes only when Confirm is tapped.
            When the item words match nothing unambiguously,
            the closest items are offered as "Did you mean…?"
            suggestions — picking one aims the same card at
            that item, still behind its Confirm. Both show in
            the top-of-screen popup (VoiceUpdateTopPopup): in
            this flow position the results dropdown floats over
            them and hid them (Derek's phone report). */}
        {voiceProposal && (
          <VoiceUpdateTopPopup
            label="Confirm the update before it is applied"
          >
            <VoiceUpdateConfirmCard
              viaVoice={voiceOrigin}
              busy={voiceBusy}
              error={voiceError}
              confirmDisabled={
                voiceProposal.delta === 0 || voiceProposal.target < 0
              }
              actionText={
                voiceProposal.mode === "add"
                  ? `Add ${voiceProposal.amount} to ${voiceProposal.item.item}`
                  : voiceProposal.mode === "subtract"
                    ? `Take ${voiceProposal.amount} from ${voiceProposal.item.item}`
                    : `Set ${voiceProposal.item.item} stock to ${voiceProposal.target}`
              }
              detailText={
                voiceProposal.target < 0
                  ? `Only ${voiceProposal.current} in stock — that would take it below zero.`
                  : voiceProposal.delta === 0
                    ? `${voiceProposal.item.item} is already at ${voiceProposal.current} — nothing to change.`
                    : `Stock: ${voiceProposal.current} → ${voiceProposal.target}`
              }
              onConfirm={() =>
                applyVoiceAdjust({
                  item: voiceProposal.item.item,
                  delta: voiceProposal.delta,
                  viaVoice: voiceOrigin,
                })
              }
              onCancel={() => {
                // Cancel ends the voice session completely
                // (Derek, 2026-11-28): no continued listening,
                // and the bar's text freezes as it stands, so
                // nothing re-searches or brings the pop-up back.
                endVoiceSession();
                setVoiceDismissedFor(query);
                setVoiceError(null);
                setVoicePicked(null);
              }}
            />
          </VoiceUpdateTopPopup>
        )}
        {!voiceProposal &&
          voiceParse &&
          !stocktakeOn &&
          voiceDismissedFor !== query && (
          <div className="mt-2">
            {voiceSuggestions.length > 0 ? (
              <VoiceUpdateTopPopup
                label="Did you mean one of these items"
              >
              <div
                role="group"
                aria-label="Did you mean one of these items"
                className="rounded-xl border p-3"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
              >
                <p className="text-sm font-bold text-[var(--text)]">
                  Did you mean…?
                </p>
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  That item didn&rsquo;t come up exactly. Tap the
                  one you meant and the{" "}
                  {voiceParse.mode === "add"
                    ? `+${voiceParse.amount}`
                    : voiceParse.mode === "subtract"
                      ? `−${voiceParse.amount}`
                      : `set to ${voiceParse.amount}`}{" "}
                  update will be ready to confirm.
                </p>
                <div className="mt-2 flex flex-col gap-1">
                  {voiceSuggestions.map((s) => (
                    <button
                      key={`${s.category}-${s.item}`}
                      type="button"
                      aria-label={`Use ${s.item} for this update`}
                      onClick={() => {
                        setVoicePicked({ text: query, item: s.item });
                        setVoiceError(null);
                      }}
                      className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--surface-alt)",
                      }}
                    >
                      <span className="min-w-0 truncate text-sm font-semibold text-[var(--text)]">
                        {s.item}
                      </span>
                      <span className="shrink-0 text-xs text-[var(--dim)]">
                        {s.category} · stock {s.stock}
                      </span>
                    </button>
                  ))}
                </div>
                {/* The picker's own Cancel — the pop-up no
                    longer dismisses on a backdrop tap (that
                    lost the proposal when Derek tapped away
                    to scroll or close the keyboard), so every
                    pop-up carries its own way out. */}
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    aria-label="Cancel the update"
                    onClick={() => {
                      // Same rule as the confirmation card's
                      // Cancel: the voice session ends with it.
                      endVoiceSession();
                      setVoiceDismissedFor(query);
                      setVoiceError(null);
                    }}
                    className="rounded-full border px-4 py-2 text-sm font-bold"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface)",
                      color: "var(--text)",
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
              </VoiceUpdateTopPopup>
            ) : (
              voiceOrigin && (
                <p role="status" className="text-xs font-semibold text-[var(--dim)]">
                  That item didn&rsquo;t come up — say the item
                  name again, or type it in the search bar.
                </p>
              )
            )}
          </div>
        )}
      </section>

      {packNote && (
        <div
          className="mt-3 flex items-start justify-between gap-2 rounded-xl border px-3 py-2"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--accent-soft)",
          }}
        >
          <p
            role="status"
            className="text-sm font-semibold text-[var(--text)]"
          >
            {packNote}
          </p>
          <button
            type="button"
            aria-label="Dismiss the starter pack confirmation"
            className="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-[var(--dim)]"
            onClick={() => setPackNote(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {batchError && (
        <p
          role="alert"
          className="mt-3 rounded-xl border px-3 py-2 text-sm font-semibold"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--red-soft)",
            color: "var(--red)",
          }}
        >
          {batchError}
        </p>
      )}

      {/* Inventory groups */}
      {hit.isPending ? (
        <p className="py-12 text-center text-sm text-[var(--dim)]">
          Loading the inventory…
        </p>
      ) : hit.error ? (
        <p
          className="py-12 text-center text-sm"
          style={{ color: "var(--red)" }}
        >
          The inventory couldn’t be loaded. Try again in a moment.
        </p>
      ) : allItems.length === 0 ? (
        <div className="py-10">
          <p className="text-center text-base font-semibold text-[var(--text)]">
            Your list builds itself as you shop — no typing it all
            in.
          </p>
          <p className="mx-auto mt-2 max-w-md text-center text-sm text-[var(--dim)]">
            What you buy, scan, and count lands here on its own. For
            a head start, add a starter pack below — or tap Add item
            below to start the list yourself.
          </p>
          <div className="mx-auto mt-5 max-w-md">
            <StarterPacks onResult={setPackNote} />
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-[var(--dim)]">
          {`Nothing matches “${query.trim()}”.`}
        </p>
      ) : (
        groups.map((group) => {
          // During an active search, categories with matches open up so
          // the matching items are visible; otherwise a category shows
          // only if the user expanded it (all start collapsed).
          const searching = q.length > 0;
          const isCollapsed = searching
            ? false
            : !expanded.has(group.category);
          const panelId = `hit-cat-${group.category.replace(/[^a-z0-9]+/gi, "-")}`;
          return (
            // Category dropdown spacing tightened (Derek,
            // 2026-11-22): mt-1 between sections (was mt-2) and
            // the panel sits mt-1 under its header (was mt-1.5),
            // so the list takes less height. The header button
            // itself keeps the 48px tap-target floor — its
            // height never came from padding.
            <section key={group.category} className="mt-1">
              <button
                type="button"
                aria-expanded={!isCollapsed}
                aria-controls={panelId}
                aria-label={`${group.category}, ${group.inStockInCat} of ${group.totalInCat} in stock. ${isCollapsed ? "Expand" : "Collapse"} category`}
                onClick={() => toggleCategory(group.category)}
                className="flex w-full items-center justify-between gap-3 px-1 text-left"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center text-[var(--dim)] transition-transform duration-200"
                    style={{
                      transform: isCollapsed ? "rotate(-90deg)" : "rotate(0deg)",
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
                  <span
                    aria-hidden="true"
                    className="inline-block h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: categoryHue(group.index) }}
                  />
                  <span className="truncate text-xl font-bold text-[var(--text)]">
                    {group.category}
                  </span>
                </span>
                {/* The category's stock count, taller and
                    wider than before (Derek's request): bigger
                    text on a roomier box so the fraction is easy
                    to read and the header row carries it
                    clearly. */}
                <span
                  className="shrink-0 rounded-lg px-4 py-2.5 text-sm font-bold tabular-nums leading-none"
                  style={fractionBoxStyle(group.inStockInCat, group.totalInCat)}
                >
                  {group.inStockInCat}/{group.totalInCat} stock
                </span>
              </button>
              {!isCollapsed && (
                <ul
                  id={panelId}
                  className="mt-1 divide-y rounded-2xl"
                  style={{
                    backgroundColor: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderTop: `3px solid ${categoryHue(group.index)}`,
                    ["--tw-divide-opacity" as string]: "1",
                  }}
                >
                  {group.items.map((item) => {
                    // The count as shown: the saved stock,
                    // plus any counts waiting in the on-device
                    // outbox, plus any taps still queued to
                    // commit as one entry (see the batching
                    // block).
                    const displayStock = Math.max(
                      0,
                      effectiveStockOf(item) +
                        (queuedDeltas[item.item] ?? 0),
                    );
                    const pill = stockPill(displayStock);
                    // A dated item outside the chip's 3-day window
                    // (Beta 0.03, audit #4): not counted or listed
                    // as expiring soon, but its date still shows on
                    // its own row, under the one-line row with the
                    // other extra info.
                    const farExpiry =
                      item.expiry != null &&
                      expiryChip(item.expiry) == null
                        ? item.expiry
                        : null;
                    const hasExtraInfo =
                      (item.forecastDays != null && item.stock > 0) ||
                      !!item.formalName ||
                      !!item.sku ||
                      !!item.priceInfo ||
                      farExpiry != null;
                    // The chips line (expiry chip, "Not in sheet
                    // yet", the pending-delta pop-up) only takes
                    // up its line when it actually holds a chip —
                    // an empty line was dead space in every row
                    // (Derek's condense request). This mirrors
                    // exactly what the chips line below renders.
                    const flashNow = pressFlash[item.item];
                    const showParChip =
                      (hit.data?.parsEnabled ?? false) && item.par > 0;
                    const chipRowVisible =
                      expiryChip(item.expiry) != null ||
                      showParChip ||
                      flashNow != null ||
                      (item.pendingDelta !== 0 &&
                        coveredPending[item.item] !== item.pendingDelta);
                    return (
                      <li
                        key={`${item.category}-${item.item}`}
                        data-hit-first-match={
                          firstMatchKey ===
                          `${item.category}-${item.item}`
                            ? "true"
                            : undefined
                        }
                        className="px-3 py-1.5"
                      >
                        {/* Row layout (Derek's requests): the
                            item name and the store share the
                            first line — FitItemName sizes the
                            name to the width left beside the
                            store (the store keeps at most half
                            the line and shrink-fits inside it),
                            its font capped at 18px (a bit
                            under the category font size),
                            never cut off. The chips
                            (expiry, par, the press pop-up) sit on the line
                            below, and the controls line stays
                            underneath: Edit stretches (flex-1) to
                            fill the row's free width beside a
                            wider star, with the steppers at the
                            right — every control at least a 48px
                            hit box with 8px gaps (Alpha 0.24). */}
                        <div className="flex flex-col gap-1.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <FitItemName text={item.item} />
                            </div>
                            <div className="min-w-0 max-w-[50%] shrink">
                              <StoreName
                                store={item.store}
                                fitKey={`${item.item}|${item.pendingDelta}|${pressFlash[item.item]?.delta ?? 0}|${item.expiry ?? ""}|${stocktakeOn ? 1 : 0}`}
                              />
                            </div>
                          </div>
                          {chipRowVisible && (
                          <div className="flex min-w-0 items-center gap-1">
                            {(() => {
                              const chip = expiryChip(item.expiry);
                              return chip ? (
                                <span
                                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[13px] font-bold leading-none"
                                  style={chip.style}
                                  title={`Expires ${item.expiry ? formatExpiryDate(item.expiry) : ""}`}
                                >
                                  {chip.label}
                                </span>
                              ) : null;
                            })()}
                            {showParChip && (
                              <span
                                className="shrink-0 rounded-full px-1.5 py-0.5 text-[13px] font-bold leading-none"
                                style={
                                  item.belowPar
                                    ? {
                                        backgroundColor: "var(--out-bg)",
                                        color: "var(--out-text)",
                                      }
                                    : {
                                        backgroundColor: "var(--accent-soft)",
                                        color: "var(--accent)",
                                      }
                                }
                                title={
                                  item.belowPar
                                    ? `Par ${item.par} — below par, on the Shopping List`
                                    : `Par ${item.par}`
                                }
                              >
                                {item.belowPar
                                  ? `Below par · Par ${item.par}`
                                  : `Par ${item.par}`}
                              </span>
                            )}
                            {(() => {
                              // The pop-up number: while a press
                              // flash is active it is that press's
                              // change (plus for +, negative for
                              // −); otherwise the net pending
                              // delta, unless a flash already
                              // showed that exact pending value.
                              const flash = pressFlash[item.item];
                              const showPending =
                                !flash &&
                                item.pendingDelta !== 0 &&
                                coveredPending[item.item] !==
                                  item.pendingDelta;
                              if (!flash && !showPending) return null;
                              const chipDelta = flash
                                ? flash.delta
                                : item.pendingDelta;
                              const signed =
                                chipDelta > 0
                                  ? `+${chipDelta}`
                                  : `${chipDelta}`;
                              return (
                                <PendingDeltaChip
                                  key={
                                    flash
                                      ? `flash-${flash.seq}`
                                      : `pending-${item.pendingDelta}`
                                  }
                                  delta={chipDelta}
                                  title={
                                    flash
                                      ? `${signed} just now — counted and saved`
                                      : `${signed} — counted and saved`
                                  }
                                />
                              );
                            })()}
                          </div>
                          )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={`Edit ${item.item}`}
                              title={`Edit ${item.item}`}
                              onClick={() => setEditItem(item)}
                              className="relative flex min-w-12 flex-1 items-center justify-center rounded-full px-3 py-0 text-sm font-bold leading-tight"
                              style={{
                                backgroundColor: "var(--surface-alt)",
                                color: "var(--accent)",
                                border: "1px solid var(--border)",
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              aria-pressed={item.watched}
                              aria-label={
                                item.watched
                                  ? `Stop watching ${item.item} for sales`
                                  : `Watch ${item.item} for sales, whatever the stock`
                              }
                              title={
                                item.watched
                                  ? "Watched: sale-checked whatever the stock"
                                  : "Watch for sales"
                              }
                              onClick={() =>
                                toggleWatch.mutate({
                                  item: item.item,
                                  watched: !item.watched,
                                })
                              }
                              className="relative flex h-12 w-14 shrink-0 items-center justify-center rounded-full text-2xl leading-none"
                              style={{
                                // Filled-out row (Derek's request):
                                // the star box is wider (56px) and
                                // the glyph a step larger (text-2xl),
                                // but the box stays 48px tall, so
                                // the row itself is no longer than
                                // it already was. The row's gap-2
                                // keeps 8px clear of the Edit button
                                // and the steppers on either side.
                                color: item.watched
                                  ? "var(--amber)"
                                  : "var(--dim)",
                              }}
                            >
                              {item.watched ? "★" : "☆"}
                            </button>
                            {stocktakeOn ? (
                              <>
                                <span
                                  className="shrink-0 whitespace-nowrap rounded-full px-1.5 py-1 text-[13px] font-bold leading-none"
                                  style={{
                                    ...pill.style,
                                    ...(displayStock === 1
                                      ? {}
                                      : displayStock === 0
                                        ? {}
                                        : {
                                            backgroundColor:
                                              categorySoft(group.index),
                                            color: categoryText(group.index),
                                          }),
                                  }}
                                >
                                  {pill.label}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Count one fewer ${item.item}`}
                                  disabled={countedOf(item) <= 0}
                                  onClick={() =>
                                    setCounts((prev) => ({
                                      ...prev,
                                      [item.item]: Math.max(
                                        0,
                                        countedOf(item) - 1,
                                      ),
                                    }))
                                  }
                                  className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-base font-bold disabled:opacity-40"
                                  style={{
                                    backgroundColor: "var(--surface-alt)",
                                    color: "var(--text)",
                                    border: "1px solid var(--border)",
                                  }}
                                >
                                  −
                                </button>
                                <input
                                  {...FIELDS.recordStocktake.counts.counted}
                                  type="number"
                                  inputMode="numeric"
                                  value={countedOf(item)}
                                  aria-label={`Counted stock for ${item.item} (currently ${item.stock} on record)`}
                                  onChange={(e) => {
                                    const n = Number(e.target.value);
                                    setCounts((prev) => ({
                                      ...prev,
                                      [item.item]:
                                        e.target.value === "" ||
                                        !Number.isFinite(n)
                                          ? 0
                                          : Math.max(
                                              0,
                                              Math.min(9999, Math.trunc(n)),
                                            ),
                                    }));
                                  }}
                                  className="relative h-12 w-12 shrink-0 rounded-md px-1 text-center text-sm font-bold tabular-nums text-[var(--text)]"
                                  style={{
                                    backgroundColor: "var(--surface)",
                                    border:
                                      countedOf(item) !== item.stock
                                        ? "1.5px solid var(--accent)"
                                        : "1px solid var(--border)",
                                  }}
                                />
                                <button
                                  type="button"
                                  aria-label={`Count one more ${item.item}`}
                                  onClick={() =>
                                    setCounts((prev) => ({
                                      ...prev,
                                      [item.item]: Math.min(
                                        9999,
                                        countedOf(item) + 1,
                                      ),
                                    }))
                                  }
                                  className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-base font-bold"
                                  style={{
                                    backgroundColor: "var(--surface-alt)",
                                    color: "var(--text)",
                                    border: "1px solid var(--border)",
                                  }}
                                >
                                  +
                                </button>
                              </>
                            ) : stockEdit?.item === item.item ? (
                              <>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  aria-label={`Stock for ${item.item} — type the exact count`}
                                  value={stockEdit.text}
                                  autoFocus
                                  onChange={(e) =>
                                    setStockEdit({
                                      item: item.item,
                                      text: e.target.value
                                        .replace(/[^0-9]/g, "")
                                        .slice(0, 4),
                                    })
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter")
                                      saveStockEdit(item);
                                    if (e.key === "Escape")
                                      setStockEdit(null);
                                  }}
                                  className="relative h-12 w-16 shrink-0 rounded-md px-1 text-center text-base font-bold tabular-nums text-[var(--text)]"
                                  style={{
                                    backgroundColor: "var(--surface)",
                                    border: "1.5px solid var(--accent)",
                                  }}
                                />
                                <button
                                  type="button"
                                  aria-label={`Save stock for ${item.item}`}
                                  onClick={() => saveStockEdit(item)}
                                  className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-base font-bold"
                                  style={{
                                    backgroundColor: "var(--accent)",
                                    color: "var(--accent-text)",
                                  }}
                                >
                                  ✓
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Cancel editing stock for ${item.item}`}
                                  onClick={() => setStockEdit(null)}
                                  className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-base font-bold"
                                  style={{
                                    backgroundColor: "var(--surface-alt)",
                                    color: "var(--text)",
                                    border: "1px solid var(--border)",
                                  }}
                                >
                                  ✕
                                </button>
                              </>
                            ) : (
                              <>
                            <button
                              type="button"
                              aria-label={`Use one ${item.item}`}
                              disabled={displayStock <= 0}
                              onClick={() => pressAdjust(item.item, -1)}
                              className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-base font-bold disabled:opacity-40"
                              style={{
                                backgroundColor: "var(--surface-alt)",
                                color: "var(--text)",
                                border: "1px solid var(--border)",
                              }}
                            >
                              −
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit the stock count for ${item.item}, currently ${displayStock}`}
                              title="Tap to type the exact stock"
                              onClick={() => openStockEdit(item)}
                              className="flex min-h-12 shrink-0 items-center whitespace-nowrap rounded-full px-1.5 py-1 text-[13px] font-bold leading-none"
                              style={{
                                ...pill.style,
                                ...(displayStock === 1
                                  ? {}
                                  : displayStock === 0
                                    ? {}
                                    : {
                                        backgroundColor: categorySoft(group.index),
                                        color: categoryText(group.index),
                                      }),
                              }}
                            >
                              {pill.label}
                            </button>
                            <button
                              type="button"
                              aria-label={`Add one ${item.item}`}
                              onClick={() => pressAdjust(item.item, 1)}
                              className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-base font-bold disabled:opacity-40"
                              style={{
                                backgroundColor: "var(--surface-alt)",
                                color: "var(--text)",
                                border: "1px solid var(--border)",
                              }}
                            >
                              +
                            </button>
                              </>
                            )}
                          </div>
                        </div>
                        {hasExtraInfo && (
                          <div className="mt-1">
                            {farExpiry && (
                              <p className="text-xs text-[var(--dim)]">
                                Expires {formatExpiryDate(farExpiry)}
                              </p>
                            )}
                            {item.forecastDays != null && item.stock > 0 && (
                              <p className="text-xs text-[var(--dim)]">
                                Runs out in ~{item.forecastDays}{" "}
                                {item.forecastDays === 1 ? "day" : "days"} at
                                the recent pace
                              </p>
                            )}
                            {(item.formalName || item.sku) && (
                              <p className="text-xs text-[var(--dim)]">
                                {item.formalName}
                                {item.formalName && item.sku ? " · " : ""}
                                {item.sku ? `SKU ${item.sku}` : ""}
                              </p>
                            )}
                            {item.priceInfo && (
                              <PriceInfoBlock
                                itemName={item.item}
                                info={item.priceInfo}
                              />
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })
      )}

      {/* Add item (Derek, 2026-11-28): the button moved from
          the summary card's top-right corner to under the
          tracked items — Inventory health holds that corner
          now. The form opens directly under the button, where
          the tap happened. It renders in every list state
          (loading, empty, no matches, grouped) so the
          empty-state copy's "tap Add item below" always has a
          button to point at. */}
      <section className="mt-3">
        <button
          type="button"
          aria-label="Add a new item to the HIT List"
          aria-expanded={showForm}
          onClick={() =>
            showForm ? closeAddForm(false) : setShowForm(true)
          }
          className="w-full rounded-full px-5 py-2.5 text-[17.5px] font-bold"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
        >
          {showForm ? "Close" : "Add item"}
        </button>
        {showForm && (
          <AddItemForm
            categories={formCategories}
            stores={formStores}
            existingItems={allItems}
            onClose={() => closeAddForm(false)}
            onAdded={(category) => {
              closeAddForm(true);
              setExpanded((prev) => new Set(prev).add(category));
            }}
          />
        )}
      </section>

      {editItem && (
        <EditHitItemPopup
          item={editItem}
          categories={formCategories}
          stores={formStores}
          onClose={() => setEditItem(null)}
        />
      )}

      {/* Expiring soon */}
      <section className="mt-2">
        <button
          type="button"
          aria-expanded={expiringOpen}
          aria-controls="expiring-panel"
          onClick={() => setExpiringOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left text-[var(--text)]"
        >
          <span className="text-base font-semibold">Expiring soon</span>
          <span className="flex items-center gap-2 text-sm text-[var(--dim)]">
            <span>
              {expiringItems.length > 0
                ? `${expiringItems.length} ${expiringItems.length === 1 ? "item" : "items"}`
                : datedItems.length > 0
                  ? "none due soon"
                  : "no dates set"}
            </span>
            <span aria-hidden="true">{expiringOpen ? "▾" : "▸"}</span>
          </span>
        </button>
        {expiringOpen && (
          <div
            id="expiring-panel"
            className="mt-2 overflow-hidden rounded-2xl"
            style={{
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
            }}
          >
            {expiringItems.length === 0 ? (
              <p className="px-4 py-3 text-sm text-[var(--dim)]">
                {datedItems.length === 0 ? (
                  <>
                    No expiry dates set yet. Add one below for anything
                    that goes off — items within 3 days of their date get
                    a ⚠ chip on their row.
                  </>
                ) : (
                  <>
                    Nothing is due within 3 days. Items with later dates
                    show them on their own rows — they&apos;ll be listed
                    here as their dates approach.
                  </>
                )}
              </p>
            ) : (
              <>
                {/* Use-first list (Beta 0.03, audit #14): the chip's
                    set, soonest-expiry first, presented as the items
                    to reach for before anything else. */}
                <div className="px-4 pt-3 pb-1">
                  <p className="text-sm font-bold text-[var(--text)]">
                    Use these first
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    Expiring within 3 days or already past — soonest
                    first.
                  </p>
                </div>
              <ul className="divide-y divide-[var(--border)]">
                {expiringItems.map((i) => {
                  const days = i.expiry
                    ? daysUntilExpiry(i.expiry)
                    : null;
                  return (
                    <li
                      key={i.item}
                      className="flex flex-wrap items-center gap-2 px-4 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[var(--text)]">
                          {i.item}
                        </p>
                        <p className="text-xs text-[var(--dim)]">
                          {i.expiry
                            ? formatExpiryDate(i.expiry)
                            : ""}
                          {days != null &&
                            (days < 0
                              ? " · expired"
                              : days === 0
                                ? " · today"
                                : ` · in ${days} ${days === 1 ? "day" : "days"}`)}
                        </p>
                      </div>
                      <input
                        type="date"
                        value={i.expiry ?? ""}
                        aria-label={`Expiry date for ${i.item}`}
                        disabled={setExpiry.isPending}
                        onChange={(e) => {
                          if (e.target.value) {
                            setExpiry.mutate({
                              item: i.item,
                              date: e.target.value,
                            });
                          }
                        }}
                        className="rounded-md px-2 py-1 text-sm text-[var(--text)]"
                        style={{
                          backgroundColor: "var(--surface)",
                          border: "1px solid var(--border)",
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`Clear the expiry date for ${i.item}`}
                        disabled={setExpiry.isPending}
                        onClick={() =>
                          setExpiry.mutate({ item: i.item, date: null })
                        }
                        className="shrink-0 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50"
                        style={{
                          backgroundColor: "var(--surface-alt)",
                          color: "var(--accent)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        Clear
                      </button>
                    </li>
                  );
                })}
              </ul>
              </>
            )}
            {/* Add expiry row */}
            <div
              className="flex flex-wrap items-end gap-2 px-4 py-3"
              style={{
                borderTop:
                  expiringItems.length > 0
                    ? "1px solid var(--border)"
                    : undefined,
                backgroundColor: "var(--surface-alt)",
              }}
            >
              <div className="min-w-36 flex-1">
                <label
                  htmlFor="expiry-add-item"
                  className={fieldLabelClass}
                >
                  Add or change expiry
                </label>
                <select
                  id="expiry-add-item"
                  value={newExpiryItem}
                  onChange={(e) => setNewExpiryItem(e.target.value)}
                  className="mt-1 w-full rounded-md px-2 py-1.5 text-sm text-[var(--text)]"
                  style={fieldInputStyle}
                >
                  <option value="">Choose an item…</option>
                  {/* Every item is listed (Beta 0.03): an item whose
                      date is still far off is no longer listed in
                      the panel above, so this picker is where its
                      date is changed or cleared. */}
                  {allItems.map((i) => (
                    <option key={i.item} value={i.item}>
                      {i.item}
                      {i.expiry
                        ? ` — expires ${formatExpiryDate(i.expiry)}`
                        : ""}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="date"
                value={newExpiryDate}
                aria-label="Expiry date to add"
                onChange={(e) => setNewExpiryDate(e.target.value)}
                className="rounded-md px-2 py-1.5 text-sm text-[var(--text)]"
                style={fieldInputStyle}
              />
              <button
                type="button"
                aria-label="Add the expiry date to the chosen item"
                disabled={
                  !newExpiryItem || !newExpiryDate || setExpiry.isPending
                }
                onClick={() => {
                  setExpiry.mutate(
                    { item: newExpiryItem, date: newExpiryDate },
                    {
                      onSuccess: () => {
                        setNewExpiryItem("");
                        setNewExpiryDate("");
                      },
                    },
                  );
                }}
                className="rounded-full px-4 py-1.5 text-sm font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                Add
              </button>
              {newExpiryCurrent && (
                <button
                  type="button"
                  aria-label={`Clear the expiry date for ${newExpiryItem}`}
                  disabled={setExpiry.isPending}
                  onClick={() => {
                    setExpiry.mutate(
                      { item: newExpiryItem, date: null },
                      {
                        onSuccess: () => {
                          setNewExpiryItem("");
                          setNewExpiryDate("");
                        },
                      },
                    );
                  }}
                  className="rounded-full px-4 py-1.5 text-sm font-bold disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--surface)",
                    color: "var(--accent)",
                    border: "1px solid var(--border)",
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {allItems.length > 0 && (
        <p className="mt-4 text-center">
          <InfoButton ariaLabel="About the HIT List">
            <InfoText>
              Tap − or + beside an item&rsquo;s stock to use one
              or add one — the count changes here right away and
              is saved on the spot. The ★ stars an item for sale
              checks whatever its stock. Items added here appear
              right away and get an automatic price check. Count
              stock, in Settings → Refresh, starts a stocktake,
              walking the whole list to correct the counts; the
              Activity log in Settings covers usage, purchases
              and stock changes.
            </InfoText>
          </InfoButton>
        </p>
      )}
    </div>
  );
}
