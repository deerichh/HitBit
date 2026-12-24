import {
lazy,
Suspense,
useEffect,
useMemo,
useRef,
useState,
type CSSProperties,
type InputHTMLAttributes,
type PointerEvent as ReactPointerEvent,
type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fileToBase64 } from "@hatch/space-sdk/client";
import type { PdfViewerProps } from "@hatch/space-sdk/pdf";
import { api, type ApiResponse } from "./api";
import { fetchFullBitState } from "./pagedFetch";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
BARCODE_VIEWFINDER,
barcodeCameraSupported,
decodeBarcodeFromBitmap,
digitalZoomRegion,
startLiveBarcodeDecode,
type BarcodeBox,
} from "./barcodeDecode";
import {
CameraZoomControls,
useCameraZoom,
} from "./cameraZoom";
import { AccountPolicy, ActorTag } from "./AccountPolicy";
import { ReviewerDemoItem } from "./ReviewerDemo";
import {
  fmtCount,
  fmtMoney,
  formatExpiryDate,
  BitIconChip,
  BitCatChip,
  roundDate,
  BitInfoTextButton,
  isEdsRealScoop,
} from "./bitShared";
import type {
  BitState,
  BitBusiness,
  BitItem,
  BitTint,
  BitGlyphKind,
} from "./bitShared";
import { SampleIntakeCard } from "./SampleIntake";
import { themeStamp, useThemeMode } from "./themeMode";
import {
GearButton,
SettingsDrawer,
SettingsDrawerGroupLabel,
SettingsDrawerItem,
UndoLastActionItem,
} from "./SettingsDrawer";
import {
INFO_BUTTON_STYLE,
useHoldInfo,
useTapAwayDismiss,
} from "./popupHooks";
import {
dayKeyInZone,
fmtDateDMY,
todayKeyInZone,
} from "./dateFormat";
import { FitItemName } from "./FitItemName";
import {
bitOutboxCounts,
enqueueOutbox,
mintOpId,
outboxPendingCount,
useOutbox,
} from "./offlineOutbox";
import { TopPopupShell } from "./TopPopup";
import { DeferredHelpChat } from "./DeferredHelpChat";
import { AnimatedDropdown } from "./AnimatedDropdown";
import { BarcodeContributeCard } from "./BarcodeContribute";
import {
useVoiceSearch,
VoiceMicButton,
VoiceSearchStatus,
} from "./VoiceSearch";
import {
devicePermissionDeniedMessage,
devicePermissionState,
useDevicePermissionRef,
} from "./devicePermissions";
import {
bestVoiceMatch,
parseVoiceUpdate,
VoiceUpdateConfirmCard,
VoiceUpdateTopPopup,
} from "./voiceUpdate";
import {
BIZ_TYPES,
BIT_CURATED_PROFILES,
PACKS_TYPED,
bitNeedsProfile,
isFoodAndBeverageType,
packCategoryOptions,
parseManifestText,
type BitCuratedProfile,
type ManifestLine,
} from "./bitPacks";

const FIELDS = actionFields<typeof Actions>();

// ---- Lazily-loaded BIT surfaces (Audit #27, 2026-12-16) -----
// Diagnostics, Staff & Scheduling, the employee side, Backups
// and the Analytics chunk (with Recharts) load as separate
// bundles on demand instead of riding in the BIT shell's
// chunk: most sessions never open them. The help chat joined
// them under Audit #29 via DeferredHelpChat (it mounts only
// on the Help button's first tap), and the PDF viewer below
// loads on first preview the same way.
const BitDiagnosticsTab = lazy(
  () =>
    import("./BitDiagnostics").then((m) => ({
      default: m.BitDiagnosticsTab,
    })),
);
const StaffTab = lazy(
  () => import("./StaffTab").then((m) => ({ default: m.StaffTab })),
);
const BitEmployeeGate = lazy(
  () =>
    import("./EmployeeSide").then((m) => ({
      default: m.BitEmployeeGate,
    })),
);
const BackupsPage = lazy(
  () => import("./BackupsPage").then((m) => ({ default: m.BackupsPage })),
);
const DeleteAccountPage = lazy(
  () =>
    import("./DeleteAccount").then((m) => ({
      default: m.DeleteAccountPage,
    })),
);
const PrivacyPolicyPage = lazy(
  () =>
    import("./LegalPages").then((m) => ({ default: m.PrivacyPolicyPage })),
);
const TermsOfServicePage = lazy(
  () =>
    import("./LegalPages").then((m) => ({
      default: m.TermsOfServicePage,
    })),
);
const AnalyticsHubTab = lazy(
  () =>
    import("./BitAnalytics").then((m) => ({
      default: m.AnalyticsHubTab,
    })),
);
const EdsProductionOverview = lazy(
  () =>
    import("./BitAnalytics").then((m) => ({
      default: m.EdsProductionOverview,
    })),
);

/** Placeholder while a lazily-loaded BIT surface's chunk loads. */
function BitChunkLoading({ label }: { label: string }) {
  return (
    <p className="py-8 text-center text-sm" style={{ color: "var(--dim)" }}>
      Loading {label}…
    </p>
  );
}

// ---- Lazy PDF viewer (Audit #29, 2026-12-16) -----------------
// The SDK's PdfViewer bundles PDF.js. It was imported at the top
// of this shell, so PDF.js evaluated the moment BIT opened —
// yet the viewer only ever appears inside three on-demand
// previews (the filled requisition form, a saved form, a PDF
// SOG document), all behind explicit taps. It now loads behind
// a lazy seam on first preview; the fallback holds the
// viewer's own height so the page doesn't jump when it lands.
const LazyPdfViewer = lazy(
  () =>
    import("@hatch/space-sdk/pdf").then((m) => ({
      default: m.PdfViewer,
    })),
);

function PdfViewer(props: PdfViewerProps) {
  return (
    <Suspense
      fallback={
        <div
          className={props.className}
          style={{
            ...props.style,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          aria-label={props.ariaLabel}
        >
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            Loading PDF…
          </p>
        </div>
      }
    >
      <LazyPdfViewer {...props} />
    </Suspense>
  );
}

// BIT — Business Inventory Tracker: the business side of the app,
// merged in beside the household (HIT) side. All of its data comes
// from the bit_* server actions (getBitState and friends) and never
// touches the household tables. Visual language (Derek,
// 2026-11-27): the Bakar Sneaker dark-dashboard template leads —
// the .bit-scope.bit-sneaker tokens in theme.css (near-black
// ground, dark cards, teal accent), a KPI dashboard header over
// every tab, and the template's floating pill tab bar — with
// BIT's own information and flows poured into that structure.

type BitManifestFile = BitState["manifestFiles"][number];
type BitScan = BitState["scans"][number];
type BitRequisition = NonNullable<BitState["requisition"]>;
type RoundSummary = ApiResponse<typeof api, "finishBitRound">;
type BitBarcodeScan = ApiResponse<typeof api, "scanBitBarcode">;

/** The SOG F-SUPP order sequence for a requisition: Medical
    supplies first, then Stationery (Office Supplies), then
    Cleaning supplies (general), then everything else. */
function reqCategoryRank(category: string): number {
  const c = category.trim().toLowerCase();
  if (c === "medical") return 0;
  if (c === "office supplies" || c === "stationery" || c === "stationary")
    return 1;
  if (c === "cleaning supplies") return 2;
  return 3;
}

/** Search tokenizing for inventory items: split on punctuation,
    then split letter/number compounds apart — the catalogue
    writes sizes fused ("50MM", "FR26", "21G") while people type
    and dictate them as separate words ("50 millimeter", "fr 26"). */
function bitSearchTokens(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (!raw) continue;
    const parts = raw.match(/[a-z]+|[0-9]+/g);
    if (parts) out.push(...parts);
    else out.push(raw);
  }
  return out;
}

/** Spelled-out units and their catalogue abbreviations (and
    back): dictation writes "millimeter" where the manifest
    writes "MM", so the two spellings of a unit count as the
    same word when matching. */
const BIT_UNIT_EQUIV: Record<string, string[]> = {
  millimeter: ["mm"],
  millimeters: ["mm"],
  mm: ["millimeter"],
  centimeter: ["cm"],
  centimeters: ["cm"],
  cm: ["centimeter"],
  milliliter: ["ml"],
  milliliters: ["ml"],
  ml: ["milliliter"],
  liter: ["l"],
  liters: ["l"],
  litre: ["l"],
  litres: ["l"],
  gram: ["g"],
  grams: ["g"],
  kilogram: ["kg"],
  kilograms: ["kg"],
  kg: ["kilogram"],
  ounce: ["oz"],
  ounces: ["oz"],
  oz: ["ounce"],
  inch: ["in"],
  inches: ["in"],
  pound: ["lb"],
  pounds: ["lb"],
  lb: ["pound"],
};

/** Every form one search word can take: itself, its unit
    equivalents, and their singular/plural variants. */
function bitTokenForms(tok: string): string[] {
  const out = new Set<string>();
  for (const base of [tok, ...(BIT_UNIT_EQUIV[tok] ?? [])]) {
    out.add(base);
    out.add(`${base}s`);
    out.add(`${base}es`);
    if (base.endsWith("s")) out.add(base.slice(0, -1));
  }
  return [...out];
}

/** One query word against one catalogue word: a prefix match in
    either direction across the words' forms (unit spellings and
    plurals included), so "packs" meets "pack" and "millimeter"
    meets "mm". Very short words must match exactly (or as a
    unit equivalent) so a stray letter doesn't match everything. */
function bitTokensMatch(qt: string, nt: string): boolean {
  if (qt === nt) return true;
  if ((BIT_UNIT_EQUIV[qt] ?? []).includes(nt)) return true;
  if ((BIT_UNIT_EQUIV[nt] ?? []).includes(qt)) return true;
  if (qt.length < 2 || nt.length < 2) return false;
  const qForms = bitTokenForms(qt);
  const nForms = bitTokenForms(nt);
  return qForms.some((f) =>
    nForms.some((nf) => nf.startsWith(f) || f.startsWith(nf)),
  );
}

/** The meaningful words of a search query: filler words are
    dropped when the query has real words too, so a dictated
    phrase like "50 millimeter oropharyngeal airway" scores on
    its content words. */
const BIT_SEARCH_FILLER = new Set([
  "or",
  "and",
  "the",
  "a",
  "an",
  "of",
  "for",
  "with",
  "to",
]);
function bitQueryWords(query: string): string[] {
  const tokens = bitSearchTokens(query);
  const content = tokens.filter((t) => !BIT_SEARCH_FILLER.has(t));
  return content.length > 0 ? content : tokens;
}

/** Word-based search matching for inventory items: every word of
    the query must match a word of the item's name (or SKU),
    tolerating singular/plural differences, fused catalogue
    sizes and spelled-out units — so "ice pack" finds "Ice
    packs", "gloves xl" finds "XL Medical gloves", and "50
    millimeter airway" finds "AIRWAY, ORAL,GUEDEL,50MM". A plain
    substring of the full name/SKU also matches, which keeps
    Material # and model-number searches ("cf289yc") working. */
function bitItemMatchesSearch(
  query: string,
  name: string,
  sku: string | null | undefined,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${name} ${sku ?? ""}`.toLowerCase();
  if (hay.includes(q)) return true;
  const nameTokens = bitSearchTokens(hay);
  const queryWords = bitQueryWords(query);
  if (queryWords.length === 0) return false;
  return queryWords.every((qt) =>
    nameTokens.some((nt) => bitTokensMatch(qt, nt)),
  );
}

/** Wiggle-room search score (Beta 0.51): how many of the query's
    words an item matches. The Inventory Checks search ranks by
    this, so an item matching most of the words beats one
    matching a single word, and an item matching even one word
    still surfaces instead of the search coming up empty just
    because the catalogue's exact wording ("50MM") differs from
    what was typed or dictated ("50 millimeter"). A full-phrase
    substring match outranks every partial score. 0 = no word
    matched. */
function bitItemSearchScore(
  query: string,
  name: string,
  sku: string | null | undefined,
): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const hay = `${name} ${sku ?? ""}`.toLowerCase();
  const nameTokens = bitSearchTokens(hay);
  let matched = 0;
  for (const qt of bitQueryWords(query)) {
    if (nameTokens.some((nt) => bitTokensMatch(qt, nt))) matched++;
  }
  if (matched === 0) return 0;
  return matched + (hay.includes(q) ? 1000 : 0);
}

/** The Inventory tab's manifest sections (Beta 0.37), shared by
    the Inventory tab and the Inventory Checks tab (Beta 0.51) so
    the two always show the SAME sections: the categories the
    imported manifest files name, in the business's stored order.
    For TFS that is only the combined manifest's three sections —
    MEDICAL, STATIONARY and GENERAL SUPPLIES. */
function bitManifestSections(
  bizGroups: string[],
  manifestItems: BitItem[],
): string[] {
  const present = new Set(manifestItems.map((i) => i.category));
  const ordered = bizGroups.filter((g) => present.has(g));
  for (const c of present) if (!ordered.includes(c)) ordered.push(c);
  return ordered;
}

/** Which section of the Inventory tab an item displays under:
    its own category, except that for a requisition business
    with manifest sections, an active-list item filed under an
    older category name displays under the manifest section its
    supplies sit in (medical under MEDICAL, the rest under
    GENERAL SUPPLIES). The item's stored category is untouched —
    this is display grouping only, identical in both tabs. */
function bitSectionOf(
  it: BitItem,
  useManifestSections: boolean,
  manifestSections: string[],
): string {
  if (!useManifestSections) return it.category;
  if (manifestSections.includes(it.category)) return it.category;
  if (
    it.category === "Medical Supplies" &&
    manifestSections.includes("MEDICAL")
  )
    return "MEDICAL";
  return manifestSections.includes("GENERAL SUPPLIES")
    ? "GENERAL SUPPLIES"
    : (manifestSections[0] ?? it.category);
}

/** Manifest search results in pick order (Beta 0.16): items the
    user has picked before (starred) come first, then the rest —
    alphabetical inside each group. */
function sortManifestResults(items: BitItem[]): BitItem[] {
  return [...items].sort((a, b) => {
    if (a.starred !== b.starred) return a.starred ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** Check / inventory sorting (Beta 0.31, To-Do items 27 + 18):
    "priority" puts the products a crew actually reaches for
    first — starred picks, then what needs ordering (the standing
    amount needed for a requisition business; at-or-below par for
    everyone else), then the rest — alphabetical inside each
    tier. "az" is plain alphabetical. Either way the order is
    stable and predictable, instead of the old insertion order
    that made a big list a hunt. */
type BitSortMode = "priority" | "az";
function sortBitItems(
  items: BitItem[],
  mode: BitSortMode,
  isTfs: boolean,
): BitItem[] {
  if (mode === "az") {
    return [...items].sort((a, b) => a.name.localeCompare(b.name));
  }
  const tier = (it: BitItem): number => {
    const needsOrder = isTfs ? it.neededQty > 0 : it.onHand <= it.par;
    if (it.starred && needsOrder) return 0;
    if (needsOrder) return 1;
    if (it.starred) return 2;
    return 3;
  };
  return [...items].sort((a, b) => {
    const t = tier(a) - tier(b);
    if (t !== 0) return t;
    // Inside the ordering tiers, the biggest standing need
    // comes first for the requisition business.
    if (isTfs && a.neededQty !== b.neededQty)
      return b.neededQty - a.neededQty;
    return a.name.localeCompare(b.name);
  });
}

/** The SHORT LIST of products actually used (Beta 0.31, To-Do
    item 18): from the one major manifest, a business's working
    list is already its active list — the short list narrows it
    further, to the products with a track record of use: a
    standing amount needed / at-or-below par right now, or a
    place on the most recent finished check's order list (its
    below-par names). An item entered in the check under way is
    always on it too, so counting something never makes it
    vanish from the short view. */
function isShortListItem(
  it: BitItem,
  isTfs: boolean,
  lastOrderNames: Set<string>,
  entered: boolean,
): boolean {
  if (entered) return true;
  if (isTfs ? it.neededQty > 0 : it.onHand <= it.par) return true;
  return lastOrderNames.has(it.name);
}

/**
 * The add-to-list card shown when an item is picked from a
 * search (Beta 0.16): the item is leaving the manifest for the
 * business's active list, and the user decides its par first.
 * Confirming calls addBitItemToList — the item joins its
 * category's section, starred for priority in future searches —
 * then runs onAdded (the Requisition tab uses it to put the item
 * straight onto the draft it was picked from).
 * Beta 0.24: a requisition business (TFS) doesn't use pars, so
 * its callers pass noPar — the card then just confirms the
 * add, with no par to set (the item keeps the par its manifest
 * row carries, which TFS never reads).
 * The card renders two ways: AddToListPopup wraps it in a
 * modal sheet (Inventory and Requisition tabs), while
 * Inventory Checks expands it inside the picked item's own
 * box in the search results (Derek's request) — same content,
 * same confirm action either way.
 * In Inventory Checks on a requisition business, callers pass
 * toRequisition (Derek's request): there "Add to list" means
 * the REQUISITION list, so confirming also flags the item as
 * needed (quantity 1 to start, adjustable with its Need
 * counter in the check) — it stands on the requisition the
 * Requisition tab builds, not just on the station list.
 */
function AddToListCard({
  item,
  onClose,
  onAdded,
  noPar,
  toRequisition,
}: {
  item: BitItem;
  onClose: () => void;
  onAdded?: (item: BitItem) => void;
  noPar?: boolean;
  toRequisition?: boolean;
}) {
  const queryClient = useQueryClient();
  const [parText, setParText] = useState(item.par > 0 ? String(item.par) : "");
  const add = useMutation({
    mutationFn: async (par: number) =>
      await api.addBitItemToList({
        itemId: item.id,
        par,
        neededQty: toRequisition ? 1 : undefined,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
        onAdded?.(item);
        onClose();
      }
    },
  });
  const parValue = Math.max(0, Math.floor(Number(parText) || 0));
  return (
    <>
        <h3 className="text-base font-bold">
          {toRequisition ? "Add to the requisition list" : "Add to the list"}
        </h3>
        <p className="mt-1 text-sm">
          <span className="font-semibold">{item.name}</span>
          <span className="text-[var(--dim)]">
            {" "}
            · {item.category}
            {item.sku ? ` · Material # ${item.sku}` : ""}
          </span>
        </p>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {toRequisition ? (
            <>
              This item is in the manifest. Adding it puts it on the
              requisition list — and in {item.category} on the station
              list, starred so it comes up first in searches. Set how
              many to order with its Need counter once it is added.
            </>
          ) : (
            <>
              This item is in the manifest. Adding it puts it in{" "}
              {item.category} on the station list, starred so it comes up
              first in searches.
              {noPar
                ? ""
                : " Set the par level — the amount to keep on hand — for it now."}
            </>
          )}
        </p>
        {!noPar && (
          <>
            <label
              htmlFor="add-to-list-par"
              className="mt-3 block text-sm font-bold"
            >
              Par level
            </label>
            <input
              {...FIELDS.addBitItemToList.par}
              id="add-to-list-par"
              type="number"
              step={1}
              inputMode="numeric"
              autoFocus
              value={parText}
              onChange={(e) => setParText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !add.isPending)
                  add.mutate(parValue);
              }}
              className="mt-1 w-full rounded-lg border px-3 py-2 text-base font-bold"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
              }}
            />
          </>
        )}
        {add.data && !add.data.ok && (
          <p className="mt-2 text-sm font-semibold text-[var(--red)]">
            {add.data.error ?? "That item couldn't be added."}
          </p>
        )}
        {add.isError && (
          <p className="mt-2 text-sm font-semibold text-[var(--red)]">
            That item couldn't be added. Try again.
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
            Not now
          </button>
          <button
            type="button"
            className="flex-1 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
            disabled={add.isPending}
            onClick={() => add.mutate(noPar ? item.par : parValue)}
          >
            {add.isPending
              ? "Adding…"
              : toRequisition
                ? "Add to requisition list"
                : "Add to list"}
          </button>
        </div>
    </>
  );
}

/**
 * The card above, presented as a pop-up in the app's shared
 * shell (TopPopupShell in TopPopup.tsx): opens at the top of
 * the screen and scrolls there, so its buttons are always
 * reachable. The Inventory and Requisition tabs use this;
 * Inventory Checks instead expands the same card inside the
 * item's own box (see RoundsTab).
 */
function AddToListPopup({
  item,
  onClose,
  onAdded,
  noPar,
}: {
  item: BitItem;
  onClose: () => void;
  onAdded?: (item: BitItem) => void;
  noPar?: boolean;
}) {
  return (
    <TopPopupShell
      label={`Add ${item.name} to the list`}
      onBackdropClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <AddToListCard
          item={item}
          onClose={onClose}
          onAdded={onAdded}
          noPar={noPar}
        />
      </div>
    </TopPopupShell>
  );
}

/** How many digit positions differ between two codes, digits
    only; null when either side has no digits or the lengths
    differ. Used by the manual-add back search to spot a scan
    that misread a digit or two of an existing item's code. */
function barcodeDigitDiff(a: string, b: string): number | null {
  const da = a.replace(/\D/g, "");
  const db = b.replace(/\D/g, "");
  if (!da || da.length !== db.length) return null;
  let n = 0;
  for (let i = 0; i < da.length; i++) if (da[i] !== db[i]) n++;
  return n;
}

/**
 * Manual add from an unrecognized barcode (Derek's request,
 * 2026-11-19): when a barcode scan in Inventory Checks matches
 * nothing — not on the list, not in the manifest, and the
 * crowdsourced library doesn't know the code either — the scan
 * card offers this form instead of a dead end. The scanned code
 * is pre-filled as the item's SKU / Material # and any name the
 * scan read (the label name off a photo, or the library's
 * identification) is pre-filled as the name; the user fills in
 * the rest of the item's details by hand and saves through the
 * same addBitItem action the Inventory tab's Add Item form
 * uses, so the item lands on the business's list like any
 * manually added item. onAdded hands the saved name back so the
 * check can surface the new item for counting.
 *
 * Back search (Derek, 2026-11-19): as the details are typed
 * in, what was typed is searched back against the business's
 * items — the list and the manifest — before anything is
 * saved. If the typed name matches an item that is already
 * here (or a corrected code matches one exactly, or an item's
 * code sits a digit or two away from the scanned code), the
 * scan most likely just misread the barcode, so the existing
 * item is offered in place of the add: picking it hands it to
 * onUseExisting, which surfaces it in the check, and no
 * duplicate is created.
 */
function BarcodeManualAddCard({
  businessId,
  categories,
  skuLabel,
  noPar,
  initialName,
  initialSku,
  items,
  manifestItems,
  onAdded,
  onUseExisting,
  onClose,
}: {
  businessId: number;
  categories: string[];
  skuLabel: string;
  noPar?: boolean;
  initialName: string;
  initialSku: string;
  items: BitItem[];
  manifestItems: BitItem[];
  onAdded: (name: string) => void;
  onUseExisting: (item: BitItem) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const NEW_CATEGORY = "__new__";
  const [name, setName] = useState(initialName);
  const [categoryChoice, setCategoryChoice] = useState(
    categories[0] ?? NEW_CATEGORY,
  );
  const [newCategory, setNewCategory] = useState("");
  const [unit, setUnit] = useState("units");
  const [sku, setSku] = useState(initialSku);
  const [supplier, setSupplier] = useState("");
  const [onHandText, setOnHandText] = useState("0");
  const [packText, setPackText] = useState("1");
  const [parText, setParText] = useState("0");
  const [error, setError] = useState<string | null>(null);

  const category =
    categoryChoice === NEW_CATEGORY
      ? newCategory.trim()
      : categoryChoice;

  // Back search over the details typed so far (see the card's
  // header comment): a corrected code that now matches an
  // item's code exactly is the strongest signal, then name
  // matches ranked by the check search's own scoring, list
  // items ahead of manifest items at the same score. Capped
  // at five so the panel stays a quick pick, not a list.
  const backSearch = useMemo(() => {
    type Hit = { item: BitItem; onList: boolean; skuExact: boolean };
    const found = new Map<number, Hit>();
    const typedDigits = sku.replace(/\D/g, "");
    const scannedDigits = initialSku.replace(/\D/g, "");
    if (typedDigits.length >= 4 && typedDigits !== scannedDigits) {
      for (const it of items) {
        if ((it.sku ?? "").replace(/\D/g, "") === typedDigits)
          found.set(it.id, { item: it, onList: true, skuExact: true });
      }
      for (const it of manifestItems) {
        if ((it.sku ?? "").replace(/\D/g, "") === typedDigits)
          found.set(it.id, { item: it, onList: false, skuExact: true });
      }
    }
    const q = name.trim();
    if (q.length >= 3) {
      const scored: {
        item: BitItem;
        onList: boolean;
        score: number;
      }[] = [];
      for (const it of items) {
        if (!found.has(it.id) && bitItemMatchesSearch(q, it.name, it.sku))
          scored.push({
            item: it,
            onList: true,
            score: bitItemSearchScore(q, it.name, it.sku),
          });
      }
      for (const it of manifestItems) {
        if (!found.has(it.id) && bitItemMatchesSearch(q, it.name, it.sku))
          scored.push({
            item: it,
            onList: false,
            score: bitItemSearchScore(q, it.name, it.sku),
          });
      }
      scored.sort(
        (a, b) =>
          b.score - a.score ||
          Number(b.onList) - Number(a.onList) ||
          a.item.name.localeCompare(b.item.name),
      );
      for (const s of scored) {
        if (found.size >= 5) break;
        found.set(s.item.id, {
          item: s.item,
          onList: s.onList,
          skuExact: false,
        });
      }
    }
    return [...found.values()].slice(0, 5);
  }, [name, sku, initialSku, items, manifestItems]);

  const add = useMutation({
    mutationFn: async () =>
      await api.addBitItem({
        businessId,
        name: name.trim(),
        category,
        zone: category,
        onHand: Math.max(0, Math.floor(Number(onHandText) || 0)),
        unit: unit.trim() || "units",
        par: noPar ? 0 : Math.max(0, Math.floor(Number(parText) || 0)),
        packSize: Math.max(1, Math.floor(Number(packText) || 1)),
        supplier: supplier.trim() ? supplier.trim() : null,
        sku: sku.trim() ? sku.trim() : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
        onAdded(name.trim());
      } else {
        setError(res.error ?? "That item couldn't be added.");
      }
    },
    onError: () => setError("That item couldn't be added. Try again."),
  });

  const inputClass =
    "mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm text-[var(--text)]";
  const inputStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;
  const labelClass = "mt-2 block text-xs font-bold text-[var(--text)]";

  return (
    <div
      className="mt-2 rounded-lg border px-2.5 py-2"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface-alt)",
      }}
    >
      <p className="text-xs font-bold">Add to inventory manually</p>
      <p className="mt-0.5 text-xs text-[var(--dim)]">
        Fill in this item&rsquo;s details from its label. It goes
        on the list in the category you pick, with the scanned
        code kept as its {skuLabel}.
      </p>
      <label className={labelClass} htmlFor="barcode-add-name">
        Item name
      </label>
      <input
        {...FIELDS.addBitItem.name}
        id="barcode-add-name"
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name as it should appear in the inventory"
        className={inputClass}
        style={inputStyle}
      />
      <label className={labelClass} htmlFor="barcode-add-category">
        Category
      </label>
      <select
        id="barcode-add-category"
        aria-label="Category for the new item"
        value={categoryChoice}
        onChange={(e) => setCategoryChoice(e.target.value)}
        className={inputClass}
        style={inputStyle}
      >
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        <option value={NEW_CATEGORY}>New category…</option>
      </select>
      {categoryChoice === NEW_CATEGORY && (
        <input
          {...FIELDS.addBitItem.category}
          type="text"
          value={newCategory}
          onChange={(e) => setNewCategory(e.target.value)}
          placeholder="Category name"
          aria-label="New category name"
          className={inputClass}
          style={inputStyle}
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={labelClass} htmlFor="barcode-add-unit">
            Unit
          </label>
          <input
            {...FIELDS.addBitItem.unit}
            id="barcode-add-unit"
            type="text"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="units, EA, box…"
            className={inputClass}
            style={inputStyle}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="barcode-add-sku">
            {skuLabel}
          </label>
          <input
            {...FIELDS.addBitItem.sku}
            id="barcode-add-sku"
            type="text"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="Scanned code"
            className={inputClass}
            style={inputStyle}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="barcode-add-onhand">
            On hand now
          </label>
          <input
            {...FIELDS.addBitItem.onHand}
            id="barcode-add-onhand"
            type="number"
            inputMode="numeric"
            value={onHandText}
            onChange={(e) => setOnHandText(e.target.value)}
            className={inputClass}
            style={inputStyle}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="barcode-add-pack">
            Pack size
          </label>
          <input
            {...FIELDS.addBitItem.packSize}
            id="barcode-add-pack"
            type="number"
            inputMode="numeric"
            value={packText}
            onChange={(e) => setPackText(e.target.value)}
            className={inputClass}
            style={inputStyle}
          />
        </div>
        {!noPar && (
          <div>
            <label className={labelClass} htmlFor="barcode-add-par">
              Par level
            </label>
            <input
              {...FIELDS.addBitItem.par}
              id="barcode-add-par"
              type="number"
              inputMode="numeric"
              value={parText}
              onChange={(e) => setParText(e.target.value)}
              className={inputClass}
              style={inputStyle}
            />
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="barcode-add-supplier">
            Supplier <span className="font-normal">(optional)</span>
          </label>
          <input
            {...FIELDS.addBitItem.supplier}
            id="barcode-add-supplier"
            type="text"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            className={inputClass}
            style={inputStyle}
          />
        </div>
      </div>
      {backSearch.length > 0 && (
        <div
          className="mt-2 rounded-lg border px-2.5 py-2"
          style={{
            borderColor: "var(--amber)",
            backgroundColor: "var(--amber-soft)",
          }}
        >
          <p className="text-xs font-bold">
            Wait — this may already be in the inventory
          </p>
          <p className="mt-0.5 text-xs">
            What you typed matches{" "}
            {backSearch.length === 1 ? "an item" : "items"} already
            here — the scan may have just misread the barcode. Use
            the existing item instead of adding a duplicate:
          </p>
          <div className="mt-1.5 flex flex-col gap-1">
            {backSearch.map(({ item, onList, skuExact }) => {
              const diff =
                !skuExact && item.sku
                  ? barcodeDigitDiff(initialSku, item.sku)
                  : null;
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold leading-tight">
                      {item.name}
                    </span>
                    <span className="block text-xs text-[var(--dim)]">
                      {item.category}
                      {item.sku ? ` · ${skuLabel} ${item.sku}` : ""}
                      {onList ? "" : " · in the manifest"}
                      {skuExact
                        ? " · the code you typed matches this item exactly"
                        : diff != null && diff >= 1 && diff <= 3
                          ? ` · its ${skuLabel} differs from the scanned code by ${diff} digit${diff === 1 ? "" : "s"} — likely a misread`
                          : ""}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Use the existing item ${item.name} instead of adding a new one`}
                    onClick={() => onUseExisting(item)}
                    className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }}
                  >
                    Use this item
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {error && (
        <p className="mt-1 text-xs" style={{ color: "var(--red)" }} role="alert">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          aria-label="Save this item to the inventory"
          disabled={add.isPending || !name.trim() || !category}
          onClick={() => {
            if (!name.trim()) {
              setError("Give the item a name first.");
              return;
            }
            if (!category) {
              setError("Pick a category, or type a new category name.");
              return;
            }
            setError(null);
            add.mutate();
          }}
          className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-50"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
        >
          {add.isPending ? "Adding…" : "Add to inventory"}
        </button>
        <button
          type="button"
          aria-label="Cancel adding this item manually"
          onClick={onClose}
          className="rounded-full px-3 py-1.5 text-xs font-bold"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--dim)",
            border: "1px solid var(--border)",
          }}
        >
          Not now
        </button>
      </div>
      {(!name.trim() || !category) && (
        <p className="mt-1 text-xs text-[var(--dim)]">
          {!name.trim()
            ? "Give the item a name to enable adding."
            : "Pick or name a category to enable adding."}
        </p>
      )}
    </div>
  );
}

/**
 * The edit-item card (Derek's request): every item listed in
 * the inventory — its rows in the Inventory tab and Checks,
 * and the rows of the search dropdowns — carries a small Edit
 * button that opens this card, so the item's own contents can
 * be fixed in place: name, category, unit, SKU / Material #,
 * supplier, pack size and par (no par step for a requisition
 * business, which doesn't use pars). Saving calls
 * updateBitItem; the on-hand count is not here — it has its
 * own steppers and checks. Presented as a pop-up everywhere
 * (EditBitItemPopup), the same presentation as AddToListPopup.
 */
function EditBitItemCard({
  item,
  categories,
  skuLabel,
  onClose,
}: {
  item: BitItem;
  categories: string[];
  skuLabel: string;
  // Accepted for the callers that pass it; the card's fields
  // don't currently branch on it.
  noPar?: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState(item.category);
  const [unit, setUnit] = useState(item.unit);
  const [sku, setSku] = useState(item.sku ?? "");
  const [supplier, setSupplier] = useState(item.supplier ?? "");
  const [packText, setPackText] = useState(String(item.packSize));
  const [parText, setParText] = useState(String(item.par));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () =>
      await api.updateBitItem({
        itemId: item.id,
        name: name.trim(),
        category: category.trim(),
        unit: unit.trim() || "units",
        sku: sku.trim() ? sku.trim() : null,
        supplier: supplier.trim() ? supplier.trim() : null,
        packSize: Math.max(1, Math.floor(Number(packText) || 1)),
        par: Math.max(0, Math.floor(Number(parText) || 0)),
      }),
    onSuccess: (res) => {
      if (res.ok) {
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
        onClose();
      } else {
        setError(res.error ?? "That item couldn't be saved.");
      }
    },
    onError: () => setError("That item couldn't be saved. Try again."),
  });
  const canSave =
    name.trim().length > 0 && category.trim().length > 0 && !save.isPending;
  const fieldCls =
    "mt-1 w-full rounded-lg border px-3 py-2 text-sm text-[var(--text)]";
  const fieldStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;
  const labelCls = "mt-2 block text-sm font-bold";
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-base font-bold">Edit item</h3>
        {/* Small ✕ in the pop-up's top-right corner (Derek's
            request): closes the pop-up, same as Cancel or a
            tap outside. */}
        <button
          type="button"
          aria-label={`Close the edit pop-up for ${item.name}`}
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
      <div>
        <label htmlFor="edit-bit-name" className={labelCls}>
          Name
        </label>
        <input
          {...FIELDS.updateBitItem.name}
          id="edit-bit-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={fieldCls}
          style={fieldStyle}
          autoComplete="off"
        />
      </div>
      <div>
        <label htmlFor="edit-bit-category" className={labelCls}>
          Category
        </label>
        <input
          {...FIELDS.updateBitItem.category}
          id="edit-bit-category"
          type="text"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className={fieldCls}
          style={fieldStyle}
          autoComplete="off"
          list="edit-bit-categories"
        />
        <datalist id="edit-bit-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="edit-bit-unit" className={labelCls}>
            Unit
          </label>
          <input
            {...FIELDS.updateBitItem.unit}
            id="edit-bit-unit"
            type="text"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
            autoComplete="off"
          />
        </div>
        <div className="min-w-0 flex-1">
          <label htmlFor="edit-bit-sku" className={labelCls}>
            {skuLabel}
          </label>
          <input
            {...FIELDS.updateBitItem.sku}
            id="edit-bit-sku"
            type="text"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
            autoComplete="off"
          />
        </div>
      </div>
      <div>
        <label htmlFor="edit-bit-supplier" className={labelCls}>
          Supplier
        </label>
        <input
          {...FIELDS.updateBitItem.supplier}
          id="edit-bit-supplier"
          type="text"
          value={supplier}
          onChange={(e) => setSupplier(e.target.value)}
          className={fieldCls}
          style={fieldStyle}
          autoComplete="off"
        />
      </div>
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="edit-bit-pack" className={labelCls}>
            Pack size
          </label>
          <input
            {...FIELDS.updateBitItem.packSize}
            id="edit-bit-pack"
            type="number"
            inputMode="numeric"
            value={packText}
            onChange={(e) => setPackText(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </div>
        {/* Par set box (Derek's request, 2026-11-19): the
            edit-item setup always carries a par field too,
            for every business including TFS halls. */}
        <div className="min-w-0 flex-1">
          <label htmlFor="edit-bit-par" className={labelCls}>
            Par level
          </label>
          <input
            {...FIELDS.updateBitItem.par}
            id="edit-bit-par"
            type="number"
            inputMode="numeric"
            value={parText}
            onChange={(e) => setParText(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </div>
      </div>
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
    </>
  );
}

function EditBitItemPopup({
  item,
  categories,
  skuLabel,
  noPar,
  onClose,
}: {
  item: BitItem;
  categories: string[];
  skuLabel: string;
  noPar?: boolean;
  onClose: () => void;
}) {
  return (
    <TopPopupShell label={`Edit ${item.name}`} onBackdropClick={onClose}>
      <div
        className="w-full max-w-sm rounded-2xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <EditBitItemCard
          item={item}
          categories={categories}
          skuLabel={skuLabel}
          noPar={noPar}
          onClose={onClose}
        />
      </div>
    </TopPopupShell>
  );
}

/** The small Edit button on an inventory item's row (the
    standing edit option, Derek's request): compact text on a
    full 48px hit box (Alpha 0.24 sizing pass), so it fits the
    one-line rows and the dropdown rows alike and never crowds
    the steppers beside it. */
function BitItemEditButton({
  item,
  onEdit,
}: {
  item: BitItem;
  onEdit: (item: BitItem) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Edit ${item.name}`}
      title={`Edit ${item.name}`}
      onClick={(e) => {
        e.stopPropagation();
        onEdit(item);
      }}
      className="flex min-w-12 shrink-0 items-center justify-center rounded-full px-3 py-1 text-xs font-bold"
      style={{
        backgroundColor: "var(--surface-alt)",
        color: "var(--accent)",
        border: "1px solid var(--border)",
      }}
    >
      Edit
    </button>
  );
}

/** The station number from the business name ("TFS station 226
    Inventory" → "226"), used in the requisition number. */
function stationNoOf(business: BitBusiness): string {
  const m = business.name.match(/(\d{2,4})/);
  return m?.[1] ?? "226";
}

/**
 * Render typed initials as a "signature": the lettering is drawn
 * in the generic cursive (Great Vibes, the .req-signature font)
 * on a transparent canvas and returned as base64 PNG, which the
 * server draws into the filled REQ form's signature box. Returns
 * null when the initials are blank or the drawing fails — the
 * signature box then stays blank, as before.
 */
async function renderSignaturePng(
  initials: string,
): Promise<string | null> {
  const text = initials.trim();
  if (!text) return null;
  try {
    // Wait for the cursive web font so the drawing uses it; if it
    // can't load, the canvas falls back to the platform cursive.
    try {
      await document.fonts.load('80px "Great Vibes"', text);
    } catch {
      // Font loading is best-effort — draw with the fallback.
    }
    const fontPx = 96;
    const font = `${fontPx}px "Great Vibes", "Snell Roundhand", cursive`;
    const measure = document.createElement("canvas").getContext("2d");
    if (!measure) return null;
    measure.font = font;
    const textW = Math.max(1, Math.ceil(measure.measureText(text).width));
    // Draw on an oversized canvas first: Great Vibes capitals
    // carry swashes that reach far above and below the em box —
    // well past a lowercase letter's height — so a canvas sized
    // to the font size clips them, and a canvas with fixed
    // padding leaves the capitals' ink filling nearly the whole
    // image while lowercase ink fills a fraction of it, which is
    // why capitals loomed too big for the form's signature box
    // once the server fitted the image into it. Drawing large
    // and cropping to the actual ink (below) makes the returned
    // PNG hug the lettering whatever case it is in, so the
    // server's fit-to-box scaling treats capitals and lowercase
    // alike.
    const canvas = document.createElement("canvas");
    canvas.width = textW + 64;
    canvas.height = fontPx * 3;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return null;
    ctx2d.font = font;
    ctx2d.textBaseline = "alphabetic";
    ctx2d.fillStyle = "#191d26";
    ctx2d.fillText(text, 32, fontPx * 1.9);
    // Find the ink's bounding box from the drawn pixels.
    const img = ctx2d.getImageData(0, 0, canvas.width, canvas.height);
    let minX = canvas.width;
    let minY = canvas.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if ((img.data[(y * canvas.width + x) * 4 + 3] ?? 0) > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    const pad = 6;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(canvas.width, maxX + pad + 1) - sx;
    const sh = Math.min(canvas.height, maxY + pad + 1) - sy;
    const cropped = document.createElement("canvas");
    cropped.width = sw;
    cropped.height = sh;
    const cctx = cropped.getContext("2d");
    if (!cctx) return null;
    cctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    const dataUrl = cropped.toDataURL("image/png");
    const comma = dataUrl.indexOf(",");
    return comma >= 0 ? dataUrl.slice(comma + 1) : null;
  } catch {
    return null;
  }
}

/**
 * The cursive signature preview inside a signature box. Great
 * Vibes capitals are drawn far taller than its lowercase — at a
 * fixed font size an all-capitals signature towers out of the
 * box while a lowercase one sits small. So the preview measures
 * the lettering's actual ink height (canvas measureText at a
 * reference size, once the cursive has loaded) and picks the
 * font size that gives the ink a constant height, whatever case
 * the initials are typed in — the same normalizing the filled
 * form's signature gets from renderSignaturePng's ink crop.
 * The signature's LENGTH follows the initials themselves
 * (Derek, 2026-11-19, correcting the earlier fill-the-box
 * sizing, which stretched the cursive the full length of the
 * big signature box and read as far too long): the font size
 * comes from the ink height alone, so short initials sit at
 * their own short length — the length they take in the D.O.
 * initials type box — and the box's inner width only CAPS the
 * size, so a long entry still fits inside the box instead of
 * running past it. The filled form is drawn the same way
 * (drawSignature in server/src/actions.ts).
 */
function SignaturePreview({
  text,
  inkTarget = 20,
  maxFont = 24,
  capWidth,
}: {
  text: string;
  inkTarget?: number;
  maxFont?: number;
  /** The width (px) the lettering must fit within, when the
      caller knows it directly. The review pop-up passes the
      inner width of its D.O. signature box (the row's width
      less the box's padding and border) so the cap is exact
      from the first render. When omitted, the parent box is
      measured, as before. */
  capWidth?: number;
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const [fontSize, setFontSize] = useState(20);
  const [measuredInnerW, setMeasuredInnerW] = useState(0);
  const boxInnerW = capWidth ?? measuredInnerW;
  // The box's inner width caps the signature's length; watch
  // it (the pop-up's width changes with the viewport).
  useEffect(() => {
    const parent = spanRef.current?.parentElement;
    if (!parent) return;
    const update = () => {
      const cs = window.getComputedStyle(parent);
      const inner =
        parent.clientWidth -
        (parseFloat(cs.paddingLeft) || 0) -
        (parseFloat(cs.paddingRight) || 0);
      setMeasuredInnerW(Math.max(0, inner - 2));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let cancelled = false;
    const target = inkTarget; // px of actual ink height inside the box
    const refPx = 100;
    void (async () => {
      try {
        await document.fonts.load(`${refPx}px "Great Vibes"`, text);
      } catch {
        // Best-effort — measure with the fallback cursive.
      }
      if (cancelled) return;
      const c = document.createElement("canvas").getContext("2d");
      if (!c) return;
      c.font = `${refPx}px "Great Vibes", "Snell Roundhand", cursive`;
      const m = c.measureText(text);
      const ink =
        (m.actualBoundingBoxAscent ?? refPx * 0.7) +
        (m.actualBoundingBoxDescent ?? refPx * 0.25);
      if (ink > 0) {
        let size = Math.round((refPx * target) / ink);
        if (boxInnerW > 0 && m.width > 0) {
          size = Math.min(
            size,
            Math.floor((refPx * boxInnerW) / m.width),
          );
        }
        if (!cancelled) setFontSize(Math.min(maxFont, Math.max(11, size)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [text, inkTarget, maxFont, boxInnerW]);
  // Post-render fit check (Derek, 2026-11-19): canvas
  // measurement can disagree with the lettering as actually
  // rendered — the cursive web font swapping in late, or
  // fallback metrics — leaving the cursive wider than the
  // preview box it sits in (he flagged exactly that on the
  // Filled by preview: the text came out bigger than the
  // preview portion). Measure the rendered span against its
  // box and shrink the font until the text matches the box;
  // shrink-only, so it settles instead of hunting.
  useEffect(() => {
    const span = spanRef.current;
    const parent = span?.parentElement;
    if (!span || !parent) return;
    const cs = window.getComputedStyle(parent);
    const inner =
      parent.clientWidth -
      (parseFloat(cs.paddingLeft) || 0) -
      (parseFloat(cs.paddingRight) || 0);
    const rendered = span.scrollWidth;
    if (inner > 0 && rendered > inner && fontSize > 11) {
      setFontSize((s) =>
        Math.max(11, Math.floor((s * (inner - 2)) / rendered)),
      );
    }
  }, [fontSize, text]);
  return (
    <span
      ref={spanRef}
      className="req-signature truncate leading-none"
      style={{ fontSize }}
    >
      {text}
    </span>
  );
}

/** The TFS divisions offered in the requisition form's Division
    dropdown (the user's list). A division recorded another way —
    typed before this was a dropdown, or read off a scanned
    pre-populated form — is kept as its own extra option so it
    still shows and is never silently lost. */
const REQ_DIVISIONS = [
  "Operations",
  "Fire Prevention",
  "Public Education",
  "Communications",
  "Fire Investigations",
  "Other",
] as const;

function DivisionSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const extra =
    value.trim() !== "" &&
    !(REQ_DIVISIONS as readonly string[]).includes(value)
      ? value
      : null;
  return (
    <select
      value={value}
      aria-label="Division"
      onChange={(e) => onChange(e.target.value)}
      className="w-full min-w-0 rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface)",
      }}
    >
      <option value="">Not set yet</option>
      {extra !== null && <option value={extra}>{extra}</option>}
      {REQ_DIVISIONS.map((d) => (
        <option key={d} value={d}>
          {d}
        </option>
      ))}
    </select>
  );
}

/** D.O. name field with a dropdown of the names remembered for
    this business (Derek's request): every D.O. name recorded
    for the business is kept (see dutyOfficerNames on the
    business), and the ▾ button at the field's right opens the
    list so a name can be tapped in instead of typed each time.
    Typing a new name works exactly as before — it joins the
    remembered list when the requisition header is saved or the
    form is sent. The field fills its column at full width, the
    same length as the Division dropdown beside it.
    The dropdown closes when the user taps anywhere outside
    the field (or presses Escape) — Derek's bug report,
    2026-11-19: left open, the list hangs over the D.O.
    Initials box below it and swallows the tap meant for that
    box, so the initials could never be reached. */
function DutyOfficerNameField({
  value,
  onChange,
  names,
  fieldProps,
  inputClassName,
  inputStyle,
  ariaLabel = "Duty Officer name",
  placeholder = "Not set yet",
}: {
  value: string;
  onChange: (v: string) => void;
  names: string[];
  fieldProps?: InputHTMLAttributes<HTMLInputElement>;
  inputClassName: string;
  inputStyle?: CSSProperties;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const options = names.filter((n) => n.trim() !== "");
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // Tap-outside dismissal: while the list is open, a pointer
  // down anywhere outside this field's wrapper closes it, so
  // the tap lands on whatever it was aimed at (the initials
  // box, a button, the pop-up backdrop) instead of being
  // eaten by the list overlaying it. Escape closes it too.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const wrap = wrapRef.current;
      if (wrap && e.target instanceof Node && !wrap.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open ]);
  return (
    <div className="relative w-full" ref={wrapRef}>
      <input
        {...fieldProps}
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${inputClassName} w-full ${options.length > 0 ? "pr-12" : ""}`}
        style={inputStyle}
        autoComplete="off"
      />
      {options.length > 0 && (
        <>
          <button
            type="button"
            aria-label="Pick a remembered Duty Officer name"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-base"
            style={{ color: "var(--dim)" }}
          >
            ▾
          </button>
          {open && (
            <ul
              aria-label="Remembered Duty Officer names"
              className="absolute inset-x-0 top-full z-30 mt-1 max-h-48 overflow-y-auto overscroll-contain rounded-lg border py-1 shadow-lg [-webkit-overflow-scrolling:touch] [touch-action:pan-y]"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            >
              {options.map((n) => (
                <li key={n}>
                  <button
                    type="button"
                    className="flex w-full items-center px-3 text-left text-sm font-normal"
                    style={{ color: "var(--text)" }}
                    onClick={() => {
                      onChange(n);
                      setOpen(false);
                    }}
                  >
                    {n}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** Save a base64 PDF to the device or PC as a file download.
    Returns false when the download couldn't be started. */
function downloadPdfBase64(base64: string, filename: string): boolean {
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch {
    return false;
  }
}

/** The desktop save-location dialog (Derek's request): where
    the browser offers the File System Access API's save picker
    (desktop Chrome / Edge), saving a PDF opens the system's
    Save As dialog so the user picks the place — Desktop, the
    PC's drive, any folder — instead of a silent download to
    the default folder. Returns "saved" once the file is
    written, "cancelled" when the user backed out of the
    dialog, and "unavailable" where the picker doesn't exist
    (the caller then falls back — the in-app view gets the
    save-where pop-up, anything else a plain download). */
type SavePickerHandle = {
  /** The name the file was actually saved under — the user
      can rename it in the Save As dialog. */
  name: string;
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
  /** Reads the saved file back — how the app later confirms
      a saved form is still at the place it was saved to. */
  getFile?: () => Promise<File>;
};
type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: {
      description: string;
      accept: Record<string, string[]>;
    }[];
  }) => Promise<SavePickerHandle>;
};

function desktopSavePickerAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as WindowWithSavePicker).showSaveFilePicker ===
      "function"
  );
}

async function savePdfWithPicker(
  base64: string,
  filename: string,
): Promise<
  | { outcome: "saved"; savedName: string; handle: SavePickerHandle }
  | { outcome: "cancelled" }
  | { outcome: "unavailable" }
> {
  const w = window as WindowWithSavePicker;
  if (typeof w.showSaveFilePicker !== "function") {
    return { outcome: "unavailable" };
  }
  try {
    const handle = await w.showSaveFilePicker({
      suggestedName: filename,
      types: [
        {
          description: "PDF document",
          accept: { "application/pdf": [".pdf"] },
        },
      ],
    });
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const writable = await handle.createWritable();
    await writable.write(
      new Blob([bytes], { type: "application/pdf" }),
    );
    await writable.close();
    return {
      outcome: "saved",
      savedName: handle.name || filename,
      handle,
    };
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      return { outcome: "cancelled" };
    }
    return { outcome: "unavailable" };
  }
}

/** Whether this view can hand a file to the platform share
    sheet (the phone's sheet is where "Save to Files" lives). */
function canSharePdfFile(base64: string, filename: string): boolean {
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const file = new File([bytes], filename, {
      type: "application/pdf",
    });
    return (
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    );
  } catch {
    return false;
  }
}

/** Share a base64 PDF as a file through the platform share
    sheet — in the in-app view this is the "Save to Files"
    route. Returns false when the share didn't happen (not
    supported, or the user backed out of the sheet). */
async function sharePdfFile(
  base64: string,
  filename: string,
): Promise<boolean> {
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const file = new File([bytes], filename, {
      type: "application/pdf",
    });
    if (
      typeof navigator === "undefined" ||
      typeof navigator.canShare !== "function" ||
      !navigator.canShare({ files: [file] })
    ) {
      return false;
    }
    await navigator.share({ files: [file], title: filename });
    return true;
  } catch {
    return false;
  }
}

/** Share a base64 PDF through the platform share sheet with
    a title and text riding along — the Send email route
    (Derek's direction): the same sheet Save to Files uses,
    so picking Mail in the sheet sends the form as a REAL
    attachment, with the subject and header text carried as
    the share's title and text where the receiving app takes
    them. (The old mailto handoff could not attach the file
    at all, and in the in-app view it failed to open the mail
    app.) Returns "shared" once the sheet completes,
    "cancelled" when the user backed out of the sheet, and
    "unavailable" where file sharing doesn't exist or the
    share failed to start — the caller then falls back to
    the mailto reminder flow. */
async function sharePdfFileWithText(
  base64: string,
  filename: string,
  title: string,
  text: string,
): Promise<"shared" | "cancelled" | "unavailable"> {
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const file = new File([bytes], filename, {
      type: "application/pdf",
    });
    if (
      typeof navigator === "undefined" ||
      typeof navigator.canShare !== "function" ||
      typeof navigator.share !== "function"
    ) {
      return "unavailable";
    }
    const withText: ShareData = { files: [file], title, text };
    const filesOnly: ShareData = { files: [file] };
    const payload = navigator.canShare(withText)
      ? withText
      : navigator.canShare(filesOnly)
        ? filesOnly
        : null;
    if (!payload) return "unavailable";
    await navigator.share(payload);
    return "shared";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      return "cancelled";
    }
    return "unavailable";
  }
}

/** The file a supplier email rides to the share sheet as
    (Derek's reports, 2026-12-11): the email itself as a
    plain-text file — "To / Subject / blank / body" — named
    from the subject. The sheet payload then has the exact
    shape the phone-proven 226 Send email uses (files +
    title + text): choosing Mail populates the composer
    from the title and text, and this file rides along as
    an attachment, exactly as the requisition PDF does in
    226. A text-only payload ({ title, text } with no file)
    was the previous build's shape and never opened
    anything on Derek's phone — tap after tap, no sheet, no
    mail app — while every file-carrying share in the app
    (Save to Files, the 226 form) opens the sheet on that
    same phone. The supplier emails therefore carry a file
    too, so the one unproven payload shape is gone. */
function emailShareFile(
  to: string,
  subject: string,
  body: string,
): File {
  const header = to.trim()
    ? `To: ${to.trim()}\nSubject: ${subject}\n\n`
    : `Subject: ${subject}\n\n`;
  const slug =
    subject
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "email";
  return new File([`${header}${body}`], `${slug}.txt`, {
    type: "text/plain",
  });
}

/** Whether this view can hand a file to the platform share
    sheet — the same gate the 226 Send email and Save to
    Files pass through (canSharePdfFile's check, run on the
    email's text file). */
function canShareEmailFile(file: File): boolean {
  try {
    return (
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      typeof navigator.share === "function" &&
      navigator.canShare({ files: [file] })
    );
  } catch {
    return false;
  }
}

/** Hand an email to the platform share sheet the 226 way:
    the email's text file attached, the subject as the
    share's title, and the message (its first line naming
    the recipient) as the share's text — the payload
    selection mirrors sharePdfFileWithText exactly.
    Choosing Mail in the sheet opens the mail composer with
    the subject and message already in it and the text file
    attached. Returns "shared" once the sheet completes,
    "cancelled" when the user backed out of the sheet, and
    "unavailable" where file sharing doesn't exist or the
    share failed to start — the caller then falls back to
    the mailto anchor. */
async function shareEmailViaSheet(
  file: File,
  subject: string,
  text: string,
): Promise<"shared" | "cancelled" | "unavailable"> {
  try {
    if (
      typeof navigator === "undefined" ||
      typeof navigator.canShare !== "function" ||
      typeof navigator.share !== "function"
    ) {
      return "unavailable";
    }
    const withText: ShareData = { files: [file], title: subject, text };
    const filesOnly: ShareData = { files: [file] };
    const payload = navigator.canShare(withText)
      ? withText
      : navigator.canShare(filesOnly)
        ? filesOnly
        : null;
    if (!payload) return "unavailable";
    await navigator.share(payload);
    return "shared";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      return "cancelled";
    }
    return "unavailable";
  }
}

/** The supplier emails' send control (Derek, 2026-12-10:
    "when the user presses the button it should open the
    phone tab that offers the mail button connected to their
    email, just like in 226… once the user chooses mail, that
    email populates in their email text area, just like
    226"). The connection is the SAME one the 226 requisition
    Send email uses: the phone's share sheet, carrying a
    FILE — here the email itself as a plain-text file (see
    emailShareFile) — with the subject as the share's title
    and the message as the share's text, whose first line
    names the recipient ("To: …"), exactly as the 226 share
    text's first line names tfsqm@toronto.ca. The tap opens
    the sheet; the sheet offers the Mail button tied to the
    user's own email account; choosing Mail opens the mail
    composer with this email already in it and the text file
    attached, as the form PDF is in 226. Two earlier routes
    died silently on Derek's phone: the mailto anchor
    (through two rounds of fixes — a script-driven
    navigation, then an encoded recipient) and a text-only
    share payload ({ title, text }, no file), which never
    opened anything either; every share his phone has ever
    opened carried a file, so this control's payload does
    too. The mailto remains only where file sharing doesn't
    exist (a browser without it), rendered as the real
    anchor it always was there; if a share attempt reports
    itself unavailable after the availability check passed,
    the control swaps to that anchor for the next tap. When
    `blocked` is set (an incomplete email — an empty
    recipient, or ordered items with no supplier recorded),
    the tap runs `onBlocked` instead of sending: the
    composer's own warning or pre-send popup, the same
    checks the mailto version enforced. */
function ShareSheetEmailButton({
  to,
  subject,
  body,
  mailto,
  label,
  ariaLabel,
  blocked,
  onBlocked,
  onOpened,
}: {
  /** The recipient named on the shared text's first line,
      mirroring the 226 share text's "Send to:" line. Empty
      means no recipient line. */
  to: string;
  subject: string;
  body: string;
  /** The fallback href where the share sheet doesn't
      exist. */
  mailto: string;
  label: string;
  ariaLabel?: string;
  blocked?: boolean;
  onBlocked?: () => void;
  /** Bookkeeping after the email left through the sheet or
      the fallback anchor (dismiss a popup) — never called
      when the user backed out of the sheet. */
  onOpened?: () => void;
}) {
  const [handedOff, setHandedOff] = useState(false);
  const [fellBack, setFellBack] = useState(false);
  const shareText = to.trim() ? `To: ${to.trim()}\n\n${body}` : body;
  const shareFile = emailShareFile(to, subject, body);
  const shareAvailable = canShareEmailFile(shareFile);
  const className = "rounded-full px-4 py-2 text-sm font-bold";
  const style = {
    backgroundColor: "var(--accent)",
    color: "var(--accent-text)",
  };

  if (!blocked && (!shareAvailable || fellBack)) {
    return (
      <a
        href={mailto}
        aria-label={ariaLabel}
        className={className}
        style={style}
        onClick={onOpened}
      >
        {label}
      </a>
    );
  }
  return (
    <>
      <button
        type="button"
        aria-label={ariaLabel}
        className={className}
        style={style}
        onClick={() => {
          if (blocked) {
            onBlocked?.();
            return;
          }
          void (async () => {
            const outcome = await shareEmailViaSheet(
              shareFile,
              subject,
              shareText,
            );
            if (outcome === "shared") {
              setHandedOff(true);
              onOpened?.();
            } else if (outcome === "unavailable") {
              // Sharing reported itself gone after the
              // availability check passed — swap this
              // control to the mailto anchor for the next
              // tap rather than navigating from script.
              setFellBack(true);
            }
            // "cancelled" — the user backed out of the
            // sheet; silent, like the 226 flow.
          })();
        }}
      >
        {label}
      </button>
      {handedOff && (
        <span className="text-sm font-bold text-[var(--ok-text)]">
          Opened in the app you picked ✓
        </span>
      )}
    </>
  );
}

/** Where a requisition's saved form was put on this device
    (Derek's request): when the form is saved — through the
    desktop Save As dialog, Save to Files, or a plain
    download — the app remembers the file's name and where it
    went, per requisition, so Send email can point the attach
    step back at that exact copy instead of downloading a
    second one and leaving the user to hunt for it. The record
    lives in this browser's local storage (it describes this
    device, so it belongs here, not on the server). A browser
    never reveals a full folder path, so "where" is a plain
    description — the folder picked in the Save As dialog,
    the Downloads folder, or Files. The name is the device
    copy's name as far as the platform reports one (Derek's
    clarification): the Save As picker reports the actual
    name saved under, and readReqFormSave refreshes it from
    the save's file handle while the session lasts; a
    share-sheet save or a plain download reports nothing
    back, so those records carry the app's recommended name,
    and a later rename in the device's own file manager —
    after the app has closed — cannot be observed. */
type ReqFormSavePlace = {
  filename: string;
  where: string;
};

const reqFormSaveHandles = new Map<string, SavePickerHandle>();

function reqFormSaveKey(
  businessId: number,
  requisitionId: number,
): string {
  return `hitbit.reqFormSave.${businessId}.${requisitionId}`;
}

function rememberReqFormSave(
  businessId: number,
  requisitionId: number,
  place: ReqFormSavePlace,
  handle?: SavePickerHandle,
): void {
  const key = reqFormSaveKey(businessId, requisitionId);
  if (handle) reqFormSaveHandles.set(key, handle);
  try {
    window.localStorage.setItem(key, JSON.stringify(place));
  } catch {
    // Storage unavailable — the in-memory handle above still
    // covers this session where there is one.
  }
}

function readReqFormSave(
  businessId: number,
  requisitionId: number,
): ReqFormSavePlace | null {
  try {
    const key = reqFormSaveKey(businessId, requisitionId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReqFormSavePlace>;
    if (
      typeof parsed.filename === "string" &&
      parsed.filename !== "" &&
      typeof parsed.where === "string" &&
      parsed.where !== ""
    ) {
      // The name this record carries is the DEVICE copy's
      // name, not the app's own form name (Derek's
      // clarification): a desktop Save As save recorded the
      // name the picker reported — the name the file was
      // actually saved under — and while this session still
      // holds that save's file handle, the handle's name is
      // the file's current name on the device, so a rename
      // made on the device since the save updates the record
      // here. Share-sheet and plain-download saves report
      // nothing back, so their records keep the name the app
      // recommended at save time; a rename made later in the
      // device's file manager, after the app was closed, is
      // not observable from a web page at all.
      const handle = reqFormSaveHandles.get(key);
      const liveName =
        handle &&
        typeof handle.name === "string" &&
        handle.name !== ""
          ? handle.name
          : null;
      if (liveName && liveName !== parsed.filename) {
        const place = { filename: liveName, where: parsed.where };
        try {
          window.localStorage.setItem(key, JSON.stringify(place));
        } catch {
          // The fresher name still returns for this read.
        }
        return place;
      }
      return { filename: parsed.filename, where: parsed.where };
    }
    return null;
  } catch {
    return null;
  }
}

/** Forgets a requisition's remembered save place — its
    requisition was deleted, so the record goes with it. */
function forgetReqFormSave(
  businessId: number,
  requisitionId: number,
): void {
  const key = reqFormSaveKey(businessId, requisitionId);
  reqFormSaveHandles.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to forget when storage is unavailable.
  }
}

/** The Send-email subject (Derek's correction): the
    requisition's other information — Division, Station, Date
    and the D.O. name — in place of the requisition number.
    Empty pieces drop out. */
function reqEmailSubject(parts: {
  division: string;
  stationNo: string;
  dateLong: string;
  doName: string;
}): string {
  return [
    parts.division.trim(),
    `Station ${parts.stationNo}`,
    parts.dateLong,
    parts.doName.trim() ? `D.O. ${parts.doName.trim()}` : "",
  ]
    .filter((p) => p !== "")
    .join(" · ");
}

/** The mailto handoff (RequisitionTab's Send email): the
    reminder pop-up's Continue control is a REAL anchor
    element rendered in the page with the mailto as its
    href — never a JS-created element clicked from script,
    and never a `window.location.href` assignment. Derek's
    phone test (2026-11-19) proved the synthetic-click
    version does not open the mail app from the in-app
    webview: the OS routes a mailto to the mail app for a
    genuine user tap on a link, and a script-dispatched
    click on a freshly created anchor does not carry that
    activation. The anchor's click handler only does
    bookkeeping (dismiss the pop-up, set the status line);
    it never calls preventDefault, so the tap's own
    navigation is the handoff. The mailto puts the
    Quartermaster's address in the To field and the composed
    subject on the message; it cannot carry the file, so
    the reminder pop-up names the saved copy to attach
    before the mail app opens. The app never sends mail
    itself. There is deliberately no JS mailto helper. */

type BitTab =
  | "dashboard"
  | "rounds"
  | "inventory"
  | "analytics"
  | "suppliers"
  | "staff"
  | "diagnostics";

/**
 * A category's colour from the ONE unified category palette
 * (theme.css --cat-1..6): the same six capped, muted slots the
 * household side uses, hue-shifted into the blue family by the
 * .bit-scope overrides. The slot follows the category's position
 * in the business's category order (the stored colour record's
 * key order); an unknown category hashes into the same six slots.
 * The stored per-pack hexes now only carry that ordering — the
 * rendered colour always comes from the palette tokens.
 */
function catColor(colors: Record<string, string>, cat: string): string {
  let idx = Object.keys(colors).indexOf(cat);
  if (idx < 0) {
    let hash = 0;
    for (const ch of cat) hash += ch.charCodeAt(0);
    idx = Math.abs(hash);
  }
  return `var(--cat-${(idx % 6) + 1}-dot)`;
}

/** Shift colour coding (Derek's request): each platoon
    shift A–D has its own colour pair (theme.css
    --shift-a-bg / --shift-a-fg … in .bit-scope), used
    wherever a shift is marked — the Checks Shift selector,
    the Requisitions shift picker, and the Checks calendar.
    On the calendar the colour marks COMPLETED requisitions:
    a day a requisition was sent on highlights in the colour
    of the shift that sent it, taken from the requisition's
    recorded shift. Since the shift-rotation input landed
    (Derek, 2026-11-19), a day with no requisition yet can
    also be coloured — with the shift the business's entered
    rotation puts on duty that day (shiftOnDuty below).
    Returns null for anything that isn't an A–D shift. */
function shiftColorVars(
  shift: string | null | undefined,
): { bg: string; fg: string } | null {
  const s = (shift ?? "").trim().toUpperCase();
  if (s !== "A" && s !== "B" && s !== "C" && s !== "D") {
    return null;
  }
  const k = s.toLowerCase();
  return { bg: `var(--shift-${k}-bg)`, fg: `var(--shift-${k}-fg)` };
}

/** A business's shift rotation, as stored by getBitState:
    the shift on duty on a known anchor date, and the pattern
    of shifts that repeats from that date (pattern[0] is the
    anchor date's own shift). Entered in the setup
    questionnaire's rotation step and edited in the business's
    Settings Specifics (Derek, 2026-11-19). */
type BitShiftRotation = NonNullable<BitBusiness["shiftRotation"]>;

const SHIFT_LETTERS = ["A", "B", "C", "D"] as const;

/** Preset shift rotations (Derek, 2026-11-19): the standard
    industry rotations the editor's dropdown offers as an
    alternative to entering one by hand. Choosing one fills the
    editor with its anchor date and pattern; from there it can
    be adjusted like any hand-entered rotation (which the
    dropdown then reads as Custom). All labels are generic
    industry names — no city or specific service is named.
 *
 * A pattern entry names the crew(s) working that day: a single
 * letter for a 24-hour rotation; "day/night" for a 12-hour one
 * (both crews shown, since the Checks calendar works at day
 * level); "morning/afternoon/night" for an 8-hour one. The
 * 12- and 8-hour tables below were generated from each
 * pattern's own crew rules and machine-checked so every day
 * carries a full set of crews:
 *   - Pitman: crews A/B alternate days and C/D alternate
 *     nights on the 2-on, 2-off, 3-on, 2-off, 2-on, 3-off
 *     cadence; anchored on a Monday so the cadence lands on
 *     real weekdays (every other weekend off).
 *   - Panama: the same 2-2-3 cadence, with the day and night
 *     crew pairs swapping blocks halfway — a 28-day cycle.
 *   - DuPont: each crew runs 4 nights, 3 off, 3 days, 1 off,
 *     3 nights, 3 off, 4 days, 7 off, the four crews staggered
 *     by 7 days.
 *   - 4-on-4-off (rotating): each crew runs 4 day shifts,
 *     4 off, 4 night shifts, 4 off, staggered by 4 days — a
 *     16-day cycle.
 *   - Continental: each crew rotates forward through morning,
 *     afternoon and night blocks of 2–3 days with 2–3 days off
 *     between blocks, the four crews staggered by 7 days.
 * The 28-day four-platoon rotation is the verified cycle
 * (checked against the published 2026 and 2027 shift calendars
 * and against Derek's own worked days): cycle day 1 is
 * 2026-01-01, a B day — platoon A works cycle days 2, 4, 7,
 * 10, 13, 19 and 22. */
interface ShiftRotationPreset {
  id: string;
  label: string;
  rotation: BitShiftRotation;
}

const ROTATION_PRESETS: ShiftRotationPreset[] = [
  {
    id: "rot28",
    label: "28-day four-platoon rotation — 24-hour shifts",
    rotation: {
      anchorDate: "2026-01-01",
      pattern: [
        "B", "A", "D", "A", "C", "D", "A",
        "C", "B", "A", "B", "D", "A", "B",
        "D", "C", "B", "C", "A", "B", "C",
        "A", "D", "C", "D", "B", "C", "D",
      ],
    },
  },
  {
    id: "24-48",
    label: "24/48 — 24-hour shifts, 3 platoons, 3-day cycle",
    rotation: {
      anchorDate: "2026-01-01",
      pattern: ["A", "B", "C"],
    },
  },
  {
    id: "48-96",
    label: "48/96 — 24-hour shifts, 3 platoons, 6-day cycle",
    rotation: {
      anchorDate: "2026-01-01",
      pattern: ["A", "A", "B", "B", "C", "C"],
    },
  },
  {
    id: "kelly",
    label:
      "Kelly (California swing) — 24-hour shifts, 3 platoons, 9-day cycle",
    rotation: {
      anchorDate: "2026-01-01",
      pattern: ["A", "C", "A", "B", "A", "B", "C", "B", "C"],
    },
  },
  {
    id: "24-72",
    label: "24/72 — 24-hour shifts, 4 platoons, 4-day cycle",
    rotation: {
      anchorDate: "2026-01-01",
      pattern: ["A", "B", "C", "D"],
    },
  },
  {
    id: "pitman",
    label:
      "Pitman (fixed 2-2-3) — 12-hour shifts, 4 crews, 14-day cycle",
    rotation: {
      anchorDate: "2025-12-29",
      pattern: [
        "A/C", "A/C", "B/D", "B/D", "A/C", "A/C", "A/C",
        "B/D", "B/D", "A/C", "A/C", "B/D", "B/D", "B/D",
      ],
    },
  },
  {
    id: "panama",
    label:
      "Panama (rotating 2-2-3) — 12-hour shifts, 4 crews, 28-day cycle",
    rotation: {
      anchorDate: "2025-12-29",
      pattern: [
        "A/C", "A/C", "B/D", "B/D", "A/C", "A/C", "A/C",
        "B/D", "B/D", "A/C", "A/C", "B/D", "B/D", "B/D",
        "C/A", "C/A", "D/B", "D/B", "C/A", "C/A", "C/A",
        "D/B", "D/B", "C/A", "C/A", "D/B", "D/B", "D/B",
      ],
    },
  },
  {
    id: "dupont",
    label: "DuPont — 12-hour shifts, 4 crews, 28-day cycle",
    rotation: {
      anchorDate: "2026-01-01",
      pattern: [
        "D/A", "D/A", "D/A", "C/A", "C/D", "C/D", "C/D",
        "A/B", "A/B", "A/B", "D/B", "D/A", "D/A", "D/A",
        "B/C", "B/C", "B/C", "A/C", "A/B", "A/B", "A/B",
        "C/D", "C/D", "C/D", "B/D", "B/C", "B/C", "B/C",
      ],
    },
  },
  {
    id: "4on4off",
    label:
      "4-on-4-off (rotating) — 12-hour shifts, 4 crews, 16-day cycle",
    rotation: {
      anchorDate: "2026-01-01",
      pattern: [
        "A/C", "A/C", "A/C", "A/C", "B/D", "B/D", "B/D", "B/D",
        "C/A", "C/A", "C/A", "C/A", "D/B", "D/B", "D/B", "D/B",
      ],
    },
  },
  {
    id: "continental",
    label: "Continental — 8-hour shifts, 4 crews, 28-day cycle",
    rotation: {
      anchorDate: "2026-01-01",
      pattern: [
        "A/B/C", "A/B/C", "D/A/B", "D/A/B", "C/D/A", "C/D/A", "C/D/A",
        "B/C/D", "B/C/D", "A/B/C", "A/B/C", "D/A/B", "D/A/B", "D/A/B",
        "C/D/A", "C/D/A", "B/C/D", "B/C/D", "A/B/C", "A/B/C", "A/B/C",
        "D/A/B", "D/A/B", "C/D/A", "C/D/A", "B/C/D", "B/C/D", "B/C/D",
      ],
    },
  },
];

/** True when a rotation is exactly a preset — same anchor date
    and the same pattern in the same order. */
function rotationMatchesPreset(
  rotation: BitShiftRotation,
  preset: ShiftRotationPreset,
): boolean {
  return (
    rotation.anchorDate === preset.rotation.anchorDate &&
    rotation.pattern.length === preset.rotation.pattern.length &&
    rotation.pattern.every(
      (s, i) => s === preset.rotation.pattern[i],
    )
  );
}

/** The preset a rotation matches exactly, or undefined when it
    is a custom (hand-entered or hand-adjusted) rotation. */
function matchedRotationPreset(
  rotation: BitShiftRotation | null | undefined,
): ShiftRotationPreset | undefined {
  if (!rotation) return undefined;
  return ROTATION_PRESETS.find((p) =>
    rotationMatchesPreset(rotation, p),
  );
}

/** A fresh copy of a rotation for the editor to hold — the
    editor edits the pattern in place (chip taps), so it must
    never hold a shared preset constant itself. */
function copyRotation(
  rotation: BitShiftRotation,
): BitShiftRotation {
  return {
    anchorDate: rotation.anchorDate,
    pattern: [...rotation.pattern],
  };
}

/** The shift on duty on a given day under a rotation, or null
    when no rotation is entered: whole days from the anchor
    date, stepped through the repeating pattern (backwards
    too, for days before the anchor). */
function shiftOnDuty(
  rotation: BitShiftRotation | null | undefined,
  day: Date,
): string | null {
  if (!rotation || rotation.pattern.length === 0) return null;
  const anchor = new Date(`${rotation.anchorDate}T00:00:00`);
  if (Number.isNaN(anchor.getTime())) return null;
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round(
    (startOfDay(day) - startOfDay(anchor)) / 86_400_000,
  );
  const len = rotation.pattern.length;
  return rotation.pattern[((days % len) + len) % len] ?? null;
}

/** One plain-words line describing a rotation, for the setup
    Review step and the Settings Specifics row: "Shift A on
    "[15/11/26] · repeats every 4 days". */
function shiftRotationSummary(rotation: BitShiftRotation): string {
  const anchor = new Date(`${rotation.anchorDate}T00:00:00`);
  const when = Number.isNaN(anchor.getTime())
    ? rotation.anchorDate
    : fmtDateDMY(anchor);
  const len = rotation.pattern.length;
  // The anchor day's crew(s): a single shift for a 24-hour
  // rotation, day + night crews for a 12-hour one, and
  // morning / afternoon / night crews for an 8-hour one.
  const crews = (rotation.pattern[0] ?? "").split("/");
  const who =
    crews.length === 3
      ? `Morning ${crews[0]} · Afternoon ${crews[1]} · Night ${crews[2]}`
      : crews.length === 2
        ? `Day ${crews[0]} · Night ${crews[1]}`
        : `Shift ${crews[0] ?? ""}`;
  return `${who} on ${when} · repeats every ${len} day${len === 1 ? "" : "s"}`;
}

/**
 * The shift-rotation editor shared by the setup questionnaire's
 * rotation step and the TFS Specifics in Settings (Derek,
 * 2026-11-19): pick a date you know, say which shift is on duty
 * that day, and lay out how the shifts repeat from there — each
 * day in the pattern is a chip that cycles A → B → C → D when
 * tapped, and days can be added to or removed from the pattern.
 * The editor leads with a dropdown of the preset rotations
 * (ROTATION_PRESETS) plus Custom: picking a preset fills the
 * editor with that rotation; Custom is the manual entry below
 * (pick a date you know, say which shift is on duty that day,
 * and lay out how the shifts repeat from there — each day in
 * the pattern is a chip that cycles A → B → C → D when tapped,
 * and days can be added to or removed from the pattern).
 * Adjusting a preset's anchor or pattern by hand makes it
 * Custom — the dropdown's value is derived from the rotation
 * itself, so it always shows what the rotation actually is.
 * `value` is null until a rotation is chosen or set up;
 * "Clear" removes the rotation again (onChange(null)).
 */
function ShiftRotationEditor({
  value,
  onChange,
}: {
  value: BitShiftRotation | null;
  onChange: (rotation: BitShiftRotation | null) => void;
}) {
  const matched = matchedRotationPreset(value);
  const selectValue = !value ? "" : matched ? matched.id : "custom";
  const hasCrews =
    value?.pattern.some((entry) => entry.includes("/")) ?? false;
  const picker = (
    <div>
      <span className="block pb-1 text-sm font-semibold text-[var(--text)]">
        Rotation
      </span>
      <select
        aria-label="Rotation — choose a preset, or Custom to enter your own"
        value={selectValue}
        onChange={(e) => {
          const id = e.target.value;
          if (id === "custom") {
            // Custom is the manual editor: from a preset (or
            // from nothing) it starts from the plain four-day
            // A-B-C-D pattern today; a rotation that is already
            // custom is left exactly as it is.
            if (!value || matched) {
              // Anchored on the app zone's today (the one
              // app-wide clock), not the device's date.
              const anchorDate = todayKeyInZone();
              onChange({
                anchorDate,
                pattern: ["A", "B", "C", "D"],
              });
            }
            return;
          }
          const preset = ROTATION_PRESETS.find((p) => p.id === id);
          if (preset) onChange(copyRotation(preset.rotation));
        }}
        className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)]"
      >
        {!value && (
          <option value="" disabled>
            Choose a rotation…
          </option>
        )}
        {ROTATION_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
        <option value="custom">
          Custom — enter your own rotation
        </option>
      </select>
      {hasCrews && (
        <p className="pt-1">
          <BitInfoTextButton
            ariaLabel="About rotation crews"
            text="Each day in this rotation names the crews working it — day crew / night crew for a 12-hour rotation, morning / afternoon / night crews for an 8-hour one."
          />
        </p>
      )}
    </div>
  );
  if (!value) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-[var(--dim)]">
          No shift rotation entered yet. Pick a standard
          rotation, or choose Custom to enter your own — with a
          rotation on file the app can work out which shift is
          on duty on any date, and the Inventory Checks calendar
          shows each requisition day in the colour of the shift
          working it.
        </p>
        {picker}
      </div>
    );
  }
  const cycleShift = (idx: number) => {
    const current = value.pattern[idx] ?? "A";
    const next =
      SHIFT_LETTERS[
        (SHIFT_LETTERS.indexOf(
          current as (typeof SHIFT_LETTERS)[number],
        ) +
          1) %
          SHIFT_LETTERS.length
      ] ?? "A";
    onChange({
      ...value,
      pattern: value.pattern.map((s, i) => (i === idx ? next : s)),
    });
  };
  return (
    <div className="flex flex-col gap-3">
      {picker}
      <SpecificField label="A date you know">
        <input
          type="date"
          aria-label="A date you know the shift for"
          value={value.anchorDate}
          onChange={(e) => {
            if (e.target.value)
              onChange({ ...value, anchorDate: e.target.value });
          }}
          className={SPECIFIC_INPUT_CLASS}
        />
      </SpecificField>
      <div>
        <span className="block pb-1 text-sm font-semibold text-[var(--text)]">
          How the shifts repeat from that date
        </span>
        <p className="pb-2 text-sm text-[var(--dim)]">
          Day 1 is the date above. Tap a day to change its shift;
          the pattern then repeats every {value.pattern.length}{" "}
          day{value.pattern.length === 1 ? "" : "s"}.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {value.pattern.map((s, idx) => {
            const colors = shiftColorVars(s);
            return (
              <button
                key={idx}
                type="button"
                aria-label={`Day ${idx + 1} of the pattern: Shift ${s}. Tap to change.`}
                onClick={() => cycleShift(idx)}
                className="flex min-h-0 flex-col items-center rounded-lg px-2.5 py-1.5"
                style={{
                  backgroundColor: colors?.bg,
                  color: colors?.fg,
                  border: `1px solid ${colors?.fg ?? "var(--border)"}`,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700 }}>
                  Day {idx + 1}
                </span>
                <span className="text-base font-bold">{s}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={value.pattern.length >= 28}
            onClick={() =>
              onChange({
                ...value,
                pattern: [
                  ...value.pattern,
                  SHIFT_LETTERS[value.pattern.length % 4] ?? "A",
                ],
              })
            }
            className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-bold text-[var(--text)] disabled:opacity-50"
          >
            Add a day
          </button>
          <button
            type="button"
            disabled={value.pattern.length <= 1}
            onClick={() =>
              onChange({
                ...value,
                pattern: value.pattern.slice(0, -1),
              })
            }
            className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-bold text-[var(--text)] disabled:opacity-50"
          >
            Remove a day
          </button>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-bold"
            style={{ color: "var(--red)" }}
          >
            Clear the rotation
          </button>
        </div>
      </div>
      <p className="text-sm font-semibold">
        {shiftRotationSummary(value)}
      </p>
    </div>
  );
}

type BitWasteEntry = BitState["wasteLog"][number];
type BitProductionEntry = BitState["productionLog"][number];
type BitStockEvent = BitState["stockEvents"][number];
type BitManifestImport = BitState["manifestImports"][number];





/**
 * Whole days from today (local) until an expiry date key
 * ("YYYY-MM-DD"): negative when the date has passed, 0 for today.
 * (Same helper the HIT side uses for its item expiries.)
 */
function daysUntilExpiry(dateKey: string): number {
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  const target = new Date(y, m - 1, d).getTime();
  // "Today" is the app zone's today (the one app-wide clock).
  const [ty = 1970, tm = 1, td = 1] = todayKeyInZone().split("-").map(Number);
  const today = new Date(ty, tm - 1, td).getTime();
  return Math.round((target - today) / 86_400_000);
}


function Chevron({ collapsed }: { collapsed: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center self-center text-[var(--dim)] transition-transform duration-200"
      style={{ transform: collapsed ? "rotate(-90deg)" : "rotate(0deg)" }}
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

function TagChips({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
      {tags.map((t) => (
        <span
          key={t}
          className="rounded-full px-1.5 py-0.5 text-[13px] font-bold"
          style={
            t === "Seasonal"
              ? {
                  backgroundColor: "var(--amber-soft)",
                  color: "var(--amber)",
                }
              : {
                  backgroundColor: "var(--red-soft)",
                  color: "var(--red)",
                }
          }
        >
          {t}
        </span>
      ))}
    </span>
  );
}

// ---- Sneaker template primitives (BIT template-led rebuild,
// Derek, 2026-11-27) ------------------------------------------------
// The Bakar "Sneaker Inventory & Profit Tracking" dashboard
// format the whole BIT side is now composed in: borderless dark
// cards with a large radius, a tinted icon chip leading every
// stat card / row (the template's Statistics cards and Menu rows
// each carry one — teal, blue, orange, purple, gold tints), big
// numerals with the label under them, and item cards led by a
// tinted category chip. Derek's information, headers, wording
// and controls pour into these shapes unchanged — only the
// composition follows the template.







/** Whole local calendar days from a date's day to today. */
function daysAgoFrom(d: Date): number {
  const startOfDay = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
}

/** The counted-last stamp (audit #16), in plain words with the
    date and its relative age: "Last counted: [15/11/26] · today",
    "· yesterday", "· 3 days ago" — or "Not counted yet" when
    there is no finished count to point at. */
function lastCountedLabel(iso: string | null): string {
  if (!iso) return "Not counted yet";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not counted yet";
  const days = daysAgoFrom(d);
  const rel =
    days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return `Last counted: ${fmtDateDMY(d)} · ${rel}`;
}

/**
 * Downscale a manifest photo to a ~2000px long edge and re-encode it
 * as JPEG before upload (phone photos are several megabytes; the
 * reader needs the lines legible, not the full resolution). Falls
 * back to the original file when anything about the resize fails —
 * the server validates the format either way.
 */
async function prepareManifestImage(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  try {
    const bitmap = await createImageBitmap(file);
    const MAX_EDGE = 2000;
    const scale = Math.min(
      1,
      MAX_EDGE / Math.max(bitmap.width, bitmap.height),
    );
    if (scale >= 1 && file.type === "image/jpeg") {
      bitmap.close();
      return await fileToBase64(file);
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
    return await fileToBase64(blob);
  } catch {
    return await fileToBase64(file);
  }
}

// ---- Manifest import (shared: setup wizard step 4 + Inventory tab) --

type ManifestRow = ManifestLine & { key: number };

interface ManifestImportProps {
  /** The business the import belongs to (Alpha 0.69 multi-business). */
  businessId?: number | null;
  /** Lowercase item names that already exist (dup detection). */
  existingNames: string[];
  /** Category suggestions for the review rows. */
  categories: string[];
  /** Manifest photo scans (from getBitState) to surface in the review area. */
  scans: BitScan[];
  /**
   * Called when the user confirms the review. Returns the summary
   * line to show (e.g. "Imported 3 new items · updated 2 counts").
   * `file` carries the uploaded manifest file itself (name + exact
   * text) when the lines came from a file upload, so the caller
   * can save it as a new file in the app's file storage (Beta
   * 0.16); null for photo scans (the photo is saved at upload).
   */
  onConfirm: (
    rows: ManifestLine[],
    scanId: number | null,
    file: { name: string; text: string } | null,
  ) => Promise<string>;
  onDismissScan: (scan: BitScan) => void;
}

function ManifestImport({
  businessId,
  existingNames,
  categories,
  scans,
  onConfirm,
  onDismissScan,
}: ManifestImportProps) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<ManifestRow[] | null>(null);
  const [activeScanId, setActiveScanId] = useState<number | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  // The uploaded manifest file (name + exact text) behind the
  // lines currently in review, when they came from a file upload
  // (Beta 0.16): confirming hands it to onConfirm so it can be
  // saved as a new file in the app's file storage.
  const [uploadedFile, setUploadedFile] = useState<{
    name: string;
    text: string;
  } | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const keyRef = useRef(1);

  const sendPhoto = useMutation({
    mutationFn: async (file: File) => {
      const image = await prepareManifestImage(file);
      return await api.requestBitManifestScan({
        businessId: businessId ?? null,
        image,
      });
    },
    onSuccess: (res) => {
      if (res.ok) {
        setPhotoNote(
          "Photo queued for reading — once it's been read, its lines will appear here for your review. Nothing is imported until you review and confirm.",
        );
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setError(res.error ?? "That photo couldn't be sent.");
      }
    },
    onError: () => setError("That photo couldn't be sent. Try again."),
  });

  const confirm = useMutation({
    mutationFn: async () => {
      const clean = (rows ?? [])
        .map((r) => ({
          name: r.name.trim(),
          cat: r.cat.trim(),
          count: Math.max(0, Math.floor(Number(r.count) || 0)),
          unit: r.unit.trim() || "units",
          par:
            r.par == null || !Number.isFinite(r.par)
              ? null
              : Math.max(0, Math.floor(r.par)),
          supplier: r.supplier.trim(),
        }))
        .filter((r) => r.name.length > 0);
      return await onConfirm(clean, activeScanId, uploadedFile);
    },
    onSuccess: (line) => {
      setSummary(line);
      setRows(null);
      setActiveScanId(null);
      setUploadedFile(null);
      setError(null);
    },
    onError: () => setError("The import didn't go through. Try again."),
  });

  async function handleFile(file: File) {
    setError(null);
    setSummary(null);
    setFileName(file.name);
    if (/\.(xls|xlsx|ods)$/i.test(file.name)) {
      setError(
        "That looks like a spreadsheet file — export it as CSV (or TSV / plain text) and upload that instead.",
      );
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseManifestText(text);
      if (parsed.length === 0) {
        setError(
          "No items could be read from that file. A CSV with a name column, or a plain list with one item per line, works best.",
        );
        return;
      }
      setRows(parsed.map((r) => ({ ...r, key: keyRef.current++ })));
      setActiveScanId(null);
      // The uploaded file itself, kept so confirming the import
      // can save it as a new file in the app's file storage.
      setUploadedFile({ name: file.name, text });
    } catch {
      setError("That file couldn't be read. Try again.");
    }
  }

  function updateRow(key: number, patch: Partial<ManifestLine>) {
    setRows((prev) =>
      prev
        ? prev.map((r) => (r.key === key ? { ...r, ...patch } : r))
        : prev,
    );
  }

  const pendingScans = scans.filter((s) => s.status === "pending");
  const proposedScans = scans.filter((s) => s.status === "proposed");

  return (
    <div className="mt-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <div
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <p className="flex items-center gap-1.5 text-sm font-bold">
            Upload a file
            <BitInfoTextButton
              ariaLabel="About uploading a manifest file"
              text="CSV, TSV or plain-text list. A header row with name, category, count, unit, par or supplier is picked up automatically; a plain list of names, one per line, works too."
            />
          </p>
          <label
            className="mt-2 inline-flex cursor-pointer items-center rounded-full px-3 py-1.5 text-sm font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            Upload a file
            <input
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              className="sr-only"
              aria-label="Upload a manifest file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = "";
              }}
            />
          </label>
          {fileName && (
            <span className="ml-2 text-xs text-[var(--dim)]">{fileName}</span>
          )}
        </div>
        <div
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <p className="flex items-center gap-1.5 text-sm font-bold">
            Upload a photo
            <BitInfoTextButton
              ariaLabel="About uploading a manifest photo"
              text="A photo of a printed or handwritten manifest, a supplier sheet, or a shelf list — from your camera or photo library."
            />
          </p>
          <label
            className="mt-2 inline-flex cursor-pointer items-center rounded-full px-3 py-1.5 text-sm font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {sendPhoto.isPending ? "Sending…" : "Upload a photo"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Upload a manifest photo"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setPhotoPreview(URL.createObjectURL(f));
                  setError(null);
                  sendPhoto.mutate(f);
                }
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>

      {photoPreview && (
        <div className="mt-2">
          <img
            src={photoPreview}
            alt="Preview of the uploaded manifest photo"
            className="max-h-56 rounded-xl border object-contain"
            style={{ borderColor: "var(--border)" }}
          />
        </div>
      )}
      {photoNote && (
        <p className="mt-2 text-xs text-[var(--dim)]">{photoNote}</p>
      )}
      {pendingScans.length > 0 && (
        <p className="mt-2 text-xs font-semibold text-[var(--dim)]">
          {pendingScans.length} manifest photo
          {pendingScans.length === 1 ? " is" : "s are"} queued for
          reading — the extracted lines will appear here for review.
        </p>
      )}
      {proposedScans.map((scan) => (
        <div
          key={scan.id}
          className="mt-2 flex flex-wrap items-center gap-2 rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface-alt)",
          }}
        >
          <span className="min-w-0 flex-1 text-sm">
            <strong>Manifest photo read</strong> — {scan.lines.length}{" "}
            line{scan.lines.length === 1 ? "" : "s"} extracted
            {scan.note ? ` · ${scan.note}` : ""}
          </span>
          <button
            type="button"
            className="rounded-full px-3 py-1.5 text-sm font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
            onClick={() => {
              setRows(
                scan.lines.map((l) => ({ ...l, key: keyRef.current++ })),
              );
              setActiveScanId(scan.id);
              setUploadedFile(null);
              setSummary(null);
              setError(null);
            }}
          >
            Review lines
          </button>
          <button
            type="button"
            className="rounded-full px-3 py-1.5 text-sm font-bold text-[var(--dim)]"
            onClick={() => onDismissScan(scan)}
          >
            Dismiss
          </button>
        </div>
      ))}

      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}
      {summary && (
        <p
          className="mt-2 rounded-3xl px-3 py-2 text-sm font-semibold"
          style={{
            backgroundColor: "var(--ok-bg)",
            color: "var(--ok-text)",
          }}
        >
          {summary}
        </p>
      )}

      {rows && (
        <div className="mt-3">
          <h4 className="flex items-center gap-1.5 text-base font-bold">
            Review before importing
            <BitInfoTextButton
              ariaLabel="About reviewing the import"
              text="Edit any line, remove lines you don't want, or add a row. Nothing is saved until you confirm."
            />
          </h4>
          <datalist id="bit-manifest-cats">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="mt-2 flex flex-col gap-2">
            {rows.map((r) => {
              const isDup =
                r.name.trim().length > 0 &&
                existingNames.includes(r.name.trim().toLowerCase());
              return (
                <div
                  key={r.key}
                  className="rounded-xl border p-2"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <div className="grid grid-cols-2 gap-2">
                    <label className="col-span-2 flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                      Item name
                      <input
                        {...FIELDS.importBitManifest.lines.name}
                        value={r.name}
                        aria-label="Manifest item name"
                        onChange={(e) =>
                          updateRow(r.key, { name: e.target.value })
                        }
                        className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                        }}
                        autoComplete="off"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                      Category
                      <input
                        {...FIELDS.importBitManifest.lines.cat}
                        value={r.cat}
                        aria-label="Manifest item category"
                        onChange={(e) =>
                          updateRow(r.key, { cat: e.target.value })
                        }
                        list="bit-manifest-cats"
                        className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                        }}
                        autoComplete="off"
                        placeholder="Category"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                      Count
                      <input
                        {...FIELDS.importBitManifest.lines.count}
                        type="number"
                        step={1}
                        value={r.count}
                        aria-label="Manifest item count"
                        onChange={(e) =>
                          updateRow(r.key, {
                            count: Number(e.target.value),
                          })
                        }
                        className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                        }}
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                      Unit
                      <input
                        {...FIELDS.importBitManifest.lines.unit}
                        value={r.unit}
                        aria-label="Manifest item unit"
                        onChange={(e) =>
                          updateRow(r.key, { unit: e.target.value })
                        }
                        className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                        }}
                        autoComplete="off"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                      Par (optional)
                      <input
                        {...FIELDS.importBitManifest.lines.par}
                        type="number"
                        step={1}
                        value={r.par ?? ""}
                        aria-label="Manifest item par"
                        onChange={(e) =>
                          updateRow(r.key, {
                            par:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          })
                        }
                        className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                        }}
                      />
                    </label>
                    <label className="col-span-2 flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                      Supplier
                      <input
                        {...FIELDS.importBitManifest.lines.supplier}
                        value={r.supplier}
                        aria-label="Manifest item supplier"
                        onChange={(e) =>
                          updateRow(r.key, { supplier: e.target.value })
                        }
                        className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                        }}
                        autoComplete="off"
                      />
                    </label>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-bold"
                      style={{
                        color: isDup
                          ? "var(--amber)"
                          : "var(--ok-text)",
                      }}
                    >
                      {isDup
                        ? "Already in inventory — its count will be updated"
                        : "New item"}
                    </span>
                    <button
                      type="button"
                      className="rounded-full px-2.5 py-1 text-xs font-bold text-[var(--red)]"
                      onClick={() =>
                        setRows((prev) =>
                          prev
                            ? prev.filter((x) => x.key !== r.key)
                            : prev,
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-full px-3 py-1.5 text-sm font-bold"
              style={{
                backgroundColor: "var(--surface-alt)",
                color: "var(--text)",
              }}
              onClick={() =>
                setRows((prev) => [
                  ...(prev ?? []),
                  {
                    key: keyRef.current++,
                    name: "",
                    cat: "",
                    count: 1,
                    unit: "units",
                    par: null,
                    supplier: "",
                  },
                ])
              }
            >
              + Add a row
            </button>
            <button
              type="button"
              className="rounded-full px-4 py-1.5 text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
              disabled={confirm.isPending || rows.length === 0}
              onClick={() => confirm.mutate()}
            >
              {confirm.isPending ? "Importing…" : "Confirm import"}
            </button>
            <button
              type="button"
              className="rounded-full px-3 py-1.5 text-sm font-bold text-[var(--dim)]"
              onClick={() => {
                setRows(null);
                setActiveScanId(null);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Business setup wizard ------------------------------------------
// An IN-FLOW page: it renders in the document and scrolls with it,
// with Back / Skip / Continue in the flow under each step's options —
// never a fixed overlay with its own scroller (the household app's
// standing rule, learned the hard way).

/** Team-size bands for the wizard's team-size step (Alpha 0.90):
    eight presets, plus Other with manual entry. */
const TEAM_SIZE_BANDS = [
  "Just me",
  "2–3",
  "4–5",
  "6–10",
  "11–15",
  "16–25",
  "26–50",
  "More than 50",
];

/** Extra category options used to pad a pack's category list to
    eight presets on the wizard's categories step (Alpha 0.90),
    mirroring the staging questionnaire. */
const WIZARD_CATEGORY_EXTRAS = [
  "Packaging",
  "Cleaning & Janitorial",
  "Equipment & Smallwares",
  "Seasonal & Specials",
  "Office & Admin",
  "Merchandise",
  "Deliveries",
  "Repairs & Maintenance",
];

const wizChipBase =
  "rounded-full border-2 px-4 py-2 text-sm font-bold text-left";
const wizChipOn = {
  backgroundColor: "var(--accent)",
  color: "var(--accent-text)",
  borderColor: "var(--accent)",
} as const;
const wizChipOff = {
  borderColor: "var(--border)",
  backgroundColor: "var(--surface)",
  color: "var(--text)",
} as const;

/**
 * The wizard's "Your setup so far" preview box (Alpha 0.90): the
 * same label/value rows as the Review step, rendered ~30% smaller,
 * sitting under each step's questions. Labels always show; values
 * fill in as answers are given (team size and categories start
 * blank — nothing is pre-picked for them).
 */
function BitSetupPreview({ rows }: { rows: [string, string][] }) {
  return (
    <div
      className="mt-6 rounded-3xl border px-3.5 py-3"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface-alt)",
        fontSize: "13px",
        lineHeight: "19px",
      }}
      aria-label="Your setup so far"
    >
      <p className="font-bold" style={{ fontSize: "13px" }}>
        Your setup so far — fills in as you answer
      </p>
      <table className="mt-1 w-full" style={{ fontSize: "13px" }}>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <th
                className="py-0.5 pr-2 text-left align-top font-bold whitespace-nowrap"
                style={{ color: "var(--dim)" }}
              >
                {label}
              </th>
              <td className="py-0.5 font-semibold">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface WizardProps {
  /** Always null since Alpha 0.88: setup only ever creates a NEW
      business (first run, or "Add New Business"), so the wizard
      never prefills from — and can never overwrite — an existing
      business. Kept as a prop so the call site states that
      explicitly. */
  business: BitBusiness | null;
  /** Business that manifest photo scans uploaded during the
      wizard attach to (null on first run / add mode). The items a
      confirmed scan contributes are imported into the NEW business
      at Finish, via the id completeBitSetup returns. */
  businessId?: number | null;
  scans: BitScan[];
  /** Called with the newly created business's id. */
  onDone: (newBusinessId: number) => void;
  /** Null on first run (nothing to go back to). */
  onCancel: (() => void) | null;
  onDismissScan: (scan: BitScan) => void;
}

function BitSetupWizard({
  business,
  businessId,
  scans,
  onDone,
  onCancel,
  onDismissScan,
}: WizardProps) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);
  const [bizType, setBizType] = useState(
    business?.type ?? "Ice Cream Shop",
  );
  const [customType, setCustomType] = useState(business?.customType ?? "");
  const initialPack =
    PACKS_TYPED[business?.type ?? "Ice Cream Shop"] ??
    PACKS_TYPED["Other"];
  const [name, setName] = useState(
    business?.name ?? initialPack?.defaultName ?? "",
  );
  // Categories are the ONLY organizing concept: the chosen
  // categories are the ones the user actually picks here (plus any
  // added later with Add section) — nothing is pre-picked, so a
  // completed setup stores exactly the picked set. A business
  // already set up keeps its existing groups as its categories —
  // the server presents them that way.
  const [groups, setGroups] = useState<string[]>(
    business ? business.categories : [],
  );
  const [customGroup, setCustomGroup] = useState("");
  // Team-size step (Alpha 0.90): one of the eight bands, or a
  // custom entry typed through Other (stored exactly like a band).
  const [teamSize, setTeamSize] = useState("");
  // Shift-rotation step (Derek, 2026-11-19): the anchor date and
  // repeating shift pattern, or null when the step is skipped —
  // the business then simply has no rotation on file (it can be
  // added later in the business's Settings Specifics).
  const [rotation, setRotation] = useState<BitShiftRotation | null>(
    null,
  );
  const [teamOtherOpen, setTeamOtherOpen] = useState(false);
  const [teamOtherDraft, setTeamOtherDraft] = useState("");
  const [teamOtherError, setTeamOtherError] = useState<string | null>(null);
  // Business-type Other entry (Alpha 0.90): a type typed through
  // the Other… button behaves exactly like a preset — it selects
  // the "Other" type with the typed text as its custom type, takes
  // a ✓ chip, and shows in the preview box and on Review.
  const [typeOtherOpen, setTypeOtherOpen] = useState(false);
  const [typeOtherDraft, setTypeOtherDraft] = useState("");
  const [typeOtherError, setTypeOtherError] = useState<string | null>(null);
  const [typeCustomApplied, setTypeCustomApplied] = useState(false);
  const [wizLines, setWizLines] = useState<ManifestLine[]>([]);
  // The manifest file uploaded during setup (Beta 0.16), saved
  // as a new file in the app's file storage for the new business
  // when setup finishes.
  const [wizFile, setWizFile] = useState<{
    name: string;
    text: string;
  } | null>(null);
  const [scanConfirm, setScanConfirm] = useState<{
    scanId: number;
    rows: ManifestLine[];
  } | null>(null);
  const [finishError, setFinishError] = useState<string | null>(null);
  // Cloud step (Beta 0.18): "Do you want to connect a Cloud?" —
  // the yes/no, the searchable provider picker + credential form
  // (shared with the settings drawer's Connect Cloud panel), the
  // id of the business Finish created (so a failed cloud connect
  // can be retried, or skipped, without creating a second
  // business), and the connect failure to show on Review.
  const [cloudWanted, setCloudWanted] = useState<boolean | null>(
    null,
  );
  const [cloudForm, setCloudForm] =
    useState<CloudFormState>(emptyCloudForm);
  const [createdId, setCreatedId] = useState<number | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const pack = PACKS_TYPED[bizType] ?? PACKS_TYPED["Other"];
  if (!pack) return null;

  // The category options for this pack: ONE combined list — the
  // pack's categories and its former zones together, all presented
  // as categories, duplicates merged — padded to eight presets
  // with the questionnaire's extra options (Alpha 0.90).
  const groupOptions = packCategoryOptions(pack);
  for (const extra of WIZARD_CATEGORY_EXTRAS) {
    if (groupOptions.length >= 8) break;
    if (!groupOptions.includes(extra)) groupOptions.push(extra);
  }
  // A starter-pack item is in scope when its category — or its
  // former zone, now treated as a category — was picked. It is
  // grouped under its category when that was picked, otherwise
  // under its former-zone category.
  const inChosenGroup = (t: (typeof pack.items)[number]) =>
    groups.includes(t[1]) || groups.includes(t[2]);
  const groupFor = (t: (typeof pack.items)[number]) =>
    groups.includes(t[1]) ? t[1] : t[2];

  const packNames = pack.items
    .filter(inChosenGroup)
    .map((t) => t[0].toLowerCase());
  const wizExistingNames = [
    ...packNames,
    ...wizLines.map((l) => l.name.toLowerCase()),
  ];

  function pickType(t: string) {
    setBizType(t);
    if (t !== "Other") setTypeCustomApplied(false);
    const p = PACKS_TYPED[t] ?? PACKS_TYPED["Other"];
    if (!p) return;
    setName(p.defaultName);
    // Switching type starts the category picks over: only the
    // categories the user picks for this type are stored.
    setGroups([]);
  }

  function applyTypeOther() {
    const v = typeOtherDraft.trim();
    if (!v) {
      setTypeOtherError("Type a business type first — or tap Cancel.");
      return;
    }
    setTypeOtherError(null);
    pickType("Other");
    setCustomType(v);
    setTypeCustomApplied(true);
    setTypeOtherDraft("");
    setTypeOtherOpen(false);
  }

  function applyTeamOther() {
    const v = teamOtherDraft.trim();
    if (!v) {
      setTeamOtherError("Type a team size first — or tap Cancel.");
      return;
    }
    setTeamOtherError(null);
    setTeamSize(v);
    setTeamOtherDraft("");
    setTeamOtherOpen(false);
  }

  function toggleGroup(g: string) {
    setGroups((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g],
    );
  }

  /** Connects the Cloud step's picked cloud to a business setup
      just created; returns the failure message, or null when it
      connected (or when no complete cloud form was filled in —
      that choice is simply left for the Inventory tab). */
  async function connectWizardCloud(
    businessId: number,
  ): Promise<string | null> {
    if (
      !cloudWanted ||
      !cloudForm.provider ||
      cloudFormMissing(cloudForm)
    ) {
      return null;
    }
    try {
      const res = await api.connectBitCloud(
        cloudConnectArgs(businessId, cloudForm),
      );
      return res.ok
        ? null
        : (res.error ?? "The cloud couldn't be connected.");
    } catch {
      return "The cloud couldn't be connected. Try again, or finish without it and connect later from the Inventory tab.";
    }
  }

  const finish = useMutation({
    mutationFn: async () => {
      // A retry after a cloud-connect failure reuses the business
      // the first attempt created — setup itself never runs
      // twice, so no duplicate business can appear.
      if (createdId != null) {
        const cloudFailure = await connectWizardCloud(createdId);
        return { businessId: createdId, cloudFailure };
      }
      // Only the categories the user actually picked are included:
      // starter-pack items belonging to any other category are not
      // seeded at all, so the business ends up with exactly the
      // chosen categories.
      const seedItems = pack.items
        .filter(inChosenGroup)
        .map((t) => ({
          name: t[0],
          category: groupFor(t),
          zone: groupFor(t),
          onHand: t[3],
          unit: t[4],
          par: t[5],
          packSize: 1,
          supplier: t[7] ? t[7] : null,
          sku: t[8] ? t[8] : null,
          tags: [...t[9]],
          // Starter-pack items are picked by the user, so they
          // start on the new business's active list (Beta 0.16).
          onList: true,
        }));
      const byName = new Map(
        seedItems.map((it) => [it.name.toLowerCase(), it]),
      );
      const merged = [...seedItems];
      for (const line of wizLines) {
        const match = byName.get(line.name.trim().toLowerCase());
        if (match) {
          match.onHand = line.count;
          if (line.par != null) match.par = line.par;
          if (line.supplier.trim()) match.supplier = line.supplier.trim();
        } else {
          // The new item is placed in a category — the manifest
          // line's category when it names a chosen one, otherwise
          // the first chosen category.
          const lineCat = line.cat.trim();
          const category = groups.includes(lineCat)
            ? lineCat
            : (groups[0] ??
              Object.keys(pack.colors)[0] ??
              "General");
          merged.push({
            name: line.name.trim(),
            category,
            zone: category,
            onHand: line.count,
            unit: line.unit.trim() || "units",
            par: line.par ?? line.count,
            packSize: 1,
            supplier: line.supplier.trim() || null,
            sku: null,
            tags: [],
            // A line that exists only on the uploaded manifest
            // joins the new business's MANIFEST (Beta 0.16), not
            // its list — it becomes list stock when picked from
            // a search. (A line matching a starter-pack item
            // above just sets that picked item's count, and the
            // item stays on the list.)
            onList: false,
          });
        }
      }
      // Add-only (Alpha 0.88): completeBitSetup always creates a
      // brand-new business and returns its id — no existing
      // business is targeted, so nothing existing can be
      // overwritten or wiped by finishing setup.
      const setup = await api.completeBitSetup({
        businessType: bizType,
        customType:
          bizType === "Other" ? customType.trim() || null : null,
        name: name.trim() || pack.defaultName,
        teamSize: teamSize.trim() ? teamSize.trim() : null,
        shiftRotation: rotation,
        // The business's categories are exactly the ones picked.
        categories: groups,
        // Freezer checks are only for food & beverage businesses.
        freezers: isFoodAndBeverageType(bizType)
          ? pack.freezers.slice()
          : [],
        colors: { ...pack.colors },
        items: merged,
      });
      if (scanConfirm) {
        // The confirmed scan's lines belong to the NEW business
        // this setup just created — never to an existing one.
        await api.importBitManifest({
          businessId: setup.businessId,
          lines: scanConfirm.rows,
          scanId: scanConfirm.scanId,
        });
      }
      if (wizFile) {
        // The manifest file uploaded during setup is saved as a
        // new file in the app's file storage (Beta 0.16), under
        // the business just created.
        await api.saveBitManifestFile({
          businessId: setup.businessId,
          name: wizFile.name,
          text: wizFile.text,
          itemCount: wizLines.length,
        });
      }
      // Cloud step (Beta 0.18): the business exists now, so the
      // picked cloud can connect. A failure never undoes the
      // setup — it is reported on Review, where the user can
      // retry the connection or finish without it.
      setCreatedId(setup.businessId);
      const cloudFailure = await connectWizardCloud(
        setup.businessId,
      );
      return { businessId: setup.businessId, cloudFailure };
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
      if (result.cloudFailure) {
        setCloudError(result.cloudFailure);
        return;
      }
      setCloudError(null);
      onDone(result.businessId);
    },
    onError: () =>
      setFinishError("Setup didn't save. Please try again."),
  });

  const stepTitle = [
    "What kind of business is this for?",
    "What's the business called?",
    "How many people are on your team?",
    "How does the shift rotation work?",
    "Which categories do you want?",
    "Already have an inventory list?",
    "Do you want to connect a Cloud?",
    "Review your setup",
  ][step - 1];

  const typeDisplay =
    bizType === "Other" && customType.trim()
      ? `Other — ${customType.trim()}`
      : bizType;

  return (
    <section aria-label="Business setup" className="pt-2 pb-12">
      <p className="text-xs font-bold tracking-wide text-[var(--dim)]">
        BUSINESS SETUP · STEP {step} OF 8
      </p>
      <h2 className="mt-1 text-2xl font-bold">{stepTitle}</h2>

      {step === 1 && (
        <div className="mt-4">
          <div className="flex flex-wrap gap-2">
            {BIZ_TYPES.map((t) => {
              const selected = bizType === t;
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => pickType(t)}
                  className="rounded-full border-2 px-4 py-2 text-sm font-bold"
                  style={
                    selected
                      ? {
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-text)",
                          borderColor: "var(--accent)",
                        }
                      : {
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                          color: "var(--text)",
                        }
                  }
                >
                  {selected ? `✓ ${t}` : t}
                </button>
              );
            })}
            {typeCustomApplied && customType.trim() && (
              <button
                type="button"
                aria-pressed={true}
                className={wizChipBase}
                style={wizChipOn}
                onClick={() => {
                  setTypeCustomApplied(false);
                  setCustomType("");
                }}
              >
                ✓ {customType.trim()}
              </button>
            )}
            <button
              type="button"
              aria-pressed={typeOtherOpen}
              className={wizChipBase}
              style={wizChipOff}
              onClick={() => setTypeOtherOpen((v) => !v)}
            >
              Other…
            </button>
          </div>
          {typeOtherOpen && (
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                {...FIELDS.completeBitSetup.customType}
                value={typeOtherDraft}
                onChange={(e) => setTypeOtherDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyTypeOther();
                  }
                }}
                placeholder="Type your own business type…"
                aria-label="Your own business type"
                className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-base"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
                autoComplete="off"
                autoFocus
              />
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
                onClick={applyTypeOther}
              >
                Use this
              </button>
              <button
                type="button"
                className="rounded-full px-3 py-2 text-sm font-bold text-[var(--dim)]"
                onClick={() => {
                  setTypeOtherOpen(false);
                  setTypeOtherDraft("");
                  setTypeOtherError(null);
                }}
              >
                Cancel
              </button>
            </div>
          )}
          {typeOtherOpen && typeOtherError && (
            <p className="mt-2 text-sm text-[var(--out-text)]">
              {typeOtherError}
            </p>
          )}
          {bizType === "Other" && (
            <label className="mt-3 flex flex-col gap-1 text-sm font-semibold text-[var(--dim)]">
              What kind of business is it?
              <input
                {...FIELDS.completeBitSetup.customType}
                value={customType}
                onChange={(e) => setCustomType(e.target.value)}
                placeholder="e.g. Pet grooming salon"
                className="rounded-xl border px-3 py-2 text-base font-normal text-[var(--text)]"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
                autoComplete="off"
              />
            </label>
          )}
          <p className="mt-3">
            <BitInfoTextButton
              ariaLabel="About choosing a business type"
              text="Choosing a type populates the app with a starter pack tailored to that business — its categories, items, pars, units and suppliers. You can change everything afterwards."
            />
          </p>
        </div>
      )}

      {step === 2 && (
        <div className="mt-4">
          <label className="flex flex-col gap-1 text-sm font-semibold text-[var(--dim)]">
            Business name
            <input
              {...FIELDS.completeBitSetup.name}
              value={name}
              aria-label="Business name"
              onChange={(e) => setName(e.target.value)}
              className="rounded-xl border px-3 py-2 text-base font-normal text-[var(--text)]"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
              autoComplete="off"
            />
          </label>
          <p className="mt-2">
            <BitInfoTextButton
              ariaLabel="About the business name"
              text="This name appears in the app header and on the order email."
            />
          </p>
        </div>
      )}

      {step === 3 && (
        <div className="mt-4">
          <p>
            <BitInfoTextButton
              ariaLabel="About team size"
              text="Everyone who counts, receives or orders stock — team size shapes how rounds and requisitions are set up."
            />
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {TEAM_SIZE_BANDS.map((band) => {
              const selected = teamSize === band;
              return (
                <button
                  key={band}
                  type="button"
                  aria-pressed={selected}
                  className={wizChipBase}
                  style={selected ? wizChipOn : wizChipOff}
                  onClick={() => setTeamSize(band)}
                >
                  {selected ? `✓ ${band}` : band}
                </button>
              );
            })}
            {teamSize && !TEAM_SIZE_BANDS.includes(teamSize) && (
              <button
                type="button"
                aria-pressed={true}
                className={wizChipBase}
                style={wizChipOn}
                onClick={() => setTeamSize("")}
              >
                ✓ {teamSize}
              </button>
            )}
            <button
              type="button"
              aria-pressed={teamOtherOpen}
              className={wizChipBase}
              style={wizChipOff}
              onClick={() => setTeamOtherOpen((v) => !v)}
            >
              Other…
            </button>
          </div>
          {teamOtherOpen && (
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                {...FIELDS.completeBitSetup.teamSize}
                value={teamOtherDraft}
                onChange={(e) => setTeamOtherDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyTeamOther();
                  }
                }}
                placeholder="Type your own team size…"
                aria-label="Your own team size"
                className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-base"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
                autoComplete="off"
                autoFocus
              />
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
                onClick={applyTeamOther}
              >
                Use this
              </button>
              <button
                type="button"
                className="rounded-full px-3 py-2 text-sm font-bold text-[var(--dim)]"
                onClick={() => {
                  setTeamOtherOpen(false);
                  setTeamOtherDraft("");
                  setTeamOtherError(null);
                }}
              >
                Cancel
              </button>
            </div>
          )}
          {teamOtherOpen && teamOtherError && (
            <p className="mt-2 text-sm text-[var(--out-text)]">
              {teamOtherError}
            </p>
          )}
        </div>
      )}

      {step === 4 && (
        <div className="mt-4">
          <p className="pb-3">
            <BitInfoTextButton
              ariaLabel="About the shift rotation step"
              text="Optional — if your team works in shifts or platoons, enter the rotation once here and the app can work out which shift is on duty on any date. Skip it if your team doesn't work shifts; it can be added later in Settings."
            />
          </p>
          <ShiftRotationEditor value={rotation} onChange={setRotation} />
        </div>
      )}

      {step === 5 && (
        <div className="mt-4">
          <p>
            <BitInfoTextButton
              ariaLabel="About choosing categories"
              text="Select all that apply — only the categories you pick are added to the business, and only items in those categories are included. Nothing is pre-picked."
            />
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {groupOptions.map((g) => {
              const selected = groups.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleGroup(g)}
                  className="rounded-full border-2 px-4 py-2 text-sm font-bold"
                  style={
                    selected
                      ? {
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-text)",
                          borderColor: "var(--accent)",
                        }
                      : {
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                          color: "var(--text)",
                        }
                  }
                >
                  {selected ? `✓ ${g}` : g}
                </button>
              );
            })}
            {groups
              .filter((g) => !groupOptions.includes(g))
              .map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={true}
                  onClick={() => toggleGroup(g)}
                  className="rounded-full border-2 px-4 py-2 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--accent)",
                    color: "var(--accent-text)",
                    borderColor: "var(--accent)",
                  }}
                >
                  ✓ {g} ✕
                </button>
              ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              {...FIELDS.completeBitSetup.categories}
              value={customGroup}
              onChange={(e) => setCustomGroup(e.target.value)}
              placeholder="Add your own category…"
              aria-label="Add your own category"
              className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-base"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
              autoComplete="off"
            />
            <button
              type="button"
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--surface-alt)",
                color: "var(--text)",
              }}
              onClick={() => {
                const g = customGroup.trim();
                if (g && !groups.includes(g)) setGroups([...groups, g]);
                setCustomGroup("");
              }}
            >
              Add category
            </button>
          </div>
        </div>
      )}

      {step === 6 && (
        <div className="mt-4">
          <p>
            <BitInfoTextButton
              ariaLabel="About importing a manifest in setup"
              text="Optional — import a manifest you already have: the file is saved, lines matching a starter-pack item set that item's count, and the other lines join the business's searchable manifest — they join the list when you pick them from a search, instead of filling every category now. Or skip this step and import any time from the Inventory tab."
            />
          </p>
          <ManifestImport
            businessId={businessId ?? business?.id ?? null}
            existingNames={wizExistingNames}
            categories={groups}
            scans={scans}
            onDismissScan={onDismissScan}
            onConfirm={async (rows, scanId, file) => {
              setWizLines((prev) => {
                const byName = new Map(
                  prev.map((l) => [l.name.toLowerCase(), l]),
                );
                for (const r of rows) byName.set(r.name.toLowerCase(), r);
                return [...byName.values()];
              });
              if (scanId != null) setScanConfirm({ scanId, rows });
              if (file) setWizFile(file);
              return `${rows.length} manifest line${rows.length === 1 ? "" : "s"} added to this setup — they'll be included when you finish.`;
            }}
          />
          {wizLines.length > 0 && (
            <p className="mt-2 text-sm font-semibold">
              {wizLines.length} imported line
              {wizLines.length === 1 ? "" : "s"} so far.
            </p>
          )}
        </div>
      )}

      {step === 7 && (
        <div className="mt-4">
          <p>
            <BitInfoTextButton
              ariaLabel="About connecting a cloud account in setup"
              text="Optional — connect a cloud account and every manifest you save in the app is also backed up there as a new file. Each business connects its own cloud with its own credentials; nothing is shared. Skip it and you can still connect any time later — the “Connect Cloud” entry in Settings (the gear at the top of the business side) opens the same choices."
            />
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={cloudWanted === true}
              className={wizChipBase}
              style={cloudWanted === true ? wizChipOn : wizChipOff}
              onClick={() => setCloudWanted(true)}
            >
              {cloudWanted === true
                ? "✓ Yes, connect a cloud"
                : "Yes, connect a cloud"}
            </button>
            <button
              type="button"
              aria-pressed={cloudWanted === false}
              className={wizChipBase}
              style={cloudWanted === false ? wizChipOn : wizChipOff}
              onClick={() => setCloudWanted(false)}
            >
              {cloudWanted === false ? "✓ Not now" : "Not now"}
            </button>
          </div>
          {cloudWanted && (
            <div className="mt-4">
              <CloudProviderFields
                form={cloudForm}
                onChange={setCloudForm}
              />
              {cloudForm.provider &&
                !cloudFormMissing(cloudForm) && (
                  <p className="mt-2 text-sm font-semibold">
                    {cloudProviderName(cloudForm.provider)} will be
                    connected when you finish setup.
                  </p>
                )}
            </div>
          )}
        </div>
      )}

      {step === 8 && (
        <div className="mt-4 flex flex-col gap-2">
          {[
            [
              "Business type",
              bizType === "Other" && customType
                ? `Other — ${customType}`
                : bizType,
            ],
            ["Business name", name.trim() || pack.defaultName],
            ["Team size", teamSize.trim() || "Not specified"],
            [
              "Shift rotation",
              rotation
                ? shiftRotationSummary(rotation)
                : "Not entered",
            ],
            [
              "Categories",
              groups.length > 0 ? groups.join(", ") : "None picked",
            ],
            [
              "Starter pack",
              `${pack.items.filter(inChosenGroup).length} items in ${groups.length} categories`,
            ],
            ...(isFoodAndBeverageType(bizType) && pack.freezers.length > 0
              ? [
                  [
                    "Freezer check",
                    `${pack.freezers.join(", ")} — logged every check, flagged warmer than −18°C`,
                  ] as [string, string],
                ]
              : []),
            ...(wizLines.length > 0
              ? [
                  [
                    "Manifest import",
                    `${wizLines.length} line${wizLines.length === 1 ? "" : "s"} folded into the setup`,
                  ] as [string, string],
                ]
              : []),
            [
              "Cloud backup",
              cloudWanted && cloudForm.provider
                ? cloudFormMissing(cloudForm)
                  ? `${cloudProviderName(cloudForm.provider)} picked, but the connection details weren't completed — nothing connects yet. You can connect any time from Settings (the gear at the top) under Connect Cloud.`
                  : `${cloudProviderName(cloudForm.provider)} — connects when you finish`
                : "No cloud — you can connect any time from Settings (the gear at the top) under Connect Cloud",
            ],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-3xl border px-3.5 py-3"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            >
              <p className="text-xs font-bold tracking-wide text-[var(--dim)]">
                {label}
              </p>
              <p className="text-base font-semibold">{value}</p>
            </div>
          ))}
          {/* The chosen type's needs profile (Alpha 0.75): the
              unique inventory needs researched for this kind of
              business, and the features they switch on. */}
          <div
            className="rounded-3xl border px-3.5 py-3"
            style={{
              borderColor: "var(--accent)",
              backgroundColor: "var(--accent-soft)",
            }}
          >
            <p className="text-xs font-bold tracking-wide text-[var(--dim)]">
              Considered for this business type
            </p>
            <p className="text-base font-semibold">
              {bitNeedsProfile(bizType).note}
            </p>
          </div>
          {finishError && (
            <p role="alert" className="text-sm font-semibold text-[var(--red)]">
              {finishError}
            </p>
          )}
          {cloudError && createdId != null && (
            <p role="alert" className="text-sm font-semibold text-[var(--red)]">
              Your business is set up, but the cloud couldn't be
              connected: {cloudError} Go back to the Cloud step to
              fix the details, then press “Retry cloud connection” —
              or finish without it and connect later from the
              Inventory tab.
            </p>
          )}
        </div>
      )}

      {/* The preview box sits under the questions on every step but
          Review — the Review summary takes its place there. */}
      {step < 8 && (
        <BitSetupPreview
          rows={[
            ["Business type", typeDisplay],
            ["Business name", name],
            ["Team size", teamSize],
            [
              "Shift rotation",
              rotation ? shiftRotationSummary(rotation) : "",
            ],
            ["Categories", groups.join(", ")],
            [
              "Cloud",
              cloudWanted && cloudForm.provider
                ? cloudProviderName(cloudForm.provider)
                : cloudWanted === false
                  ? "Not now"
                  : "",
            ],
          ]}
        />
      )}

      {/* In-flow step navigation — directly under the step's options. */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {step > 1 && (
          <button
            type="button"
            className="rounded-full px-4 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
            onClick={() => setStep(step - 1)}
          >
            Back
          </button>
        )}
        {step === 1 && onCancel && (
          <button
            type="button"
            className="rounded-full px-4 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
        {step < 8 ? (
          <>
            <button
              type="button"
              className="rounded-full px-5 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
              onClick={() => setStep(step + 1)}
            >
              Continue
            </button>
            {(step === 4 || step === 6 || step === 7) && (
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold text-[var(--dim)]"
                onClick={() => setStep(step + 1)}
              >
                Skip
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              className="rounded-full px-5 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
              disabled={finish.isPending}
              onClick={() => finish.mutate()}
            >
              {finish.isPending
                ? "Setting up…"
                : cloudError && createdId != null
                  ? "Retry cloud connection"
                  : "Finish setup"}
            </button>
            {cloudError && createdId != null && (
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold text-[var(--dim)]"
                onClick={() => onDone(createdId)}
              >
                Finish without cloud
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

// ---- Par editor (Alpha 0.79) -----------------------------------------
// The one par (threshold) editor, shared by the Inventory Checks
// Finish summary and the Inventory tab: a number field prefilled
// with the item's current par, saved through setBitItemPar. When
// a counted value is passed (the Finish summary), a one-tap
// "Par = counted" shortcut sets par to that count. Par is a whole
// number ≥ 0; 0 means no threshold set.

function ParEditor({
  itemId,
  itemName,
  par,
  countedValue,
  shortcutLabel = "Par = counted",
}: {
  itemId: number;
  itemName: string;
  par: number;
  countedValue?: number;
  shortcutLabel?: string;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(String(par));
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);

  // Keep the field in step with the stored par (e.g. after a
  // save refetches) — but never overwrite what the user is typing.
  useEffect(() => {
    if (!dirty) setText(String(par));
  }, [par, dirty]);

  const save = useMutation({
    mutationFn: async (value: number) =>
      await api.setBitItemPar({ itemId, par: value }),
    onSuccess: () => {
      setDirty(false);
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
      void queryClient.invalidateQueries({ queryKey: ["bit-trends"] });
    },
  });

  const parsed = Math.floor(Number(text));
  const valid =
    text.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
  const shortcutPar =
    countedValue != null ? Math.max(0, Math.ceil(countedValue)) : null;

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <label
        className="text-xs font-semibold text-[var(--dim)]"
        htmlFor={`par-input-${itemId}`}
      >
        Par
      </label>
      <input
        {...FIELDS.setBitItemPar.par}
        id={`par-input-${itemId}`}
        type="number"
        step={1}
        inputMode="numeric"
        aria-label={`Par level for ${itemName}`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
          setSaved(false);
        }}
        className="w-16 rounded-lg border px-2 py-1 text-center text-sm font-bold"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      />
      <button
        type="button"
        className="rounded-full px-3 py-1 text-xs font-bold"
        style={{
          backgroundColor: "var(--accent)",
          color: "var(--accent-text)",
          opacity: !dirty || !valid || save.isPending ? 0.5 : 1,
        }}
        disabled={!dirty || !valid || save.isPending}
        onClick={() => save.mutate(parsed)}
      >
        {save.isPending ? "Saving…" : "Save par"}
      </button>
      {shortcutPar != null && (
        <button
          type="button"
          className="rounded-full px-3 py-1 text-xs font-bold"
          style={{ backgroundColor: "var(--surface-alt)" }}
          disabled={save.isPending}
          onClick={() => {
            setText(String(shortcutPar));
            save.mutate(shortcutPar);
          }}
        >
          {shortcutLabel} ({fmtCount(countedValue ?? 0)})
        </button>
      )}
      {saved && !dirty && (
        <span
          className="text-xs font-bold"
          style={{ color: "var(--ok-text)" }}
        >
          Saved ✓
        </span>
      )}
      {save.isError && (
        <span className="text-xs font-bold text-[var(--red)]">
          Didn't save — try again.
        </span>
      )}
    </span>
  );
}

// ---- Variance follow-through (Alpha 0.82) ----------------------------
// On the Finish summary, every variance gets a one-tap reason
// picker (Used / Damaged / Expired / Missing / Counting error)
// that writes straight onto the item's snapshot for the round —
// prompted, never blocking. A large variance (|counted − book|
// ≥ 5 units or ≥ 25% of book) also offers the one blind recount
// allowed per item per round: the book value and the first count
// stay hidden while recounting, and submitting replaces the
// counted value everywhere the round recorded it. Alpha 0.83:
// "hidden" is enforced across the whole summary — while a recount
// is open, the parent masks that item's figures in its variance
// header and in the counted-items list (including the ParEditor's
// "Par = counted" shortcut label, which prints the counted value).

const VARIANCE_REASONS = [
  "Used",
  "Damaged",
  "Expired",
  "Missing",
  "Counting error",
] as const;

function isLargeVariance(book: number, counted: number): boolean {
  const diff = Math.abs(counted - book);
  return diff >= 5 || (book > 0 && diff >= book * 0.25);
}

type SummaryCountedItem = RoundSummary["countedItems"][number];

function VarianceFollowUp({
  item,
  fractional,
  recountOpen,
  onRecountOpenChange,
  onReasonSaved,
  onRecounted,
}: {
  item: SummaryCountedItem;
  fractional: boolean;
  // The open/closed state lives in the summary's parent (Alpha
  // 0.83): while a recount is open, the parent masks this item's
  // book and first counted values everywhere else on the summary
  // — the variance header and the counted-items list — so the
  // recount is genuinely blind.
  recountOpen: boolean;
  onRecountOpenChange: (open: boolean) => void;
  onReasonSaved: (reason: string | null) => void;
  onRecounted: (
    newCounted: number,
    variances: RoundSummary["variances"],
    belowPar: RoundSummary["belowPar"],
  ) => void;
}) {
  const queryClient = useQueryClient();
  const [recountText, setRecountText] = useState("");
  const [recountError, setRecountError] = useState<string | null>(null);

  const saveReason = useMutation({
    mutationFn: async (reason: string | null) =>
      await api.setBitVarianceReason({
        snapshotId: item.snapshotId,
        reason: reason as
          | "Used"
          | "Damaged"
          | "Expired"
          | "Missing"
          | "Counting error"
          | null,
      }),
    onSuccess: (res, reason) => {
      if (res.ok) {
        onReasonSaved(reason);
        void queryClient.invalidateQueries({ queryKey: ["bit-trends"] });
      }
    },
  });

  const submitRecount = useMutation({
    mutationFn: async (counted: number) =>
      await api.recountBitItem({ snapshotId: item.snapshotId, counted }),
    onSuccess: (res) => {
      if (!res.ok || res.counted == null) {
        setRecountError(res.error ?? "The recount didn't save.");
        return;
      }
      onRecountOpenChange(false);
      setRecountText("");
      setRecountError(null);
      onRecounted(res.counted, res.variances, res.belowPar);
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
      void queryClient.invalidateQueries({ queryKey: ["bit-trends"] });
    },
    onError: () => setRecountError("The recount didn't save. Try again."),
  });

  const recountValue = Number(recountText);
  const recountValid =
    recountText.trim() !== "" &&
    Number.isFinite(recountValue) &&
    recountValue >= 0;
  const large = isLargeVariance(item.book, item.counted);

  return (
    <div className="mt-1 flex flex-col gap-1.5">
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label={`Reason for the ${item.name} variance`}
      >
        <span className="text-xs font-semibold text-[var(--dim)]">
          Why?
        </span>
        {VARIANCE_REASONS.map((r) => {
          const selected = item.varianceReason === r;
          return (
            <button
              key={r}
              type="button"
              aria-pressed={selected}
              disabled={saveReason.isPending}
              onClick={() => saveReason.mutate(selected ? null : r)}
              className="rounded-full border px-2.5 py-1 text-xs font-bold"
              style={
                selected
                  ? {
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                      borderColor: "var(--accent)",
                    }
                  : {
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface)",
                      color: "var(--text)",
                    }
              }
            >
              {r}
            </button>
          );
        })}
        {saveReason.isPending && (
          <span className="text-xs text-[var(--dim)]">Saving…</span>
        )}
        {saveReason.isError && (
          <span className="text-xs font-bold text-[var(--red)]">
            Didn't save — try again.
          </span>
        )}
      </div>
      {item.recounted ? (
        <p className="text-xs font-semibold text-[var(--dim)]">
          Recounted ✓ — the recount is this item's count for the check.
        </p>
      ) : (
        large &&
        !recountOpen && (
          <div>
            <button
              type="button"
              onClick={() => {
                onRecountOpenChange(true);
                setRecountError(null);
              }}
              className="rounded-full px-3 py-1 text-xs font-bold"
              style={{
                backgroundColor: "var(--amber-soft)",
                color: "var(--amber)",
              }}
            >
              ⚠ Big difference — recount {item.name}
            </button>
          </div>
        )
      )}
      {recountOpen && !item.recounted && (
        <div
          className="rounded-lg border p-2"
          style={{
            borderColor: "var(--amber)",
            backgroundColor: "var(--surface)",
          }}
        >
          <label
            className="flex flex-col gap-1 text-xs font-semibold text-[var(--dim)]"
            htmlFor={`recount-input-${item.snapshotId}`}
          >
            Blind recount — count {item.name} again and enter it here.
            The book count and your first count stay hidden; one
            recount per item per check.
            <span className="flex items-center gap-2">
              <input
                {...FIELDS.recountBitItem.counted}
                id={`recount-input-${item.snapshotId}`}
                type="number"
                step={fractional ? 0.1 : 1}
                inputMode="decimal"
                aria-label={`Blind recount for ${item.name}`}
                value={recountText}
                onChange={(e) => setRecountText(e.target.value)}
                className="w-24 rounded-lg border px-2 py-1.5 text-center text-sm font-bold text-[var(--text)]"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
              />
              <button
                type="button"
                className="rounded-full px-3 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                  opacity:
                    !recountValid || submitRecount.isPending ? 0.5 : 1,
                }}
                disabled={!recountValid || submitRecount.isPending}
                onClick={() => submitRecount.mutate(recountValue)}
              >
                {submitRecount.isPending ? "Saving…" : "Save recount"}
              </button>
              <button
                type="button"
                className="rounded-full px-3 py-1.5 text-xs font-bold"
                style={{ backgroundColor: "var(--surface-alt)" }}
                onClick={() => onRecountOpenChange(false)}
              >
                Cancel
              </button>
            </span>
          </label>
          {recountError && (
            <p role="alert" className="mt-1 text-xs font-bold text-[var(--red)]">
              {recountError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const SWIPE_DELETE_WIDTH = 88;

function SwipeToDeleteRow({
  itemName,
  onDelete,
  deleteLabel,
  children,
}: {
  itemName: string;
  onDelete: () => void;
  /** The Delete box's accessible name — defaults to the
      Checks wording ("Delete … from this check"); other
      lists (the Requisitions tab's rows) pass their own. */
  deleteLabel?: string;
  children: ReactNode;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    base: number;
    active: boolean;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      base: dx,
      active: false,
      moved: false,
    };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const deltaX = e.clientX - drag.startX;
    const deltaY = e.clientY - drag.startY;
    if (!drag.active) {
      // Only a mostly-horizontal pull takes over the gesture;
      // a vertical one is the page scrolling and is left alone.
      if (Math.abs(deltaX) < 8) return;
      if (Math.abs(deltaY) > Math.abs(deltaX)) {
        dragRef.current = null;
        return;
      }
      drag.active = true;
      setDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* capture is a nicety, not a requirement */
      }
    }
    drag.moved = true;
    setDx(
      Math.max(
        -SWIPE_DELETE_WIDTH,
        Math.min(0, drag.base + deltaX),
      ),
    );
  }
  function endDrag() {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (drag?.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 50);
    }
    // Snap: past halfway stays open on the Delete box; anything
    // less slides shut.
    setDx((cur) => (cur <= -SWIPE_DELETE_WIDTH / 2 ? -SWIPE_DELETE_WIDTH : 0));
  }
  return (
    <div
      className="relative overflow-hidden rounded-xl"
      onClickCapture={(e) => {
        if (suppressClickRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <button
        type="button"
        aria-label={deleteLabel ?? `Delete ${itemName} from this check`}
        onFocus={() => setDx(-SWIPE_DELETE_WIDTH)}
        onClick={() => {
          setDx(0);
          onDelete();
        }}
        className="absolute inset-y-0 right-0 flex min-h-0 items-center justify-center text-lg font-semibold leading-none"
        style={{
          width: SWIPE_DELETE_WIDTH,
          backgroundColor: "var(--red)",
          color: "#ffffff",
        }}
      >
        x
      </button>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          // A tap on the row while the Delete box is open just
          // closes it — captured here so the tap never reaches
          // the row's own controls underneath.
          if (dx !== 0) {
            e.preventDefault();
            e.stopPropagation();
            setDx(0);
          }
        }}
        className="relative rounded-xl"
        style={{
          // No transform at rest (Derek's phone bug,
          // 2026-11-19): a transform — even translateX(0) —
          // makes this layer the containing block for any
          // position:fixed pop-up rendered inside the row,
          // and the row's overflow-hidden wrapper then clips
          // that pop-up to the row's box. The saved-form
          // panel in the Checks day view lives in one of
          // these rows, and its Download PDF save pop-up came
          // up CUT OFF for exactly that reason. With no
          // transform at rest, the pop-up pins to the top of
          // the visible screen as the top-popup spec intends;
          // the transform returns the moment a swipe moves
          // the row, so the slide and snap are unchanged.
          transform:
            dx !== 0 || dragging
              ? `translateX(${dx}px)`
              : undefined,
          transition: dragging ? undefined : "transform 0.18s ease-out",
          touchAction: "pan-y",
          backgroundColor: "var(--surface)",
        }}
      >
        {children}
      </div>
    </div>
  );
}

// ---- Inventory Checks tab (formerly Rounds) --------------------------

/** The BIT colour-key legend card (Derek, 2026-11-28):
    every coloured distinguisher the BIT screens use —
    this business's category dots, the A–D shift colours,
    the stock-status dots, the Checks counted / not-counted
    chips, and the Requisitions Outstanding pill. Only
    groups the business actually uses are shown (no shift
    row for a business with no shifts in play). It is
    collapsible: the header row is a toggle that folds the
    whole key away; it starts collapsed (Derek, 2026-12-06:
    collapsed at app opening).

    Placement (Derek's legend review, 2026-12-07): the card
    used to sit under the BIT home dashboard counters AND
    beneath the Checks calendar. The home copy was removed —
    the counters use no colours, and because that header
    rides above every tab, the key repeated on screens it
    explained nothing on. The card now lives only beneath
    the Checks calendar, and its one caller there passes
    showShifts={false}: the dedicated shift-colour row
    directly above the card already maps the shift colours,
    so the card's own Shifts group was a duplicate. */
function BitLegendCard({
  business,
  items,
  showShifts,
  idPrefix,
}: {
  business: BitBusiness;
  items: BitItem[];
  showShifts: boolean;
  idPrefix: string;
}) {
  const [open, setOpen] = useState(false);
                {/* Legend (Derek, 2026-11-28): the BIT side's
                    colour key — every coloured distinguisher
                    the BIT screens use, swatch first, then what
                    it means: this business's category dots (the
                    colours the Inventory and Checks rows and
                    chips carry, from the business's own
                    category→colour map), the A–D shift colours
                    (the Checks and Requisitions shift pickers
                    and the Checks calendar — only rendered when
                    a caller asks for them; the Checks-calendar
                    caller doesn't, since its own shift row sits
                    directly above), the stock-status dots (in
                    stock, need ordering, out), the Checks
                    counted / not-counted chips, and the
                    Requisitions Outstanding pill. Small, and
                    only groups this business actually uses are
                    shown (no shift row for a business with no
                    shifts in play). Collapsible (Derek,
                    2026-11-28): the header row is a toggle that
                    folds the whole key away; it starts collapsed
                    (Derek, 2026-12-06). */}
                  const legendCats: string[] = [];
                  for (const it of items) {
                    if (!legendCats.includes(it.category))
                      legendCats.push(it.category);
                  }
                  const legendShifts = SHIFT_LETTERS.filter(
                    (s) => shiftColorVars(s) !== null,
                  );
                  const entryCls =
                    "flex items-center gap-1.5 text-[13px] font-semibold";
                  const groupLabelCls =
                    "mt-2 text-[13px] font-extrabold first:mt-0";
                  return (
                    <div
                      className="mt-2 rounded-3xl p-3.5"
                      style={{ backgroundColor: "var(--surface)" }}
                    >
                      {/* Collapsible header (Derek, 2026-11-28):
                          the whole "Legend" row is the toggle —
                          tapping it folds the colour key away
                          (chevron flips), tapping again brings
                          it back. The card itself stays put. */}
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={`${idPrefix}-legend-body`}
                        aria-label={
                          open
                            ? "Legend — collapse the colour key"
                            : "Legend — expand the colour key"
                        }
                        onClick={() => setOpen((v) => !v)}
                        className="flex w-full items-center justify-between gap-2 text-left"
                      >
                        <span
                          className="text-[13px] font-extrabold uppercase tracking-wider"
                          style={{ color: "var(--dim)" }}
                        >
                          Legend
                        </span>
                        <span
                          aria-hidden="true"
                          className="shrink-0 text-base font-bold leading-none"
                          style={{
                            color: "var(--dim)",
                            transform: open
                              ? "rotate(90deg)"
                              : "none",
                            transition: "transform 150ms ease",
                          }}
                        >
                          ›
                        </span>
                      </button>
                      {open && (
                        <div id={`${idPrefix}-legend-body`} className="mt-2">
                      {legendCats.length > 0 && (
                        <>
                          <p className={groupLabelCls}>Categories</p>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
                            {legendCats.map((cat) => (
                              <span key={cat} className={entryCls}>
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{
                                    backgroundColor: catColor(
                                      business.colors,
                                      cat,
                                    ),
                                  }}
                                  aria-hidden
                                />
                                {cat}
                              </span>
                            ))}
                          </div>
                        </>
                      )}
                      {showShifts && (
                        <>
                          <p className={groupLabelCls}>Shifts</p>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
                            {legendShifts.map((s) => {
                              const vars = shiftColorVars(s);
                              if (!vars) return null;
                              return (
                                <span key={s} className={entryCls}>
                                  <span
                                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold"
                                    style={{
                                      backgroundColor: vars.bg,
                                      color: vars.fg,
                                    }}
                                    aria-hidden
                                  >
                                    {s}
                                  </span>
                                  Shift {s}
                                </span>
                              );
                            })}
                          </div>
                        </>
                      )}
                      <p className={groupLabelCls}>Stock</p>
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
                        <span className={entryCls}>
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: "var(--accent)",
                            }}
                            aria-hidden
                          />
                          In stock
                        </span>
                        <span className={entryCls}>
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: "var(--amber)",
                            }}
                            aria-hidden
                          />
                          Need ordering
                        </span>
                        <span className={entryCls}>
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: "var(--red)" }}
                            aria-hidden
                          />
                          Out of stock
                        </span>
                      </div>
                      <p className={groupLabelCls}>Checks</p>
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
                        <span className={entryCls}>
                          <span
                            className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: "var(--ok-bg)",
                              color: "var(--ok-text)",
                            }}
                            aria-hidden
                          >
                            Counted
                          </span>
                          a count is in for the item
                        </span>
                        <span className={entryCls}>
                          <span
                            className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: "var(--unknown-bg)",
                              color: "var(--unknown-text)",
                            }}
                            aria-hidden
                          >
                            {business.usesRequisition ? "Need" : "Count"}
                          </span>
                          not counted yet
                        </span>
                      </div>
                      <p className={groupLabelCls}>Requisitions</p>
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
                        <span className={entryCls}>
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: "var(--accent-soft)",
                              color: "var(--accent)",
                            }}
                            aria-hidden
                          >
                            Outstanding
                          </span>
                          requisition sent, still open
                        </span>
                      </div>
                        </div>
                      )}
                    </div>
                  );
}

export function RoundsTab({
  business,
  items,
  manifestItems,
  rounds,
  resubmittedLines,
  draftExtras,
  requisition,
  requisitionHistory,
  productionLog,
  enterDayRequest,
}: {
  business: BitBusiness;
  items: BitItem[];
  manifestItems: BitItem[];
  rounds: BitState["rounds"];
  resubmittedLines: BitState["resubmittedLines"];
  draftExtras: BitState["draftExtras"];
  requisition: BitState["requisition"];
  requisitionHistory: BitState["requisitionHistory"];
  productionLog: BitProductionEntry[];
  /** A request from outside the tab to open a given calendar
      day (the Requisitions tab's Edit button on a saved
      requisition): the nonce makes each request distinct, so
      re-entering the same day still lands. Consumed by the
      effect below the state declarations. The requisitionId
      names the ONE requisition being edited: the day opens
      with only that requisition populated in the check (its
      lines in the editing area, its saved-form panel alone
      above it), never the day's other saved requisitions
      (Derek, 2026-11-19). */
  enterDayRequest?: {
    day: Date;
    requisitionId?: number | null;
    nonce: number;
  } | null;
}) {
  const queryClient = useQueryClient();
  const [counterName, setCounterName] = useState("");
  // TFS (the requisition business) counts by shift, not by name
  // (Alpha 0.80): the round's counter identity is the platoon
  // letter, defaulting to A. Other businesses keep the name field.
  const isTfs = business.usesRequisition;
  const [shift, setShift] = useState("A");
  const [summaryShift, setSummaryShift] = useState<string | null>(null);
  const counterMissing = !isTfs && counterName.trim() === "";
  // No category filter, no dropdown sections and no item list
  // in a check (Derek's request): the MEDICAL / GENERAL
  // SUPPLIES section dropdowns and the flat walk list of items
  // are both gone — items are reached through search and the
  // barcode scan only.
  const [counts, setCounts] = useState<Record<number, number>>({});
  // Amounts needed (Beta 0.24, TFS only): what this check's
  // steppers record for the requisition business — how many of
  // an item to order, not a count of what's on hand. Null until
  // the first edit: the values then read from the items'
  // standing order-list amounts (neededQty), so a check opens
  // showing the order list as it stands and the walk adjusts
  // it. Finishing saves the whole in-scope set back.
  const [needs, setNeeds] = useState<Record<number, number> | null>(
    null,
  );
  const standingNeeds = useMemo(() => {
    const rec: Record<number, number> = {};
    for (const it of items) {
      if (it.neededQty > 0) rec[it.id] = it.neededQty;
    }
    return rec;
  }, [items]);
  const needValues = needs ?? standingNeeds;
  function setNeed(id: number, value: number) {
    const v = Math.max(0, Math.floor(value));
    setNeeds((prev) => ({ ...(prev ?? standingNeeds), [id]: v }));
  }
  // Swipe-to-delete (Derek's request): removing an item from
  // the day's populated list clears what this check holds for
  // it — the amount needed back to zero for TFS (which also
  // takes it off the standing order list when the check is
  // finished, since finishing saves the whole set back), the
  // count entry dropped for everyone else — and takes it out
  // of the rows added from inside this check, so it leaves
  // every list on the day at once.
  function removeFromCheck(it: BitItem) {
    if (isTfs) setNeed(it.id, 0);
    else
      setCounts((prev) => {
        if (!(it.id in prev)) return prev;
        const next = { ...prev };
        delete next[it.id];
        return next;
      });
    setAddedIds((prev) => prev.filter((id) => id !== it.id));
    markVoiceEntered(it.id, false);
    setEditing((prev) => (prev?.id === it.id ? null : prev));
  }
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(
    null,
  );
  // Short list / All items row moved to the Inventory tab
  // (Alpha 0.23, Derek's request): a check no longer narrows
  // to the short list — it always walks its full scope (this
  // hall's active list, or the weekly cycle-count set).
  // The Short list / All items toggle now lives in the
  // Inventory tab, above the full-inventory sections, where
  // it narrows that catalogue instead. The Priority / A–Z
  // sort toggle is gone too (Derek's request, same pass as
  // the Inventory tab's): a check always walks in priority
  // order.
  const sortMode: BitSortMode = "priority";
  // Item search for the open check: the bar sits in the Shift
  // row, in place of the removed Category dropdown, above the
  // Scan a barcode dropdown. Since Beta 0.51 it searches the
  // FULL inventory (see searchResults below) live as the text
  // lands, without touching the check's scope or counts.
  const [search, setSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  // Search submit (Beta 0.50; live results since Beta 0.51):
  // typing (or dictating with the device keyboard's own
  // microphone key) updates the full-inventory results live,
  // and the right-arrow button at the end of the search row —
  // or Enter on a physical keyboard — COMMITS the search: it
  // closes the on-screen keyboard and scrolls the first match
  // into view, with a short result-count line under the bar.
  // The arrow replaced the old in-app microphone button
  // (removed in Beta 0.50): the app's own hold-to-talk never
  // worked inside the in-app view Derek uses, and device
  // dictation into the bar plus this enter button covers the
  // same job on device and desktop alike.
  const [searchSubmittedFor, setSearchSubmittedFor] = useState<
    string | null
  >(null);
  // Tap-away dismissal for the search results dropdown
  // (Derek's request): the dropdown is derived from the bar
  // holding text, so closing it on a tap away is remembered
  // against the current text — typing more (or tapping back
  // into the bar) brings the dropdown back.
  const [searchDismissedFor, setSearchDismissedFor] = useState<
    string | null
  >(null);
  function runSearch() {
    const q = search.trim();
    setSearchSubmittedFor(q ? q : null);
    // Blur closes the device keyboard so the results are
    // visible; on desktop it simply moves focus off the bar.
    searchInputRef.current?.blur();
    if (!q) return;
    // Wait a frame for the keyboard-close reflow, then bring
    // the first match (or the "no items match" line) into view.
    requestAnimationFrame(() => {
      document
        .querySelector("[data-first-match='true']")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
  // Voice search (Derek's request): the microphone button sits
  // in a small square at the right of the Scan a barcode row,
  // spanning that row and the Total items row under it. It is
  // TAP-to-talk: one tap activates the microphone and it
  // listens, copying speech to text live into the search bar
  // as it is heard; a second tap stops listening and commits
  // the search, exactly as if the words had been typed and
  // the arrow tapped. That uses the browser's speech
  // recognition where the platform offers it (desktop Chrome
  // / Safari). Where no speech service exists — the in-app
  // view has none (see Beta 0.50) — tapping the button instead
  // raises the phone's own keyboard with the search bar
  // focused, so the microphone key on that keyboard starts
  // the phone's own dictation straight into the search bar:
  // a page cannot switch the phone's dictation on by itself,
  // so the tap brings the keyboard up ready for it, and the
  // search bar's placeholder switches to "Activate mic on
  // keyboard (bottom right)" to say so (no note under the
  // button).
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  // Set when the mic button has sent the user to the search
  // bar in a view with no speech service: the bar's placeholder
  // then reads "Activate mic on keyboard (bottom right)" — kept
  // short enough to read in full at the bar's width — until words
  // land in the bar (Derek's request: the hint lives in the
  // search bar itself, with no explanatory note under the
  // mic block saying the same thing).
  const [voiceHint, setVoiceHint] = useState(false);
  const voiceRecRef = useRef<{ stop: () => void } | null>(null);
  // Voice update (Derek's request): an item + amount in the
  // check's search ("gloves need six") proposes ONE edit on a
  // confirmation card, and the item's Need / Count changes
  // only when Confirm is tapped. voiceOriginRef records how
  // the text arrived (recognition, or keyboard dictation
  // after the mic button armed the hint); voiceIds holds the
  // items whose current value came from a confirmed voice
  // update, so finishing the check logs those entries as
  // "Voice entry" and the rest as "Manual entry" — a manual
  // stepper / typed edit on the item clears its mark again.
  const voiceOriginRef = useRef(false);
  const [voiceIds, setVoiceIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const [voiceDismissedFor, setVoiceDismissedFor] = useState<
    string | null
  >(null);
  // "Did you mean…?" pick: aims the proposal at a suggested
  // item for this exact search text.
  const [voicePicked, setVoicePicked] = useState<{
    text: string;
    id: number;
  } | null>(null);
  const markVoiceEntered = (id: number, voice: boolean) =>
    setVoiceIds((prev) => {
      if (prev.has(id) === voice) return prev;
      const next = new Set(prev);
      if (voice) next.add(id);
      else next.delete(id);
      return next;
    });
  useEffect(
    () => () => {
      try {
        voiceRecRef.current?.stop();
      } catch {
        /* already stopped */
      }
      voiceRecRef.current = null;
    },
    [],
  );
  function stopVoiceSearch() {
    if (!voiceListening) return;
    try {
      voiceRecRef.current?.stop();
    } catch {
      /* already stopped */
    }
  }
  // Microphone permission, ask-once-and-remember (Derek,
  // 2026-11-28): the live grant state in a ref, checked inside
  // the mic tap in startVoiceSearch — a remembered grant
  // proceeds with no confirmation; only a grant revoked in
  // the phone's settings stops the start, with the reason
  // said plainly. Same rule as the shared useVoiceSearch.
  const voiceMicPermRef = useDevicePermissionRef("microphone");
  // One tap on the microphone button toggles voice search:
  // tap to activate the microphone, tap again to stop. The
  // click handler is where the tap lands, so the keyboard
  // focus in the no-recognizer fallback below happens inside
  // the tap itself — the moment the platform accepts for
  // bringing the phone keyboard up.
  function toggleVoiceSearch() {
    if (voiceListening) {
      stopVoiceSearch();
    } else {
      startVoiceSearch();
    }
  }
  function startVoiceSearch() {
    if (voiceListening) return;
    setVoiceNote(null);
    setVoiceHint(false);
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        maxAlternatives: number;
        onresult:
          | ((e: {
              results: ArrayLike<
                ArrayLike<{ transcript: string }> & {
                  isFinal: boolean;
                }
              >;
            }) => void)
          | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        maxAlternatives: number;
        onresult:
          | ((e: {
              results: ArrayLike<
                ArrayLike<{ transcript: string }> & {
                  isFinal: boolean;
                }
              >;
            }) => void)
          | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (Ctor && voiceMicPermRef.current === "denied") {
      // The microphone grant was revoked (or refused) in the
      // phone's settings: say plainly why voice can't start
      // and where to turn it back on, instead of failing
      // opaquely. A grant in place — or never asked for —
      // falls through and starts with no confirmation.
      setVoiceNote(
        devicePermissionDeniedMessage(
          "microphone",
          "type the item name in the search bar",
        ),
      );
      return;
    }
    if (!Ctor) {
      // No speech service in this view: raise the phone's own
      // keyboard with the search bar focused and scrolled into
      // view above it, so the keyboard's microphone key starts
      // the phone's own dictation straight into the search.
      // The search bar itself carries the instruction — its
      // placeholder switches to "Activate mic on keyboard
      // (bottom right)" — so no note under the mic block repeats it.
      const input = searchInputRef.current;
      input?.focus();
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      setVoiceHint(true);
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-CA";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      // Copy speech to text live: interim words land in the
      // search bar as they are heard; the final transcript
      // commits the search.
      let text = "";
      let isFinal = false;
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const alt = res?.[0];
        if (alt?.transcript) text += alt.transcript;
        if (res?.isFinal) isFinal = true;
      }
      text = text.trim();
      if (!text) return;
      voiceOriginRef.current = true;
      setSearch(text);
      if (isFinal) {
        setSearchSubmittedFor(text);
        requestAnimationFrame(() => {
          document
            .querySelector("[data-first-match='true']")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
    };
    rec.onerror = () => {
      setVoiceListening(false);
      voiceRecRef.current = null;
      setVoiceNote(
        "That listen didn't come through — try again, or type the item name in the search bar.",
      );
    };
    rec.onend = () => {
      setVoiceListening(false);
      voiceRecRef.current = null;
    };
    voiceRecRef.current = rec;
    setVoiceListening(true);
    try {
      rec.start();
    } catch {
      setVoiceListening(false);
      voiceRecRef.current = null;
      setVoiceNote(
        "Voice couldn't start here — type the item name in the search bar instead.",
      );
    }
  }
  // The manifest item whose add-to-list card is expanded inside
  // its own box (Beta 0.16; inline expansion in Checks by
  // Derek's request): picked from this check's search results,
  // the barcode card.
  const [listPopupItem, setListPopupItem] = useState<BitItem | null>(null);
  // The item whose Edit card is open (Derek's request): picked
  // from an Edit button on the item's counting row or on its
  // row in this check's search dropdown.
  const [editPopupItem, setEditPopupItem] = useState<BitItem | null>(null);
  // The "delete the whole requisition" confirmation (Derek's
  // request): the ✕ in the "In this check" panel's top right
  // opens it; confirming empties the check's whole list at
  // once (clearWholeCheck below).
  const [clearAllOpen, setClearAllOpen] = useState(false);
  // Items added to the list from inside this check (search or
  // barcode → Add to list): their ids, in add order. They are
  // listed as counting rows directly under the "Total items"
  // line (Derek's request) so an item just added can be
  // counted right there instead of searched for again.
  const [addedIds, setAddedIds] = useState<number[]>([]);
  // The item most recently added to the list from inside this
  // check: once its counting row lands under "Total items",
  // the view goes straight to that row's need counter (Derek's
  // request) — see the effect at addedItems below.
  const [focusAddedId, setFocusAddedId] = useState<number | null>(
    null,
  );
  // Selecting an item out of the search (Derek's request):
  // the search bar depopulates — text cleared, dropdown
  // closed — so the next search can start at once, and the
  // view lands on the item's counting row in the check with
  // its counter ready (see the focus effect at addedItems).
  // Adding from the search and counting a result in the
  // search both select this way.
  function selectFromSearch(it: BitItem) {
    setSearch("");
    setSearchSubmittedFor(null);
    voiceOriginRef.current = false;
    setFocusAddedId(it.id);
  }
  const noteAdded = (added: BitItem) => {
    setAddedIds((prev) =>
      prev.includes(added.id) ? prev : [...prev, added.id],
    );
    // Requisition business (Derek's request): an item added
    // from inside a check goes straight onto the requisition
    // list — the add flagged it needed on the server, and the
    // same flag is mirrored here so its row in this check
    // stands at 1 (adjustable with its Need counter) even
    // before the refreshed list lands.
    if (isTfs) {
      setNeed(added.id, Math.max(1, needValues[added.id] ?? 0));
    }
    // Adding selects the item out of the search (above): the
    // search closes so the item's need counter under Total
    // items is what the user lands on, not the results list.
    selectFromSearch(added);
  };
  // The search dropdown's add on a requisition business
  // (Derek's request): the manifest result's own Need counter
  // IS the "Add to requisition list" action — its first +
  // puts the item on the requisition list at Need 1
  // (addBitItemToList flags it needed), and noteAdded lands
  // the check on the item's counting row under Total items,
  // where the counter keeps adjusting. No separate add card
  // or confirm step in the dropdown.
  const addToRequisitionFromSearch = useMutation({
    mutationFn: async (it: BitItem) =>
      await api.addBitItemToList({
        itemId: it.id,
        par: it.par,
        neededQty: 1,
      }),
    onSuccess: (res, it) => {
      if (res.ok) {
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
        noteAdded(it);
      }
    },
  });
  // Delete the whole requisition (Derek's request): the ✕ in
  // the "In this check" panel empties the check's entire list
  // at once — every entered amount goes, including the rows
  // added from inside this check. For the requisition business
  // the clear is also saved on the spot (clearBitOrderList
  // zeroes the standing order list), so the requisition is
  // gone from the Requisition tab too, not just from this
  // check when it finishes; other businesses simply drop this
  // check's counts, which were never saved anywhere else.
  const clearOrderList = useMutation({
    mutationFn: async () =>
      await api.clearBitOrderList({ businessId: business.id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
    },
  });
  function clearWholeCheck() {
    if (isTfs) {
      setNeeds(() => {
        const rec: Record<number, number> = {};
        for (const id of Object.keys(standingNeeds)) rec[Number(id)] = 0;
        for (const it of scope) rec[it.id] = 0;
        return rec;
      });
      clearOrderList.mutate();
    } else {
      setCounts({});
    }
    setAddedIds([]);
    setVoiceIds(new Set());
    setEditing(null);
    setClearAllOpen(false);
  }
  const [temps, setTemps] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<RoundSummary | null>(null);
  // Finish selected (Derek's request): from the moment Finish
  // check is tapped, the "In this check" box leaves the screen
  // — the finish / review flow takes over, and the box does not
  // come back when the summary is dismissed (the check's needs
  // now stand on the items, which would otherwise re-populate
  // it). A failed finish brings the box back so the check can
  // be fixed and finished again; a new day or a new check
  // resets it.
  const [finishingCheck, setFinishingCheck] = useState(false);
  // Requisition review pop-up (the submission flow): for the TFS
  // requisition business, the moment a check finishes, the draft
  // it produced (the amounts the check flagged as needed) opens
  // as the filled REQ form for review; approving saves the form
  // and records the requisition as sent.
  const [reviewLines, setReviewLines] = useState<ReqBuildLine[] | null>(
    null,
  );
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);
  // Alpha 0.83: which summary item (if any) has its blind recount
  // open. While set, that item's book and first counted values are
  // masked everywhere on the summary so the recount stays blind.
  const [recountOpenItemId, setRecountOpenItemId] = useState<
    number | null
  >(null);
  const [finishError, setFinishError] = useState<string | null>(null);
  // Offline counting (2026-11-27 build): a check finished with
  // no connection is saved on the device and syncs later — the
  // note says so where the summary would have appeared.
  const [finishBusy, setFinishBusy] = useState(false);
  const [checkSavedNote, setCheckSavedNote] = useState(false);
  // Requisition-day calendar (TFS only): the tab STARTS on a
  // month calendar showing the days the requisition is due
  // (see isRequisitionDay below), labelled REQ DAY. EVERY day
  // is tappable — picking any day goes straight into the
  // check for that day (enteredDay set), so a check or
  // requisition made on an off-schedule day can be reopened
  // and taken off; the check's "← Calendar" row comes back
  // here. The calendar's month can be paged back and forth;
  // it opens on the current month.
  const [enteredDay, setEnteredDay] = useState<Date | null>(null);
  const [calMonth, setCalMonth] = useState(() => {
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() };
  });
  // Inventory Checks collapsibles: the weekly cycle-count
  // panel, the freezer check, the recent checks list and the
  // Finish summary's par groups all start COLLAPSED when the
  // app is launched — empty sets / false by default, view-only
  // state that never affects counting. The check itself shows
  // no item list at all (Derek's request — the flat walk list
  // and the MEDICAL / GENERAL SUPPLIES dropdowns are removed).
  const [summaryExpanded, setSummaryExpanded] = useState<Set<string>>(
    new Set(),
  );
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [freezerOpen, setFreezerOpen] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  // Suppliers in Inventory Checks (Derek, 2026-12-10): the
  // business's supplier profiles are listed on this tab too,
  // in a Suppliers section under the check's working area,
  // and the ORDER email lives here now — the section's Orders
  // email button and each card's Order email button open the
  // order-specific composer (OrderEmailTab, rendered inside
  // the section). The Email button on a supplier's card in
  // the Suppliers & Orders tab is the lesser email instead: a
  // short general message with no order list. Requisition
  // businesses have no order email, so the query stays off
  // and the section never renders for them.
  const [checksComposerOpen, setChecksComposerOpen] = useState(false);
  const [checksSupplierTarget, setChecksSupplierTarget] =
    useState<BitSupplierProfile | null>(null);
  const [checksNoEmailSupplier, setChecksNoEmailSupplier] =
    useState<BitSupplierProfile | null>(null);
  const checksSuppliersQuery = useQuery({
    queryKey: ["bit-suppliers", business.id],
    queryFn: async () =>
      await api.getBitSuppliers({ businessId: business.id }),
    enabled: !isTfs,
  });
  const checksSuppliers = checksSuppliersQuery.data?.suppliers ?? [];
  // Per-supplier item counts for the Checks section's cards:
  // how many items each supplier supplies, and how many of
  // them are at or below par (the same par rule OrderEmailTab
  // builds its order groups from).
  const checksItemsBySupplier = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of items) {
      const key = it.supplier?.trim().toLowerCase();
      if (key) map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [items]);
  const checksNeedBySupplier = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of items) {
      if (it.par > 0 && it.onHand <= it.par) {
        const key = it.supplier?.trim().toLowerCase();
        if (key) map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    return map;
  }, [items]);
  // The day's saved requisition forms sit under ONE
  // collapsible "Saved requisition form" header (Derek,
  // 2026-11-19). It starts OPEN — on a completed day the
  // panels' Edit buttons are the way into the day, so they
  // stay one tap away — and collapses to tidy the day view.
  const [savedFormsOpen, setSavedFormsOpen] = useState(true);
  // Swipe-to-delete on a saved-form panel (Derek, 2026-11-19):
  // the day's saved requisitions — completed or outstanding —
  // slide left onto the same red Delete box the Requisitions
  // tab's shift-dropdown rows use, and deleting runs the same
  // deleteBitRequisition: the requisition, its lines and its
  // saved form go for good, and the day's ✓ Done on the
  // calendar goes with it when no other requisition was sent
  // that day (the Done marks derive from the sent
  // requisitions on file, refreshed by the invalidation).
  const [savedFormMsg, setSavedFormMsg] = useState<string | null>(
    null,
  );
  const deleteSavedReq = useMutation({
    mutationFn: async (req: BitRequisition) =>
      await api.deleteBitRequisition({
        businessId: business.id,
        requisitionId: req.id,
      }),
    onSuccess: (res, req) => {
      if (res.ok) {
        forgetReqFormSave(business.id, req.id);
        setSavedFormMsg(`Requisition ${req.reqNo} deleted.`);
        if (editingReqId === req.id) setEditingReqId(null);
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setSavedFormMsg(
          res.error ?? "The requisition couldn't be deleted.",
        );
      }
    },
    onError: () =>
      setSavedFormMsg("The requisition couldn't be deleted."),
  });
  // The "New requisition" dropdown (Derek, 2026-11-19): on a
  // TFS day with no requisition done yet, the check's working
  // area (Shift, search, barcode, counting, Finish) sits
  // behind this dropdown at the top of the day view and starts
  // collapsed; a day that already has its requisition shows
  // the working area as before, no dropdown.
  const [newReqOpen, setNewReqOpen] = useState(false);
  // The uploaded SOG opened from the calendar blurb's SOG
  // link (Derek, 2026-11-19): the link toggles the document
  // open right under the blurb so it can be followed without
  // leaving the calendar.
  const [sogOpen, setSogOpen] = useState(false);
  // A completed day unlocked for editing (Derek, 2026-11-19):
  // a day that already has a completed requisition form is
  // not a fresh check — its working area stays hidden until
  // the day is entered through the edit of that requisition
  // form: the Edit button on its saved-form panel here, or
  // the same Edit button in the Requisitions tab, which lands
  // here through enterDayRequest unlocked.
  const [dayEditUnlocked, setDayEditUnlocked] = useState(false);
  // The ONE requisition being edited in this day (Derek,
  // 2026-11-19): set when the day is entered through a
  // specific requisition's Edit button — in the Requisitions
  // tab's shift dropdown, or on that requisition's own
  // saved-form panel here. While it is set, the day shows
  // only that requisition: its saved-form panel alone (its
  // preview collapsed to start) and its own lines populated
  // in the editing area below. A plain calendar tap clears
  // it — the day then shows every saved requisition it has,
  // as before.
  const [editingReqId, setEditingReqId] = useState<number | null>(
    null,
  );
  // The top of the day view, scrolled into view when a
  // requisition's Edit lands here from the Requisitions tab,
  // so the editing area for that requisition is what shows —
  // not wherever the previous tab happened to be scrolled to.
  const dayRootRef = useRef<HTMLDivElement | null>(null);
  /** Enter a requisition's edit (shared by the day panel's
      Edit button and the enterDayRequest effect): unlock the
      completed day, name the one requisition being edited,
      and populate the check's editing area with exactly that
      requisition's lines — each line's item at the quantity
      it was ordered at — so the check opens holding the
      requisition being edited and nothing else. Its recorded
      shift becomes the check's shift. */
  function beginEditRequisition(req: BitRequisition) {
    setEditingReqId(req.id);
    setDayEditUnlocked(true);
    const rec: Record<number, number> = {};
    for (const line of req.lines) {
      if (line.itemId != null && line.qtyOrdered > 0) {
        rec[line.itemId] = line.qtyOrdered;
      }
    }
    setNeeds(rec);
    const s = (req.shift ?? "").trim().toUpperCase();
    if (s === "A" || s === "B" || s === "C" || s === "D") {
      setShift(s);
    }
  }
  function toggleSummaryGroup(category: string) {
    setSummaryExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }
  // Cycle-count scheduling (Alpha 0.85): the server's "This
  // week's count" proposal (getBitWeeklyCount), and — once the
  // counter starts it — the exact proposed item set the open
  // check is scoped to. Null = a normal full/category check.
  const weekly = useQuery({
    queryKey: ["bit-weekly", business.id],
    queryFn: async () =>
      await api.getBitWeeklyCount({ businessId: business.id }),
  });
  const [weeklyIds, setWeeklyIds] = useState<number[] | null>(null);
  const weeklySet = weeklyIds ? new Set(weeklyIds) : null;

  // The check runs by category: only the categories chosen in the
  // setup questionnaire (plus any added later with Add section)
  // are shown — the business's stored categories, nothing derived
  // from item rows.
  const bizGroups = business.categories;
  // Section mapping (Beta 0.51): a search result's section
  // label still uses the SAME sections the Inventory tab shows
  // — for a requisition business with a manifest, the
  // manifest's sections (for TFS: MEDICAL, STATIONARY, GENERAL
  // SUPPLIES) via the shared bitSectionOf mapping. The check
  // renders no sections and no item list (Derek's request: the
  // MEDICAL and GENERAL SUPPLIES dropdown sections and the
  // flat walk list are removed from Inventory Checks), and
  // there is no category filter to pick one.
  const manifestSections = useMemo(
    () => bitManifestSections(bizGroups, manifestItems),
    [manifestItems, bizGroups],
  );
  const useManifestSections = isTfs && manifestSections.length > 0;
  const sectionOf = (it: BitItem): string =>
    bitSectionOf(it, useManifestSections, manifestSections);
  const groupOf = sectionOf;
  // Hall-specific checks (Beta 0.32): a check walks THIS hall's
  // active list only — `items` is exactly that list, and the
  // full manifest never enters the check's scope (it lives on
  // the Inventory tab now).
  const isFoodBusiness = isFoodAndBeverageType(business.type);
  const showFreezerCheck = isFoodBusiness && business.freezers.length > 0;
  // Fractional counting (Alpha 0.75, Bar / Pub profile): counts
  // may be entered in tenths — an open bottle or keg counted by
  // fill level. Every other business keeps whole-number counts.
  const fractional = business.needs.fractionalCounting;

  // The check only covers inventory in the chosen groups. A
  // manifest-section business files every active item under one
  // of its sections (bitSectionOf always lands somewhere), so
  // its whole active list is in scope; other businesses cover
  // the items whose category is one of the business's groups.
  const groupItems = useManifestSections
    ? items
    : items.filter((it) => bizGroups.includes(groupOf(it)));
  // A weekly cycle-count check (Alpha 0.85) is scoped to exactly
  // its proposed set; every other check walks its full scope —
  // there is no category filter anymore.
  const scope = weeklySet
    ? items.filter((it) => weeklySet.has(it.id))
    : groupItems;
  // For TFS the check records amounts needed, not counts: an
  // item is "entered" when an amount above zero stands for it.
  const enteredFor = (it: BitItem) =>
    isTfs ? (needValues[it.id] ?? 0) > 0 : counts[it.id] != null;
  const countedCount = scope.filter(enteredFor).length;
  const searching = search.trim().length > 0;
  // No item list in a check (Derek's request): the flat walk
  // list of counting rows is removed — items are reached only
  // through the search bar's dropdown results and the barcode
  // scan, whose rows count through the same state. The search
  // never touches the check's scope or counts.
  // "Items populate once counted" (Beta 0.31, To-Do item 18):
  // the items entered in this check collect in a flat list
  // below — the check's own short list, built as you go —
  // empty until the first item is counted / flagged.
  const enteredItems = useMemo(
    () => sortBitItems(scope.filter(enteredFor), sortMode, isTfs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, counts, needValues, sortMode, isTfs],
  );
  // The items added to the list during this check, resolved
  // against the check's live scope (the add invalidates the
  // bit query, so the refreshed rows land here) in add order.
  // Rendered as counting rows under the "Total items" line.
  const addedItems = addedIds
    .map((id) => scope.find((it) => it.id === id))
    .filter((it): it is BitItem => it != null);
  // "Straight to the need counter" (Derek's request): when
  // the item just selected out of the search — added to the
  // list, so it stands among the added rows under Total
  // items, or counted from a search result, so it stands in
  // the "In this check" panel — appears in either list,
  // scroll its counting row into view and open its need /
  // count box ready for the amount.
  useEffect(() => {
    if (focusAddedId == null) return;
    if (
      !addedItems.some((it) => it.id === focusAddedId) &&
      !enteredItems.some((it) => it.id === focusAddedId)
    )
      return;
    const id = focusAddedId;
    setFocusAddedId(null);
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-check-row="${id}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      setEditing({ id, text: "" });
    });
  }, [focusAddedId, addedItems, enteredItems]);
  // Search results (Beta 0.51): the check's search reads the
  // FULL inventory — the active list and the manifest together,
  // exactly what the Inventory tab shows — never just this
  // check's own scope, and it updates
  // live as each keystroke (or dictated word) lands. Matching
  // has wiggle room: every result is scored by how many of the
  // query's words it matches (bitItemSearchScore) and ranked
  // best-first, so a dictated phrase whose wording differs from
  // the catalogue's ("50 millimeter oropharyngeal airway" for
  // "AIRWAY, ORAL,GUEDEL,50MM") still surfaces the item instead
  // of "no items". A result on the list AND in this check's
  // scope renders with its counting row; a manifest result
  // carries Add to list (the add card — a par step only for
  // par-based businesses; on a requisition business the
  // result's own Need counter is the add, straight onto the
  // requisition list).
  const searchWordCount = searching ? bitQueryWords(search).length : 0;
  const scopeIds = useMemo(
    () => new Set(scope.map((it) => it.id)),
    [scope],
  );
  const searchResults = useMemo(() => {
    if (!searching) return [];
    const scored: { it: BitItem; score: number }[] = [];
    for (const it of [...items, ...manifestItems]) {
      const score = bitItemSearchScore(search, it.name, it.sku);
      if (score > 0) scored.push({ it, score });
    }
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.it.onList) - Number(a.it.onList) ||
        Number(b.it.starred) - Number(a.it.starred) ||
        a.it.name.localeCompare(b.it.name),
    );
    return scored;
  }, [searching, search, items, manifestItems]);
  // Voice update proposal (Derek's request): when the search
  // text reads as an item in this check + an amount ("gloves
  // need six"), the confirmation card at the top of the
  // results proposes setting that item's Need (TFS) or Count
  // to the amount — and the value changes ONLY when Confirm
  // is tapped (confirmCheckVoiceUpdate below). Only items in
  // this check's scope can be proposed; a manifest item still
  // goes through Add to list first. When the item words match
  // nothing in scope unambiguously, the closest scope items
  // are offered as "Did you mean…?" suggestions instead.
  const checkVoiceParse = useMemo(
    () => parseVoiceUpdate(search),
    [search],
  );
  const checkVoiceProposal = useMemo(() => {
    if (!checkVoiceParse) return null;
    if (voiceDismissedFor != null && voiceDismissedFor === search)
      return null;
    const picked =
      voicePicked && voicePicked.text === search
        ? (scope.find((it) => it.id === voicePicked.id) ?? null)
        : null;
    const item =
      picked ??
      bestVoiceMatch(checkVoiceParse.phrase, scope, (p, it) =>
        bitItemSearchScore(p, it.name, it.sku),
      );
    if (!item) return null;
    const current = isTfs
      ? (needValues[item.id] ?? 0)
      : (counts[item.id] ?? item.onHand);
    const target =
      checkVoiceParse.mode === "add"
        ? current + checkVoiceParse.amount
        : checkVoiceParse.mode === "subtract"
          ? Math.max(0, current - checkVoiceParse.amount)
          : checkVoiceParse.amount;
    return {
      item,
      current,
      target,
      mode: checkVoiceParse.mode,
      amount: checkVoiceParse.amount,
    };
  }, [
    checkVoiceParse,
    voiceDismissedFor,
    search,
    voicePicked,
    scope,
    isTfs,
    needValues,
    counts,
  ]);
  const checkVoiceSuggestions = useMemo(() => {
    if (!checkVoiceParse || checkVoiceProposal) return [];
    if (voiceDismissedFor != null && voiceDismissedFor === search)
      return [];
    return scope
      .map((it) => ({
        it,
        score: bitItemSearchScore(checkVoiceParse.phrase, it.name, it.sku),
      }))
      .filter((s) => s.score > 0)
      .sort(
        (a, b) => b.score - a.score || a.it.name.localeCompare(b.it.name),
      )
      .slice(0, 3)
      .map((s) => s.it);
  }, [
    checkVoiceParse,
    checkVoiceProposal,
    voiceDismissedFor,
    search,
    scope,
  ]);
  const confirmCheckVoiceUpdate = () => {
    if (!checkVoiceProposal) return;
    const { item, target } = checkVoiceProposal;
    if (isTfs) setNeed(item.id, target);
    else setCount(item.id, target);
    markVoiceEntered(item.id, voiceOriginRef.current);
    setVoiceDismissedFor(search);
    setVoicePicked(null);
  };
  // The search results dropdown's open state: it shows while
  // the bar holds text, unless a tap away dismissed it for
  // exactly this text. Tap-away dismissal (Derek's request)
  // closes it from anywhere outside the search bar's wrapper —
  // but never while a voice-counting confirmation card or its
  // "Did you mean…?" picker is showing: that card closes only
  // on its own Confirm or Cancel.
  const searchDropdownOpen = searching && searchDismissedFor !== search;
  const checksSearchRef = useRef<HTMLDivElement | null>(null);
  useTapAwayDismiss(
    searchDropdownOpen &&
      !checkVoiceProposal &&
      checkVoiceSuggestions.length === 0,
    checksSearchRef,
    () => setSearchDismissedFor(search),
  );
  // Tap-out ends a voice session too (Derek, 2026-11-28): the
  // same tap away from the search bar's area that dismisses
  // the dropdown and the keyboard also turns the microphone
  // off — capture stops and the bar keeps the words it holds.
  // It carries the dropdown's own protection: never while a
  // voice-counting confirmation card or its "Did you mean…?"
  // picker is showing. Covers both session shapes — a live
  // recognizer (voiceListening) and the armed keyboard-
  // dictation hint (voiceHint), which the tap-out disarms.
  useTapAwayDismiss(
    (voiceListening || voiceHint) &&
      !checkVoiceProposal &&
      checkVoiceSuggestions.length === 0,
    checksSearchRef,
    () => {
      stopVoiceSearch();
      setVoiceHint(false);
    },
  );
  // ---- Barcode scan (Beta 0.20; decoder fixed in Beta 0.21) --------
  // A barcode reader for the check, working the same way as the
  // receipt scan: examine an image and cross-reference what it
  // holds. Three ways in — a live camera view, a photo, or a
  // typed / pasted code. Decoding runs through barcodeDecode.ts:
  // the platform's BarcodeDetector where the browser offers one,
  // and a bundled ZXing decoder everywhere else — Safari has no
  // BarcodeDetector, so before Beta 0.21 the camera button on an
  // iPhone stopped at "Camera scanning isn't available here"
  // even though the camera itself works there. A photo the app
  // still can't decode goes to scanBitBarcode, whose model read
  // pulls the printed digits, any SKU / Material # and the
  // label's product name off the image.
  // The server cross-references against the business's SKUs /
  // Material #s and item names, on the list and in the manifest.
  // A scan records nothing: a matched on-list item can be counted
  // right from its result card, through the same counts state the
  // item rows use.
  const [barcodeCode, setBarcodeCode] = useState("");
  const [barcodeResult, setBarcodeResult] =
    useState<BitBarcodeScan | null>(null);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [barcodeNote, setBarcodeNote] = useState<string | null>(null);
  const [barcodeCameraOn, setBarcodeCameraOn] = useState(false);
  // Unrecognized-barcode follow-ups (Derek, 2026-11-19): whether
  // the manual add-to-inventory form is open inside the scan's
  // no-match card, and the name of an item just added that way
  // (shown as the card's confirmation, with a jump into the
  // check so it can be counted on the spot).
  const [barcodeManualAddOpen, setBarcodeManualAddOpen] =
    useState(false);
  const [barcodeManualAdded, setBarcodeManualAdded] = useState<
    string | null
  >(null);
  // The barcode dropdown under the Category row (Alpha
  // 0.23): closed until tapped open.
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  // The located barcode's highlight box (fractions of the
  // camera frame), reported by the live decoder while it locks
  // on; null while it's still looking.
  const [barcodeFound, setBarcodeFound] = useState<BarcodeBox | null>(
    null,
  );
  const barcodeVideoRef = useRef<HTMLVideoElement | null>(null);
  const barcodeStreamRef = useRef<MediaStream | null>(null);
  const barcodeDecodeStopRef = useRef<(() => void) | null>(null);
  // Camera zoom (Derek, 2026-11-19): pinch on the viewfinder
  // or the slider under it; the camera's own zoom where the
  // device offers it, digital centre-zoom otherwise — the
  // live decode maps the framed region through the zoom, so
  // the zoomed view is what gets scanned and snapped.
  const barcodeZoom = useCameraZoom();
  // The camera block, scrolled into view when the camera
  // opens (Derek, 2026-11-19) so the capture area is on
  // screen without hunting for it.
  const barcodeFinderRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!barcodeCameraOn) return;
    const t = window.setTimeout(() => {
      barcodeFinderRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 80);
    return () => window.clearTimeout(t);
  }, [barcodeCameraOn]);
  // The photo behind a code-only scan: when a photo the app
  // decoded itself comes back with no match, the photo itself is
  // sent for the full read (its printed SKU / Material # and the
  // label's product name) before "no match" is reported — the
  // check that the right info was extracted from the barcode.
  const barcodePhotoFileRef = useRef<File | null>(null);

  const barcodeScan = useMutation({
    mutationFn: async (input: {
      code: string | null;
      image: { dataBase64: string; mimeType: string } | null;
    }) =>
      await api.scanBitBarcode({
        businessId: business.id,
        code: input.code,
        image: input.image,
      }),
    onSuccess: (res, variables) => {
      if (res.ok) {
        // No match from a photo's decoded code alone: fall back
        // to the full photo read before reporting no match. The
        // fallback's own result lands through this same handler
        // (its variables carry the image, so it can't loop).
        const photoFile = barcodePhotoFileRef.current;
        if (
          res.matchedItemId == null &&
          variables.image == null &&
          photoFile
        ) {
          barcodePhotoFileRef.current = null;
          setBarcodeNote(
            "The code alone matched nothing — reading the photo itself for the printed SKU and the label's name…",
          );
          void (async () => {
            const image = await prepareManifestImage(photoFile);
            barcodeScan.mutate({
              code: res.code ?? variables.code,
              image,
            });
          })();
          return;
        }
        barcodePhotoFileRef.current = null;
        setBarcodeNote(null);
        setBarcodeResult(res);
        setBarcodeManualAddOpen(false);
        setBarcodeManualAdded(null);
        setBarcodeError(null);
        if (res.code) setBarcodeCode(res.code);
      } else {
        barcodePhotoFileRef.current = null;
        setBarcodeNote(null);
        setBarcodeResult(null);
        setBarcodeError(res.error ?? "That barcode couldn't be read.");
      }
    },
    onError: () => {
      barcodePhotoFileRef.current = null;
      setBarcodeNote(null);
      setBarcodeError("That scan couldn't be completed. Try again.");
    },
  });

  function stopBarcodeCamera() {
    barcodeDecodeStopRef.current?.();
    barcodeDecodeStopRef.current = null;
    barcodeStreamRef.current?.getTracks().forEach((t) => t.stop());
    barcodeStreamRef.current = null;
    barcodeZoom.detach();
    setBarcodeCameraOn(false);
    setBarcodeFound(null);
  }
  useEffect(() => stopBarcodeCamera, []);

  async function startBarcodeCamera() {
    // Only a device with no camera API at all is truly
    // unavailable now: decoding no longer depends on the
    // platform's BarcodeDetector (see barcodeDecode.ts).
    if (!barcodeCameraSupported()) {
      setBarcodeError(
        "Camera scanning isn't available here — upload a photo of the barcode or type its code instead.",
      );
      return;
    }
    // Camera permission is ask-once-and-remember (Derek,
    // 2026-11-28): a grant already in place opens the camera
    // with no prompt (getUserMedia just returns the stream);
    // only a grant revoked in the phone's settings is stopped
    // here, with the reason said plainly.
    if ((await devicePermissionState("camera")) === "denied") {
      setBarcodeError(
        devicePermissionDeniedMessage(
          "camera",
          "upload a photo of the barcode or type its code instead",
        ),
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          // Ask for the camera's higher resolutions: pattern
          // detection reads the whole view from a normal
          // holding distance, so the label's pixels come from
          // the sensor, not from moving in close.
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      barcodeStreamRef.current = stream;
      // The stream is attached and the live decode started by
      // the effect below, once the viewfinder has mounted —
      // not from here.
      setBarcodeError(null);
      setBarcodeCameraOn(true);
    } catch (e) {
      setBarcodeError(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? devicePermissionDeniedMessage(
              "camera",
              "upload a photo of the barcode or type its code instead",
            )
          : "The camera couldn't be opened — upload a photo of the barcode or type its code instead.",
      );
    }
  }

  // Attach the stream and start the live decode once the
  // viewfinder is on screen. This effect runs after the
  // <video> element has mounted, so the element is always
  // there to receive the stream — the same pattern the HIT
  // numbers scanner uses. The previous version attached from
  // a requestAnimationFrame callback in startBarcodeCamera:
  // the frame could fire before the element mounted (most
  // reliably just after the system camera-permission prompt),
  // the attach then found no element and silently stopped the
  // camera it had just started — or left the view sitting
  // there with no decode loop behind it, so the zoom worked
  // and the frame showed but the looking highlight never
  // appeared and nothing ever scanned (Derek's phone report,
  // 2026-11-19). If the element or stream is somehow missing
  // here, the failure is said out loud, never silent.
  useEffect(() => {
    if (!barcodeCameraOn) return;
    const video = barcodeVideoRef.current;
    const stream = barcodeStreamRef.current;
    if (!video || !stream) {
      stopBarcodeCamera();
      setBarcodeError(
        "The camera couldn't be opened — upload a photo of the barcode or type its code instead.",
      );
      return;
    }
    video.srcObject = stream;
    barcodeZoom.attachStream(stream);
    void video.play().catch(() => undefined);
    barcodeDecodeStopRef.current = startLiveBarcodeDecode(
      video,
      (code) => {
        stopBarcodeCamera();
        setBarcodeCode(code);
        setBarcodeResult(null);
        setBarcodeNote(null);
        barcodePhotoFileRef.current = null;
        barcodeScan.mutate({ code, image: null });
      },
      (box) => setBarcodeFound(box),
      { getDigitalZoom: () => barcodeZoom.digitalZoom },
    );
    return () => {
      barcodeDecodeStopRef.current?.();
      barcodeDecodeStopRef.current = null;
    };
    // barcodeZoom's attachStream is stable across renders;
    // the decode starts once per camera opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barcodeCameraOn]);

  // Snap a photo from the live camera view: the fallback for a
  // label the live feed keeps missing. The frame goes through
  // the exact photo path an uploaded photo takes (decode in the
  // app, then the server's read of the photo itself). With a
  // digital zoom on the view, the photo is the zoomed view —
  // the centre crop the user is actually looking at (with the
  // camera's own zoom the frame already is the zoomed view).
  async function snapBarcodePhoto() {
    const video = barcodeVideoRef.current;
    if (!video || video.videoWidth === 0) {
      setBarcodeError(
        "The camera view isn't ready yet — give it a second and try again.",
      );
      return;
    }
    const visible = digitalZoomRegion(
      { x: 0, y: 0, w: 1, h: 1 },
      barcodeZoom.digitalZoom,
    );
    const sx = visible.x * video.videoWidth;
    const sy = visible.y * video.videoHeight;
    const sw = visible.w * video.videoWidth;
    const sh = visible.h * video.videoHeight;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw));
    canvas.height = Math.max(1, Math.round(sh));
    const c2d = canvas.getContext("2d");
    if (!c2d) return;
    c2d.drawImage(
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
      canvas.toBlob(resolve, "image/jpeg", 0.92),
    );
    stopBarcodeCamera();
    if (!blob) {
      setBarcodeError(
        "That photo couldn't be taken — upload a photo of the barcode instead.",
      );
      return;
    }
    const file = new File([blob], "barcode-photo.jpg", {
      type: "image/jpeg",
    });
    void handleBarcodePhoto(file);
  }

  // A barcode photo: decode it in the app first (the platform
  // detector where offered, the bundled ZXing decoder otherwise
  // — fast, and the code is exact); when neither finds a code,
  // the photo itself goes to the server, whose read pulls the
  // digits printed under the barcode, any other printed SKU /
  // Material #, and the product name on the label — the same
  // examine-the-image process as the receipt scan. When the
  // decoded code alone matches nothing, the photo follows for
  // that full read before "no match" is reported (see the
  // barcodeScan onSuccess), so a name on the label still gets its
  // chance to cross-reference.
  async function handleBarcodePhoto(file: File) {
    setBarcodeError(null);
    setBarcodeNote(null);
    setBarcodeResult(null);
    barcodePhotoFileRef.current = null;
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const code = await decodeBarcodeFromBitmap(bitmap);
        if (code) {
          setBarcodeCode(code);
          barcodePhotoFileRef.current = file;
          barcodeScan.mutate({ code, image: null });
          return;
        }
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to the server read of the photo itself.
    }
    const image = await prepareManifestImage(file);
    barcodeScan.mutate({ code: null, image });
  }

  // Finishing a check (offline counting, 2026-11-27 build):
  // the payload is built once, exactly as it would be sent.
  // Online it goes straight to finishBitRound and the summary
  // is the server's, as before. With no connection — or while
  // earlier counts are still waiting in the outbox, so the
  // replay order stays exact — the SAME payload is recorded in
  // the on-device outbox under the op id minted for the attempt
  // and replays when the connection returns; the check closes
  // the same way, with a note that it's saved on this device
  // (the sync confirmation replaces the summary later — a TFS
  // check's requisition review pop-up can't open for a check
  // that hasn't synced yet; its needs stand on the Requisition
  // tab once it lands). A send that dies on the way queues the
  // same way — the op id makes the replay safe.
  const buildFinishPayload = () => ({
    businessId: business.id,
    // TFS rounds store the shift letter as the counter
    // identity; every other business stores the counter's name.
    counterName: isTfs ? shift : counterName.trim(),
    // No category filter anymore: a normal check sends no
    // zone filter and the server scopes it to the business's
    // whole list. A weekly cycle-count check (Alpha 0.85)
    // instead sends its exact proposed item set, and the
    // server scopes to that.
    zoneFilter: weeklyIds ? "This week's count" : null,
    itemIds: weeklyIds ?? null,
    counts: isTfs
      ? []
      : Object.entries(counts)
          .filter(([id]) => scope.some((it) => it.id === Number(id)))
          .map(([id, counted]) => ({
            itemId: Number(id),
            counted,
            // Logged as a "Voice entry" in the Finish
            // summary when a confirmed voice update set it.
            viaVoice: voiceIds.has(Number(id)),
          })),
    // Beta 0.24: TFS sends the amount needed for the order
    // for every item in the check's scope (0 = not needed)
    // instead of counts — the crew doesn't count the whole
    // inventory, they flag what to order and how much.
    needs: isTfs
      ? scope.map((it) => ({
          itemId: it.id,
          qty: needValues[it.id] ?? 0,
          viaVoice: voiceIds.has(it.id),
        }))
      : null,
    freezerTemps: showFreezerCheck
      ? business.freezers.map((f) => {
          const raw = (temps[f] ?? "").trim();
          const v = raw === "" ? null : Number(raw);
          return {
            freezer: f,
            tempC: v != null && Number.isFinite(v) ? v : null,
          };
        })
      : [],
  });
  const finishCheck = () => {
    const payload = buildFinishPayload();
    const opId = mintOpId();
    const clearCheck = () => {
      setRecountOpenItemId(null);
      setCounts({});
      setNeeds(null);
      setVoiceIds(new Set());
      setTemps({});
      setFinishError(null);
      // A finished weekly check clears the weekly scope; the
      // snapshots it writes move the proposal forward.
      setWeeklyIds(null);
    };
    const queueIt = () => {
      enqueueOutbox({
        id: opId,
        kind: "bitCheck",
        businessId: payload.businessId,
        counterName: payload.counterName,
        zoneFilter: payload.zoneFilter,
        itemIds: payload.itemIds,
        counts: payload.counts,
        needs: payload.needs,
        freezerTemps: payload.freezerTemps,
        label: isTfs
          ? `Inventory check at ${business.name} — order needs`
          : `Inventory check at ${business.name} — ${payload.counts.length} items counted`,
      });
      clearCheck();
      setCheckSavedNote(true);
    };
    if (navigator.onLine === false || outboxPendingCount() > 0) {
      queueIt();
      return;
    }
    setFinishBusy(true);
    void api
      .finishBitRound({ ...payload, clientOpId: opId })
      .then((res) => {
        setSummary(res);
        setSummaryShift(isTfs ? shift : null);
        clearCheck();
        // The requisition review pop-up opens the moment the
        // check finishes: the draft is the amounts the check
        // just flagged as needed, at exactly those quantities,
        // built exactly the way the Requisition tab builds it.
        // No draft — nothing flagged — no pop-up.
        if (isTfs) {
          const lines = buildReqNeedLines(
            items,
            res.neededItems,
            resubmittedLines,
            draftExtras,
          ).filter((l) => l.qty >= 1);
          if (lines.length > 0) setReviewLines(lines);
        }
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
        void queryClient.invalidateQueries({ queryKey: ["bit-weekly"] });
      })
      .catch(() => queueIt())
      .finally(() => setFinishBusy(false));
  };

  // The in-progress check draft (offline counting, 2026-11-27
  // build): while a check is being walked, every count, need,
  // temperature and the counter identity persist on the device
  // as they're entered — the count is on the device the moment
  // it's tapped — and come back if the app closes or reloads
  // mid-check. Keyed by business and by the day being checked
  // (the calendar day for TFS, the open check otherwise). A
  // requisition-day edit (enterDayRequest) is server-backed
  // already, so it neither reads nor writes a draft.
  const draftDayKey = enteredDay ? dayKeyInZone(enteredDay) : "open";
  const checkDraftKey = `hitbit-bit-check-draft-v1-${business.id}-${draftDayKey}`;
  const checkDraftActive = enterDayRequest == null;
  const restoredDraftKey = useRef<string | null>(null);
  useEffect(() => {
    if (!checkDraftActive) return;
    if (restoredDraftKey.current === checkDraftKey) return;
    restoredDraftKey.current = checkDraftKey;
    try {
      const raw = window.localStorage.getItem(checkDraftKey);
      if (!raw) return;
      const d = JSON.parse(raw) as {
        counts?: Record<number, number>;
        needs?: Record<number, number> | null;
        temps?: Record<string, string>;
        counterName?: string;
        shift?: string;
        weeklyIds?: number[] | null;
        addedIds?: number[];
        voiceIds?: number[];
      };
      setCounts(d.counts ?? {});
      setNeeds(d.needs ?? null);
      setTemps(d.temps ?? {});
      if (typeof d.counterName === "string")
        setCounterName(d.counterName);
      if (typeof d.shift === "string") setShift(d.shift);
      setWeeklyIds(d.weeklyIds ?? null);
      setAddedIds(d.addedIds ?? []);
      setVoiceIds(new Set(d.voiceIds ?? []));
    } catch {
      // An unreadable draft is simply no draft.
    }
  }, [checkDraftKey, checkDraftActive]);
  useEffect(() => {
    if (!checkDraftActive) return;
    // Never overwrite a stored draft before it was restored.
    if (restoredDraftKey.current !== checkDraftKey) return;
    try {
      window.localStorage.setItem(
        checkDraftKey,
        JSON.stringify({
          counts,
          needs,
          temps,
          counterName,
          shift,
          weeklyIds,
          addedIds,
          voiceIds: [...voiceIds],
        }),
      );
    } catch {
      // Storage unavailable: the check still works this session.
    }
  }, [
    checkDraftActive,
    checkDraftKey,
    counts,
    needs,
    temps,
    counterName,
    shift,
    weeklyIds,
    addedIds,
    voiceIds,
  ]);

  function setCount(id: number, value: number) {
    setCounts((prev) => ({
      ...prev,
      [id]: Math.max(
        0,
        fractional ? Math.round(value * 10) / 10 : Math.floor(value),
      ),
    }));
  }

  function commitEdit(id: number) {
    if (!editing) return;
    const v = Number(editing.text);
    if (editing.text.trim() !== "" && Number.isFinite(v)) {
      // TFS boxes hold the amount needed; everyone else's hold
      // a count.
      const it = items.find((x) => x.id === id);
      const wasEntered = it ? enteredFor(it) : false;
      if (isTfs) setNeed(id, v);
      else setCount(id, v);
      // A hand-typed value is a manual entry, even on an item
      // a voice update set earlier.
      markVoiceEntered(id, false);
      // Typing the amount for a search result selects it the
      // same way the steppers do (see checkItemRow): the
      // search depopulates so the next search starts at once.
      if (it && searching && !wasEntered && (isTfs ? v > 0 : true))
        selectFromSearch(it);
    }
    setEditing(null);
  }

  // One check row (Beta 0.51: shared by the category walk and
  // the live search results, so an in-scope item counts the
  // same way wherever it is found).
  function checkItemRow(
    it: BitItem,
    plainName = false,
    fromSearch = false,
  ) {
    // TFS rows hold the amount needed for the order;
    // everyone else's hold a count (Beta 0.24).
    const counted = isTfs ? needValues[it.id] : counts[it.id];
    const isCounted =
      counted != null && (!isTfs || counted > 0);
    const applyEntered = (v: number) => {
      const wasEntered = isTfs
        ? (needValues[it.id] ?? 0) > 0
        : counts[it.id] != null;
      if (isTfs) setNeed(it.id, v);
      else setCount(it.id, v);
      // The steppers are manual entries: they clear any
      // voice-entry mark the item was carrying.
      markVoiceEntered(it.id, false);
      // Counting a search result selects it into the check
      // (Derek's request): the first entry from the dropdown
      // depopulates the search bar so the next search can
      // start at once, and the view lands on the item's row
      // in the check, where counting continues.
      if (fromSearch && !wasEntered && (isTfs ? v > 0 : true))
        selectFromSearch(it);
    };
    return (
      <SwipeToDeleteRow
        key={it.id}
        itemName={it.name}
        onDelete={() => removeFromCheck(it)}
      >
      <div
        data-check-row={it.id}
        className="flex items-center gap-2.5 rounded-3xl px-3 py-2"
        style={{
          opacity: isCounted ? 0.75 : 1,
          backgroundColor: "var(--surface-alt)",
        }}
      >
        {/* Template item card (template-led rebuild, Derek,
            2026-11-27): the counting row rides in the
            template's item-card shape, led by the item's
            category chip — the same card the Inventory tab's
            rows wear. The counting controls inside it are
            unchanged. */}
        <BitCatChip
          color={catColor(business.colors, groupOf(it))}
          name={groupOf(it)}
        />
        <div className="min-w-0 flex-1">
          {/* Item name sized to the width its row box gives
              it (the space beside the steppers), growing up
              to 18px at most (a bit under the category font size) and
              shrinking to fit in full — Derek's request, same
              as the Inventory tab rows. In the search-results
              dropdown the name instead renders at ONE plain
              fixed size (plainName): the fit-to-width scaling
              made neighbouring results jump between sizes —
              big, small, tiny — which Derek found hard to
              read, so the dropdown's names all sit at the same
              15px semibold and wrap when long, over the same
              small muted section · unit line as every other
              row. */}
          <div className="flex min-w-0 items-start gap-1">
            <div className="min-w-0 flex-1">
              {plainName ? (
                <span className="block text-[15px] font-semibold leading-snug text-[var(--text)]">
                  {it.name}
                </span>
              ) : (
                <FitItemName text={it.name} />
              )}
            </div>
            <TagChips tags={it.tags} />
          </div>
          {/* Compact row (Derek's request): the item row
              itself decides the row's height — the Edit sits
              right beside the section · unit line on the same
              line, and the small text controls drop the 48px
              height floor (min-h-0) so nothing stretches the
              row past its own content. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <p className="text-xs text-[var(--dim)]">
              {groupOf(it)} · {it.unit}
            </p>
            <button
              type="button"
              aria-label={`Edit ${it.name}`}
              className="min-h-0 px-1 text-xs font-bold"
              style={{ color: "var(--accent)" }}
              onClick={() => setEditPopupItem(it)}
            >
              Edit
            </button>
            {!isTfs && (
              <button
                type="button"
                className="min-h-0 px-1 text-xs font-bold"
                style={{ color: "var(--accent)" }}
                onClick={() => {
                  const wasEntered = counts[it.id] != null;
                  setCount(it.id, it.onHand);
                  markVoiceEntered(it.id, false);
                  if (fromSearch && !wasEntered) selectFromSearch(it);
                }}
              >
                Matches book count
              </button>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label={`${isTfs ? "Decrease amount needed for" : "Decrease count for"} ${it.name}`}
            // Compact steppers (Derek's request): the tabs
            // fit the item row instead of sizing it — 36px
            // visible, with the .hit24 overlay keeping the
            // tappable area at the 48px standard.
            className="hit24 h-9 w-9 min-h-0 shrink-0 rounded-full text-base font-bold"
            style={{ backgroundColor: "var(--surface-alt)" }}
            disabled={!isCounted || counted <= 0}
            onClick={() => applyEntered((counted ?? 0) - 1)}
          >
            −
          </button>
          {editing?.id === it.id ? (
            <input
              {...FIELDS.finishBitRound.counts.counted}
              type="number"
              step={fractional ? 0.1 : 1}
              autoFocus
              aria-label={`${isTfs ? "Exact amount needed for" : "Exact count for"} ${it.name}`}
              value={editing.text}
              onChange={(e) =>
                setEditing({ id: it.id, text: e.target.value })
              }
              onBlur={() => commitEdit(it.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitEdit(it.id);
              }}
              className="min-h-0 w-14 rounded-lg border px-1 py-1 text-center text-sm font-bold"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--surface)",
              }}
            />
          ) : (
            <button
              type="button"
              aria-label={`${isTfs ? "Enter amount needed for" : "Enter count for"} ${it.name}`}
              className="min-h-0 min-w-14 rounded-lg px-2 py-1 text-center text-sm font-bold"
              style={{
                backgroundColor: isCounted
                  ? "var(--ok-bg)"
                  : "var(--unknown-bg)",
                color: isCounted
                  ? "var(--ok-text)"
                  : "var(--unknown-text)",
              }}
              onClick={() =>
                setEditing({
                  id: it.id,
                  text: isCounted ? String(counted) : "",
                })
              }
            >
              {isCounted
                ? fmtCount(counted)
                : isTfs
                  ? "Need"
                  : "Count"}
            </button>
          )}
          <button
            type="button"
            aria-label={`${isTfs ? "Increase amount needed for" : "Increase count for"} ${it.name}`}
            className="hit24 h-9 w-9 min-h-0 shrink-0 rounded-full text-base font-bold"
            style={{ backgroundColor: "var(--surface-alt)" }}
            onClick={() => applyEntered((counted ?? 0) + 1)}
          >
            +
          </button>
        </div>
      </div>
      </SwipeToDeleteRow>
    );
  }

  // Requisition days (SOG F-SUPP "Supplies and Ordering"):
  // the Duty Officer takes the Fire Station Supply Inventory
  // on the Sunday shift, and ordering Sundays alternate by
  // Command — East and South order on the 1st and 3rd
  // Sundays of the month, North and West on the 2nd and 4th.
  // A division recorded with its command named ("East
  // Command") picks its pair from the name; no command named
  // falls back to the 1st-and-3rd pair — this requisition
  // flow is Station 226's, and 226 is East Command.
  const divisionText = (business.division ?? "").toLowerCase();
  const secondFourthSundays = /\b(north|west)\b/.test(divisionText);
  function isRequisitionDay(d: Date): boolean {
    if (d.getDay() !== 0) return false;
    const nthSunday = Math.ceil(d.getDate() / 7);
    return secondFourthSundays
      ? nthSunday === 2 || nthSunday === 4
      : nthSunday === 1 || nthSunday === 3;
  }
  // Done days (Derek's rule): the calendar's green ✓ marks
  // a day only when a requisition was actually SENT for it —
  // sent to populate the filled form (the review pop-up's
  // "Approve & save form" after a check is finished) or sent
  // from the Requisition tab. Both write a requisition with a
  // sent stamp, and every sent requisition is on file as the
  // outstanding one or in the closed history, so the Done
  // days are exactly those requisitions' sent days. A
  // finished check alone does NOT mark the day: if the day's
  // items were deleted completely, or the review pop-up was
  // answered "Not yet", nothing was sent and the day stays
  // unmarked, however the check itself ended.
  const doneDayKeys = new Set<string>();
  // The shift that sent each Done day's requisition, for the
  // calendar's shift colour coding (Derek's refinement): a
  // completed requisition's day highlights in its shift's
  // colour — on a recommended requisition day and on any
  // other day alike. Only recorded shifts colour a day; a
  // requisition with no shift recorded leaves the day's
  // plain green ✓ uncoloured, and no future day's working
  // shift is projected (the app holds no rotation to
  // project from).
  const doneShiftByDay = new Map<string, string>();
  for (const req of [requisition, ...requisitionHistory]) {
    if (!req) continue;
    const d = new Date(req.sentAt);
    if (!Number.isNaN(d.getTime())) {
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      doneDayKeys.add(key);
      if (req.shift?.trim()) doneShiftByDay.set(key, req.shift.trim());
    }
  }
  const dayKey = (d: Date) =>
    `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  // Entering a day from outside the tab (the Requisitions
  // tab's Edit button on a saved requisition, Derek,
  // 2026-11-19): land in Inventory Checks on that
  // requisition's day, the calendar paged to its month for
  // the way back, with ONLY the requisition that was picked
  // populated in the check — its lines in the editing area,
  // its saved-form panel alone above — never the day's other
  // saved requisitions stacked over the editing area.
  const enterNonceRef = useRef(0);
  useEffect(() => {
    if (!enterDayRequest) return;
    if (enterDayRequest.nonce === enterNonceRef.current) return;
    enterNonceRef.current = enterDayRequest.nonce;
    const d = enterDayRequest.day;
    setEnteredDay(d);
    setCalMonth({ y: d.getFullYear(), m: d.getMonth() });
    setCounts({});
    setNeeds(null);
    setAddedIds([]);
    setSummary(null);
    setSummaryShift(null);
    setFinishError(null);
    setFinishingCheck(false);
    setCheckSavedNote(false);
    setSearch("");
    setSearchSubmittedFor(null);
    setNewReqOpen(false);
    setEditingReqId(null);
    // Entering through a requisition's Edit button IS going
    // through the edit — the day opens unlocked, populated
    // with that requisition alone.
    const reqId = enterDayRequest.requisitionId ?? null;
    const req =
      reqId != null
        ? [requisition, ...requisitionHistory].find(
            (r): r is BitRequisition => !!r && r.id === reqId,
          )
        : undefined;
    if (req) {
      beginEditRequisition(req);
    } else {
      setDayEditUnlocked(true);
    }
    // Land on the day view itself: the editing area for the
    // chosen requisition is the first thing on screen.
    requestAnimationFrame(() => {
      dayRootRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enterDayRequest]);

  // The tab starts on the requisition-day calendar (TFS
  // only): a month grid — a fixed six rows, neighbour-month
  // days spilling in at both ends like the Meal Planner's
  // month calendar — where every day is a button —
  // picking one goes straight into the check below, opened
  // fresh for that day. Requisition days carry REQ DAY under
  // the date number and a border in the working shift's
  // colour; a day a requisition was sent for adds just a
  // green ✓ (beside REQ DAY, or alone under the number on an
  // off-schedule day, whose border takes the completing
  // shift's colour). Today's square wears the colour of
  // the shift on duty today (from the rotation) as its one
  // full-perimeter border; with no rotation entered it
  // wears the shared template's marker instead — the filled
  // accent circle on the date number, as in the Meal
  // Planner. The whole calendar — header, weekday row,
  // grid and day boxes — follows the Meal Planner month
  // calendar's template exactly (Derek, 2026-11-22).
  if (isTfs && !enteredDay) {
    const { y: calYear, m: calMon } = calMonth;
    // Six rows of seven, always (Derek, 2026-11-19 — the
    // Meal Planner month calendar's layout): the grid starts
    // on the Sunday on or before the 1st and runs a fixed 42
    // days, so the previous month's last days and the next
    // month's first days fill the first and last rows instead
    // of leaving blanks, and the grid's height never changes
    // from month to month. Spill-over days are real days in
    // every way — tappable into their check, shift-colour
    // borders, REQ DAY labels where they fall — drawn dimmed
    // like the Meal Planner's neighbour-month days.
    const gridStart = new Date(
      calYear,
      calMon,
      1 - new Date(calYear, calMon, 1).getDay(),
    );
    const cells: { date: Date; inMonth: boolean }[] = Array.from(
      { length: 42 },
      (_, i) => {
        const date = new Date(
          gridStart.getFullYear(),
          gridStart.getMonth(),
          gridStart.getDate() + i,
        );
        return { date, inMonth: date.getMonth() === calMon };
      },
    );
    // "Today" is the app's configured time zone's today
    // (dateFormat.ts — the one app-wide clock, default
    // America/Toronto), never the device's own date. The cell
    // dates are calendar dates built from parts, so their
    // local part getters name the cell's own day; comparing
    // them against the zone's today key is calendar math.
    const [zoneYear = 0, zoneMonth = 1, zoneDay = 1] = todayKeyInZone()
      .split("-")
      .map(Number);
    const isToday = (d: Date) =>
      d.getFullYear() === zoneYear &&
      d.getMonth() === zoneMonth - 1 &&
      d.getDate() === zoneDay;
    // Calendar title: the FULL month name and year
    // ("November 2026"). The calendar's structure is the
    // shared HIT/BIT template, but the title format differs
    // by side at Derek's direction (2026-11-22): HIT's Meal
    // Planner uses the short "NOV/26" format, enlarged; BIT
    // keeps the full month word — there is room for it here.
    const monthTitle = new Date(calYear, calMon, 1).toLocaleDateString(
      "en-CA",
      { month: "long", year: "numeric" },
    );
    const pageMonth = (delta: number) =>
      setCalMonth(({ y, m }) => {
        const t = m + delta;
        return { y: y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 };
      });
    return (
      <div className="flex flex-col gap-2 pt-2">
        <p className="text-sm font-semibold text-[var(--dim)]">
          {lastCountedLabel(rounds[0]?.createdAt ?? null)}
        </p>
        {/* Template-led rebuild (Derek, 2026-11-27): the whole
            calendar — header, SOG blurb, grid and shift legend —
            now sits inside one of the template's big borderless
            cards, the slot the Statistics screen's chart card
            fills, and its pager buttons take the chart card's
            circular-arrow form. The calendar's own structure
            and cell layout are untouched (the shared HIT/BIT
            calendar template and Derek's cell spec stand). */}
        <div
          className="flex flex-col gap-2 rounded-3xl p-3.5"
          style={{ backgroundColor: "var(--surface)" }}
        >
        {/* Calendar header — the SAME template as the HIT
            Meal Planner month calendar (Derek, 2026-11-22: the
            calendar template is identical between BIT and HIT):
            the [‹] Title [›] group on the left, a Today button
            on the right of the same row. BIT has no week view,
            so the Meal Planner's Month/Week toggle slot is a
            plain spacer here. */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => pageMonth(-1)}
              className="hit24 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl leading-none text-[var(--text)]"
              style={{ backgroundColor: "var(--surface-alt)" }}
            >
              ‹
            </button>
            <h3 className="whitespace-nowrap text-[15px] font-bold leading-tight text-[var(--text)]">
              {monthTitle}
            </h3>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => pageMonth(1)}
              className="hit24 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl leading-none text-[var(--text)]"
              style={{ backgroundColor: "var(--surface-alt)" }}
            >
              ›
            </button>
          </div>
          <div className="min-w-0 flex-1" />
          <button
            type="button"
            onClick={() => {
              const t = new Date();
              setCalMonth({ y: t.getFullYear(), m: t.getMonth() });
            }}
            className="shrink-0 rounded-full px-4 py-2 text-[13px] font-bold text-[var(--text)]"
            style={{ backgroundColor: "var(--surface-alt)" }}
          >
            Today
          </button>
        </div>
        <p className="text-xs text-[var(--dim)]">
          Requisition days are the{" "}
          {secondFourthSundays ? "2nd and 4th" : "1st and 3rd"}{" "}
          Sundays of the month — the SOG has the Duty Officer
          take the supply inventory on the Sunday shift.{" "}
          {/* The SOG code, stated with a link to the SOG
              (Derek's requests): when the business has an SOG
              uploaded (Settings → Business → Specifics), the
              link is the connector to that uploaded document
              and opens it right under this blurb, so it can be
              followed without leaving the calendar. With no
              SOG uploaded, the link goes to the SOG on the
              Union website: it lands on the Union's Member
              Resources page, where the SOGs live — signed in,
              a member reaches the SOG from there; signed out,
              the site asks for sign-in first and carries on to
              the resources after. That one opens in a new tab. */}
          {business.sog ? (
            <button
              type="button"
              aria-expanded={sogOpen}
              onClick={() => setSogOpen((o) => !o)}
              className="min-h-0 font-bold underline"
              style={{ color: "var(--accent)" }}
            >
              SOG F-SUPP — Supplies and Ordering
            </button>
          ) : (
            <a
              href="https://www.torontofirefighters.org/member-resources/"
              target="_blank"
              rel="noreferrer"
              className="font-bold underline"
              style={{ color: "var(--accent)" }}
            >
              SOG F-SUPP — Supplies and Ordering
            </a>
          )}
        </p>
        {sogOpen && business.sog && (
          <div className="flex flex-col gap-1">
            <SogDocumentView sog={business.sog} />
            <p className="text-xs text-[var(--dim)]">
              {business.sog.name}
              {business.sog.uploadedAt
                ? ` · Uploaded ${fmtDateDMY(business.sog.uploadedAt)}`
                : ""}
            </p>
          </div>
        )}
        <div
          role="group"
          aria-label={`Requisition calendar for ${monthTitle}`}
        >
          {/* Weekday header row and row-by-row grid — the
              Meal Planner month calendar's template, verbatim:
              a separate header row, then six rows of seven in
              a flex column. */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-[var(--dim)]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
              (w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ),
            )}
          </div>
          <div className="mt-1 flex flex-col gap-1">
            {Array.from({ length: 6 }, (_, r) =>
              cells.slice(r * 7, r * 7 + 7),
            ).map((row, ri) => (
              <div key={ri} className="grid grid-cols-7 gap-1">
                {row.map(({ date: d, inMonth }) => {
            const done = doneDayKeys.has(dayKey(d));
            const doneShift = doneShiftByDay.get(dayKey(d));
            const doneColors = shiftColorVars(doneShift);
            const today = isToday(d);
            const reqDay = isRequisitionDay(d);
            // The shift on duty (Derek, 2026-11-19): with a
            // shift rotation entered, a requisition day with
            // no requisition yet takes the colour of the shift
            // the rotation puts on duty that day (its border,
            // below). A completed day keeps its recorded
            // shift's colour (doneShift above) — the recorded
            // fact wins over the projection.
            const rotationShift =
              reqDay && !done
                ? shiftOnDuty(business.shiftRotation, d)
                : null;
            // A 12- or 8-hour rotation's day names several
            // crews ("day/night", "morning/afternoon/night"):
            // the cell's border colours by the first crew (the
            // day / morning crew); no crew is named in the cell
            // itself — the aria label spells the crews out and
            // the legend under the calendar maps the colours.
            const rotationCrews = rotationShift
              ? rotationShift.split("/")
              : [];
            const rotationColors = shiftColorVars(rotationCrews[0]);
            // Today's own shift (Derek, 2026-11-19): with a
            // rotation entered, today wears the colour of
            // the shift on duty TODAY as its border — the
            // full-perimeter border below, exactly like a
            // requisition day's — whatever kind of day today
            // is. (On the verified 28-day rotation, Thu
            // Nov 19 2026 is a D day, so today's border is
            // D's yellow.) The day/morning crew colours the
            // border when the rotation names several crews.
            const todayShift = today
              ? shiftOnDuty(business.shiftRotation, d)
              : null;
            const todayColors = shiftColorVars(
              todayShift ? (todayShift.split("/")[0] ?? null) : null,
            );
            // Whether the cell's border (style below) carries
            // a shift colour: a completed day in its
            // completing shift's colour, a requisition day
            // in the working shift's colour from the rotation,
            // or today in today's shift colour.
            const hasShiftBorder = Boolean(
              (done && doneColors) ||
                (reqDay && rotationColors) ||
                (today && todayColors),
            );
            const rotationAria =
              rotationShift == null
                ? ""
                : rotationCrews.length === 3
                  ? `, morning shift ${rotationCrews[0]}, afternoon shift ${rotationCrews[1]} and night shift ${rotationCrews[2]} on duty`
                  : rotationCrews.length === 2
                    ? `, day shift ${rotationCrews[0]} and night shift ${rotationCrews[1]} on duty`
                    : `, Shift ${rotationShift} on duty`;
            const dayLabel = d.toLocaleDateString("en-CA", {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            });
            // Every day opens its check the same way a
            // requisition day does (Derek's fix): a check or
            // requisition can land on any day — e.g. the 19th
            // tapped by mistake instead of the 15th — and must
            // stay reachable to review or take off. The cell
            // SHELL is the Meal Planner month calendar's cell,
            // verbatim (Derek, 2026-11-22: one calendar
            // template for both sides): a fixed-height bordered
            // surface box, the date number at the top left, and
            // today marked by the filled accent circle on the
            // number when nothing else marks it. Inside that
            // shell the BIT content keeps Derek's final layout
            // (2026-11-19): REQ DAY under the number on
            // suggested requisition days only, and — when a
            // requisition was actually sent that day — just a
            // green ✓, beside REQ DAY on a requisition day or
            // alone under the number on an off-schedule day; no
            // "Done" word and no shift name anywhere in the
            // cell. The shift colour-coding rides on the cell's
            // BORDER (see the style below); the legend under
            // the calendar maps colours to shifts. Other days
            // are plain buttons.
            return (
              <button
                key={dayKey(d)}
                type="button"
                aria-label={`Start the inventory check for ${dayLabel}${reqDay ? " — requisition day" : ""}${rotationAria}${done ? `, a requisition was sent that day${doneShift ? ` by Shift ${doneShift}` : ""}` : ""}`}
                onClick={() => {
                  setEnteredDay(d);
                  setCounts({});
                  setNeeds(null);
                  setAddedIds([]);
                  setSummary(null);
                  setSummaryShift(null);
                  setFinishError(null);
                  setFinishingCheck(false);
                  setCheckSavedNote(false);
                  setSearch("");
                  setSearchSubmittedFor(null);
                  setNewReqOpen(false);
                  setDayEditUnlocked(false);
                  setEditingReqId(null);
                }}
                className={`flex h-[64px] flex-col items-stretch overflow-hidden rounded-[var(--radius)] border bg-[var(--surface)] p-1 text-left text-[var(--text)] sm:h-[84px] sm:p-1.5 ${inMonth ? "" : "opacity-45"}`}
                style={{
                  // The shift colour-coding rides on the
                  // BORDER (Derek's final layout, 2026-11-19):
                  // no shift name is written in the cell — the
                  // legend under the calendar maps colours to
                  // shifts. A completed day's border takes the
                  // completing shift's colour (requisition day
                  // or off-schedule alike); a requisition day
                  // not yet done takes the working shift's
                  // colour from the entered rotation, or the
                  // plain accent border when no rotation colour
                  // applies. Today's square takes today's
                  // on-duty shift colour the same way (the
                  // todayColors branch), whatever kind of day
                  // today is. A plain day takes the template's
                  // standard border colour.
                  border:
                    done && doneColors
                      ? `2px solid ${doneColors.fg}`
                      : reqDay && rotationColors
                        ? `2px solid ${rotationColors.fg}`
                        : today && todayColors
                          ? `2px solid ${todayColors.fg}`
                          : reqDay
                            ? "1px solid var(--accent)"
                            : "1px solid var(--border)",
                  fontWeight: reqDay ? 700 : undefined,
                  // Today (Derek, 2026-11-19): one marker
                  // only. When today's border carries a shift
                  // colour — its completing shift's, its
                  // requisition shift's, or simply the shift
                  // on duty today under the rotation — that
                  // colour IS today's marker: the full
                  // perimeter of the square, the same border
                  // a requisition day wears, never a second
                  // ring around it. A today with no shift
                  // colour at all (no rotation entered) takes
                  // the template's marker instead: the filled
                  // accent circle on the date number, exactly
                  // as the Meal Planner marks today (see the
                  // number row below).
                }}
              >
                <span className="flex items-start justify-between">
                  <span
                    className={`text-sm font-medium ${
                      today && !hasShiftBorder
                        ? "flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-text)]"
                        : ""
                    }`}
                  >
                    {d.getDate()}
                  </span>
                </span>
                {reqDay ? (
                  // Legibility floor (12px helper text): REQ DAY
                  // and its done ✓ render at a full 12px. The
                  // label reclaims the cell's horizontal padding
                  // (-mx-1 / sm:-mx-1.5) so it keeps its whole
                  // width with tight letter tracking, and the
                  // template cell's fixed height leaves the 12px
                  // line room under the day number without
                  // clipping at phone width.
                  <span
                    aria-hidden="true"
                    className="-mx-1 mt-1 text-center font-bold whitespace-nowrap sm:-mx-1.5"
                    style={{
                      fontSize: 12,
                      lineHeight: 1.1,
                      letterSpacing: "-0.08em",
                    }}
                  >
                    REQ DAY
                    {done ? (
                      <span style={{ color: "var(--ok-text)" }}>
                        {" "}
                        ✓
                      </span>
                    ) : null}
                  </span>
                ) : done ? (
                  <span
                    aria-hidden="true"
                    className="mt-1 text-center font-bold"
                    style={{
                      fontSize: 12,
                      lineHeight: 1.1,
                      color: "var(--ok-text)",
                    }}
                  >
                    ✓
                  </span>
                ) : null}
              </button>
            );
                })}
              </div>
            ))}
          </div>
        </div>
        {/* Shift colour legend (Derek's request): a swatch
            per shift under the calendar, so a completed
            requisition's day colour reads at a glance. The
            swatches are filled letter chips in the shift's
            own bg/fg pairing — the same colour coding as
            the HIT Meal Planner calendar's meal legend
            (Derek, 2026-11-26) — with the shift's full name
            beside each chip, so colour is never the only
            signal. (The chips were border-only rings in the
            shift's fg colour until this change; the calendar
            day squares themselves keep their border-only
            colour coding.) (The old explanatory text block
            under the calendar, removed at Derek's direction
            earlier, stays removed — this legend is a
            separate, requested element.) */}
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1"
          role="group"
          aria-label="Shift colour legend"
        >
          <span className="text-xs font-bold text-[var(--dim)]">
            Shifts:
          </span>
          {(["A", "B", "C", "D"] as const).map((s) => {
            const colors = shiftColorVars(s);
            return (
              <span key={s} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="flex shrink-0 items-center justify-center rounded leading-none font-extrabold"
                  style={{
                    backgroundColor: colors?.bg ?? "var(--surface-alt)",
                    color: colors?.fg ?? "var(--text)",
                    fontSize: 10,
                    width: 15,
                    height: 15,
                  }}
                >
                  {s}
                </span>
                <span className="text-xs font-bold">Shift {s}</span>
              </span>
            );
          })}
        </div>
        {/* The full BIT legend beneath the calendar
            (Derek, 2026-11-28; trimmed at Derek's legend
            review, 2026-12-07): the same collapsible
            colour-key card — Categories, Stock, Checks,
            Requisitions — so the colours on this screen read
            from the calendar itself. Its Shifts group is NOT
            shown here anymore: the dedicated shift-colour row
            directly above already maps the shift colours, and
            the card repeating them was the redundancy Derek
            flagged. This calendar placement is now the legend's
            only home — the copy that sat under the home
            counters (and so at the top of every tab) was
            removed the same day. */}
        <BitLegendCard
          business={business}
          items={items}
          showShifts={false}
          idPrefix="bit-checks-calendar"
        />
        </div>
      </div>
    );
  }

  // Variance follow-through (Alpha 0.82): a reason saved from the
  // summary, or a submitted blind recount, updates the summary in
  // place so the nudge count, the variance list and the counted
  // items all reflect the round's new state.
  const applyReason = (itemId: number, reason: string | null) => {
    setSummary((s) =>
      s
        ? {
            ...s,
            countedItems: s.countedItems.map((ci) =>
              ci.itemId === itemId ? { ...ci, varianceReason: reason } : ci,
            ),
          }
        : s,
    );
  };
  const applyRecount = (
    itemId: number,
    newCounted: number,
    variances: RoundSummary["variances"],
    belowPar: RoundSummary["belowPar"],
  ) => {
    setSummary((s) =>
      s
        ? {
            ...s,
            variances,
            belowPar,
            countedItems: s.countedItems.map((ci) =>
              ci.itemId === itemId
                ? {
                    ...ci,
                    counted: newCounted,
                    recounted: true,
                    varianceReason: null,
                  }
                : ci,
            ),
          }
        : s,
    );
  };
  const unreasonedVariances = summary
    ? summary.countedItems.filter(
        (ci) => ci.counted !== ci.book && !ci.varianceReason,
      ).length
    : 0;

  // The Finish summary's counted items, grouped by category for
  // the par editors (Alpha 0.79).
  const countedGroups: {
    category: string;
    items: RoundSummary["countedItems"];
  }[] = [];
  if (summary) {
    const byCat = new Map<string, RoundSummary["countedItems"]>();
    for (const ci of summary.countedItems) {
      const list = byCat.get(ci.category);
      if (list) list.push(ci);
      else byCat.set(ci.category, [ci]);
    }
    for (const [category, list] of byCat)
      countedGroups.push({ category, items: list });
  }

  // The "New requisition" dropdown gate (Derek, 2026-11-19):
  // on a TFS day with no requisition done yet, the day view's
  // working area — the Shift selector, the search, Scan a
  // barcode, the counting panels and Finish — sits behind the
  // dropdown at the top of the working-area card, starting
  // collapsed.
  // The completed-day gate (Derek, 2026-11-19): a day that
  // already has a completed requisition form is not a fresh
  // check — adding items has to go through the edit of that
  // requisition form, so the working area stays hidden until
  // the day is unlocked by its Edit button (on the day's
  // saved-form panel above, or the same button in the
  // Requisitions tab, which enters the day unlocked). Every
  // non-TFS check shows the working area as before.
  const dayHasRequisition =
    isTfs && enteredDay ? doneDayKeys.has(dayKey(enteredDay)) : false;
  const gateCompletedDay = dayHasRequisition && !dayEditUnlocked;
  const gateNewReq = isTfs && !!enteredDay && !dayHasRequisition;
  const showWorkArea =
    !gateCompletedDay && (!gateNewReq || newReqOpen);
  // The entered day's sent requisitions that carry a saved
  // form — each gets its saved-form panel below, and the
  // panel's Edit button is what unlocks a completed day.
  // While one requisition is being edited (editingReqId),
  // only ITS panel shows (Derek, 2026-11-19): the day's other
  // saved requisitions no longer stack above the editing
  // area the edit opened.
  const daySavedFormReqs =
    isTfs && enteredDay
      ? [requisition, ...requisitionHistory].filter(
          (r): r is BitRequisition =>
            !!r &&
            !!r.hasSavedForm &&
            dayKey(new Date(r.sentAt)) === dayKey(enteredDay) &&
            (editingReqId == null || r.id === editingReqId),
        )
      : [];

  // The collapsed saved-form gate (Derek, 2026-11-19): while
  // the day's "Saved requisition form" section is collapsed,
  // the day offers no way to search for items — the Search
  // bar, the Scan a barcode block and the voice-search
  // microphone all stay hidden until the section is opened
  // again. What is already in the check — its items, their
  // steppers and Finish — stays exactly as it is; only
  // finding new items is gated. A day with no saved form has
  // nothing to collapse, so its search shows as before.
  const savedFormCollapsed =
    daySavedFormReqs.length > 0 && !savedFormsOpen;
  const showItemSearch = !savedFormCollapsed;

  // There is no "Start a new check" button anymore (Derek,
  // 2026-11-19, later the same day): the button that briefly
  // sat in the day view's header row — and its older copy in
  // the finished box — was redundant next to the "New
  // requisition" dropdown above the working area, which is
  // what opens a fresh check on a day with no requisition
  // sent yet. A completed day is re-entered through the Edit
  // button on its saved-form panel (or the same button in
  // the Requisitions tab), as before.

  return (
    <div ref={dayRootRef} className="flex flex-col gap-2 pt-2">
      {isTfs && enteredDay && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setEnteredDay(null);
              setEditingReqId(null);
            }}
            className="shrink-0 rounded-full px-3 py-1.5 text-sm font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
          >
            ← Calendar
          </button>
          <p className="min-w-0 text-right text-xs font-bold leading-tight">
            {isRequisitionDay(enteredDay)
              ? "Requisition day: "
              : "Check day: "}
            {enteredDay.toLocaleDateString("en-CA", {
              weekday: "long",
            })}{" "}
            {fmtDateDMY(enteredDay)}
          </p>
        </div>
      )}
      {/* Saved-form access from the day (Derek's request):
          a requisition sent on the entered day can be reached
          right here — the same preview / Download PDF / Send
          email / saved-place access as the Requisitions tab.
          Every saved form for the day sits under ONE
          collapsible "Saved requisition form" header (Derek,
          2026-11-19): the old per-panel "Saved requisition
          form — REQ…" title line is gone; each panel under
          the header is titled by its requisition number, date
          and shift, so several forms for one day stay
          tellable apart. Each panel swipes left to delete,
          exactly like the Requisitions tab's rows, and its
          Preview form button sits in the title row itself,
          sized to that row's text like the Edit pill (Derek,
          2026-11-19). */}
      {daySavedFormReqs.length > 0 && (
        <section
          aria-label="Saved requisition form"
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <button
            type="button"
            aria-expanded={savedFormsOpen}
            aria-label="Saved requisition form"
            onClick={() => setSavedFormsOpen((v) => !v)}
            className="flex w-full items-center gap-2 text-left"
          >
            <Chevron collapsed={!savedFormsOpen} />
            <span className="min-w-0 flex-1 text-base font-bold">
              Saved requisition form
            </span>
            <span className="shrink-0 text-xs font-bold text-[var(--dim)]">
              {savedFormsOpen ? "Hide" : "Show"}
            </span>
          </button>
          {savedFormMsg && (
            <p role="status" className="mt-1 text-xs font-semibold text-[var(--dim)]">
              {savedFormMsg}
            </p>
          )}
          {savedFormsOpen && (
            <div className="mt-2 flex flex-col gap-2">
              {daySavedFormReqs.map((req) => (
                <SwipeToDeleteRow
                  key={req.id}
                  itemName={`requisition ${req.reqNo}`}
                  deleteLabel={`Delete requisition ${req.reqNo}`}
                  onDelete={() => deleteSavedReq.mutate(req)}
                >
                  <div
                    className="rounded-3xl border p-4"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface)",
                    }}
                  >
                    <DayRequisitionFormPanel
                      business={business}
                      req={req}
                      onEdit={() => beginEditRequisition(req)}
                      titleSlot={
                        // No truncate: the line wraps inside its
                        // share of the row rather than ellipsizing
                        // — "Saved by Shift …" is the part that
                        // tells two same-day forms apart, so it
                        // must always stay readable beside the
                        // Preview form button.
                        <span className="block text-sm font-bold">
                          {req.reqNo} · {fmtDateDMY(req.sentAt)}
                          {req.shift
                            ? ` · Saved by Shift ${req.shift}`
                            : ""}
                          {editingReqId === req.id
                            ? " · Editing below"
                            : ""}
                        </span>
                      }
                    />
                  </div>
                </SwipeToDeleteRow>
              ))}
            </div>
          )}
        </section>
      )}
      {/* A completed day whose requisition carries no saved
          form has no form panel to hold the Edit button, so
          the unlock stands on its own here — the way into the
          day is still through the edit, never a fresh check. */}
      {gateCompletedDay && daySavedFormReqs.length === 0 && (
        <div
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <p className="text-sm font-bold">
            A requisition was already sent for this day.
          </p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            To add items, go through the edit of that requisition.
          </p>
          <button
            type="button"
            aria-label="Edit this day's requisition"
            onClick={() => {
              // Populate the editing area with this day's
              // requisition when the day holds exactly one —
              // the same single-requisition edit as its panel
              // would give; otherwise just unlock the day.
              const dayReqs = enteredDay
                ? [requisition, ...requisitionHistory].filter(
                    (r): r is BitRequisition =>
                      !!r &&
                      dayKey(new Date(r.sentAt)) ===
                        dayKey(enteredDay),
                  )
                : [];
              const only = dayReqs.length === 1 ? dayReqs[0] : undefined;
              if (only) beginEditRequisition(only);
              else setDayEditUnlocked(true);
            }}
            className={`${REQ_EDIT_BUTTON_CLASS} mt-2`}
            style={REQ_EDIT_BUTTON_STYLE}
          >
            Edit
          </button>
        </div>
      )}
      {/* Counted-last stamp (audit #16): the business's most
          recent finished check round — "Not counted yet" until
          the first real check is finished. */}
      <p className="text-sm font-semibold text-[var(--dim)]">
        {lastCountedLabel(rounds[0]?.createdAt ?? null)}
      </p>
      <div className="flex items-center justify-between gap-2">
        {business.usesRequisition ? (
          <p
            className="text-sm font-bold tracking-wide"
            style={{ color: "var(--accent)" }}
          >
            Fire Station Supply Inventory
          </p>
        ) : (
          <span />
        )}
        {/* The Trends button that sat here is gone (Derek,
            2026-12-07): that history lives in the Analytics
            header tab now, beside Inventory. */}
      </div>
      {/* The TFS "doesn't use par levels" explanation that
          stood here is removed (Derek's direction) — the
          no-par behaviour itself is unchanged. The par-based
          businesses keep their pointer to where pars live. */}
      {!isTfs && (
        <p>
          <BitInfoTextButton
            ariaLabel="About par levels"
            text="Par levels (your reorder thresholds) are set on the Finish summary after a check and in the Inventory tab — counting itself stays blind."
          />
        </p>
      )}
      {!isTfs && !weeklyIds && (
        <div
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <button
            type="button"
            aria-expanded={weeklyOpen}
            aria-label="This week's count"
            onClick={() => setWeeklyOpen((v) => !v)}
            className="flex w-full items-center gap-2 text-left"
          >
            <Chevron collapsed={!weeklyOpen} />
            <span className="min-w-0 flex-1 text-base font-bold">
              This week's count
              {weekly.data && weekly.data.due.length > 0
                ? ` - ${weekly.data.due.length} due`
                : ""}
            </span>
            <span className="shrink-0 text-xs font-bold text-[var(--dim)]">
              {weeklyOpen ? "Hide" : "Show"}
            </span>
          </button>
          {weeklyOpen && (
            <>
          <p className="mt-1">
            <BitInfoTextButton
              ariaLabel="About cycle counting"
              text="Cycle counting: busy or problem items (A) are due weekly, items with some activity (B) every 4 weeks, and quiet items (C) every 12 weeks — so a big inventory gets counted in small weekly sets instead of all at once."
            />
          </p>
          {weekly.isPending && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              Working out this week's count…
            </p>
          )}
          {weekly.isError && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-[var(--red)]"
            >
              This week's count couldn't load. Please try again.
            </p>
          )}
          {weekly.data && weekly.data.due.length === 0 && (
            <p className="mt-2 text-sm font-semibold">
              Nothing due this week
            </p>
          )}
          {weekly.data && weekly.data.due.length > 0 && (
            <>
              <ul className="mt-2 flex flex-col">
                {weekly.data.due.slice(0, 40).map((d) => (
                  <li
                    key={d.itemId}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b py-1.5 last:border-b-0"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <span className="min-w-0 text-sm font-semibold">
                      {d.name}
                    </span>
                    <span className="shrink-0 text-xs text-[var(--dim)]">
                      {d.neverCounted
                        ? `${d.cls} · ${d.intervalLabel} · due — never counted`
                        : `${d.cls} · ${d.intervalLabel}, last counted ${d.daysSinceLastCount} ${d.daysSinceLastCount === 1 ? "day" : "days"} ago`}
                    </span>
                  </li>
                ))}
              </ul>
              {weekly.data.due.length > 40 && (
                <p className="mt-1 text-xs text-[var(--dim)]">
                  …and {weekly.data.due.length - 40} more due this
                  week — all of them are in the count when you
                  start it.
                </p>
              )}
              <button
                type="button"
                className="mt-3 rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
                onClick={() => {
                  setWeeklyIds(
                    (weekly.data?.due ?? []).map((d) => d.itemId),
                  );
                  setCounts({});
                  setSummary(null);
                  setSummaryShift(null);
                  setFinishError(null);
                  setWeeklyOpen(false);
                }}
              >
                Start this week's count
              </button>
            </>
          )}
            </>
          )}
        </div>
      )}
      {summary && (
        <div
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--accent)",
            backgroundColor: "var(--surface)",
          }}
          role="status"
        >
          <h3 className="text-lg font-bold">Inventory check finished</h3>
          {isTfs ? (
            <p className="text-sm text-[var(--dim)]">
              Flagged {summary.counted} of {summary.total} for the
              order{summaryShift ? ` · Shift ${summaryShift}` : ""}{" "}
              · the amounts are saved on the order list.
            </p>
          ) : (
            <p className="text-sm text-[var(--dim)]">
              Counted {summary.counted} of {summary.total}
              {summaryShift ? ` · Shift ${summaryShift}` : ""} · counts
              written back to the inventory.
            </p>
          )}
          {showFreezerCheck && summary.freezerReadings.some((f) => f.alert) && (
            <p
              className="mt-2 rounded-lg px-3 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--red-soft)",
                color: "var(--red)",
              }}
            >
              🧊 Food-safety alert:{" "}
              {summary.freezerReadings
                .filter((f) => f.alert)
                .map((f) => `${f.freezer} at ${f.tempC}°C`)
                .join(", ")}{" "}
              — warmer than −18°C. Check the freezer and move stock if
              needed.
            </p>
          )}
          {isTfs ? (
            summary.neededItems.length > 0 ? (
              <div className="mt-2">
                <p className="text-sm font-bold">
                  On the order list ({summary.neededItems.length})
                </p>
                <ul className="mt-1 flex flex-col gap-1 text-sm">
                  {summary.neededItems.map((n) => (
                    <li
                      key={n.itemId}
                      className="flex flex-wrap justify-between gap-2 border-b pb-1.5 last:border-b-0"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <span className="min-w-0">
                        {n.name}{" "}
                        <span className="text-xs font-semibold text-[var(--dim)]">
                          ·{" "}
                          {n.entryMethod === "voice"
                            ? "Voice entry"
                            : "Manual entry"}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold">
                        {n.qty} {n.unit}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-2 text-sm">
                Nothing was flagged for the order in this check.
              </p>
            )
          ) : summary.variances.length > 0 ? (
            <div className="mt-2">
              <p className="text-sm font-bold">
                Variances ({summary.variances.length})
              </p>
              {unreasonedVariances > 0 && (
                <p
                  className="mt-0.5 text-xs font-semibold"
                  style={{ color: "var(--amber)" }}
                >
                  {unreasonedVariances} variance
                  {unreasonedVariances === 1 ? "" : "s"} without a
                  reason — tap one below if you know it. Optional;
                  nothing is blocked either way.
                </p>
              )}
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {summary.variances.map((v) => {
                  const ci = summary.countedItems.find(
                    (c) => c.name === v.item,
                  );
                  // Alpha 0.83: while this item's blind recount is
                  // open, its book and first counted values are
                  // masked here (and in the counted-items list
                  // below) so neither number is on screen.
                  const recounting =
                    ci != null && recountOpenItemId === ci.itemId;
                  return (
                    <li
                      key={v.item}
                      className="border-b pb-1.5 last:border-b-0"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="min-w-0">
                          {v.item}
                          {ci && (
                            <span className="text-xs font-semibold text-[var(--dim)]">
                              {" "}
                              ·{" "}
                              {ci.entryMethod === "voice"
                                ? "Voice entry"
                                : "Manual entry"}
                            </span>
                          )}
                        </span>
                        {recounting ? (
                          <span className="shrink-0 font-semibold text-[var(--dim)]">
                            variance — counts hidden during recount
                          </span>
                        ) : (
                          <span className="shrink-0 font-semibold">
                            book {fmtCount(v.book)} → counted{" "}
                            {fmtCount(v.counted)}{" "}
                            <span
                              style={{
                                color:
                                  v.counted - v.book < 0
                                    ? "var(--red)"
                                    : "var(--ok-text)",
                              }}
                            >
                              ({v.counted - v.book > 0 ? "+" : ""}
                              {fmtCount(v.counted - v.book)})
                            </span>
                          </span>
                        )}
                      </div>
                      {ci && (
                        <VarianceFollowUp
                          item={ci}
                          fractional={fractional}
                          recountOpen={recounting}
                          onRecountOpenChange={(open) =>
                            setRecountOpenItemId(open ? ci.itemId : null)
                          }
                          onReasonSaved={(reason) =>
                            applyReason(ci.itemId, reason)
                          }
                          onRecounted={(newCounted, variances, belowPar) =>
                            applyRecount(
                              ci.itemId,
                              newCounted,
                              variances,
                              belowPar,
                            )
                          }
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className="mt-2 text-sm">
              No variances — every count matched the book count.
            </p>
          )}
          {!isTfs && summary.countedItems.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-bold">
                Set par levels for this check
              </p>
              <p className="text-xs text-[var(--dim)]">
                Par is the threshold that puts an item on the{" "}
                {business.usesRequisition ? "Requisition" : "order list"}{" "}
                when a count lands at or below it. Set them here,
                with the real counts in front of you.
              </p>
              {countedGroups.map((g) => {
                const isOpen = summaryExpanded.has(g.category);
                return (
                <div key={g.category} className="mt-2">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-label={g.category}
                    onClick={() => toggleSummaryGroup(g.category)}
                    className="flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left"
                    style={{ backgroundColor: "var(--surface-alt)" }}
                  >
                    <Chevron collapsed={!isOpen} />
                    <BitCatChip
                      color={catColor(business.colors, g.category)}
                      name={g.category}
                    />
                    <span className="min-w-0 flex-1 truncate text-sm font-bold">
                      {g.category} - {g.items.length}
                    </span>
                  </button>
                  {isOpen && (
                  <div className="flex flex-col">
                    {g.items.map((ci) => {
                      // Alpha 0.83: while this item's blind recount
                      // is open above, hide its book/counted figures
                      // here too, and drop the "Par = counted"
                      // shortcut, whose label prints the counted
                      // value.
                      const recounting = recountOpenItemId === ci.itemId;
                      return (
                        <div
                          key={ci.itemId}
                          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5 last:border-b-0"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <div className="min-w-40 flex-1">
                            <p className="text-sm font-semibold leading-tight">
                              {ci.name}
                            </p>
                            <p className="text-xs text-[var(--dim)]">
                              {recounting
                                ? "counts hidden during recount"
                                : `book ${fmtCount(ci.book)} → counted ${fmtCount(ci.counted)}`}
                            </p>
                          </div>
                          <ParEditor
                            itemId={ci.itemId}
                            itemName={ci.name}
                            par={ci.par}
                            countedValue={
                              recounting ? undefined : ci.counted
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
          {!isTfs && summary.belowPar.length > 0 && (
            <p className="mt-2 text-sm">
              <strong>At or below par ({summary.belowPar.length}):</strong>{" "}
              {summary.belowPar.map((b) => b.name).join(", ")} —
              they&rsquo;re on the order list in the Suppliers
              section below.
            </p>
          )}
          {showFreezerCheck && summary.freezerReadings.length > 0 && (
            <p className="mt-1 text-sm text-[var(--dim)]">
              Freezer check:{" "}
              {summary.freezerReadings
                .map(
                  (f) =>
                    `${f.freezer} ${f.tempC == null ? "not recorded" : `${f.tempC}°C${f.alert ? " ⚠" : " ✓"}`}`,
                )
                .join(" · ")}
            </p>
          )}
        </div>
      )}
      {reviewMsg && (
        <p className="text-sm font-semibold" role="status">
          {reviewMsg}
        </p>
      )}
      {/* No add-to-list pop-up in Checks: picking a manifest
          item's "Add to list" expands the add card inside that
          item's own box — in the search dropdown, the barcode
          result card alike
          (listPopupItem names the item whose box is expanded;
          no par step for TFS). */}
      {reviewLines && (
        <ReqFormReviewPopup
          business={business}
          lines={reviewLines}
          shift={summaryShift ?? shift}
          editingRequisitionId={editingReqId}
          savedFillout={
            editingReqId != null
              ? ([requisition, ...requisitionHistory].find(
                  (r) => r && r.id === editingReqId,
                )?.formFillout ?? null)
              : null
          }
          onClose={() => setReviewLines(null)}
          onApproved={(reqNo) => {
            setReviewLines(null);
            setReviewMsg(
              `Requisition ${reqNo} sent — the filled form is saved. Open it any time from the Requisitions tab to download it or send it by email.`,
            );
            void queryClient.invalidateQueries({ queryKey: ["bit"] });
            void queryClient.invalidateQueries({
              queryKey: ["bit-req-saved-form", business.id],
            });
          }}
        />
      )}
      {/* Delete-the-whole-requisition confirmation (Derek's
          request): opened by the ✕ in the "In this check"
          panel; a pop-up at the top of the screen, like every
          pop-up in this app. Confirming runs clearWholeCheck. */}
      {clearAllOpen && (
        <VoiceUpdateTopPopup
          label={
            isTfs
              ? "Delete the whole requisition"
              : "Remove every item from this check"
          }
        >
          <div
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <p className="text-sm font-bold">
              {isTfs
                ? "Delete the whole requisition?"
                : "Remove every item from this check?"}
            </p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {isTfs
                ? "Every item in this check comes off the requisition list, and the list is cleared in the Requisition tab too. Items can be added again from a search."
                : "Every counted item leaves this check. Nothing is saved for them when the check is finished."}
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                aria-label="Cancel"
                onClick={() => setClearAllOpen(false)}
                className="rounded-full border px-4 py-2 text-sm font-bold"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                aria-label={
                  isTfs
                    ? "Confirm: delete the whole requisition"
                    : "Confirm: remove every item from this check"
                }
                disabled={clearOrderList.isPending}
                onClick={clearWholeCheck}
                className="rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--red)",
                  color: "#ffffff",
                }}
              >
                {isTfs ? "Delete requisition" : "Remove all"}
              </button>
            </div>
          </div>
        </VoiceUpdateTopPopup>
      )}

      <div
        className="rounded-3xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        {gateNewReq && (
          <div className="mb-1 flex items-center gap-1">
            <button
              type="button"
              aria-expanded={newReqOpen}
              aria-label="New requisition"
              onClick={() => setNewReqOpen((v) => !v)}
              className="flex min-w-0 items-center gap-2 text-left"
            >
              <Chevron collapsed={!newReqOpen} />
              <span className="text-base font-bold">
                New requisition
              </span>
            </button>
            {/* The walk-the-storage-areas guidance lives in
                an ⓘ beside this title (Derek, 2026-11-19) —
                removed in the 2026-11-22 header-ⓘ pass and
                restored the same day, that removal having been
                meant only for the top two HIT Shopping List
                section banners. */}
            <BitInfoTextButton
              text="Walk the storage areas and search or scan for each item to enter how many to order — order liberally. Use the steppers, or tap the box to type the amount. Finishing saves the list and builds the requisition from it."
              ariaLabel="About new requisition checks"
            />
            <button
              type="button"
              aria-expanded={newReqOpen}
              onClick={() => setNewReqOpen((v) => !v)}
              className="ml-auto shrink-0 text-xs font-bold text-[var(--dim)]"
            >
              {newReqOpen ? "Hide" : "Show"}
            </button>
          </div>
        )}
        {showWorkArea && (
          <>
        {weeklyIds && (
          <div
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2"
            style={{ backgroundColor: "var(--accent-soft)" }}
          >
            <p className="text-sm font-bold">
              This week's count — {weeklyIds.length} item
              {weeklyIds.length === 1 ? "" : "s"} due
            </p>
            <button
              type="button"
              className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
              style={{
                backgroundColor: "var(--surface)",
                color: "var(--text)",
              }}
              onClick={() => {
                setWeeklyIds(null);
                setCounts({});
              }}
            >
              Count everything instead
            </button>
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          {isTfs ? (
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-semibold text-[var(--dim)]">
                Shift
              </span>
              <div className="flex gap-1" role="group" aria-label="Shift">
                {["A", "B", "C", "D"].map((s) => {
                  const colors = shiftColorVars(s);
                  const selected = shift === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setShift(s)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-sm font-bold"
                      style={
                        selected && colors
                          ? {
                              backgroundColor: colors.bg,
                              color: colors.fg,
                              borderColor: colors.fg,
                            }
                          : {
                              borderColor: "var(--border)",
                              backgroundColor: "var(--surface)",
                              color: "var(--text)",
                            }
                      }
                    >
                      <span
                        aria-hidden="true"
                        className="shrink-0 rounded-full"
                        style={{
                          width: 8,
                          height: 8,
                          backgroundColor: colors?.fg,
                        }}
                      />
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              Who's counting?
              <input
                {...FIELDS.finishBitRound.counterName}
                value={counterName}
                onChange={(e) => setCounterName(e.target.value)}
                placeholder="Counter's name"
                className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
                autoComplete="off"
              />
            </label>
          )}
          {showItemSearch && (
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold text-[var(--dim)]">
              Search
            </span>
          {/* Search: the bar and the enter (right-arrow) button
              sit in the Shift row, in place of the removed
              Category dropdown (Derek's request), above the Scan
              a barcode dropdown. Typing — or dictating with the
              device keyboard's own microphone key — searches
              LIVE as the text lands (Beta 0.51): the results drop
              down under the bar as a floating dropdown (the same
              shape as the Inventory tab's search), over the
              check's walk list, which stays put underneath. The
              results are the FULL inventory (the Inventory tab's
              list and manifest), ranked by how many of the
              search's words each item matches, so they update on
              every keystroke; clearing the bar (or pressing
              Escape) closes the dropdown. The arrow button (Beta
              0.50, replacing the old in-app microphone button)
              COMMITS the search: it closes the on-screen keyboard
              and scrolls the first match into view, with the
              match-count line under the bar. Pressing Enter in
              the bar, or the keyboard's Search key (enterKeyHint),
              does the same — tap, mouse click and physical
              keyboard all work. The dropdown itself is
              height-bounded (half the visible screen) and
              scrolls internally — rows never shrink to fit —
              so a result near the bottom is reached by
              scrolling the dropdown, never by tapping at the
              very bottom of the screen (Derek's request). */}
          <div className="relative" ref={checksSearchRef}>
            <div className="no-callout flex w-full items-stretch gap-2">
              <input
                ref={searchInputRef}
                type="search"
                enterKeyHint="search"
                value={search}
                onFocus={() => setSearchDismissedFor(null)}
                onChange={(e) => {
                  // Text landing while the mic hint is armed is
                  // the phone keyboard's dictation — a voice
                  // entry (see voiceOriginRef above).
                  if (voiceHint) voiceOriginRef.current = true;
                  if (e.target.value === "")
                    voiceOriginRef.current = false;
                  setSearch(e.target.value);
                  setSearchSubmittedFor(null);
                  setVoiceHint(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    runSearch();
                  } else if (e.key === "Escape") {
                    setSearch("");
                    setSearchSubmittedFor(null);
                    setVoiceHint(false);
                    voiceOriginRef.current = false;
                  }
                }}
                placeholder={
                  voiceHint
                    ? "Activate mic on keyboard (bottom right)"
                    : "Search items in this check…"
                }
                aria-label="Search items in this check"
                className="no-callout min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
              />
              <button
                type="button"
                onClick={runSearch}
                aria-label="Search"
                title="Search"
                className="flex min-w-12 shrink-0 items-center justify-center rounded-lg border px-3"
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
            <AnimatedDropdown open={searchDropdownOpen}>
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
                  Search results — full inventory
                </p>
                <p className="px-1 text-sm text-[var(--dim)]">
                  {`Searching the full inventory — ${searchResults.length} ${
                    searchResults.length === 1 ? "match" : "matches"
                  } so far, best word matches first.`}
                </p>
              {/* Voice update (Derek's request): an item in
                  this check + an amount proposes ONE edit on
                  this card; the Need / Count changes only on
                  Confirm. An item the words didn't pin down
                  gets "Did you mean…?" suggestions instead —
                  picking one aims the same card at it. */}
              {checkVoiceProposal && (
                <VoiceUpdateTopPopup
                  label="Confirm the update before it is applied"
                >
                <VoiceUpdateConfirmCard
                  viaVoice={voiceOriginRef.current}
                  confirmDisabled={
                    checkVoiceProposal.target ===
                    checkVoiceProposal.current
                  }
                  actionText={
                    checkVoiceProposal.mode === "add"
                      ? `Add ${checkVoiceProposal.amount} to the ${isTfs ? "need" : "count"} for ${checkVoiceProposal.item.name}`
                      : checkVoiceProposal.mode === "subtract"
                        ? `Take ${checkVoiceProposal.amount} off the ${isTfs ? "need" : "count"} for ${checkVoiceProposal.item.name}`
                        : `Set ${isTfs ? "need" : "count"} for ${checkVoiceProposal.item.name} to ${checkVoiceProposal.target}`
                  }
                  detailText={
                    checkVoiceProposal.target ===
                    checkVoiceProposal.current
                      ? `${checkVoiceProposal.item.name} is already at ${checkVoiceProposal.current} — nothing to change.`
                      : `${isTfs ? "Need" : "Count"}: ${fmtCount(checkVoiceProposal.current)} → ${fmtCount(checkVoiceProposal.target)} ${checkVoiceProposal.item.unit}`
                  }
                  onConfirm={confirmCheckVoiceUpdate}
                  onCancel={() => {
                    setVoiceDismissedFor(search);
                    setVoicePicked(null);
                  }}
                />
                </VoiceUpdateTopPopup>
              )}
              {!checkVoiceProposal &&
                checkVoiceParse &&
                voiceDismissedFor !== search &&
                (checkVoiceSuggestions.length > 0 ? (
                  <VoiceUpdateTopPopup
                    label="Did you mean one of these items"
                  >
                  <div
                    role="group"
                    aria-label="Did you mean one of these items"
                    className="rounded-3xl border p-4"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface)",
                    }}
                  >
                    <p className="text-sm font-bold">
                      Did you mean…?
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      That item didn&rsquo;t come up exactly in
                      this check. Tap the one you meant and the
                      update will be ready to confirm.
                    </p>
                    <div className="mt-2 flex flex-col gap-1">
                      {checkVoiceSuggestions.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          aria-label={`Use ${s.name} for this update`}
                          onClick={() =>
                            setVoicePicked({ text: search, id: s.id })
                          }
                          className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left"
                          style={{
                            borderColor: "var(--border)",
                            backgroundColor: "var(--surface-alt)",
                          }}
                        >
                          <span className="min-w-0 truncate text-sm font-semibold">
                            {s.name}
                          </span>
                          <span className="shrink-0 text-xs text-[var(--dim)]">
                            {groupOf(s)} · {s.unit}
                          </span>
                        </button>
                      ))}
                    </div>
                    {/* The picker's own Cancel — the pop-up
                        no longer dismisses on a backdrop tap
                        (that lost the proposal when Derek
                        tapped away to scroll or close the
                        keyboard), so every pop-up carries its
                        own way out. */}
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        aria-label="Cancel the update"
                        onClick={() => {
                          setVoiceDismissedFor(search);
                          setVoicePicked(null);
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
                  voiceOriginRef.current && (
                    <p
                      role="status"
                      className="px-1 text-xs font-semibold text-[var(--dim)]"
                    >
                      That item didn&rsquo;t come up in this
                      check — say the item name again, or type
                      it in the search bar.
                    </p>
                  )
                ))}
              {searchResults.length === 0 ? (
                <p
                  data-first-match="true"
                  className="mt-1 text-sm font-semibold text-[var(--dim)]"
                >
                  No items match “{search.trim()}” — not on the list,
                  and not in the manifest.
                </p>
              ) : (
                <>
                  {searchResults.slice(0, 40).map(({ it, score }, i) => {
                    const matchNote =
                      score < 1000 && score < searchWordCount
                        ? `Matches ${score} of ${searchWordCount} words`
                        : null;
                    if (it.onList && scopeIds.has(it.id)) {
                      return (
                        <div
                          key={it.id}
                          data-first-match={i === 0 ? "true" : undefined}
                        >
                          {checkItemRow(it, true, true)}
                          {matchNote && (
                            <p className="px-1 text-xs text-[var(--dim)]">
                              {matchNote}
                            </p>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div
                        key={it.id}
                        data-first-match={i === 0 ? "true" : undefined}
                        className="rounded-xl border px-2 py-1"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                        }}
                      >
                        <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1">
                          {/* Same plain dropdown typography
                              as the counting rows above: one
                              fixed 15px semibold name (no
                              fit-to-width scaling), the
                              detail line small and muted
                              underneath. The box stays compact
                              (Derek's request): the text fits
                              inside a small box, not a lengthy
                              full-width row. */}
                          <span className="block text-[15px] font-semibold leading-snug text-[var(--text)]">
                            {it.starred ? "★ " : ""}
                            {it.name}
                          </span>
                          <span className="block text-xs leading-relaxed text-[var(--dim)]">
                            {sectionOf(it)}
                            {it.sku
                              ? ` · ${business.usesRequisition ? "Material #" : "SKU"} ${it.sku}`
                              : ""}
                            {it.onList
                              ? " · On the list, not in this check"
                              : " · In the manifest"}
                            {matchNote ? ` · ${matchNote}` : ""}
                          </span>
                        </span>
                        <BitItemEditButton
                          item={it}
                          onEdit={setEditPopupItem}
                        />
                        {it.onList ? (
                          weeklyIds ? (
                            <button
                              type="button"
                              aria-label={`Count everything to include ${it.name} in this check`}
                              className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
                              style={{
                                backgroundColor: "var(--accent)",
                                color: "var(--accent-text)",
                              }}
                              onClick={() => {
                                setWeeklyIds(null);
                                setCounts({});
                              }}
                            >
                              Count everything
                            </button>
                          ) : null
                        ) : isTfs ? (
                          // The item's own Need counter IS the
                          // "Add to requisition list" action
                          // (Derek's request): no separate add
                          // button, no add card — the first +
                          // adds the item to the requisition
                          // list at Need 1 and lands the check
                          // on its counting row under Total
                          // items, where the counter keeps
                          // adjusting. Same compact steppers
                          // as the counting rows (36px visible,
                          // 48px tappable via .hit24).
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              aria-label={`Decrease amount needed for ${it.name}`}
                              className="hit24 h-9 w-9 min-h-0 shrink-0 rounded-full text-base font-bold"
                              style={{
                                backgroundColor: "var(--surface-alt)",
                              }}
                              disabled
                            >
                              −
                            </button>
                            <span
                              className="min-w-14 rounded-lg px-2 py-1 text-center text-sm font-bold"
                              style={{
                                backgroundColor: "var(--unknown-bg)",
                                color: "var(--unknown-text)",
                              }}
                            >
                              Need
                            </span>
                            <button
                              type="button"
                              aria-label={`Add ${it.name} to the requisition list at amount needed 1`}
                              className="hit24 h-9 w-9 min-h-0 shrink-0 rounded-full text-base font-bold"
                              style={{
                                backgroundColor: "var(--surface-alt)",
                              }}
                              disabled={
                                addToRequisitionFromSearch.isPending &&
                                addToRequisitionFromSearch.variables
                                  ?.id === it.id
                              }
                              onClick={() =>
                                addToRequisitionFromSearch.mutate(it)
                              }
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Add ${it.name} to the list`}
                            aria-expanded={listPopupItem?.id === it.id}
                            className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
                            style={{
                              backgroundColor: "var(--accent)",
                              color: "var(--accent-text)",
                            }}
                            onClick={() =>
                              setListPopupItem(
                                listPopupItem?.id === it.id ? null : it,
                              )
                            }
                          >
                            Add to list
                          </button>
                        )}
                        </div>
                        {addToRequisitionFromSearch.variables?.id ===
                          it.id &&
                          ((addToRequisitionFromSearch.data &&
                            !addToRequisitionFromSearch.data.ok) ||
                            addToRequisitionFromSearch.isError) && (
                            <p
                              role="alert"
                              className="mt-1 text-xs font-semibold text-[var(--red)]"
                            >
                              {addToRequisitionFromSearch.data &&
                              !addToRequisitionFromSearch.data.ok
                                ? (addToRequisitionFromSearch.data.error ??
                                  "That item couldn't be added.")
                                : "That item couldn't be added. Try again."}
                            </p>
                          )}
                        {/* The add expands inside this item's own
                            box (Derek's request) — no pop-up at
                            the bottom of the screen. */}
                        {!it.onList && listPopupItem?.id === it.id && (
                          <div
                            className="mt-2 border-t px-1 pt-2"
                            style={{ borderColor: "var(--border)" }}
                          >
                            <AddToListCard
                              item={it}
                              noPar={isTfs}
                              toRequisition={isTfs}
                              onAdded={noteAdded}
                              onClose={() => setListPopupItem(null)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {searchResults.length > 40 && (
                    <p className="mt-1 text-xs text-[var(--dim)]">
                      Showing the first 40 of {searchResults.length}{" "}
                      matches — keep typing to narrow it down.
                    </p>
                  )}
                </>
              )}
              </div>
            </AnimatedDropdown>
          </div>
          {searchSubmittedFor != null &&
            searchSubmittedFor === search.trim() &&
            search.trim().length > 0 && (
              <p
                role="status"
                className="mt-1 text-xs font-semibold text-[var(--dim)]"
              >
                {searchResults.length === 0
                  ? `No items match “${searchSubmittedFor}”.`
                  : `${searchResults.length} ${
                      searchResults.length === 1
                        ? "item matches"
                        : "items match"
                    } “${searchSubmittedFor}” in the full inventory.`}
              </p>
            )}
          </div>
          )}
        </div>
        {editPopupItem && (
          <EditBitItemPopup
            item={editPopupItem}
            categories={business.categories}
            skuLabel={business.usesRequisition ? "Material #" : "SKU"}
            noPar={isTfs}
            onClose={() => setEditPopupItem(null)}
          />
        )}
        {/* Barcode scan (Beta 0.20; a dropdown under the
            Shift / Search row since Alpha 0.23): collapsed to one
            compact bar until tapped open. Point the camera at
            a barcode, upload a photo of one, or type its code.
            The scan is cross-referenced server-side against
            the business's SKUs / Material #s and item names
            \u2014 the active list and the manifest \u2014 and a
            matched on-list item can be counted right from its
            result card. The whole block — the scan dropdown,
            the Total items line it shares a row with, and the
            voice-search microphone — is a way to find items,
            so it rides the same collapsed saved-form gate as
            the Search bar above (showItemSearch). */}
        {showItemSearch && (
        <div className="mt-2">
          {/* Barcode row + Total items row (Derek's request):
              the Scan a barcode dropdown is smaller now and
              shares its row with a tap-to-talk microphone
              button — a small square on the right that spans
              BOTH rows, this one and the Total items row under
              it. Tapping the mic activates the microphone:
              where this view has speech recognition it listens
              and copies speech to text in the search bar (see
              toggleVoiceSearch); in the in-app view, which has
              none, the tap raises the phone's own keyboard with
              the search bar focused and its placeholder switched
              to "Activate mic on keyboard (bottom right)", so the
              keyboard's microphone key starts the phone's
              dictation. The
              button carries .no-callout + select-none, the same
              long-press treatment as the search row (Beta 0.48),
              so a long press never raises the device's copy /
              paste callout. */}
          <div className="flex items-stretch gap-2">
            <div className="flex min-w-0 flex-1 flex-col">
              <button
                type="button"
                aria-expanded={barcodeOpen}
                aria-controls="bit-barcode-panel"
                onClick={() => {
                  if (barcodeOpen && barcodeCameraOn) {
                    stopBarcodeCamera();
                  }
                  setBarcodeOpen((o) => !o);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: "var(--surface-alt)",
                }}
              >
                <span>Scan a barcode</span>
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  style={{
                    transform: barcodeOpen
                      ? "rotate(180deg)"
                      : undefined,
                    transition: "transform 0.15s ease-out",
                  }}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
              {/* Total items counter (Derek's request): the old
                  "On the order list: X of Y" / "Counted X of Y"
                  line, its progress bar and the "Remaining only"
                  checkbox are removed — just the total number of
                  items in this check stands here, in the second
                  row of the barcode / microphone block. */}
              <p className="mt-2 text-sm font-bold">
                Total items: {scope.length}
              </p>
            </div>
            <button
              type="button"
              aria-label={
                voiceListening
                  ? "Stop voice search"
                  : "Speak an item name"
              }
              aria-pressed={voiceListening}
              title={
                voiceListening
                  ? "Tap to stop listening"
                  : "Tap to speak an item name"
              }
              onClick={toggleVoiceSearch}
              onContextMenu={(e) => e.preventDefault()}
              className="no-callout flex w-12 shrink-0 touch-none select-none items-center justify-center rounded-2xl border"
              style={{
                borderColor: voiceListening
                  ? "var(--accent)"
                  : "var(--border)",
                backgroundColor: voiceListening
                  ? "var(--accent)"
                  : "var(--surface)",
                color: voiceListening
                  ? "var(--accent-text)"
                  : "var(--accent)",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" x2="12" y1="19" y2="22" />
              </svg>
            </button>
          </div>
          {voiceListening && (
            <p
              role="status"
              className="mt-1 text-xs font-semibold"
              style={{ color: "var(--accent)" }}
            >
              Listening… say the item name, then tap the microphone
              again to stop.
            </p>
          )}
          {voiceNote && !voiceListening && (
            <p role="status" className="mt-1 text-xs text-[var(--dim)]">
              {voiceNote}
            </p>
          )}
          {barcodeOpen && (
            <div id="bit-barcode-panel" className="mt-2">
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            The scan is checked against this business&rsquo;s SKUs
            {business.usesRequisition ? " / Material #s" : ""} and
            item names, on the list and in the manifest. A photo is
            examined the same way a receipt photo is: the digits
            under the barcode, any printed SKU
            {business.usesRequisition ? " / Material #" : ""}, and
            the product name on the label are read off it. When the
            business&rsquo;s own inventory doesn&rsquo;t match, the
            code is also checked against the crowdsourced barcode
            library (Canadian products only), which can identify
            what the product is.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              {...FIELDS.scanBitBarcode.code}
              type="text"
              inputMode="text"
              value={barcodeCode}
              onChange={(e) => setBarcodeCode(e.target.value)}
              placeholder="Barcode / SKU code"
              aria-label="Barcode or SKU code"
              className="min-w-40 flex-1 rounded-lg border px-3 py-1.5 text-sm"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            />
            <button
              type="button"
              disabled={!barcodeCode.trim() || barcodeScan.isPending}
              onClick={() => {
                const code = barcodeCode.trim();
                if (!code) {
                  setBarcodeError(
                    "Type or scan a barcode code first.",
                  );
                  return;
                }
                setBarcodeError(null);
                setBarcodeNote(null);
                setBarcodeResult(null);
                barcodePhotoFileRef.current = null;
                barcodeScan.mutate({ code, image: null });
              }}
              className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-50"
              style={{
                backgroundColor: "var(--surface)",
                color: "var(--accent)",
                border: "1.5px solid var(--accent)",
              }}
            >
              Look up
            </button>
            <button
              type="button"
              aria-label={
                barcodeCameraOn
                  ? "Stop the barcode camera"
                  : "Scan a barcode with the camera"
              }
              onClick={() =>
                barcodeCameraOn
                  ? stopBarcodeCamera()
                  : void startBarcodeCamera()
              }
              className="rounded-full px-3 py-1.5 text-xs font-bold"
              style={{
                backgroundColor: "var(--surface)",
                color: "var(--accent)",
                border: "1.5px solid var(--accent)",
              }}
            >
              {barcodeCameraOn ? "Stop camera" : "Scan with camera"}
            </button>
            <label
              className="inline-flex cursor-pointer items-center rounded-full px-3 py-1.5 text-xs font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {barcodeScan.isPending ? "Reading…" : "Upload a photo"}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label="Upload a photo of a barcode"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleBarcodePhoto(f);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          {barcodeCameraOn && (
            <div className="mt-2" ref={barcodeFinderRef}>
              <div
                className="relative overflow-hidden rounded-xl"
                style={{ touchAction: "none" }}
                {...barcodeZoom.pinchProps}
              >
                <video
                  ref={barcodeVideoRef}
                  muted
                  playsInline
                  aria-label="Barcode camera view — hold the barcode anywhere in the view; the camera finds its pattern and scans it"
                  className="block w-full"
                  style={barcodeZoom.videoStyle}
                />
                {/* Viewfinder: the guide frame. While the
                    camera is looking it pulses in the vivid
                    orange .scanner-looking-frame (theme.css) —
                    the old looking colour was the muted --amber
                    token, which vanished against the live feed
                    on Derek's phone, so the looking state never
                    showed. The frame is a guide only (Derek's
                    direction, 2026-11-19): detection scans the
                    WHOLE view for a code pattern at a normal,
                    focusable distance, and when one is located
                    the highlight below locks onto the pattern
                    itself, wherever it sits; the frame turns
                    green while a located pattern is held. */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute rounded-lg border-[3px] ${barcodeFound ? "" : "scanner-looking-frame"}`}
                  style={{
                    left: `${BARCODE_VIEWFINDER.x * 100}%`,
                    top: `${BARCODE_VIEWFINDER.y * 100}%`,
                    width: `${BARCODE_VIEWFINDER.w * 100}%`,
                    height: `${BARCODE_VIEWFINDER.h * 100}%`,
                    ...(barcodeFound
                      ? {
                          borderColor: "#4ade80",
                          boxShadow:
                            "0 0 0 9999px rgba(0, 0, 0, 0.35)",
                        }
                      : null),
                  }}
                />
                {/* The highlight box around the barcode the
                    camera has located; it locks on for a moment,
                    then the scan lands on its own. */}
                {barcodeFound && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute rounded-md"
                    style={{
                      left: `${barcodeFound.x * 100}%`,
                      top: `${barcodeFound.y * 100}%`,
                      width: `${barcodeFound.w * 100}%`,
                      height: `${barcodeFound.h * 100}%`,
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
                    backgroundColor: barcodeFound
                      ? "#4ade80"
                      : "#ff9f0a",
                    color: "#1a1200",
                  }}
                >
                  {barcodeFound
                    ? "Barcode found — reading it…"
                    : "Looking for a barcode…"}
                </div>
              </div>
              <CameraZoomControls ctl={barcodeZoom} />
              <p
                className="mt-1.5 text-xs font-semibold text-[var(--dim)]"
                role="status"
              >
                {barcodeFound
                  ? "Barcode found — reading it…"
                  : "Hold the barcode anywhere in the view, at a comfortable distance — the camera looks for its pattern across the whole view and scans it on its own when it locks on. It opens zoomed in so the label is big without moving close; pinch or use the slider to adjust, and tap the view to refocus."}
              </p>
              <button
                type="button"
                onClick={() => void snapBarcodePhoto()}
                className="mt-2 rounded-full px-3 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                Snap photo instead
              </button>
            </div>
          )}
          {barcodeScan.isPending && (
            <p className="mt-2 text-xs font-semibold text-[var(--dim)]">
              Reading the barcode…
            </p>
          )}
          {barcodeNote && !barcodeResult && (
            <p className="mt-2 text-xs font-semibold text-[var(--dim)]">
              {barcodeNote}
            </p>
          )}
          {barcodeError && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-[var(--red)]"
            >
              {barcodeError}
            </p>
          )}
          {barcodeResult && (
            <div className="mt-2">
              <p className="text-xs text-[var(--dim)]">
                {barcodeResult.source === "photo"
                  ? "Read from the photo"
                  : "Code scan"}
                {barcodeResult.code
                  ? ` · Code ${barcodeResult.code}`
                  : ""}
                {barcodeResult.productName
                  ? ` · Label: ${barcodeResult.productName}`
                  : ""}
                {barcodeResult.note ? ` · ${barcodeResult.note}` : ""}
                {barcodeResult.externalName
                  ? ` · Crowdsourced library (${barcodeResult.externalSource ?? "Open Food Facts"}): ${barcodeResult.externalName}`
                  : ""}
              </p>
              {barcodeResult.matchedItemId != null ? (
                (() => {
                  const matchedId = barcodeResult.matchedItemId;
                  if (matchedId == null) return null;
                  const onListItem = items.find(
                    (it) => it.id === matchedId,
                  );
                  const manifestItem = manifestItems.find(
                    (it) => it.id === matchedId,
                  );
                  const inScope = scope.some(
                    (it) => it.id === matchedId,
                  );
                  // TFS records the amount needed here, not a
                  // count (Beta 0.24).
                  const counted =
                    matchedId != null
                      ? isTfs
                        ? needValues[matchedId]
                        : counts[matchedId]
                      : undefined;
                  const applyScanned = (v: number) => {
                    if (isTfs) setNeed(matchedId, v);
                    else setCount(matchedId, v);
                    markVoiceEntered(matchedId, false);
                  };
                  return (
                    <div
                      className="mt-1 rounded-3xl border p-4"
                      style={{
                        borderColor: "var(--accent)",
                        backgroundColor: "var(--accent-soft)",
                      }}
                    >
                      <p className="text-sm font-bold">
                        {barcodeResult.matchedName}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        {barcodeResult.matchedCategory} ·{" "}
                        {barcodeResult.matchedUnit}
                        {barcodeResult.matchedSku
                          ? ` · ${business.usesRequisition ? "Material #" : "SKU"} ${barcodeResult.matchedSku}`
                          : ""}{" "}
                        · Matched by{" "}
                        {barcodeResult.matchKind === "sku"
                          ? business.usesRequisition
                            ? "Material #"
                            : "SKU"
                          : barcodeResult.matchKind === "name"
                            ? "item name"
                            : "name match"}
                      </p>
                      {barcodeResult.matchedOnList ? (
                        inScope ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                aria-label={`${isTfs ? "Decrease amount needed for" : "Decrease count for"} ${barcodeResult.matchedName}`}
                                className="h-12 w-12 rounded-full text-lg font-bold"
                                style={{
                                  backgroundColor: "var(--surface)",
                                }}
                                disabled={
                                  counted == null || counted <= 0
                                }
                                onClick={() =>
                                  applyScanned((counted ?? 0) - 1)
                                }
                              >
                                −
                              </button>
                              <span
                                className="min-w-14 rounded-lg px-2 py-1.5 text-center text-sm font-bold"
                                style={{
                                  backgroundColor:
                                    counted != null
                                      ? "var(--ok-bg)"
                                      : "var(--unknown-bg)",
                                  color:
                                    counted != null
                                      ? "var(--ok-text)"
                                      : "var(--unknown-text)",
                                }}
                              >
                                {counted != null
                                  ? fmtCount(counted)
                                  : isTfs
                                    ? "Need"
                                    : "Count"}
                              </span>
                              <button
                                type="button"
                                aria-label={`${isTfs ? "Increase amount needed for" : "Increase count for"} ${barcodeResult.matchedName}`}
                                className="h-12 w-12 rounded-full text-lg font-bold"
                                style={{
                                  backgroundColor: "var(--surface)",
                                }}
                                onClick={() =>
                                  applyScanned((counted ?? 0) + 1)
                                }
                              >
                                +
                              </button>
                            </div>
                            <span className="text-xs font-semibold text-[var(--dim)]">
                              {counted != null
                                ? isTfs
                                  ? "On this check's order list"
                                  : "Counted in this check"
                                : isTfs
                                  ? "Enter the amount needed here, or in its row below"
                                  : "Count it here, or in its row below"}
                            </span>
                            <button
                              type="button"
                              className="rounded-full px-3 py-1.5 text-xs font-bold"
                              style={{
                                backgroundColor: "var(--surface)",
                                color: "var(--accent)",
                                border: "1px solid var(--accent)",
                              }}
                              onClick={() =>
                                setSearch(
                                  barcodeResult.matchedName ?? "",
                                )
                              }
                            >
                              Show in check
                            </button>
                          </div>
                        ) : (
                          <p className="mt-2 text-xs font-semibold text-[var(--dim)]">
                            On the list, but not in this check&rsquo;s
                            current scope
                            {weeklyIds ? " (this week's count)" : ""}
                            {weeklyIds ? (
                              <>
                                {" "}
                                —{" "}
                                <button
                                  type="button"
                                  className="font-bold underline"
                                  style={{ color: "var(--accent)" }}
                                  onClick={() => {
                                    setWeeklyIds(null);
                                    setCounts({});
                                  }}
                                >
                                  count everything instead
                                </button>{" "}
                                to count it in this check.
                              </>
                            ) : (
                              "."
                            )}
                          </p>
                        )
                      ) : (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[var(--dim)]">
                            In the manifest — not on the list yet.
                          </span>
                          {manifestItem && (
                            <button
                              type="button"
                              aria-label={
                                isTfs
                                  ? `Add ${manifestItem.name} to the requisition list`
                                  : `Add ${manifestItem.name} to the list`
                              }
                              aria-expanded={
                                listPopupItem?.id === manifestItem.id
                              }
                              className="rounded-full px-3 py-1.5 text-xs font-bold"
                              style={{
                                backgroundColor: "var(--accent)",
                                color: "var(--accent-text)",
                              }}
                              onClick={() =>
                                setListPopupItem(
                                  listPopupItem?.id === manifestItem.id
                                    ? null
                                    : manifestItem,
                                )
                              }
                            >
                              {isTfs
                                ? "Add to requisition list"
                                : "Add to list"}
                            </button>
                          )}
                          {!onListItem && !manifestItem && (
                            <span className="text-xs text-[var(--dim)]">
                              Add it from a search above to count it.
                            </span>
                          )}
                          {/* The add expands inside this card,
                              as in the search results. */}
                          {manifestItem &&
                            listPopupItem?.id === manifestItem.id && (
                              <div
                                className="w-full border-t px-1 pt-2"
                                style={{ borderColor: "var(--border)" }}
                              >
                                <AddToListCard
                                  item={manifestItem}
                                  noPar={isTfs}
                                  toRequisition={isTfs}
                                  onAdded={noteAdded}
                                  onClose={() => setListPopupItem(null)}
                                />
                              </div>
                            )}
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : (
                <div
                  className="mt-1 rounded-3xl border p-4"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <p className="text-sm font-semibold">
                    No item on the list or in the manifest matches
                    {barcodeResult.code
                      ? ` code ${barcodeResult.code}`
                      : " that scan"}
                    {barcodeResult.productName
                      ? ` (“${barcodeResult.productName}”)`
                      : ""}
                    .
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    A manufacturer&rsquo;s UPC often isn&rsquo;t the{" "}
                    {business.usesRequisition
                      ? "Material #"
                      : "SKU"}{" "}
                    the inventory carries — a photo that also shows
                    the product&rsquo;s name can still match by name.
                    You can also search for the item above by name.
                  </p>
                  {barcodeResult.externalName && (
                    <div
                      className="mt-2 rounded-lg border px-2.5 py-2"
                      style={{
                        borderColor: "var(--accent)",
                        backgroundColor: "var(--accent-soft)",
                      }}
                    >
                      <p className="text-xs font-bold">
                        The crowdsourced barcode library identifies
                        this code
                      </p>
                      <p className="mt-0.5 text-sm font-semibold">
                        {barcodeResult.externalName}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        {barcodeResult.externalSource ??
                          "Open Food Facts"}
                        {" "}· Canadian product
                        {barcodeResult.externalCategories
                          ? ` · ${barcodeResult.externalCategories}`
                          : ""}
                      </p>
                      <p className="mt-1 text-xs text-[var(--dim)]">
                        It isn&rsquo;t in this business&rsquo;s
                        inventory yet — add it below with this name
                        and {business.usesRequisition ? "Material #" : "SKU"}{" "}
                        {barcodeResult.code ?? "the scanned code"} to
                        stock it.
                      </p>
                    </div>
                  )}
                  {/* Unrecognized barcode follow-ups (Derek,
                      2026-11-19): a no-match scan is not a dead
                      end — the item can be added to the inventory
                      right here with its details filled in by
                      hand, and a code no database knows can be
                      contributed to HitBit's barcode database so
                      the next scan of it resolves. */}
                  {barcodeManualAdded ? (
                    <div
                      className="mt-2 rounded-lg border px-2.5 py-2"
                      style={{
                        borderColor: "var(--accent)",
                        backgroundColor: "var(--accent-soft)",
                      }}
                    >
                      <p className="text-xs font-bold">
                        Added to the inventory
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--dim)]">
                        <strong>{barcodeManualAdded}</strong> is on
                        the list now.
                      </p>
                      <button
                        type="button"
                        aria-label={`Show ${barcodeManualAdded} in this check to count it`}
                        onClick={() => setSearch(barcodeManualAdded)}
                        className="mt-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
                        style={{
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-text)",
                        }}
                      >
                        Show in check to count it
                      </button>
                    </div>
                  ) : barcodeManualAddOpen ? (
                    <BarcodeManualAddCard
                      key={`${barcodeResult.code ?? ""}-${barcodeResult.externalName ?? barcodeResult.productName ?? ""}`}
                      businessId={business.id}
                      categories={business.categories}
                      skuLabel={
                        business.usesRequisition ? "Material #" : "SKU"
                      }
                      noPar={isTfs}
                      initialName={
                        barcodeResult.externalName ??
                        barcodeResult.productName ??
                        ""
                      }
                      initialSku={barcodeResult.code ?? ""}
                      items={items}
                      manifestItems={manifestItems}
                      onAdded={(addedName) => {
                        setBarcodeManualAddOpen(false);
                        setBarcodeManualAdded(addedName);
                      }}
                      onUseExisting={(item) => {
                        // The back search found the item already
                        // here — the scan just misread its code.
                        // Surface it in the check exactly as a
                        // scan candidate pick does (a manifest
                        // item shows in the same search, where
                        // its Add-to-list expansion lives), and
                        // drop the manual add: nothing new is
                        // created.
                        setBarcodeManualAddOpen(false);
                        setSearch(item.name);
                      }}
                      onClose={() => setBarcodeManualAddOpen(false)}
                    />
                  ) : (
                    <div className="mt-2">
                      <button
                        type="button"
                        aria-label="Add this scanned item to the inventory manually"
                        aria-expanded={false}
                        onClick={() => setBarcodeManualAddOpen(true)}
                        className="rounded-full px-3 py-1.5 text-xs font-bold"
                        style={{
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-text)",
                        }}
                      >
                        Add to inventory manually
                      </button>
                      <p className="mt-1 text-xs text-[var(--dim)]">
                        Not in the inventory at all? Add it here —
                        the scanned code is kept as its{" "}
                        {business.usesRequisition
                          ? "Material #"
                          : "SKU"}
                        , and you fill in the rest of its details
                        by hand.
                      </p>
                    </div>
                  )}
                  {barcodeResult.code && !barcodeResult.externalName && (
                    <BarcodeContributeCard
                      code={barcodeResult.code}
                      initialName={barcodeResult.productName ?? undefined}
                    />
                  )}
                  {barcodeResult.candidates.length > 0 && (
                    <>
                      <p className="mt-2 text-xs font-bold">
                        Close matches — is it one of these?
                      </p>
                      <div className="mt-1 flex flex-col gap-1">
                        {barcodeResult.candidates.map((c) => (
                          <div
                            key={c.itemId}
                            className="flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5"
                            style={{
                              borderColor: "var(--border)",
                              backgroundColor: "var(--surface)",
                            }}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold leading-tight">
                                {c.name}
                              </span>
                              <span className="block text-xs text-[var(--dim)]">
                                {c.category}
                                {c.sku
                                  ? ` · ${business.usesRequisition ? "Material #" : "SKU"} ${c.sku}`
                                  : ""}
                                {c.onList ? "" : " · in the manifest"}
                              </span>
                            </span>
                            {c.onList ? (
                              <button
                                type="button"
                                aria-label={`Show ${c.name} in this check`}
                                className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
                                style={{
                                  backgroundColor: "var(--accent)",
                                  color: "var(--accent-text)",
                                }}
                                onClick={() => setSearch(c.name)}
                              >
                                Show in check
                              </button>
                            ) : (
                              <button
                                type="button"
                                aria-label={
                                  isTfs
                                    ? `Add ${c.name} to the requisition list`
                                    : `Add ${c.name} to the list`
                                }
                                className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
                                style={{
                                  backgroundColor: "var(--accent)",
                                  color: "var(--accent-text)",
                                }}
                                onClick={() => {
                                  const mi = manifestItems.find(
                                    (it) => it.id === c.itemId,
                                  );
                                  if (mi)
                                    setListPopupItem(
                                      listPopupItem?.id === mi.id
                                        ? null
                                        : mi,
                                    );
                                }}
                              >
                                {isTfs
                                  ? "Add to requisition list"
                                  : "Add to list"}
                              </button>
                            )}
                            {/* The add expands inside this
                                candidate's own box, as in the
                                search results. */}
                            {!c.onList &&
                              listPopupItem &&
                              listPopupItem.id === c.itemId && (
                                <div
                                  className="w-full border-t px-1 pt-2"
                                  style={{ borderColor: "var(--border)" }}
                                >
                                  <AddToListCard
                                    item={listPopupItem}
                                    noPar={isTfs}
                                    toRequisition={isTfs}
                                    onAdded={noteAdded}
                                    onClose={() => setListPopupItem(null)}
                                  />
                                </div>
                              )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
            </div>
          )}
        </div>
        )}
        {/* The Total items line itself moved up into the
            second row of the barcode / microphone block above
            (Derek's request). */}
        {/* Added from inside this check (Derek's request):
            an item picked from search or a scan and added to
            the list is listed right here, under Total items,
            as a counting row — so it can be counted on the
            spot instead of searched for again. */}
        {addedItems.length > 0 && !summary && (
          <div className="mt-2">
            <p className="text-sm font-bold">Added to the list</p>
            <div className="mt-1 flex flex-col gap-1">
              {addedItems.map((it) => checkItemRow(it))}
            </div>
          </div>
        )}
        {!isTfs && (
          <p className="mt-1">
            <BitInfoTextButton
              ariaLabel="About counting"
              text={
                "Counting is blind — book counts stay hidden until you finish. Search or scan for an item, then use the steppers, tap the count box to type an exact number, or tap \"Matches book count\" when an item checks out." +
                (fractional
                  ? " Open bottles and kegs are counted by fill level — type the count in tenths (e.g. 0.7)."
                  : "")
              }
            />
          </p>
        )}
          </>
        )}
      </div>

      {/* Short list / All items row and the Sort toggle were
          both removed from Inventory Checks (Alpha 0.23 and
          Derek's follow-up request): the list-length toggle
          lives in the Inventory tab, above the full-inventory
          sections, and a check always walks its full scope in
          priority order. While searching, the match count rides
          at the top of the search bar's dropdown instead. */}

      {/* The rest of the working area rides the same
          "New requisition" gate as the card above: the
          counted-items panel, the Finish button and its hint
          all belong to the check the dropdown opens. */}
      {showWorkArea && (
        <>
      {/* Items populate once counted (Beta 0.31, To-Do item
          18): as items are counted / flagged in this check, they
          collect here in one flat list — the check's own short
          list, built as you go. Empty until the first item is
          entered. */}
      {countedCount > 0 && !summary && !finishingCheck && (
        <section
          aria-label="In this check"
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3">
              <BitIconChip tint="blue" kind="clipboard" size={36} />
              <div>
              <h3 className="text-base font-bold">
                In this check ({countedCount})
              </h3>
              <p className="text-xs text-[var(--dim)]">
                Swipe left to delete one item
              </p>
              </div>
            </div>
            {/* Delete the whole requisition (Derek's request):
                the ✕ in the panel's top right replaces any
                whole-box swipe — it asks first (a pop-up at the
                top of the screen), then empties the check's
                entire list at once. One item still leaves by
                swiping its own row. */}
            <button
              type="button"
              aria-label={
                isTfs
                  ? "Delete the whole requisition"
                  : "Remove every item from this check"
              }
              onClick={() => setClearAllOpen(true)}
              className="flex h-9 w-9 min-h-0 shrink-0 items-center justify-center rounded-full border text-base leading-none"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--red)",
              }}
            >
              ✕
            </button>
          </div>
          {/* Each entered item shows as its FULL item box —
              the same counting box the item uses everywhere
              else in this check (checkItemRow) — and that
              whole box swipes left to delete the item
              (Derek's correction: not a small summary row).
              The item rows in the search results and the
              "Added to the list" block keep their own swipe
              too, so an item can be deleted from either
              place; both reveals are the same red box with
              the "x" in its middle. */}
          <ul className="mt-1 flex flex-col gap-1">
            {enteredItems.map((it) => (
              <li key={it.id}>{checkItemRow(it)}</li>
            ))}
          </ul>
        </section>
      )}

      {/* No item list in the check (Derek's request): the flat
          walk list of counting rows that stood here is removed.
          Items are counted from the search bar's dropdown
          results and the barcode scan card above; what has been
          entered collects in the "In this check" panel. */}
      {scope.length === 0 && (
        <p className="py-4 text-center text-sm text-[var(--dim)]">
          Nothing is on the list yet — search above to add items
          from the manifest.
        </p>
      )}

      {showFreezerCheck && (
        <section
          aria-label="Freezer check"
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <button
            type="button"
            aria-expanded={freezerOpen}
            aria-label="Freezer check"
            onClick={() => setFreezerOpen((v) => !v)}
            className="flex w-full items-center gap-2 text-left"
          >
            <Chevron collapsed={!freezerOpen} />
            <span className="min-w-0 flex-1 text-base font-bold">
              Freezer check
            </span>
            <span className="shrink-0 text-xs font-bold text-[var(--dim)]">
              {freezerOpen ? "Hide" : "Show"}
            </span>
          </button>
          {freezerOpen && (
            <>
          <p className="mt-1">
            <BitInfoTextButton
              ariaLabel="About the freezer check"
              text="Record each freezer's temperature during this check. Anything warmer than −18°C is flagged as a food-safety alert in the check summary and the order email. Freezers run below zero — tap +/− beside a box (or type the minus sign) to enter a negative temperature."
            />
          </p>
          <div className="mt-2 flex flex-col">
            {business.freezers.map((f) => {
              const raw = temps[f] ?? "";
              const v = raw.trim() === "" ? null : Number(raw);
              const valid = v != null && Number.isFinite(v);
              const alert = valid && v > -18;
              return (
                <div
                  key={f}
                  className="flex flex-wrap items-center gap-2 border-b py-2 last:border-b-0"
                  style={{ borderColor: "var(--border)" }}
                >
                  <span className="min-w-32 flex-1 text-sm font-bold">
                    {f}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Toggle negative temperature for ${f}`}
                      aria-pressed={raw.trim().startsWith("-")}
                      onClick={() =>
                        setTemps((prev) => {
                          const cur = prev[f] ?? "";
                          return {
                            ...prev,
                            [f]: cur.trim().startsWith("-")
                              ? cur.replace("-", "")
                              : `-${cur}`,
                          };
                        })
                      }
                      // 48×48 (Alpha 0.24 sizing pass), like
                      // the counting steppers on this same
                      // Checks screen.
                      className="h-12 w-12 rounded-full text-sm font-bold"
                      style={{ backgroundColor: "var(--surface-alt)" }}
                    >
                      +/−
                    </button>
                    <input
                      {...FIELDS.finishBitRound.freezerTemps.tempC}
                      type="number"
                      step="0.1"
                      inputMode="decimal"
                      placeholder="°C"
                      aria-label={`Temperature for ${f} in degrees Celsius`}
                      value={raw}
                      onChange={(e) =>
                        setTemps((prev) => ({
                          ...prev,
                          [f]: e.target.value,
                        }))
                      }
                      className="w-24 rounded-lg border px-2 py-1.5 text-center text-sm font-bold"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--surface)",
                      }}
                    />
                  </div>
                  <span
                    className="text-xs font-bold"
                    style={{
                      color: !valid
                        ? "var(--dim)"
                        : alert
                          ? "var(--red)"
                          : "var(--ok-text)",
                    }}
                  >
                    {!valid
                      ? "Not recorded"
                      : alert
                        ? "⚠ Warmer than −18°C"
                        : "✓ In range"}
                  </span>
                </div>
              );
            })}
          </div>
            </>
          )}
        </section>
      )}

      {finishError && (
        <p role="alert" className="text-sm font-semibold text-[var(--red)]">
          {finishError}
        </p>
      )}
      {checkSavedNote && summary == null && (
        <p
          role="status"
          className="text-sm font-semibold"
          style={{ color: "var(--ok-text)" }}
        >
          ✓ This check is saved on this device — it will sync
          when you&rsquo;re back online.
        </p>
      )}
      <button
        type="button"
        className="rounded-full px-5 py-2.5 text-base font-bold"
        style={{
          backgroundColor: "var(--accent)",
          color: "var(--accent-text)",
          opacity: countedCount === 0 || counterMissing ? 0.5 : 1,
        }}
        disabled={finishBusy || countedCount === 0 || counterMissing}
        onClick={() => {
          setFinishingCheck(true);
          finishCheck();
        }}
      >
        {finishBusy ? "Finishing…" : "Finish check"}
      </button>
      {(countedCount === 0 || counterMissing) && (
        <p className="-mt-1 text-xs text-[var(--dim)]">
          {counterMissing
            ? "Add the counter's name above to finish a check."
            : isTfs
              ? "Enter the amount needed for at least one item to finish."
              : "Count at least one item to finish a check."}
        </p>
      )}
        </>
      )}

      {/* Suppliers in Inventory Checks (Derek, 2026-12-10):
          the supplier profiles live on this tab as well as in
          Suppliers & Orders — and this is where the ORDER
          email lives now. The Orders email button and each
          card's Order email button open the order-specific
          composer (OrderEmailTab, at the bottom of this
          section): the full order list with quantities,
          on-hand and par on every line. The Email button on a
          supplier's card in the Suppliers & Orders tab is the
          lesser email — a short general message with no order
          list in it. Profiles are still managed (add / edit /
          delete) in Suppliers & Orders; this section reads the
          same profiles. Requisition businesses never see it —
          they order by requisition, not email. */}
      {!isTfs && (
        <section
          aria-label="Suppliers"
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="min-w-0 flex-1 text-base font-bold">
              Suppliers
            </h3>
            <button
              type="button"
              onClick={() => setChecksComposerOpen(true)}
              className="shrink-0 rounded-full px-4 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              Orders email
            </button>
          </div>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            The same suppliers as the Suppliers &amp; Orders tab.
            Order email from here is order-specific — it carries
            the order list below, quantities included. (The Email
            button over in Suppliers &amp; Orders sends a short
            general message instead.)
          </p>
          {checksSuppliersQuery.isPending && (
            <p className="py-3 text-sm text-[var(--dim)]">
              Loading suppliers…
            </p>
          )}
          {checksSuppliersQuery.isError && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-[var(--red)]"
            >
              Suppliers couldn&rsquo;t load. Please try again.
            </p>
          )}
          {checksSuppliersQuery.data && checksSuppliers.length === 0 && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              No suppliers on file yet — add them in the Suppliers
              &amp; Orders tab and they&rsquo;ll show up here too.
            </p>
          )}
          <div className="mt-2 flex flex-col gap-2">
            {checksSuppliers.map((s) => {
              const key = s.name.trim().toLowerCase();
              const supplied = checksItemsBySupplier.get(key) ?? 0;
              const toOrder = checksNeedBySupplier.get(key) ?? 0;
              return (
                <div
                  key={s.id}
                  className="rounded-2xl px-3 py-2.5"
                  style={{ backgroundColor: "var(--surface-alt)" }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold">{s.name}</p>
                      <p className="text-xs text-[var(--dim)]">
                        {supplied} item{supplied === 1 ? "" : "s"}{" "}
                        supplied
                        {toOrder > 0 ? ` · ${toOrder} to order` : ""}
                      </p>
                      {(s.contactName || s.email) && (
                        <p className="text-xs text-[var(--dim)]">
                          {[s.contactName, s.email]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Order email for ${s.name}`}
                      onClick={() => {
                        if (s.email?.trim()) setChecksSupplierTarget(s);
                        else setChecksNoEmailSupplier(s);
                      }}
                      className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
                      style={{
                        backgroundColor: "var(--surface)",
                        color: "var(--text)",
                      }}
                    >
                      Order email
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <OrderEmailTab
            business={business}
            items={items}
            rounds={rounds}
            composerOpen={checksComposerOpen}
            onComposerOpenChange={setChecksComposerOpen}
            supplierEmailTarget={checksSupplierTarget}
            onSupplierEmailClose={() => setChecksSupplierTarget(null)}
          />
          {/* No-email prompt, Checks edition: the address lives
              on the profile in Suppliers & Orders, so this
              prompt points there instead of opening an edit
              form that lives on another tab. */}
          {checksNoEmailSupplier && (
            <TopPopupShell
              zIndex={60}
              onBackdropClick={() => setChecksNoEmailSupplier(null)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={`No email address for ${checksNoEmailSupplier.name}`}
                className="w-full max-w-md rounded-2xl border p-4"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="text-base font-bold">
                  No email address yet
                </h3>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {checksNoEmailSupplier.name} doesn&rsquo;t have an
                  email address on their profile yet, so there&rsquo;s
                  nowhere to send their order email. Add one to their
                  profile in the Suppliers &amp; Orders tab and this
                  button will open a ready-to-send order email
                  addressed to them, listing only their items that
                  need ordering.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded-full px-4 py-2 text-sm font-bold"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }}
                    onClick={() => setChecksNoEmailSupplier(null)}
                  >
                    Got it
                  </button>
                </div>
              </div>
            </TopPopupShell>
          )}
        </section>
      )}

      {rounds.length > 0 && (
        <section aria-label="Recent inventory checks" className="mt-2">
          <button
            type="button"
            aria-expanded={recentOpen}
            aria-label="Recent inventory checks"
            onClick={() => setRecentOpen((v) => !v)}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left"
            style={{ backgroundColor: "var(--accent-soft)" }}
          >
            <Chevron collapsed={!recentOpen} />
            <span className="min-w-0 flex-1 text-base font-bold">
              Recent inventory checks - {rounds.length}
            </span>
            <span className="shrink-0 text-xs font-bold text-[var(--dim)]">
              {recentOpen ? "Hide" : "Show"}
            </span>
          </button>
          {recentOpen && (
          <div className="mt-1 flex flex-col gap-1">
            {rounds.map((r) => {
              const alerts = isFoodBusiness
                ? r.freezerReadings.filter((f) => f.alert)
                : [];
              // TFS rounds store the shift letter as the counter
              // identity and read "Shift A"; anything else stored
              // (a name) shows as-is.
              const counterLabel =
                isTfs && /^[A-D]$/.test(r.counterName)
                  ? `Shift ${r.counterName}`
                  : r.counterName;
              return (
                <div
                  key={r.id}
                  className="rounded-xl border px-3 py-2 text-sm"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <p className="font-semibold">
                    {roundDate(r.createdAt)} · {counterLabel}
                    {r.zoneFilter
                      ? ` · ${r.zoneFilter}`
                      : " · All categories"}
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    {isTfs
                      ? `Flagged ${r.counted} of ${r.total} for the order · `
                      : `Counted ${r.counted} of ${r.total} · ${r.variances.length} variance${r.variances.length === 1 ? "" : "s"} · `}
                    {isTfs
                      ? `${r.belowPar.length} on the order list`
                      : `${r.belowPar.length} at or below par`}
                    {alerts.length > 0
                      ? ` · 🧊 ${alerts
                          .map((f) => `${f.freezer} ${f.tempC}°C`)
                          .join(", ")}`
                      : ""}
                  </p>
                </div>
              );
            })}
          </div>
          )}
        </section>
      )}

      {/* Production & batch log (Derek, 2026-12-08): moved here
          from the Inventory tab — make-in-house needs profiles
          only (Ice Cream Shop, Bakery). The panel itself is
          collapsible and starts collapsed when the app opens. */}
      {business.needs.productionLog && (
        <ProductionLogPanel
          business={business}
          items={items}
          productionLog={productionLog}
        />
      )}
    </div>
  );
}

// ---- POS connection (Inventory tab panel) ---------------------------

type BitPos = NonNullable<BitBusiness["pos"]>;

/** One setup field a provider asks for in the Connect to POS
    panel. `key` matches the details keys stored server-side. */
type PosFieldDef = {
  key: string;
  label: string;
  secret?: boolean;
  hint?: string;
};

/** A named POS provider's own setup: the exact fields the app
    needs, a plain-words step-by-step guide to finding them in
    that provider's dashboard, and any caution the business
    should read first. Researched per provider (Nov 14, 2026). */
type PosProviderDef = {
  name: string;
  intro: string;
  fields: PosFieldDef[];
  steps: string[];
  cautions: string[];
  /** True when the provider offers a Production / Sandbox
      environment choice (Square and Clover only). */
  environment?: boolean;
};

const POS_PROVIDERS: PosProviderDef[] = [
  {
    name: "Square",
    environment: true,
    intro:
      "Square connects with one value: the access token from your own Square developer app. Pick the environment below — Production for the live account, Sandbox for a test account — and use that environment's token.",
    fields: [
      {
        key: "accessToken",
        label: "Access token",
        secret: true,
      },
    ],
    steps: [
      "Go to developer.squareup.com and sign in with the Square account that owns the business.",
      "Click + / New Application (or open an existing application) and name it, for example “HitBit Inventory Sync”.",
      "Open the application, then open Credentials.",
      "Set the environment toggle to the environment you pick below (Production or Sandbox).",
      "Copy that environment's Access token and paste it below.",
    ],
    cautions: [
      "Caution: this token has full access to the whole Square account — payments, refunds, customers, everything. Treat it like a master key: don't share it anywhere else.",
    ],
  },
  {
    name: "Shopify POS",
    intro:
      "Shopify POS sales are ordinary Shopify orders, so one connection covers them. Since January 2026 Shopify no longer lets you create the old in-admin custom app with a copyable token — the working route is a small app you create in Shopify's Dev Dashboard, below.",
    fields: [
      {
        key: "shopDomain",
        label: "Shop domain",
        hint: "Your store's permanent domain, ending in .myshopify.com — not a custom domain.",
      },
      { key: "clientId", label: "Client ID" },
      { key: "clientSecret", label: "Client secret", secret: true },
    ],
    steps: [
      "In Shopify admin, go to Settings → Apps and sales channels → Develop apps.",
      "Click “Build apps in Dev Dashboard” — it opens the Dev Dashboard for your store's organization. (You need to be the store owner, or staff with the Develop permission under App development.)",
      "Choose Apps → Create app → Start from Dev Dashboard, name it (for example “HitBit Inventory Sync”), and click Create.",
      "On “Create a version”, set the Admin API access scopes to read_orders, read_products and read_locations, then click Release.",
      "Install the app on your store: from the app's Installs / Home card, pick the store and approve the scopes.",
      "Open the app's Settings page in the Dev Dashboard and copy the Client ID and Client secret, then paste them below along with your shop domain.",
    ],
    cautions: [],
  },
  {
    name: "Lightspeed Retail (X-Series)",
    intro:
      "Lightspeed Retail comes in two unrelated versions — this is X-Series (your address looks like yourstore.retail.lightspeed.app). It connects with a personal token.",
    fields: [
      {
        key: "domainPrefix",
        label: "Domain prefix",
        hint: "The first part of your Lightspeed address — for mystore.retail.lightspeed.app, the prefix is “mystore”.",
      },
      { key: "personalToken", label: "Personal token", secret: true },
    ],
    steps: [
      "Sign in to Lightspeed Retail (X-Series) as an Admin user.",
      "Go to Setup → Personal tokens.",
      "Click “Add Personal token”.",
      "Give it a name (for example “HitBit Inventory Sync”) and leave the expiry date off, so the connection doesn't lapse.",
      "Click “Generate personal token” and copy the token right away — it is shown only once — then paste it below, together with your domain prefix.",
    ],
    cautions: [
      "Personal tokens are only available on Lightspeed's Plus plan, and only an Admin user can create one — if you don't see Personal tokens under Setup, that's why.",
      "Caution: a personal token is not limited to read-only access — it carries the full permissions of the admin user who created it. Treat it like a master key.",
    ],
  },
  {
    name: "Lightspeed Retail (R-Series)",
    intro:
      "Lightspeed Retail comes in two unrelated versions — this is R-Series. Unlike the others, there is no token or key for you to create and paste here: R-Series connects only when you sign in at Lightspeed and approve this app, and that approval screen can only exist once this app itself is registered with Lightspeed as an OAuth app.",
    fields: [],
    steps: [
      "For now, just save this choice below — nothing else is needed from you today.",
      "Once this app's registration with Lightspeed is complete, you'll click Connect here, sign in at Lightspeed with a user who can authorize apps, review the permissions, and click Authorize.",
      "Lightspeed then sends you back here, and the daily sales sync can use the connection — you never handle a credential.",
    ],
    cautions: [],
  },
  {
    name: "Clover",
    environment: true,
    intro:
      "Clover connects per location: each location is its own merchant, with its own Merchant ID and its own API token. Pick the environment below — Production for a live location, Sandbox for a test merchant — and use that environment's values.",
    fields: [
      {
        key: "merchantId",
        label: "Merchant ID",
        hint: "Per location — repeat this setup for each location you want synced.",
      },
      { key: "apiToken", label: "API token", secret: true },
    ],
    steps: [
      "Find your Merchant ID first: sign in to the Clover Dashboard and open Account & Setup → Merchants (or Business Information) — the Merchant ID is shown under the business name.",
      "Click the Settings gear (top right) → View all settings.",
      "Under Business Operations, open API tokens.",
      "Click “Create new token”, name it (for example “HitBit Inventory Sync”), and tick the Read permissions for Orders, Inventory and Merchant.",
      "Click Create Token, copy the token, and paste it below together with the Merchant ID.",
    ],
    cautions: [
      "Worth knowing: Clover officially describes this dashboard token as a testing token, and its supported route for production apps is installing an approved app from the Clover App Market. In practice the token works and many tools rely on it — but that's the trade-off, and the choice is yours.",
    ],
  },
  {
    name: "Toast",
    intro:
      "Toast connects with read-only “Standard API” credentials you create in Toast Web, plus one restaurant GUID per location.",
    fields: [
      { key: "clientId", label: "Client ID" },
      { key: "clientSecret", label: "Client secret", secret: true },
      {
        key: "restaurantGuid",
        label: "Restaurant GUID",
        hint: "Per location — Toast emails it to you (step 6 below).",
      },
    ],
    steps: [
      "Before you start: you must be an active employee of the location with the Manage Integrations permission, and the location needs a Toast Restaurant Management Suite (RMS) Essentials-or-higher subscription — without those, the pages below won't appear.",
      "Sign in to Toast Web and go to Integrations → Toast API access → Manage credentials.",
      "Click the dropdown arrow on “Create new credentials” and choose Standard API.",
      "Name the credential (for example “HitBit Inventory Sync”), tick the read scopes — orders:read, plus menus:read and restaurants:read — choose the location(s), then Apply → Confirm.",
      "On the Credentials page, copy the Client ID and the client secret right away — the secret is shown only once — and paste them below.",
      "Toast sends an access-confirmation email listing each location's name and restaurant GUID. Copy this location's GUID from that email and paste it below.",
    ],
    cautions: [],
  },
];

function posProviderDef(name: string): PosProviderDef | null {
  return POS_PROVIDERS.find((p) => p.name === name) ?? null;
}

/** Labels for the saved-detail rows in the connection summary. */
const POS_DETAIL_LABELS: Record<string, string> = {
  environment: "Environment",
  accessToken: "Access token",
  shopDomain: "Shop domain",
  clientId: "Client ID",
  clientSecret: "Client secret",
  domainPrefix: "Domain prefix",
  personalToken: "Personal token",
  merchantId: "Merchant ID",
  apiToken: "API token",
  restaurantGuid: "Restaurant GUID",
};

/** How a custom POS can share its data (the popup's choice). */
const POS_SHARE_METHODS = [
  "API key",
  "OAuth sign-in",
  "Webhook",
  "Scheduled CSV export",
] as const;

/** "Custom: <name>" for a custom POS, the plain name otherwise. */
function posDisplayName(pos: BitPos): string {
  return pos.kind === "custom" ? `Custom: ${pos.provider}` : pos.provider;
}

/** " · Sandbox" when the connection points at the provider's test
    environment, so a test connection is never mistaken for a live
    one. Production (or unset) adds nothing. */
function posEnvironmentSuffix(pos: BitPos): string {
  return pos.details?.environment === "Sandbox" ? " · Sandbox" : "";
}

/**
 * The Connect to POS panel: with no connection it lists the six
 * named POS systems plus "Other / Custom POS". Picking a named
 * system shows THAT provider's own setup — the exact fields it
 * needs and a step-by-step guide to finding them in the
 * provider's dashboard (see POS_PROVIDERS). Secrets are stored
 * server-side only and come back masked; the form pre-fills
 * non-secret values and asks for a secret again only to change
 * it. A named save with its fields filled in reads "Credentials
 * saved — daily sync ready"; Lightspeed Retail (R-Series) has
 * no fields — it saves as "Awaiting app registration". Picking
 * Other opens a popup form for an unknown system's connection
 * details, saved as "Details saved". With a connection saved,
 * the panel shows its summary with Change POS (back to the list)
 * and Disconnect (confirmed inline first). Saving stores the
 * setup only — no provider API call is made from it. The summary
 * also carries the daily pull (Alpha 0.67): whether daily sync is
 * on, the last recorded pull's result, and a "Sync now" button
 * that records a sync request and runs the same pull on demand.
 */
function parsePosCsv(text: string): { ref: string; qty: number }[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const splitRow = (row: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i] ?? "";
      if (inQuotes) {
        if (ch === '"') {
          if (row[i + 1] === '"') { cur += '"'; i++; } else inQuotes = false;
        } else cur += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === "," || ch === "\t" || ch === ";") { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitRow(lines[0] ?? "").map((h) => h.trim().toLowerCase());
  const findCol = (names: string[], contains: string[]): number => {
    let idx = headers.findIndex((h) => names.includes(h));
    if (idx >= 0) return idx;
    idx = headers.findIndex((h) => contains.some((c) => h.includes(c)));
    return idx;
  };
  const skuIdx = findCol(["sku", "item sku", "product sku", "upc", "code", "barcode"], ["sku", "upc"]);
  const nameIdx = findCol(["item", "name", "item name", "product", "product name", "description", "title"], ["name", "item", "product"]);
  const qtyIdx = findCol(["qty", "quantity", "sold", "quantity sold", "units", "units sold", "count"], ["qty", "quantity", "sold"]);
  const refIdx = skuIdx >= 0 ? skuIdx : nameIdx;
  if (refIdx < 0 || qtyIdx < 0) return [];
  const out: { ref: string; qty: number }[] = [];
  for (const row of lines.slice(1)) {
    const cols = splitRow(row);
    const ref = (cols[refIdx] ?? "").trim();
    const qty = Math.floor(Number(cols[qtyIdx] ?? ""));
    if (ref && Number.isFinite(qty) && qty > 0) out.push({ ref, qty });
  }
  return out;
}

function PosPanel({
  pos,
  items,
  businessId,
}: {
  pos: BitPos | null;
  items: BitItem[];
  businessId: number;
}) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<"summary" | "list" | "connect">(
    pos ? "summary" : "list",
  );
  const posLog = useQuery({
    queryKey: ["bit-pos-log", businessId],
    queryFn: async () => await api.listBitPosLog({ businessId }),
  });
  const [testItemId, setTestItemId] = useState<string>("");
  const [testQty, setTestQty] = useState<string>("1");
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [csvPreview, setCsvPreview] = useState<
    { ref: string; qty: number; willMatch: boolean; matchedName: string | null }[] | null
  >(null);
  const [csvMsg, setCsvMsg] = useState<string | null>(null);
  const [matchPicks, setMatchPicks] = useState<Record<number, string>>({});
  const invalidatePos = () => {
    void queryClient.invalidateQueries({ queryKey: ["bit"] });
    void queryClient.invalidateQueries({ queryKey: ["bit-pos-log"] });
  };
  const applySale = useMutation({
    mutationFn: async (vars: {
      source: string;
      externalId: string | null;
      lines: { sku?: string | null; name?: string | null; qty: number }[];
    }) => await api.applyBitPosSale({ businessId, ...vars }),
    onSuccess: (res, vars) => {
      if (res.ok) {
        if (vars.source === "Test") {
          setTestMsg(
            res.duplicate
              ? "That sale was already applied (duplicate) — nothing changed."
              : `Test sale applied: ${res.applied} matched, ${res.unmatched} unmatched.`,
          );
        } else {
          setCsvMsg(
            res.duplicate
              ? "That import was already applied (duplicate) — nothing changed."
              : `CSV import applied: ${res.applied} matched, ${res.unmatched} unmatched.`,
          );
          if (!res.duplicate) setCsvPreview(null);
        }
      } else {
        if (vars.source === "Test") setTestMsg(res.error ?? "The test sale couldn't be applied.");
        else setCsvMsg(res.error ?? "The CSV import couldn't be applied.");
      }
      invalidatePos();
    },
    onError: () => setTestMsg("That sale couldn't be applied. Try again."),
  });
  const matchTx = useMutation({
    mutationFn: async (vars: { id: number; itemId: number }) =>
      await api.matchBitPosUnmatched(vars),
    onSuccess: () => invalidatePos(),
  });
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  /** "Sync now": record the request, then run the same daily pull
      the daily trigger runs — the panel shows the recorded result
      as the last pull. */
  const syncNow = useMutation({
    mutationFn: async (): Promise<
      | { ok: false; error: string | null }
      | {
          ok: true;
          error: null;
          ran: boolean;
          run: ApiResponse<typeof api, "pullBitPosDaily">["run"];
        }
    > => {
      const req = await api.requestBitPosSync({ businessId });
      if (!req.ok) return { ok: false, error: req.error };
      const res = await api.pullBitPosDaily({ businessId });
      return { ok: true, error: null, ran: res.ran, run: res.run };
    },
    onSuccess: (res) => {
      if (!res.ok) {
        setSyncMsg(res.error ?? "The sync couldn't be started.");
      } else if (!res.ran || !res.run) {
        setSyncMsg("Daily sync isn't on for this connection yet.");
      } else if (res.run.status === "ok") {
        setSyncMsg(
          `Sync finished: ${res.run.ordersSeen} orders seen, ${res.run.linesApplied} lines applied, ${res.run.linesUnmatched} unmatched${res.run.duplicates > 0 ? `, ${res.run.duplicates} duplicate orders ignored` : ""}.`,
        );
      } else if (res.run.status === "skipped") {
        setSyncMsg(res.run.error ?? "This provider can't be pulled yet.");
      } else {
        setSyncMsg(res.run.error ?? "The sync failed.");
      }
      invalidatePos();
    },
    onError: () => setSyncMsg("The sync couldn't run. Try again."),
  });
  const [provider, setProvider] = useState<string | null>(null);
  /** The picked provider's setup-field inputs. Non-secret fields
      pre-fill from the saved (unmasked) values; secret fields
      start blank — blank means "keep the saved one". */
  const [detailValues, setDetailValues] = useState<Record<string, string>>({});
  const openConnect = (def: PosProviderDef) => {
    const initial: Record<string, string> = {};
    for (const f of def.fields) {
      initial[f.key] =
        !f.secret && pos && pos.provider === def.name
          ? (pos.details?.[f.key as keyof NonNullable<BitPos["details"]>] ?? "")
          : "";
    }
    if (def.environment) {
      initial.environment =
        pos && pos.provider === def.name
          ? (pos.details?.environment ?? "Production")
          : "Production";
    }
    setDetailValues(initial);
    setProvider(def.name);
    setError(null);
    setView("connect");
  };
  const [customOpen, setCustomOpen] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState({
    name: "",
    shareMethod: "API key",
    endpointUrl: "",
    apiKey: "",
    locationId: "",
    notes: "",
  });
  // Backdrop guard (Beta 0.04, audit #6 — Derek approved: "a
  // backdrop tap can never discard typed input"). The Custom POS
  // popup holds typed form input, so while any field differs from
  // its untouched state the popup counts as holding unsaved input
  // and a backdrop tap does nothing; Cancel stays the deliberate
  // exit. With every field untouched, a backdrop tap still closes
  // it as before.
  const customDirty =
    custom.name !== "" ||
    custom.shareMethod !== "API key" ||
    custom.endpointUrl !== "" ||
    custom.apiKey !== "" ||
    custom.locationId !== "" ||
    custom.notes !== "";
  // Escape closes the Custom POS popup under the same guard as
  // its backdrop: never while it holds unsaved input.
  useEffect(() => {
    if (!customOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !customDirty) setCustomOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [customOpen, customDirty]);

  const save = useMutation({
    mutationFn: async (vars: {
      provider: string;
      kind: "named" | "custom";
      shareMethod: string | null;
      endpointUrl: string | null;
      apiKey: string | null;
      locationId: string | null;
      notes: string | null;
      details: {
        environment?: string | null;
        accessToken?: string | null;
        shopDomain?: string | null;
        clientId?: string | null;
        clientSecret?: string | null;
        domainPrefix?: string | null;
        personalToken?: string | null;
        merchantId?: string | null;
        apiToken?: string | null;
        restaurantGuid?: string | null;
      } | null;
    }) => await api.saveBitPosConnection({ businessId, ...vars }),
    onSuccess: (res) => {
      if (res.ok) {
        setError(null);
        setCustomOpen(false);
        setConfirmingDisconnect(false);
        setView("summary");
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setError(res.error ?? "The connection couldn't be saved.");
      }
    },
    onError: () => setError("The connection couldn't be saved. Try again."),
  });

  const disconnect = useMutation({
    mutationFn: async () => await api.clearBitPosConnection({ businessId }),
    onSuccess: () => {
      setConfirmingDisconnect(false);
      setProvider(null);
      setView("list");
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
    },
    onError: () => setError("Disconnecting didn't work. Try again."),
  });

  const field =
    "rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]";
  const fieldStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;
  const primaryBtn =
    "rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--accent-text)]";
  const plainBtn =
    "rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--text)]";

  return (
    <div
      className="rounded-3xl border p-4"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface)",
      }}
    >
      <h3 className="text-base font-bold">Connect to POS</h3>

      {view === "summary" && pos && (
        <div className="mt-1">
          <dl className="mt-1 flex flex-col gap-1 text-sm">
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                Provider
              </dt>
              <dd className="font-bold">
                {posDisplayName(pos)}
                {posEnvironmentSuffix(pos)}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                Status
              </dt>
              <dd>{pos.status}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                Set up
              </dt>
              <dd>{roundDate(pos.connectedAt)}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                Access
              </dt>
              <dd>
                {pos.kind === "named"
                  ? pos.provider === "Lightspeed Retail (R-Series)"
                    ? "Sign-in approval at Lightspeed (OAuth) — no credential is stored here; it activates once this app is registered with Lightspeed."
                    : pos.details
                      ? "The setup values below, saved for the daily sales sync. Secrets are stored on the server and shown masked."
                      : "Read-only access to orders / transactions and the product catalogue, granted by signing in at the provider."
                  : `Shares data by: ${pos.shareMethod ?? "—"}`}
              </dd>
            </div>
            {pos.kind === "named" &&
              pos.details &&
              Object.entries(pos.details)
                .filter(([, v]) => v != null && v !== "")
                .map(([key, v]) => (
                  <div key={key} className="flex gap-2">
                    <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                      {POS_DETAIL_LABELS[key] ?? key}
                    </dt>
                    <dd className="min-w-0 break-all">{v}</dd>
                  </div>
                ))}
            {pos.kind === "custom" && pos.endpointUrl && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                  Endpoint
                </dt>
                <dd className="min-w-0 break-all">{pos.endpointUrl}</dd>
              </div>
            )}
            {pos.kind === "custom" && pos.locationId && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                  Location
                </dt>
                <dd>{pos.locationId}</dd>
              </div>
            )}
            {pos.kind === "custom" && pos.notes && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                  Notes
                </dt>
                <dd>{pos.notes}</dd>
              </div>
            )}
            {pos.kind === "named" && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                  Daily sync
                </dt>
                <dd>
                  {pos.dailySyncOn
                    ? "On — yesterday's completed sales are pulled from the provider automatically once a day and applied to the counts."
                    : pos.provider === "Lightspeed Retail (R-Series)"
                      ? "Not available yet — R-Series connects by sign-in approval once this app is registered with Lightspeed, so there is no credential to pull with."
                      : "Off — it turns on once this connection's setup values are saved."}
                </dd>
              </div>
            )}
            {pos.kind === "named" && (
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 font-semibold text-[var(--dim)]">
                  Last pull
                </dt>
                <dd>
                  {pos.lastSync == null
                    ? "No pull has run yet."
                    : pos.lastSync.status === "ok"
                      ? `${roundDate(pos.lastSync.createdAt)} — ${pos.lastSync.ordersSeen} orders seen, ${pos.lastSync.linesApplied} lines applied, ${pos.lastSync.linesUnmatched} unmatched${pos.lastSync.duplicates > 0 ? `, ${pos.lastSync.duplicates} duplicate orders ignored` : ""}${pos.lastSync.dayKey ? ` (day ${pos.lastSync.dayKey})` : ""}.`
                      : pos.lastSync.status === "skipped"
                        ? `${roundDate(pos.lastSync.createdAt)} — skipped. ${pos.lastSync.error ?? ""}`
                        : `${roundDate(pos.lastSync.createdAt)} — failed. ${pos.lastSync.error ?? ""}`}
                </dd>
              </div>
            )}
          </dl>
          {confirmingDisconnect ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">
                Disconnect {posDisplayName(pos)}? The saved connection
                details will be cleared.
              </span>
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--red)",
                  color: "var(--heart-text)",
                }}
                disabled={disconnect.isPending}
                onClick={() => disconnect.mutate()}
              >
                {disconnect.isPending ? "Disconnecting…" : "Yes, disconnect"}
              </button>
              <button
                type="button"
                className={plainBtn}
                onClick={() => setConfirmingDisconnect(false)}
              >
                Keep it
              </button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {pos.kind === "named" && (
                <button
                  type="button"
                  className={primaryBtn}
                  disabled={syncNow.isPending}
                  onClick={() => syncNow.mutate()}
                >
                  {syncNow.isPending ? "Syncing…" : "Sync now"}
                </button>
              )}
              <button
                type="button"
                className={primaryBtn}
                onClick={() => {
                  setProvider(null);
                  setView("list");
                }}
              >
                Change POS
              </button>
              <button
                type="button"
                className={plainBtn}
                onClick={() => setConfirmingDisconnect(true)}
              >
                Disconnect
              </button>
            </div>
          )}
          {syncMsg && (
            <p className="mt-2 text-sm font-semibold" role="status">
              {syncMsg}
            </p>
          )}
        </div>
      )}

      {view === "list" && (
        <div className="mt-1">
          <p>
            <BitInfoTextButton
              ariaLabel="About connecting a POS"
              text="Pick the point-of-sale system this business uses. BIT can watch its sales to keep counts up to date once the connection is authorized."
            />
          </p>
          <div className="mt-2 flex flex-col gap-1.5">
            {POS_PROVIDERS.map((p) => (
              <button
                key={p.name}
                type="button"
                className="rounded-lg border px-3 py-2 text-left text-sm font-bold"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
                onClick={() => openConnect(p)}
              >
                {p.name}
              </button>
            ))}
            <button
              type="button"
              className="rounded-lg border px-3 py-2 text-left text-sm font-bold"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface-alt)",
              }}
              onClick={() => {
                setError(null);
                setCustomOpen(true);
              }}
            >
              Other / Custom POS
            </button>
          </div>
          {pos && (
            <button
              type="button"
              className="mt-2 text-sm font-bold text-[var(--dim)]"
              onClick={() => setView("summary")}
            >
              ← Back to the current connection
            </button>
          )}
        </div>
      )}

      {view === "connect" && provider && posProviderDef(provider) && (
        <div className="mt-1">
          {(() => {
            const def = posProviderDef(provider) as PosProviderDef;
            const savedHere = pos != null && pos.provider === provider;
            const savedMasked = (key: string): string | null =>
              savedHere
                ? (pos.details?.[
                    key as keyof NonNullable<BitPos["details"]>
                  ] ?? null)
                : null;
            const allFilled = def.fields.every((f) => {
              const v = (detailValues[f.key] ?? "").trim();
              return v !== "" || (f.secret && savedMasked(f.key) != null);
            });
            return (
              <>
                <p className="text-sm font-bold">{def.name}</p>
                <p className="mt-1 text-sm text-[var(--dim)]">{def.intro}</p>

                <h4 className="mt-3 text-sm font-bold">
                  {def.fields.length > 0
                    ? "How to get set up, step by step"
                    : "What happens next"}
                </h4>
                <ol className="mt-1 flex list-decimal flex-col gap-1 pl-5 text-sm text-[var(--dim)]">
                  {def.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                {def.cautions.map((c) => (
                  <p
                    key={c}
                    className="mt-2 rounded-lg px-2 py-1.5 text-sm font-semibold"
                    style={{
                      backgroundColor: "var(--amber-soft)",
                      color: "var(--amber)",
                    }}
                  >
                    {c}
                  </p>
                ))}

                {def.fields.length > 0 && (
                  <form
                    className="mt-3 flex flex-col gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const details: Record<string, string | null> = {};
                      for (const f of def.fields) {
                        details[f.key] =
                          (detailValues[f.key] ?? "").trim() || null;
                      }
                      if (def.environment) {
                        details.environment =
                          detailValues.environment === "Sandbox"
                            ? "Sandbox"
                            : "Production";
                      }
                      save.mutate({
                        provider,
                        kind: "named",
                        shareMethod: null,
                        endpointUrl: null,
                        apiKey: null,
                        locationId: null,
                        notes: null,
                        details,
                      });
                    }}
                  >
                    {def.environment && (
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-semibold text-[var(--dim)]">
                          Environment
                        </span>
                        <div
                          className="flex rounded-full p-1"
                          style={{ backgroundColor: "var(--surface-alt)" }}
                          role="group"
                          aria-label={`${def.name} environment`}
                        >
                          {(["Production", "Sandbox"] as const).map(
                            (env) => (
                              <button
                                key={env}
                                type="button"
                                aria-pressed={
                                  (detailValues.environment ??
                                    "Production") === env
                                }
                                onClick={() =>
                                  setDetailValues({
                                    ...detailValues,
                                    environment: env,
                                  })
                                }
                                className="flex-1 rounded-full px-2 py-1.5 text-sm font-bold"
                                style={
                                  (detailValues.environment ??
                                    "Production") === env
                                    ? {
                                        backgroundColor: "var(--accent)",
                                        color: "var(--accent-text)",
                                      }
                                    : { color: "var(--dim)" }
                                }
                              >
                                {env}
                              </button>
                            ),
                          )}
                        </div>
                        <span className="text-xs font-normal text-[var(--dim)]">
                          Sandbox is the provider's test environment —
                          use it with a test account; its sales never
                          touch a live business.
                        </span>
                      </div>
                    )}
                    {def.fields.map((f) => {
                      const masked = f.secret ? savedMasked(f.key) : null;
                      return (
                        <label
                          key={f.key}
                          className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]"
                        >
                          {f.label}
                          <input
                            type={f.secret ? "password" : "text"}
                            value={detailValues[f.key] ?? ""}
                            aria-label={`${def.name} ${f.label}`}
                            placeholder={
                              masked
                                ? `Saved (${masked}) — leave blank to keep it`
                                : undefined
                            }
                            onChange={(e) =>
                              setDetailValues({
                                ...detailValues,
                                [f.key]: e.target.value,
                              })
                            }
                            className={field}
                            style={fieldStyle}
                            autoComplete="off"
                          />
                          {f.hint && (
                            <span className="font-normal">{f.hint}</span>
                          )}
                          {masked && (
                            <span className="font-normal">
                              A value is already saved ({masked}). Only type
                              a new one if you want to replace it.
                            </span>
                          )}
                        </label>
                      );
                    })}
                    <div className="mt-1 flex flex-wrap gap-2">
                      <button
                        type="submit"
                        className={primaryBtn}
                        disabled={save.isPending || !allFilled}
                      >
                        {save.isPending
                          ? "Saving…"
                          : savedHere
                            ? "Save setup"
                            : `Save ${def.name} setup`}
                      </button>
                      <button
                        type="button"
                        className={plainBtn}
                        onClick={() => {
                          setProvider(null);
                          setView("list");
                        }}
                      >
                        Back
                      </button>
                    </div>
                  </form>
                )}

                {def.fields.length === 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={primaryBtn}
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate({
                          provider,
                          kind: "named",
                          shareMethod: null,
                          endpointUrl: null,
                          apiKey: null,
                          locationId: null,
                          notes: null,
                          details: null,
                        })
                      }
                    >
                      {save.isPending
                        ? "Saving…"
                        : `Save ${def.name} as my POS`}
                    </button>
                    <button
                      type="button"
                      className={plainBtn}
                      onClick={() => {
                        setProvider(null);
                        setView("list");
                      }}
                    >
                      Back
                    </button>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}

      {customOpen && (
        <TopPopupShell
          onBackdropClick={() => {
            // Backdrop guard: never discard typed input — with
            // unsaved input in the fields a backdrop tap does
            // nothing (see customDirty above).
            if (!customDirty) setCustomOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Custom POS details"
            className="w-full max-w-md rounded-2xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="flex items-center gap-1.5 text-base font-bold">
              Custom POS details
              <BitInfoTextButton
                ariaLabel="About custom POS details"
                text="Tell BIT what this system is and how it can share its sales data, so the connection can be set up."
              />
            </h3>
            <form
              className="mt-2 flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!custom.name.trim()) {
                  setError("Give the POS a name.");
                  return;
                }
                save.mutate({
                  provider: custom.name.trim(),
                  kind: "custom",
                  shareMethod: custom.shareMethod,
                  endpointUrl: custom.endpointUrl.trim() || null,
                  apiKey: custom.apiKey.trim() || null,
                  locationId: custom.locationId.trim() || null,
                  notes: custom.notes.trim() || null,
                  details: null,
                });
              }}
            >
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                POS name (required)
                <input
                  {...FIELDS.saveBitPosConnection.provider}
                  value={custom.name}
                  aria-label="Custom POS name"
                  onChange={(e) =>
                    setCustom({ ...custom, name: e.target.value })
                  }
                  className={field}
                  style={fieldStyle}
                  autoComplete="off"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                How it can share data
                <select
                  value={custom.shareMethod}
                  aria-label="How the POS shares data"
                  onChange={(e) =>
                    setCustom({ ...custom, shareMethod: e.target.value })
                  }
                  className={field}
                  style={fieldStyle}
                >
                  {POS_SHARE_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                API endpoint URL
                <input
                  {...FIELDS.saveBitPosConnection.endpointUrl}
                  value={custom.endpointUrl}
                  aria-label="POS API endpoint URL"
                  onChange={(e) =>
                    setCustom({ ...custom, endpointUrl: e.target.value })
                  }
                  className={field}
                  style={fieldStyle}
                  autoComplete="off"
                  inputMode="url"
                  placeholder="https://…"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                API key / access token
                <input
                  {...FIELDS.saveBitPosConnection.apiKey}
                  type="password"
                  value={custom.apiKey}
                  aria-label="POS API key or access token"
                  onChange={(e) =>
                    setCustom({ ...custom, apiKey: e.target.value })
                  }
                  className={field}
                  style={fieldStyle}
                  autoComplete="off"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                Location / store ID (optional)
                <input
                  {...FIELDS.saveBitPosConnection.locationId}
                  value={custom.locationId}
                  aria-label="POS location or store ID"
                  onChange={(e) =>
                    setCustom({ ...custom, locationId: e.target.value })
                  }
                  className={field}
                  style={fieldStyle}
                  autoComplete="off"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                Notes about the system (optional)
                <textarea
                  {...FIELDS.saveBitPosConnection.notes}
                  value={custom.notes}
                  aria-label="Notes about the POS system"
                  onChange={(e) =>
                    setCustom({ ...custom, notes: e.target.value })
                  }
                  className={field}
                  style={fieldStyle}
                  rows={3}
                />
              </label>
              <div className="mt-1 flex flex-wrap gap-2">
                <button
                  type="submit"
                  className={primaryBtn}
                  disabled={save.isPending || !custom.name.trim()}
                >
                  {save.isPending ? "Saving…" : "Save POS details"}
                </button>
                <button
                  type="button"
                  className={plainBtn}
                  onClick={() => setCustomOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </TopPopupShell>
      )}

      {/* ---- POS sync intakes + log (Alpha 0.65) ---- */}
      <div className="mt-4 border-t pt-3" style={{ borderColor: "var(--border)" }}>
        <h4 className="flex items-center gap-1.5 text-sm font-bold">
          Test sale
          <BitInfoTextButton
            ariaLabel="About the test sale"
            text="Works with no POS connected — it runs through the same sale path as a real POS sale."
          />
        </h4>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
            Item
            <select
              aria-label="Test sale item"
              value={testItemId}
              onChange={(e) => setTestItemId(e.target.value)}
              className={field}
              style={fieldStyle}
            >
              <option value="">Pick an item…</option>
              {items.map((it) => (
                <option key={it.id} value={String(it.id)}>
                  {it.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex w-24 flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
            Quantity
            <input
              {...FIELDS.applyBitPosSale.lines.qty}
              aria-label="Test sale quantity"
              type="number"
              value={testQty}
              onChange={(e) => setTestQty(e.target.value)}
              className={field}
              style={fieldStyle}
            />
          </label>
          <button
            type="button"
            className={primaryBtn}
            disabled={applySale.isPending || !testItemId}
            onClick={() => {
              const item = items.find((it) => String(it.id) === testItemId);
              if (!item) return;
              const qty = Math.max(1, Math.floor(Number(testQty) || 1));
              setTestMsg(null);
              applySale.mutate({
                source: "Test",
                externalId: null,
                lines: [
                  item.sku
                    ? { sku: item.sku, qty }
                    : { name: item.name, qty },
                ],
              });
            }}
          >
            Apply test sale
          </button>
        </div>
        {testMsg && <p className="mt-1 text-sm font-semibold">{testMsg}</p>}

        <h4 className="mt-4 flex items-center gap-1.5 text-sm font-bold">
          CSV sales report import
          <BitInfoTextButton
            ariaLabel="About the CSV sales report import"
            text="Upload a CSV with an item/name or SKU column and a qty/quantity/sold column."
          />
        </h4>
        <label className="mt-2 flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          CSV sales report file
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            aria-label="CSV sales report file"
            className={field}
            style={fieldStyle}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              setCsvMsg(null);
              if (!file) { setCsvPreview(null); return; }
              const text = await file.text();
              const parsed = parsePosCsv(text);
              if (parsed.length === 0) {
                setCsvPreview(null);
                setCsvMsg("No sale lines could be read from that CSV — check it has an item/SKU column and a quantity column.");
                return;
              }
              setCsvPreview(
                parsed.map((row) => {
                  const matched =
                    items.find(
                      (it) =>
                        (it.sku && it.sku.toLowerCase() === row.ref.toLowerCase()) ||
                        it.name.toLowerCase() === row.ref.toLowerCase(),
                    ) ?? null;
                  return {
                    ref: row.ref,
                    qty: row.qty,
                    willMatch: matched != null,
                    matchedName: matched?.name ?? null,
                  };
                }),
              );
            }}
          />
        </label>
        {csvPreview && (
          <div className="mt-2">
            <p className="text-sm font-semibold">
              Preview — {csvPreview.filter((r) => r.willMatch).length} will match,{" "}
              {csvPreview.filter((r) => !r.willMatch).length} won&apos;t match
            </p>
            <ul className="mt-1 flex flex-col gap-0.5 text-sm">
              {csvPreview.map((row, i) => (
                <li key={`${row.ref}-${i}`}>
                  {row.willMatch
                    ? `Will match: ${row.matchedName ?? row.ref} × ${row.qty}`
                    : `Won't match: ${row.ref} × ${row.qty}`}
                </li>
              ))}
            </ul>
            <button
              type="button"
              className={`${primaryBtn} mt-2`}
              disabled={applySale.isPending}
              onClick={() => {
                setCsvMsg(null);
                applySale.mutate({
                  source: "CSV import",
                  externalId: null,
                  lines: csvPreview.map((row) => ({
                    sku: row.ref,
                    name: row.ref,
                    qty: row.qty,
                  })),
                });
              }}
            >
              Apply CSV import
            </button>
          </div>
        )}
        {csvMsg && <p className="mt-1 text-sm font-semibold">{csvMsg}</p>}

        {pos &&
          pos.kind === "custom" &&
          (pos.shareMethod === "Webhook" || pos.shareMethod === "API key") && (
            <div className="mt-4">
              <h4 className="text-sm font-bold">Webhook intake</h4>
              {pos.intakeToken ? (
                <div className="mt-1 text-sm">
                  <p>
                    Intake token:{" "}
                    <span className="break-all font-bold">{pos.intakeToken}</span>
                  </p>
                  <p className="mt-1 text-[var(--dim)]">
                    Have the POS POST a JSON sale together with this token to the
                    app&apos;s POS intake action (applyBitPosWebhookSale):
                  </p>
                  <pre className="mt-1 overflow-x-auto rounded-lg p-2 text-xs" style={{ backgroundColor: "var(--surface-alt)" }}>
{`{ "token": "<intake token>", "transaction_id": "...", "lines": [{ "sku": "...", "qty": 1 }] }`}
                  </pre>
                  <p className="mt-1 text-[var(--dim)]">
                    Each line uses {`{"sku" or "name": "...", "qty": n}`}. This app
                    does not expose a public webhook URL, so the POS (or a small
                    relay you control) calls that action with the token above —
                    no public URL is shown because none exists yet.
                  </p>
                </div>
              ) : (
                <p className="mt-1 text-sm text-[var(--dim)]">
                  Re-save this connection to generate its intake token.
                </p>
              )}
            </div>
          )}

        <h4 className="mt-4 text-sm font-bold">POS log</h4>
        {posLog.isLoading && <p className="mt-1 text-sm text-[var(--dim)]">Loading POS log…</p>}
        {posLog.data && posLog.data.transactions.length === 0 && posLog.data.unmatched.length === 0 && (
          <p className="mt-1 text-sm text-[var(--dim)]">No POS transactions yet.</p>
        )}
        {posLog.data && posLog.data.transactions.length > 0 && (
          <ul className="mt-1 flex flex-col gap-1.5">
            {posLog.data.transactions.map((tx) => (
              <li
                key={tx.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 text-sm"
                style={{ borderColor: "var(--border)" }}
              >
                <span className="font-bold">{tx.itemName ?? tx.posRef}</span>
                <span>× {tx.quantity}</span>
                <span className="text-[var(--dim)]">{tx.source}</span>
                <span className="text-[var(--dim)]">{roundDate(tx.createdAt)}</span>
                <span className="text-[var(--dim)]">
                  {tx.actor === "connected" ? "Connected account" : "Primary"}
                  {tx.permanent ? " · Permanent" : ""}
                </span>
                {tx.belowPar && !tx.undone && (
                  <span
                    className="rounded-full px-2 py-0.5 text-xs font-bold"
                    style={{ backgroundColor: "var(--amber-soft)", color: "var(--amber)" }}
                  >
                    Below par
                  </span>
                )}
                {tx.undone && (
                  <span className="font-semibold text-[var(--dim)]">Undone</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {posLog.data && posLog.data.unmatched.length > 0 && (
          <div className="mt-3">
            <h5 className="text-sm font-bold">Unmatched lines</h5>
            <ul className="mt-1 flex flex-col gap-1.5">
              {posLog.data.unmatched.map((u) => (
                <li
                  key={u.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 text-sm"
                  style={{ borderColor: "var(--border)" }}
                >
                  <span className="font-bold">{u.posRef || "(no reference)"}</span>
                  <span>× {u.quantity}</span>
                  <span className="text-[var(--dim)]">{u.source}</span>
                  <span className="text-[var(--dim)]">{roundDate(u.createdAt)}</span>
                  <label className="flex items-center gap-1 text-xs font-semibold text-[var(--dim)]">
                    Match to item
                    <select
                      aria-label={`Match ${u.posRef} to item`}
                      value={matchPicks[u.id] ?? ""}
                      onChange={(e) =>
                        setMatchPicks((prev) => ({ ...prev, [u.id]: e.target.value }))
                      }
                      className={field}
                      style={fieldStyle}
                    >
                      <option value="">Pick an item…</option>
                      {items.map((it) => (
                        <option key={it.id} value={String(it.id)}>
                          {it.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    aria-label={`Match ${u.posRef} to selected item`}
                    className={primaryBtn}
                    disabled={matchTx.isPending || !matchPicks[u.id]}
                    onClick={() => {
                      const itemId = Number(matchPicks[u.id]);
                      if (itemId) matchTx.mutate({ id: u.id, itemId });
                    }}
                  >
                    Match to item
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

// ---- Inventory tab ----------------------------------------------------

/**
 * One item's expiry control (Alpha 0.75 expiry tracking, shown
 * only for businesses whose needs profile includes it): a date
 * input to set / edit / clear the item's expiry date, plus the
 * flag the date earns — "Expired" in the alert style once the
 * date has passed, a "Use first" flag within 3 days (Beta 0.03,
 * audit #14 — the same window as the household side's expiry
 * chip, so both sides share one definition of close-to-expiry),
 * and the days remaining shown whenever a date is set. No date =
 * no flag and the item behaves exactly as before.
 */
function BitItemExpiryRow({
  item,
  onSet,
}: {
  item: BitItem;
  onSet: (date: string | null) => void;
}) {
  const days = item.expiryDate ? daysUntilExpiry(item.expiryDate) : null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      <label
        htmlFor={`bit-expiry-${item.id}`}
        className="text-xs font-semibold text-[var(--dim)]"
      >
        Expiry
      </label>
      <input
        id={`bit-expiry-${item.id}`}
        type="date"
        aria-label={`Expiry date for ${item.name}`}
        value={item.expiryDate ?? ""}
        onChange={(e) => onSet(e.target.value ? e.target.value : null)}
        className="rounded-md border px-1.5 py-0.5 text-xs font-normal text-[var(--text)]"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      />
      {days != null && item.expiryDate && days < 0 && (
        <>
          <span
            className="rounded-full px-2 py-0.5 text-[13px] font-bold"
            style={{
              backgroundColor: "var(--red-soft)",
              color: "var(--red)",
            }}
          >
            Expired
          </span>
          <span className="text-xs text-[var(--dim)]">
            {formatExpiryDate(item.expiryDate)}
          </span>
        </>
      )}
      {days != null && item.expiryDate && days >= 0 && days <= 3 && (
        <>
          <span
            className="rounded-full px-2 py-0.5 text-[13px] font-bold"
            style={{
              backgroundColor: "var(--amber-soft)",
              color: "var(--amber)",
            }}
          >
            Use first
          </span>
          <span className="text-xs text-[var(--dim)]">
            {days === 0
              ? "expires today"
              : days === 1
                ? "expires tomorrow"
                : `expires in ${days} days`}
          </span>
        </>
      )}
      {days != null && item.expiryDate && days > 3 && (
        <span className="text-xs text-[var(--dim)]">
          Expires {formatExpiryDate(item.expiryDate)} · {days} days left
        </span>
      )}
    </div>
  );
}

const WASTE_REASONS = ["Spoilage", "Expired", "Breakage", "Other"] as const;
// Ice-cream waste reasons (Derek, 2026-12-09): the reasons a
// make-in-house ice cream shop actually throws tubs away for,
// offered by the waste log on Ice Cream Shop businesses instead
// of the generic list — overproduction first, since it's the
// biggest controllable waste cost in the shop — with Spoilage,
// Expired and Other kept from the generic list.
const ICE_CREAM_WASTE_REASONS = [
  "Overproduction",
  "Past its best",
  "Melted",
  "Dropped/damaged",
  "Freezer failure",
  "Spoilage",
  "Expired",
  "Other",
] as const;
type WasteReason =
  | (typeof WASTE_REASONS)[number]
  | (typeof ICE_CREAM_WASTE_REASONS)[number];

/**
 * The waste log (Alpha 0.75, needs profiles with a waste log —
 * Restaurant, Independent Restaurant and Ice Cream Shop):
 * record an item, a quantity and a reason — logging deducts the
 * quantity from the item's on-hand count — and the business's
 * waste history below it. Ice Cream Shop businesses pick from
 * the ice-cream reason list (ICE_CREAM_WASTE_REASONS) instead of
 * the generic one.
 */
function WasteLogPanel({
  business,
  items,
  wasteLog,
}: {
  business: BitBusiness;
  items: BitItem[];
  wasteLog: BitWasteEntry[];
}) {
  const queryClient = useQueryClient();
  const [itemId, setItemId] = useState<number | null>(null);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState<WasteReason>("Spoilage");
  // Ice Cream Shop businesses pick from the ice-cream reason list;
  // every other waste-log business keeps the generic one.
  const reasons: readonly WasteReason[] =
    business.type === "Ice Cream Shop" ? ICE_CREAM_WASTE_REASONS : WASTE_REASONS;
  // If the picked reason isn't on this business's list (e.g. the
  // panel was showing another business's list), fall back to the
  // list's first reason so the select and the save always agree.
  const effectiveReason: WasteReason = reasons.includes(reason)
    ? reason
    : (reasons[0] ?? "Other");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selectedId = itemId ?? items[0]?.id ?? null;
  const selectedItem = items.find((i) => i.id === selectedId) ?? null;

  const logWaste = useMutation({
    mutationFn: async () =>
      await api.logBitWaste({
        businessId: business.id,
        itemId: selectedId ?? 0,
        quantity: Math.max(1, Math.floor(Number(qty) || 0)),
        reason: effectiveReason,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setError(null);
        setMsg(
          `Logged — ${selectedItem?.name ?? "item"} is down to ${res.onHand ?? 0} on hand.`,
        );
        setQty("");
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setMsg(null);
        setError(res.error ?? "That waste entry couldn't be logged.");
      }
    },
    onError: () => {
      setMsg(null);
      setError("That waste entry couldn't be logged. Try again.");
    },
  });

  const fieldCls =
    "rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]";
  const fieldStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;

  return (
    <section
      aria-label="Waste log"
      className="rounded-3xl border p-4"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface)",
      }}
    >
      <h3 className="flex items-center gap-1.5 text-base font-bold">
        Waste log
        <BitInfoTextButton
          ariaLabel="About the waste log"
          text="Log wasted stock and pick the reason it was thrown out — the quantity comes off the item's on-hand count and the entry is kept in the history below."
        />
      </h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="col-span-2 flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Item
          <select
            aria-label="Waste item"
            value={selectedId ?? ""}
            onChange={(e) => setItemId(Number(e.target.value))}
            className={fieldCls}
            style={fieldStyle}
          >
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({fmtCount(i.onHand)} {i.unit} on hand)
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Quantity
          <input
            {...FIELDS.logBitWaste.quantity}
            type="number"
            step={1}
            value={qty}
            aria-label="Waste quantity"
            onChange={(e) => setQty(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Reason
          <select
            aria-label="Waste reason"
            value={effectiveReason}
            onChange={(e) => setReason(e.target.value as WasteReason)}
            className={fieldCls}
            style={fieldStyle}
          >
            {reasons.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}
      {msg && <p className="mt-2 text-sm font-semibold">{msg}</p>}
      <button
        type="button"
        className="mt-3 rounded-full px-4 py-2 text-sm font-bold"
        style={{
          backgroundColor: "var(--accent)",
          color: "var(--accent-text)",
          opacity: selectedId == null || !(Number(qty) > 0) ? 0.5 : 1,
        }}
        disabled={
          logWaste.isPending || selectedId == null || !(Number(qty) > 0)
        }
        onClick={() => logWaste.mutate()}
      >
        {logWaste.isPending ? "Logging…" : "Log waste"}
      </button>
      {wasteLog.length > 0 && (
        <div className="mt-3">
          <p className="text-sm font-bold">Waste history</p>
          <div className="mt-1 flex flex-col">
            {wasteLog.map((w) => (
              <div
                key={w.id}
                className={`flex flex-wrap items-baseline justify-between gap-2 border-b py-1.5 last:border-b-0 ${w.undone ? "opacity-55" : ""}`}
                style={{ borderColor: "var(--border)" }}
              >
                <span className="min-w-0 text-sm font-semibold">
                  {w.itemName}{" "}
                  <span className="font-normal text-[var(--dim)]">
                    — {w.quantity} {w.unit} · {w.reason}
                    <ActorTag actor={w.actor} permanent={w.permanent} />
                  </span>
                  {w.undone && (
                    <span className="ml-1 text-xs font-bold text-[var(--dim)]">
                      Undone
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-baseline gap-2">
                  <span className="text-xs text-[var(--dim)]">
                    {roundDate(w.createdAt)}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * The production & batch log (Derek, 2026-12-08; make-in-house
 * needs profiles — Ice Cream Shop, Bakery): record a batch per
 * item — the date it was made, its size, the ingredients used and
 * what it yielded — and logging ADDS the yield to the item's
 * on-hand count. The batch history below is the record the
 * production charts in Analytics read from. Moved from the
 * Inventory tab to the Inventory Checks tab (Derek, 2026-12-08)
 * as a collapsible section that starts collapsed when the app
 * opens.
 */
function ProductionLogPanel({
  business,
  items,
  productionLog,
}: {
  business: BitBusiness;
  items: BitItem[];
  productionLog: BitProductionEntry[];
}) {
  const queryClient = useQueryClient();
  const [itemId, setItemId] = useState<number | null>(null);
  const [madeOn, setMadeOn] = useState(() => todayKeyInZone());
  const [yieldQty, setYieldQty] = useState("");
  const [batchCost, setBatchCost] = useState("");
  const [batchSize, setBatchSize] = useState("");
  const [ingredients, setIngredients] = useState("");
  const [notes, setNotes] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Collapsible, collapsed when the app opens (Derek,
  // 2026-12-08): the panel starts closed every time it mounts.
  const [open, setOpen] = useState(false);
  const selectedId = itemId ?? items[0]?.id ?? null;
  const selectedItem = items.find((i) => i.id === selectedId) ?? null;
  const fractional = business.needs.fractionalCounting;

  const logBatch = useMutation({
    mutationFn: async () =>
      await api.logBitProduction({
        businessId: business.id,
        itemId: selectedId ?? 0,
        madeOn,
        yieldQty: Number(yieldQty) || 0,
        batchCost: batchCost.trim() ? Number(batchCost) : null,
        batchSize: batchSize.trim() ? batchSize.trim() : null,
        ingredients: ingredients.trim() ? ingredients.trim() : null,
        notes: notes.trim() ? notes.trim() : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setError(null);
        setMsg(
          `Logged — ${selectedItem?.name ?? "item"} is up to ${fmtCount(res.onHand ?? 0)} on hand.`,
        );
        setYieldQty("");
        setBatchCost("");
        setBatchSize("");
        setIngredients("");
        setNotes("");
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setMsg(null);
        setError(res.error ?? "That batch couldn't be logged.");
      }
    },
    onError: () => {
      setMsg(null);
      setError("That batch couldn't be logged. Try again.");
    },
  });

  // This week's production at a glance, from the entries on
  // record (the log keeps the newest 50): batches logged in the
  // last 7 days and the yield they added, undone entries aside.
  const weekCutoff = (() => {
    const [y = 1970, m = 1, d = 1] = todayKeyInZone()
      .split("-")
      .map(Number);
    return new Date(y, m - 1, d - 6).getTime();
  })();
  const weekEntries = productionLog.filter((p) => {
    if (p.undone) return false;
    const [y = 1970, m = 1, d = 1] = p.madeOn.split("-").map(Number);
    return new Date(y, m - 1, d).getTime() >= weekCutoff;
  });
  const weekYield = weekEntries.reduce((sum, p) => sum + p.yieldQty, 0);

  const fieldCls =
    "rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]";
  const fieldStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;

  return (
    <section
      aria-label="Production and batch log"
      className="rounded-3xl border p-4"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface)",
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label="Production and batch log"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 text-left"
      >
        <Chevron collapsed={!open} />
        <span className="min-w-0 flex-1 text-base font-bold">
          Production &amp; batch log
        </span>
        <span className="shrink-0 text-xs font-bold text-[var(--dim)]">
          {open ? "Hide" : "Show"}
        </span>
      </button>
      {open && (
        <>
          <p className="mt-1">
            <BitInfoTextButton
              ariaLabel="About the production and batch log"
              text="Log every batch you make: pick what was made, the date, the batch size and the ingredients used — the yield is added to the item's on-hand count and the batch is kept in the history below. Add the batch cost when you know it: cost divided by yield is what the Cost per tub chart in Analytics draws."
            />
          </p>
      {weekEntries.length > 0 && (
        <p className="mt-1 text-sm text-[var(--dim)]">
          {weekEntries.length} batch{weekEntries.length === 1 ? "" : "es"}{" "}
          in the last 7 days · {fmtCount(weekYield)} made
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="col-span-2 flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          What was made
          <select
            aria-label="Batch item"
            value={selectedId ?? ""}
            onChange={(e) => setItemId(Number(e.target.value))}
            className={fieldCls}
            style={fieldStyle}
          >
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({fmtCount(i.onHand)} {i.unit} on hand)
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Date made
          <input
            {...FIELDS.logBitProduction.madeOn}
            type="date"
            value={madeOn}
            aria-label="Date batch was made"
            onChange={(e) => setMadeOn(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Yield{selectedItem ? ` (${selectedItem.unit})` : ""}
          <input
            {...FIELDS.logBitProduction.yieldQty}
            type="number"
            step={fractional ? 0.1 : 1}
            value={yieldQty}
            aria-label="Batch yield"
            onChange={(e) => setYieldQty(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Batch cost ($)
          <input
            {...FIELDS.logBitProduction.batchCost}
            type="number"
            step="0.01"
            value={batchCost}
            aria-label="Batch cost in dollars"
            placeholder="Optional"
            onChange={(e) => setBatchCost(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Batch size
          <input
            {...FIELDS.logBitProduction.batchSize}
            type="text"
            value={batchSize}
            aria-label="Batch size"
            placeholder="e.g. 12 L batch"
            onChange={(e) => setBatchSize(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </label>
        <label className="col-span-2 flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Ingredients used
          <input
            {...FIELDS.logBitProduction.ingredients}
            type="text"
            value={ingredients}
            aria-label="Ingredients used"
            placeholder="e.g. cream, sugar, cocoa, vanilla"
            onChange={(e) => setIngredients(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </label>
        <label className="col-span-2 flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Notes
          <input
            {...FIELDS.logBitProduction.notes}
            type="text"
            value={notes}
            aria-label="Batch notes"
            placeholder="Optional"
            onChange={(e) => setNotes(e.target.value)}
            className={fieldCls}
            style={fieldStyle}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}
      {msg && <p className="mt-2 text-sm font-semibold">{msg}</p>}
      <button
        type="button"
        className="mt-3 rounded-full px-4 py-2 text-sm font-bold"
        style={{
          backgroundColor: "var(--accent)",
          color: "var(--accent-text)",
          opacity: selectedId == null || !(Number(yieldQty) > 0) ? 0.5 : 1,
        }}
        disabled={
          logBatch.isPending || selectedId == null || !(Number(yieldQty) > 0)
        }
        onClick={() => logBatch.mutate()}
      >
        {logBatch.isPending ? "Logging…" : "Log batch"}
      </button>
      {productionLog.length > 0 && (
        <div className="mt-3">
          <p className="text-sm font-bold">Batch history</p>
          <div className="mt-1 flex flex-col">
            {productionLog.map((p) => (
              <div
                key={p.id}
                className={`border-b py-1.5 last:border-b-0 ${p.undone ? "opacity-55" : ""}`}
                style={{ borderColor: "var(--border)" }}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0 text-sm font-semibold">
                    {p.itemName}{" "}
                    <span className="font-normal text-[var(--dim)]">
                      — {fmtCount(p.yieldQty)} {p.unit} made
                      {p.batchSize ? ` · batch ${p.batchSize}` : ""}
                      {p.batchCost != null
                        ? ` · cost ${fmtMoney(p.batchCost)}`
                        : ""}
                      <ActorTag actor={p.actor} permanent={p.permanent} />
                    </span>
                    {p.undone && (
                      <span className="ml-1 text-xs font-bold text-[var(--dim)]">
                        Undone
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-[var(--dim)]">
                    {formatExpiryDate(p.madeOn)}
                  </span>
                </div>
                {(p.ingredients || p.notes) && (
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    {p.ingredients}
                    {p.ingredients && p.notes ? " · " : ""}
                    {p.notes}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
        </>
      )}
    </section>
  );
}

/**
 * Cloud backup providers (Beta 0.18): the clouds this app can
 * connect with the business's OWN credentials — the setup
 * wizard's Cloud step and the settings drawer's Connect Cloud
 * panel share this list, the search over it, and the credential
 * fields. OAuth providers (Google Drive, Dropbox, OneDrive,
 * Box) connect with the owner's own OAuth client + a refresh
 * token minted for it; WebDAV (Nextcloud, ownCloud, a NAS) with
 * a server address + username + password; S3 with an access key
 * (Amazon S3, or an S3-compatible store via its endpoint).
 * iCloud Drive and MEGA expose no third-party API an app like
 * this can use, so they are listed honestly as not connectable
 * in-app instead of pretending.
 */
type CloudProviderId =
  | "google"
  | "dropbox"
  | "onedrive"
  | "box"
  | "webdav"
  | "s3"
  | "icloud"
  | "mega";

interface CloudProviderInfo {
  id: CloudProviderId;
  name: string;
  /** Extra words the provider search matches (e.g. "nextcloud"
      finds the WebDAV entry). */
  keywords: string;
  blurb: string;
  connectable: boolean;
  unavailableNote?: string;
}

const CLOUD_PROVIDERS: CloudProviderInfo[] = [
  {
    id: "google",
    name: "Google Drive",
    keywords: "google drive gmail gdrive",
    blurb: "Your own Google Cloud OAuth client + refresh token.",
    connectable: true,
  },
  {
    id: "dropbox",
    name: "Dropbox",
    keywords: "dropbox",
    blurb: "Your own Dropbox app key + secret + refresh token.",
    connectable: true,
  },
  {
    id: "onedrive",
    name: "Microsoft OneDrive",
    keywords: "microsoft onedrive office 365 sharepoint",
    blurb: "Your own Azure app registration + refresh token.",
    connectable: true,
  },
  {
    id: "box",
    name: "Box",
    keywords: "box",
    blurb: "Your own Box app client ID + secret + refresh token.",
    connectable: true,
  },
  {
    id: "webdav",
    name: "WebDAV — Nextcloud, ownCloud, NAS",
    keywords: "webdav nextcloud owncloud synology nas server self-hosted",
    blurb: "Server address + username + password or app password.",
    connectable: true,
  },
  {
    id: "s3",
    name: "Amazon S3 / S3-compatible storage",
    keywords:
      "amazon s3 aws backblaze b2 wasabi minio cloudflare r2 object storage",
    blurb: "Access key + secret + bucket (+ endpoint for S3-compatible stores).",
    connectable: true,
  },
  {
    id: "icloud",
    name: "Apple iCloud Drive",
    keywords: "apple icloud",
    blurb: "Apple doesn't offer other apps an iCloud Drive API.",
    connectable: false,
    unavailableNote:
      "Apple doesn't let other apps connect to iCloud Drive, so it can't be connected here.",
  },
  {
    id: "mega",
    name: "MEGA",
    keywords: "mega",
    blurb: "MEGA has no official API for apps like this one.",
    connectable: false,
    unavailableNote:
      "MEGA doesn't offer an official API for apps like this one, so it can't be connected here.",
  },
];

function cloudProviderName(id: string | null | undefined): string {
  return (
    CLOUD_PROVIDERS.find((p) => p.id === id)?.name ?? "Cloud"
  );
}

/** The connect form's values, shared by the wizard's Cloud step
    and the Connect Cloud panel. One flat shape; each provider
    reads only its own fields. */
interface CloudFormState {
  provider: CloudProviderId | null;
  search: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderName: string;
  webdavUrl: string;
  webdavUsername: string;
  webdavPassword: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  s3Bucket: string;
  s3Region: string;
  s3Endpoint: string;
}

function emptyCloudForm(): CloudFormState {
  return {
    provider: null,
    search: "",
    clientId: "",
    clientSecret: "",
    refreshToken: "",
    folderName: "HitBit manifest backups",
    webdavUrl: "",
    webdavUsername: "",
    webdavPassword: "",
    s3AccessKeyId: "",
    s3SecretAccessKey: "",
    s3Bucket: "",
    s3Region: "",
    s3Endpoint: "",
  };
}

const OAUTH_PROVIDER_IDS: CloudProviderId[] = [
  "google",
  "dropbox",
  "onedrive",
  "box",
];

/** Why the picked provider can't connect yet (the missing-fields
    message shown beside the form), or null when the form is
    complete. No provider picked also returns null — there is
    nothing to connect until one is. */
function cloudFormMissing(form: CloudFormState): string | null {
  const p = form.provider;
  if (!p) return null;
  const info = CLOUD_PROVIDERS.find((x) => x.id === p);
  if (!info?.connectable) {
    return info?.unavailableNote ?? null;
  }
  if (OAUTH_PROVIDER_IDS.includes(p)) {
    if (
      !form.clientId.trim() ||
      !form.clientSecret.trim() ||
      !form.refreshToken.trim()
    ) {
      return `Paste your ${info.name} OAuth client ID, client secret and refresh token first — all three come from your own ${info.name} developer setup (steps below).`;
    }
    return null;
  }
  if (p === "webdav") {
    if (
      !form.webdavUrl.trim() ||
      !form.webdavUsername.trim() ||
      !form.webdavPassword
    ) {
      return "Enter the WebDAV server address, username and password first.";
    }
    return null;
  }
  if (p === "s3") {
    if (
      !form.s3AccessKeyId.trim() ||
      !form.s3SecretAccessKey ||
      !form.s3Bucket.trim() ||
      !form.s3Region.trim()
    ) {
      return "Enter the access key ID, secret access key, bucket and region first.";
    }
    return null;
  }
  return null;
}

/** Builds the connectBitCloud arguments from a complete form. */
function cloudConnectArgs(
  businessId: number | null | undefined,
  form: CloudFormState,
) {
  return {
    businessId,
    provider: (form.provider ?? "google") as
      | "google"
      | "dropbox"
      | "onedrive"
      | "box"
      | "webdav"
      | "s3",
    clientId: form.clientId.trim(),
    clientSecret: form.clientSecret.trim(),
    refreshToken: form.refreshToken.trim(),
    folderName: form.folderName.trim(),
    webdavUrl: form.webdavUrl.trim(),
    webdavUsername: form.webdavUsername.trim(),
    webdavPassword: form.webdavPassword,
    s3AccessKeyId: form.s3AccessKeyId.trim(),
    s3SecretAccessKey: form.s3SecretAccessKey,
    s3Bucket: form.s3Bucket.trim(),
    s3Region: form.s3Region.trim(),
    s3Endpoint: form.s3Endpoint.trim(),
  };
}

const cloudFieldCls =
  "w-full rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]";
const cloudFieldStyle = {
  borderColor: "var(--border)",
  backgroundColor: "var(--surface)",
} as const;

/**
 * The provider search + picker + credential fields, shared by
 * the setup wizard's Cloud step and the Inventory tab's Connect
 * Cloud panel. Purely controlled: the parent owns the form state
 * and runs the actual connect (the wizard connects at Finish,
 * once the business exists; the panel connects on its button).
 */
function CloudProviderFields({
  form,
  onChange,
}: {
  form: CloudFormState;
  onChange: (next: CloudFormState) => void;
}) {
  const set = (patch: Partial<CloudFormState>) =>
    onChange({ ...form, ...patch });
  const q = form.search.trim().toLowerCase();
  const matches = CLOUD_PROVIDERS.filter(
    (p) =>
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.keywords.includes(q),
  );
  const picked = CLOUD_PROVIDERS.find((p) => p.id === form.provider);
  const missing = cloudFormMissing(form);
  // Voice search (the standing search-bar rule): the same
  // microphone option BIT Inventory Checks has — tap to talk
  // where speech recognition exists; in the in-app view the
  // tap focuses the bar and its placeholder switches to
  // "Activate mic on keyboard (bottom right)". The matching
  // providers already populate in the list under the bar,
  // live as each word lands.
  const cloudVoice = useVoiceSearch({
    onText: (text) => set({ search: text }),
  });

  const labelCls =
    "flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]";

  return (
    <div>
      <label className="flex flex-col gap-1 text-sm font-semibold text-[var(--dim)]">
        Search cloud providers
        <span className="flex items-stretch gap-2">
          <input
            ref={cloudVoice.inputRef}
            type="search"
            value={form.search}
            onChange={(e) => {
              set({ search: e.target.value });
              cloudVoice.clearHint();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                set({ search: "" });
                cloudVoice.clearHint();
              }
            }}
            placeholder={cloudVoice.placeholder(
              "Search — Google Drive, Dropbox, Nextcloud…",
            )}
            aria-label="Search cloud providers"
            className="no-callout min-w-0 flex-1 rounded-xl border px-3 py-2 text-base font-normal text-[var(--text)]"
            style={cloudFieldStyle}
            autoComplete="off"
          />
          <VoiceMicButton
            listening={cloudVoice.listening}
            onToggle={cloudVoice.toggle}
            subject="a cloud provider"
          />
        </span>
      </label>
      <VoiceSearchStatus
        listening={cloudVoice.listening}
        note={cloudVoice.note}
      />
      <div className="mt-2 flex flex-col gap-1.5">
        {matches.length === 0 && (
          <p className="text-sm text-[var(--dim)]">
            No cloud provider matches that search. The ones this
            app can connect are Google Drive, Dropbox, Microsoft
            OneDrive, Box, any WebDAV server (Nextcloud, ownCloud,
            a NAS) and Amazon S3 or S3-compatible storage.
          </p>
        )}
        {matches.map((p) => {
          const selected = form.provider === p.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={selected}
              onClick={() =>
                set({ provider: selected ? null : p.id })
              }
              className="rounded-xl border-2 px-3 py-2 text-left"
              style={
                selected
                  ? {
                      borderColor: "var(--accent)",
                      backgroundColor: "var(--accent-soft)",
                    }
                  : {
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface)",
                    }
              }
            >
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-bold">
                  {selected ? `✓ ${p.name}` : p.name}
                </span>
                <span
                  className="text-xs font-bold"
                  style={{
                    color: p.connectable
                      ? "var(--accent)"
                      : "var(--dim)",
                  }}
                >
                  {p.connectable ? "Can connect" : "Not in-app"}
                </span>
              </span>
              <span className="mt-0.5 block text-xs text-[var(--dim)]">
                {p.blurb}
              </span>
            </button>
          );
        })}
      </div>

      {picked && !picked.connectable && (
        <p className="mt-3 text-sm font-semibold text-[var(--red)]">
          {picked.unavailableNote}
        </p>
      )}

      {picked?.connectable &&
        OAUTH_PROVIDER_IDS.includes(picked.id) && (
          <div className="mt-3">
            {picked.id === "google" ? (
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                <li>
                  In the{" "}
                  <a
                    className="font-semibold underline"
                    href="https://console.cloud.google.com/apis/credentials"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Google Cloud Console
                  </a>
                  , in your own project: enable the Google Drive
                  API, then create an OAuth client ID.
                </li>
                <li>
                  Open{" "}
                  <a
                    className="font-semibold underline"
                    href="https://developers.google.com/oauthplayground"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Google's OAuth 2.0 Playground
                  </a>
                  , pick “Drive API v3” and the drive.file scope,
                  open the gear menu, tick “Use your own OAuth
                  credentials”, and enter your client ID and
                  secret.
                </li>
                <li>
                  Authorize with the Google account whose Drive
                  should hold the backups, then exchange the code
                  for tokens and copy the{" "}
                  <span className="font-semibold">
                    refresh token
                  </span>
                  .
                </li>
                <li>Paste the three values here.</li>
              </ol>
            ) : (
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                <li>
                  Create an app / OAuth client in {picked.name}'s
                  developer console — it's yours; nothing is
                  shared with anyone else's business.
                </li>
                <li>
                  Run that client's OAuth sign-in flow once with
                  offline access (the provider's own API tools, or
                  a tool like Postman with your client ID and
                  secret) and copy the{" "}
                  <span className="font-semibold">
                    refresh token
                  </span>{" "}
                  it issues.
                </li>
                <li>Paste the three values here.</li>
              </ol>
            )}
            <div className="mt-3 flex flex-col gap-2">
              <label className={labelCls}>
                OAuth client ID
                <input
                  {...FIELDS.connectBitCloud.clientId}
                  value={form.clientId}
                  onChange={(e) => set({ clientId: e.target.value })}
                  aria-label={`${picked.name} OAuth client ID`}
                  className={cloudFieldCls}
                  style={cloudFieldStyle}
                  autoComplete="off"
                />
              </label>
              <label className={labelCls}>
                OAuth client secret
                <input
                  {...FIELDS.connectBitCloud.clientSecret}
                  type="password"
                  value={form.clientSecret}
                  onChange={(e) =>
                    set({ clientSecret: e.target.value })
                  }
                  aria-label={`${picked.name} OAuth client secret`}
                  className={cloudFieldCls}
                  style={cloudFieldStyle}
                  autoComplete="off"
                />
              </label>
              <label className={labelCls}>
                Refresh token
                <input
                  {...FIELDS.connectBitCloud.refreshToken}
                  type="password"
                  value={form.refreshToken}
                  onChange={(e) =>
                    set({ refreshToken: e.target.value })
                  }
                  aria-label={`${picked.name} refresh token`}
                  className={cloudFieldCls}
                  style={cloudFieldStyle}
                  autoComplete="off"
                />
              </label>
              <label className={labelCls}>
                Backup folder name
                <input
                  {...FIELDS.connectBitCloud.folderName}
                  value={form.folderName}
                  onChange={(e) =>
                    set({ folderName: e.target.value })
                  }
                  aria-label="Cloud backup folder name"
                  className={cloudFieldCls}
                  style={cloudFieldStyle}
                  autoComplete="off"
                />
              </label>
            </div>
            <p className="mt-2">
              <BitInfoTextButton
                ariaLabel="About stored cloud credentials"
                text="The client secret and refresh token are stored by the app so it can back up on its own; they're never shown again after you connect."
              />
            </p>
          </div>
        )}

      {picked?.id === "webdav" && (
        <div className="mt-3">
          <p className="text-sm">
            Any WebDAV server works — Nextcloud, ownCloud, a
            Synology or other NAS. For Nextcloud, the address ends
            in{" "}
            <span className="font-semibold">
              /remote.php/dav/files/&lt;your username&gt;
            </span>{" "}
            and an app password (Settings → Security) is the safe
            password to use.
          </p>
          <div className="mt-3 flex flex-col gap-2">
            <label className={labelCls}>
              Server address (WebDAV URL)
              <input
                {...FIELDS.connectBitCloud.webdavUrl}
                value={form.webdavUrl}
                onChange={(e) => set({ webdavUrl: e.target.value })}
                placeholder="https://cloud.example.com/remote.php/dav/files/you"
                aria-label="WebDAV server address"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className={labelCls}>
              Username
              <input
                {...FIELDS.connectBitCloud.webdavUsername}
                value={form.webdavUsername}
                onChange={(e) =>
                  set({ webdavUsername: e.target.value })
                }
                aria-label="WebDAV username"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className={labelCls}>
              Password / app password
              <input
                {...FIELDS.connectBitCloud.webdavPassword}
                type="password"
                value={form.webdavPassword}
                onChange={(e) =>
                  set({ webdavPassword: e.target.value })
                }
                aria-label="WebDAV password"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className={labelCls}>
              Backup folder path
              <input
                {...FIELDS.connectBitCloud.folderName}
                value={form.folderName}
                onChange={(e) => set({ folderName: e.target.value })}
                aria-label="Cloud backup folder name"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
          </div>
          <p className="mt-2">
            <BitInfoTextButton
              ariaLabel="About the stored password"
              text="The password is stored by the app so it can back up on its own; it's never shown again after you connect."
            />
          </p>
        </div>
      )}

      {picked?.id === "s3" && (
        <div className="mt-3">
          <p>
            <BitInfoTextButton
              ariaLabel="About S3-compatible stores"
              text="Amazon S3, or any S3-compatible store (Backblaze B2, Wasabi, MinIO, Cloudflare R2…) — for those, enter the store's endpoint address too. The key needs permission to read and write objects in the bucket."
            />
          </p>
          <div className="mt-3 flex flex-col gap-2">
            <label className={labelCls}>
              Access key ID
              <input
                {...FIELDS.connectBitCloud.s3AccessKeyId}
                value={form.s3AccessKeyId}
                onChange={(e) =>
                  set({ s3AccessKeyId: e.target.value })
                }
                aria-label="S3 access key ID"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className={labelCls}>
              Secret access key
              <input
                {...FIELDS.connectBitCloud.s3SecretAccessKey}
                type="password"
                value={form.s3SecretAccessKey}
                onChange={(e) =>
                  set({ s3SecretAccessKey: e.target.value })
                }
                aria-label="S3 secret access key"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className={labelCls}>
              Bucket
              <input
                {...FIELDS.connectBitCloud.s3Bucket}
                value={form.s3Bucket}
                onChange={(e) => set({ s3Bucket: e.target.value })}
                aria-label="S3 bucket"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className={labelCls}>
              Region
              <input
                {...FIELDS.connectBitCloud.s3Region}
                value={form.s3Region}
                onChange={(e) => set({ s3Region: e.target.value })}
                placeholder="e.g. ca-central-1"
                aria-label="S3 region"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className={labelCls}>
              Endpoint (only for S3-compatible stores)
              <input
                {...FIELDS.connectBitCloud.s3Endpoint}
                value={form.s3Endpoint}
                onChange={(e) => set({ s3Endpoint: e.target.value })}
                placeholder="https://s3.example.com — blank for Amazon"
                aria-label="S3 endpoint"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className={labelCls}>
              Backup folder prefix
              <input
                {...FIELDS.connectBitCloud.folderName}
                value={form.folderName}
                onChange={(e) => set({ folderName: e.target.value })}
                aria-label="Cloud backup folder name"
                className={cloudFieldCls}
                style={cloudFieldStyle}
                autoComplete="off"
              />
            </label>
          </div>
          <p className="mt-2">
            <BitInfoTextButton
              ariaLabel="About the stored secret access key"
              text="The secret access key is stored by the app so it can back up on its own; it's never shown again after you connect."
            />
          </p>
        </div>
      )}

      {picked?.connectable && missing && (
        <p className="mt-2 text-xs text-[var(--dim)]">{missing}</p>
      )}
    </div>
  );
}

/**
 * Connect Cloud panel (Beta 0.18; Beta 0.17's Google-Drive-only
 * panel, generalized): each business connects its OWN cloud
 * account with its OWN credentials — bring your own (a hosted
 * connection could replace this later). While connected, every
 * manifest saved to the app is also uploaded to that cloud as a
 * NEW file in one backup folder; the app's own copy stays the
 * one searches and downloads read. Anyone who skipped the Cloud
 * step in the setup questionnaire connects here instead — the
 * "Connect Cloud" entry in the settings drawer opens this
 * panel (it sat beside Import manifest in the Inventory tab
 * until Beta 0.19).
 */
function CloudConnectPanel({ business }: { business: BitBusiness }) {
  const queryClient = useQueryClient();
  const cloud = business.driveBackup;
  const [form, setForm] = useState<CloudFormState>(emptyCloudForm);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDisconnect, setConfirmingDisconnect] =
    useState(false);

  const primaryBtn =
    "rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--accent-text)] disabled:opacity-50";
  const plainBtn =
    "rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--text)] disabled:opacity-50";

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["bit"] });

  const connect = useMutation({
    mutationFn: async () =>
      await api.connectBitCloud(
        cloudConnectArgs(business.id, form),
      ),
    onSuccess: (res) => {
      if (res.ok) {
        setError(null);
        setForm(emptyCloudForm());
        setMsg(
          `Connected to ${cloudProviderName(res.provider)}${res.accountEmail ? ` — backups go to ${res.accountEmail}` : ""}. ${res.backedUp} saved manifest${res.backedUp === 1 ? "" : "s"} backed up just now${res.backupFailed > 0 ? `; ${res.backupFailed} couldn't be backed up — retry from the Saved manifests list under Import manifest` : ""}. From here on, every manifest you upload is backed up automatically.`,
        );
      } else {
        setMsg(null);
        setError(res.error ?? "The cloud couldn't be connected.");
      }
      invalidate();
    },
    onError: (e) =>
      setError(
        e instanceof Error
          ? e.message
          : "The cloud couldn't be connected. Try again.",
      ),
  });

  const disconnect = useMutation({
    mutationFn: async () =>
      await api.disconnectBitCloud({ businessId: business.id }),
    onSuccess: (res) => {
      setConfirmingDisconnect(false);
      if (res.ok) {
        setError(null);
        setMsg(
          "Cloud disconnected. Files already backed up stay in the cloud.",
        );
      } else {
        setError(res.error ?? "Disconnecting didn't work.");
      }
      invalidate();
    },
    onError: (e) =>
      setError(
        e instanceof Error
          ? e.message
          : "Disconnecting didn't work. Try again.",
      ),
  });

  const submitConnect = () => {
    if (!form.provider) {
      setError("Pick a cloud provider from the list first.");
      return;
    }
    const missing = cloudFormMissing(form);
    if (missing) {
      setError(missing);
      return;
    }
    setError(null);
    setMsg(null);
    connect.mutate();
  };

  return (
    <div
      className="rounded-3xl border p-4"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface)",
      }}
    >
      <h3 className="text-base font-bold">Connect Cloud</h3>
      {cloud ? (
        <div className="mt-1">
          <p className="text-sm">
            Connected to{" "}
            <span className="font-semibold">
              {cloudProviderName(cloud.provider)}
            </span>
            {cloud.accountEmail ? (
              <>
                {" "}
                — <span className="font-semibold">{cloud.accountEmail}</span>
              </>
            ) : (
              ""
            )}
            . Every manifest uploaded to the app is also saved as
            a new file in that cloud's “{cloud.folderName}” folder.
            The app's own copy stays the one searches and downloads
            read — the cloud is the backup.
          </p>
          <p className="mt-1 text-xs text-[var(--dim)]">
            Connected {roundDate(cloud.connectedAt)}.
          </p>
          {cloud.lastError && (
            <p className="mt-1 text-sm font-semibold text-[var(--red)]">
              Last backup problem: {cloud.lastError}
            </p>
          )}
          {msg && (
            <p className="mt-2 text-sm font-semibold" role="status">
              {msg}
            </p>
          )}
          {error && (
            <p className="mt-2 text-sm font-semibold text-[var(--red)]">
              {error}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {confirmingDisconnect ? (
              <>
                <button
                  type="button"
                  className={primaryBtn}
                  disabled={disconnect.isPending}
                  onClick={() => disconnect.mutate()}
                >
                  {disconnect.isPending
                    ? "Disconnecting…"
                    : "Yes, disconnect"}
                </button>
                <button
                  type="button"
                  className={plainBtn}
                  onClick={() => setConfirmingDisconnect(false)}
                >
                  Keep it connected
                </button>
              </>
            ) : (
              <button
                type="button"
                className={plainBtn}
                onClick={() => {
                  setMsg(null);
                  setError(null);
                  setConfirmingDisconnect(true);
                }}
              >
                Disconnect cloud
              </button>
            )}
          </div>
          {confirmingDisconnect && (
            <p className="mt-1 text-xs text-[var(--dim)]">
              New uploads stop backing up. Files already in the
              cloud stay there.
            </p>
          )}
        </div>
      ) : (
        <div className="mt-1">
          <p>
            <BitInfoTextButton
              ariaLabel="About cloud backup"
              text="Back up every manifest you upload to a cloud account — for the station, the station's own account. Each business connects its own cloud with its own credentials (bring your own; nothing is shared between businesses). The manifest is always saved in the app first — the cloud copy is the backup."
            />
          </p>
          <div className="mt-3">
            <CloudProviderFields form={form} onChange={setForm} />
          </div>
          {msg && (
            <p className="mt-2 text-sm font-semibold" role="status">
              {msg}
            </p>
          )}
          {error && (
            <p className="mt-2 text-sm font-semibold text-[var(--red)]">
              {error}
            </p>
          )}
          <div className="mt-3">
            <button
              type="button"
              className={primaryBtn}
              disabled={connect.isPending}
              onClick={submitConnect}
            >
              {connect.isPending
                ? "Connecting…"
                : form.provider
                  ? `Connect ${cloudProviderName(form.provider)}`
                  : "Connect Cloud"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


function InventoryTab({
  business,
  items,
  manifestItems,
  manifestFiles,
  rounds,
  scans,
  wasteLog,
  stockEvents,
  manifestImports,
  onDismissScan,
  panelRequest,
}: {
  business: BitBusiness;
  items: BitItem[];
  manifestItems: BitItem[];
  manifestFiles: BitManifestFile[];
  rounds: BitState["rounds"];
  scans: BitScan[];
  wasteLog: BitWasteEntry[];
  stockEvents: BitStockEvent[];
  manifestImports: BitManifestImport[];
  onDismissScan: (scan: BitScan) => void;
  /** A panel the BIT Settings drawer asked to open (Derek,
      2026-11-22): Import manifest, Add section and Connect POS
      no longer have buttons on this tab — they live in the BIT
      Settings drawer, and picking one there switches to this
      tab and opens its panel here. The nonce makes every pick
      a fresh request, even a repeat pick of the panel that is
      already open. */
  panelRequest: {
    panel: "import" | "category" | "pos";
    nonce: number;
  } | null;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  // Voice search (the standing search-bar rule, Derek's
  // request): the same microphone option BIT Inventory Checks
  // has — tap to talk where speech recognition exists; in the
  // in-app view the tap focuses the bar and its placeholder
  // switches to "Activate mic on keyboard (bottom right)".
  // The results already populate in the dropdown under the
  // bar, live as each word lands.
  // Voice update (Derek's request): an item + amount in this
  // search ("gloves set to six") proposes ONE count edit on a
  // confirmation card, applied only on Confirm — through
  // setBitItemCount with viaVoice set when the text arrived
  // by voice, so Recent changes logs it as a "Voice entry"
  // (typed proposals and the steppers log "Manual entry").
  const [invVoiceOrigin, setInvVoiceOrigin] = useState(false);
  const [invVoiceDismissedFor, setInvVoiceDismissedFor] =
    useState<string | null>(null);
  // "Did you mean…?" pick for this exact search text.
  const [invVoicePicked, setInvVoicePicked] = useState<{
    text: string;
    id: number;
  } | null>(null);
  const invVoice = useVoiceSearch({
    onText: (text) => {
      setInvVoiceOrigin(true);
      setSearch(text);
    },
  });
  // Short list (Beta 0.31, To-Do item 18): the Inventory tab
  // can narrow to the short list of products actually used,
  // instead of one long insertion-ordered list. The control
  // is the Short list / All items row above the sections
  // below — moved here from Inventory Checks (Alpha 0.23).
  // The "On the order list only" / "Below par only" checkbox
  // and the Priority / A–Z sort toggle that used to sit
  // beside the search bar are gone (Derek's request): the
  // search bar now spans the whole row on its own, and the
  // sections always sort by priority.
  // The Short list / All items choice is REMEMBERED (Derek,
  // 2026-11-22: the app opens with the settings put in place
  // applied) — persisted in localStorage like the Day/Night
  // mode (themeMode.ts) and read back on launch.
  const [usedOnly, setUsedOnly] = useState<boolean>(() => {
    try {
      return (
        window.localStorage.getItem("hitbit-bit-inventory-short-list") ===
        "1"
      );
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "hitbit-bit-inventory-short-list",
        usedOnly ? "1" : "0",
      );
    } catch {
      // Storage unavailable: the choice still applies this session.
    }
  }, [usedOnly]);
  const invSort: BitSortMode = "priority";
  // The manifest item whose "add to the list" par pop-up is open
  // (Beta 0.16): picked from this tab's search results.
  const [listPopupItem, setListPopupItem] = useState<BitItem | null>(null);
  // The item whose Edit card is open (Derek's request): picked
  // from an Edit button on the item's row or search-dropdown row.
  const [editItem, setEditItem] = useState<BitItem | null>(null);
  // Recent changes at the bottom of the tab is a dropdown
  // (Derek's request): collapsed until tapped open.
  const [recentOpen, setRecentOpen] = useState(false);
  // The saved-manifest download in flight / its error line.
  const [fileBusyId, setFileBusyId] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  // The saved-manifest cloud backup in flight (Beta 0.17).
  const [driveBusyId, setDriveBusyId] = useState<number | null>(null);

  /** Backs one saved manifest up to the connected cloud
      (or retries a failed backup). A photo's bytes can't be read
      back server-side, so the photo is fetched from its own
      download URL and sent along. */
  async function backupManifestToDrive(f: BitManifestFile) {
    setFileError(null);
    setDriveBusyId(f.id);
    try {
      let imageBase64: string | undefined;
      if (f.kind === "photo") {
        const dl = await api.downloadBitManifestFile({ id: f.id });
        if (!dl.ok || !dl.url) {
          setFileError(
            dl.error ?? "That photo couldn't be loaded for its backup.",
          );
          return;
        }
        const resp = await fetch(dl.url);
        const blob = await resp.blob();
        const file = new File([blob], f.name, {
          type: blob.type || "image/jpeg",
        });
        imageBase64 = (await fileToBase64(file)).dataBase64;
      }
      const res = await api.backupBitManifestFileToDrive({
        id: f.id,
        imageBase64,
      });
      if (!res.ok) {
        setFileError(res.error ?? "The cloud backup failed.");
      }
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
    } catch {
      setFileError("The cloud backup couldn't run. Try again.");
    } finally {
      setDriveBusyId(null);
    }
  }

  async function downloadManifestFile(f: BitManifestFile) {
    setFileError(null);
    setFileBusyId(f.id);
    try {
      const res = await api.downloadBitManifestFile({ id: f.id });
      if (!res.ok) {
        setFileError(res.error ?? "That file couldn't be downloaded.");
        return;
      }
      if (res.text != null) {
        const blob = new Blob([res.text], {
          type: res.mimeType ?? "text/plain",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = res.name ?? f.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } else if (res.url) {
        window.open(res.url, "_blank", "noopener");
      }
    } catch {
      setFileError("That file couldn't be downloaded. Try again.");
    } finally {
      setFileBusyId(null);
    }
  }
  // The item whose par editor is open (Alpha 0.79): tapping a
  // row's "Par N" opens the shared ParEditor under that row.
  const [parEditId, setParEditId] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // The action panels are mutually exclusive: at most one of
  // "add" | "import" | "category" | "pos" is open at a time.
  // Their buttons no longer share a row on this tab (Derek,
  // 2026-11-22): Add item's toggle sits in the Short list /
  // All items row below, and Import manifest, Add section and
  // Connect POS are opened from the BIT Settings drawer (the
  // panelRequest effect below) — each of those panels carries
  // its own Close button instead of a toggle. (Connect Cloud
  // used to be a panel here too; it moved to the settings
  // drawer in Beta 0.19.)
  const [openPanel, setOpenPanel] = useState<
    "add" | "import" | "category" | "pos" | null
  >(null);
  // A Settings drawer's pick opens its panel here.
  useEffect(() => {
    if (panelRequest) setOpenPanel(panelRequest.panel);
  }, [panelRequest]);
  const showAdd = openPanel === "add";
  const showImport = openPanel === "import";
  const showGroupMgr = openPanel === "category";
  const showPos = openPanel === "pos";
  const togglePanel = (
    panel: "add" | "import" | "category" | "pos",
  ) => setOpenPanel((cur) => (cur === panel ? null : panel));
  const [groupName, setGroupName] = useState("");
  const [groupMsg, setGroupMsg] = useState<string | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [addForm, setAddForm] = useState({
    name: "",
    group: "",
    unit: "units",
    packSize: "1",
    par: "0",
    onHand: "0",
    supplier: "",
    sku: "",
  });
  const [addError, setAddError] = useState<string | null>(null);

  // The business's categories are exactly the ones chosen in
  // setup (plus any added later with Add section — a section
  // and a category are the same thing here): an item's group is
  // its category, and nothing else appears in this tab's lists.
  const groupOf = (it: BitItem) => it.category;
  const bizGroups = business.categories;
  // TFS (the requisition business) doesn't use pars (Beta
  // 0.24): its filter, group health line and item rows key off
  // the order list (neededQty) instead of par.
  const isTfs = business.usesRequisition;
  // Manifest sections (Beta 0.37): the sections in this tab
  // come from the manifest files themselves — each category an
  // imported file names is a section (importBitManifest
  // registers it on the business). For TFS that means ONLY the
  // combined manifest's three sections show as dropdowns —
  // MEDICAL, STATIONARY and GENERAL SUPPLIES (the Req1–Req4
  // lists), in the business's stored order. The older TFS
  // category names (Medical Supplies, Paper Products,
  // Janitorial Equipment, Cleaners, Soap, Plastic Bags,
  // Personal Care Products) get NO dropdown here anymore, at
  // the user's request. Nothing is deleted: an active-list item
  // filed under one of those names displays under the manifest
  // section its supplies sit in within the combined manifest
  // (medical under MEDICAL, the rest under GENERAL SUPPLIES),
  // and its stored category is untouched, so Inventory Checks
  // and Requisition group and walk it exactly as before.
  const manifestSections = useMemo(
    () => bitManifestSections(bizGroups, manifestItems),
    [manifestItems, bizGroups],
  );
  const useManifestSections = isTfs && manifestSections.length > 0;
  const sectionOf = (it: BitItem): string =>
    bitSectionOf(it, useManifestSections, manifestSections);
  // First-open state (Beta 0.37): a business with no sections
  // yet shows NO section dropdowns at all — just the search
  // bar, the Short list / All items row (with the Add item
  // toggle in it) and the "No sections yet" note. Since
  // 2026-11-22 that note routes a brand-new business to the
  // BIT Settings drawer for importing a manifest or adding a
  // section (the Import manifest / Add section buttons no
  // longer live on this tab). Sections appear only when a
  // manifest is imported (from the file) or the user creates
  // one with Add section. Businesses that already have
  // sections (TFS, The Daily Scoop) are unaffected.
  const hasSections = bizGroups.length > 0;
  // Full-manifest Inventory (Beta 0.32): when the business has
  // a manifest, this tab shows the FULL inventory — the hall's
  // active list and the manifest together, grouped by category
  // — instead of repeating the active list that Inventory
  // Checks' "All items" already shows. The two views are no
  // longer the same list twice: Checks walks the hall's list;
  // this tab is the catalogue. Manifest rows carry an
  // "Add to list" button (the same pop-up as ever) instead of
  // stock steppers — adding one puts it on the hall's list, in
  // its category, where Checks then walks it. A business with
  // no manifest (The Daily Scoop) has no second list to show:
  // its tab is unchanged, its stocked items exactly as before.
  const hasManifest = manifestItems.length > 0;
  const allItems = useMemo(
    () => (hasManifest ? [...items, ...manifestItems] : items),
    [items, manifestItems, hasManifest],
  );

  const lastOrderNames = useMemo(
    () => new Set(rounds[0]?.belowPar ?? []),
    [rounds],
  );
  // Short list size for the Short list / All items row
  // (moved here from Inventory Checks, Alpha 0.23): the
  // hall list's needs-ordering subset — manifest-only rows
  // are never on it.
  const shortListCount = useMemo(
    () =>
      allItems.filter(
        (it) =>
          it.onList &&
          isShortListItem(it, isTfs, lastOrderNames, false),
      ).length,
    [allItems, isTfs, lastOrderNames],
  );
  // The sections list is narrowed only by the Short list /
  // All items row: the search no longer filters the sections
  // (its matches live in the dropdown under the search bar),
  // and the old order-list / below-par checkbox is gone.
  const filtered = allItems.filter((it) => {
    if (usedOnly) {
      // The short list is the hall list's needs-ordering subset:
      // manifest-only rows are never on it (Beta 0.32).
      if (!it.onList) return false;
      if (!isShortListItem(it, isTfs, lastOrderNames, false))
        return false;
    }
    return true;
  });
  const searching = search.trim().length > 0;
  const filtering = usedOnly;
  // Manifest matches for the live search (Beta 0.16): the search
  // reads the saved manifests too — items that aren't on the
  // list yet surface below the list's own groups, starred picks
  // first, each with an Add button that opens the par pop-up.
  // Beta 0.32: on a manifest business this tab IS the full
  // manifest, so the search already filters manifest rows inside
  // the category groups above — there is no separate matches
  // section to add.
  const manifestMatches =
    searching && !hasManifest
      ? sortManifestResults(
          manifestItems.filter((it) =>
            bitItemMatchesSearch(search, it.name, it.sku),
          ),
        )
      : [];
  // Search dropdown results: while the search bar holds text,
  // its matches populate as ONE flat list in a dropdown under
  // the bar — every item scored by how many of the search's
  // words it matches (bitItemSearchScore, so a partial word
  // match still surfaces), best first, live as each keystroke
  // lands. The Short list / All items row still narrows the
  // pool. The category sections below stay put while searching
  // — clearing the search closes the dropdown.
  const invSearchWordCount = searching
    ? bitQueryWords(search).length
    : 0;
  const flatSearchResults = useMemo(() => {
    if (!searching) return [];
    const pool = allItems.filter((it) => {
      if (usedOnly) {
        if (!it.onList) return false;
        if (!isShortListItem(it, isTfs, lastOrderNames, false))
          return false;
      }
      return true;
    });
    const scored: { it: BitItem; score: number }[] = [];
    for (const it of pool) {
      const score = bitItemSearchScore(search, it.name, it.sku);
      if (score > 0) scored.push({ it, score });
    }
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.it.onList) - Number(a.it.onList) ||
        Number(b.it.starred) - Number(a.it.starred) ||
        a.it.name.localeCompare(b.it.name),
    );
    return scored;
  }, [
    searching,
    search,
    allItems,
    usedOnly,
    isTfs,
    lastOrderNames,
  ]);
  // The voice-update proposal for the search text: one
  // on-list item matched unambiguously by the item words,
  // with the amount applied as a set / add / take-away on
  // its on-hand count. Manifest items can't take a count
  // edit — they still go through Add to list.
  const invVoiceParse = useMemo(
    () => parseVoiceUpdate(search),
    [search],
  );
  const invVoiceProposal = useMemo(() => {
    if (!invVoiceParse) return null;
    if (
      invVoiceDismissedFor != null &&
      invVoiceDismissedFor === search
    )
      return null;
    const pool = allItems.filter((it) => it.onList);
    const picked =
      invVoicePicked && invVoicePicked.text === search
        ? (pool.find((it) => it.id === invVoicePicked.id) ?? null)
        : null;
    const item =
      picked ??
      bestVoiceMatch(invVoiceParse.phrase, pool, (p, it) =>
        bitItemSearchScore(p, it.name, it.sku),
      );
    if (!item) return null;
    const current = item.onHand;
    const target =
      invVoiceParse.mode === "add"
        ? current + invVoiceParse.amount
        : invVoiceParse.mode === "subtract"
          ? Math.max(0, current - invVoiceParse.amount)
          : invVoiceParse.amount;
    return {
      item,
      current,
      target,
      mode: invVoiceParse.mode,
      amount: invVoiceParse.amount,
    };
  }, [
    invVoiceParse,
    invVoiceDismissedFor,
    search,
    invVoicePicked,
    allItems,
  ]);
  // "Did you mean…?" suggestions: the dropdown's own closest
  // on-list matches for the whole utterance.
  const invVoiceSuggestions =
    invVoiceParse &&
    !invVoiceProposal &&
    invVoiceDismissedFor !== search
      ? flatSearchResults
          .filter((s) => s.it.onList)
          .slice(0, 3)
          .map((s) => s.it)
      : [];
  // Tap-away dismissal for the search results dropdown
  // (Derek's request): the dropdown is derived from the bar
  // holding text, so closing it on a tap away is remembered
  // against the current text — typing more (or tapping back
  // into the bar) brings it back. The tap-away never fires
  // while a voice-counting confirmation card or its "Did you
  // mean…?" picker is showing: that card closes only on its
  // own Confirm or Cancel.
  const [invSearchDismissedFor, setInvSearchDismissedFor] =
    useState<string | null>(null);
  const invSearchDropdownOpen =
    searching && invSearchDismissedFor !== search;
  const invSearchRef = useRef<HTMLDivElement | null>(null);
  useTapAwayDismiss(
    invSearchDropdownOpen &&
      !invVoiceProposal &&
      invVoiceSuggestions.length === 0,
    invSearchRef,
    () => setInvSearchDismissedFor(search),
  );
  // Items group under their section (sectionOf — for TFS, the
  // manifest sections only; everywhere else the item's own
  // category). Every section gets a heading — a section with no
  // items yet (e.g. one just added with the Add section panel)
  // shows as an empty group — except while the short-list
  // filter is narrowing the list, when only sections with
  // matching items show. A category found on an item but not in
  // the stored list still gets a heading after them, so no item
  // is ever hidden. A business with no sections at all gets no
  // headings (the first-open state, Beta 0.37).
  const groups = useMemo(() => {
    if (!hasSections) return [];
    const byGroup = new Map<string, BitItem[]>();
    for (const it of filtered) {
      const key = sectionOf(it);
      const list = byGroup.get(key);
      if (list) list.push(it);
      else byGroup.set(key, [it]);
    }
    const ordered: { name: string; items: BitItem[] }[] = [];
    const seen = new Set<string>();
    const sectionNames = useManifestSections
      ? manifestSections
      : bizGroups;
    for (const g of sectionNames) {
      seen.add(g);
      ordered.push({
        name: g,
        items: sortBitItems(byGroup.get(g) ?? [], invSort, isTfs),
      });
    }
    for (const [g, its] of byGroup) {
      if (!seen.has(g))
        ordered.push({ name: g, items: sortBitItems(its, invSort, isTfs) });
    }
    return filtering
      ? ordered.filter((g) => g.items.length > 0)
      : ordered;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filtered,
    bizGroups,
    filtering,
    invSort,
    isTfs,
    hasSections,
    useManifestSections,
    manifestSections,
  ]);

  // Inventory count commits (offline counting, 2026-11-27
  // build): online, the set goes straight to setBitItemCount.
  // With no connection — or while earlier counts are still
  // waiting in the on-device outbox, so the replay order stays
  // exact — the set is recorded in the outbox under the op id
  // minted for the attempt and replays when the connection
  // returns; the tab keeps showing the count because BitApp
  // folds the outbox over the server's items (pendingBitCounts
  // at the root). A send that dies on the way queues the same
  // way — the op id makes the replay safe.
  const [countBusy, setCountBusy] = useState(false);
  const commitBitCount = (vars: {
    itemId: number;
    itemName: string;
    onHand: number;
    viaVoice?: boolean;
  }) => {
    const opId = mintOpId();
    const queueIt = () =>
      enqueueOutbox({
        id: opId,
        kind: "bitCount",
        businessId: business.id,
        itemId: vars.itemId,
        onHand: vars.onHand,
        viaVoice: vars.viaVoice ?? false,
        label: `${vars.itemName} — set to ${vars.onHand}`,
      });
    if (navigator.onLine === false || outboxPendingCount() > 0) {
      queueIt();
      return;
    }
    setCountBusy(true);
    void api
      .setBitItemCount({
        itemId: vars.itemId,
        onHand: vars.onHand,
        viaVoice: vars.viaVoice,
        clientOpId: opId,
      })
      .catch(() => queueIt())
      .finally(() => {
        setCountBusy(false);
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      });
  };

  // Expiry dates (Alpha 0.75): only rendered for businesses whose
  // needs profile includes expiry tracking; the server refuses
  // the save for any other business.
  const expiryTracking = business.needs.expiryTracking;
  const setExpiry = useMutation({
    mutationFn: async (vars: { itemId: number; date: string | null }) =>
      await api.setBitItemExpiry(vars),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ["bit"] }),
  });

  const addItem = useMutation({
    mutationFn: async () =>
      await api.addBitItem({
        businessId: business.id,
        name: addForm.name.trim(),
        // The item is placed into one of the business's
        // categories, so it belongs to exactly that category.
        category: addForm.group.trim() || bizGroups[0] || "Main Area",
        zone: addForm.group.trim() || bizGroups[0] || "Main Area",
        onHand: Math.max(0, Math.floor(Number(addForm.onHand) || 0)),
        unit: addForm.unit.trim() || "units",
        par: Math.max(0, Math.floor(Number(addForm.par) || 0)),
        packSize: Math.max(1, Math.floor(Number(addForm.packSize) || 1)),
        supplier: addForm.supplier.trim() || null,
        sku: addForm.sku.trim() || null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setAddForm({
          name: "",
          group: "",
          unit: "units",
          packSize: "1",
          par: "0",
          onHand: "0",
          supplier: "",
          sku: "",
        });
        setAddError(null);
        setOpenPanel(null);
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setAddError(res.error ?? "That item couldn't be added.");
      }
    },
    onError: () => setAddError("That item couldn't be added. Try again."),
  });

  const addGroup = useMutation({
    mutationFn: async (name: string) =>
      await api.addBitGroup({ businessId: business.id, name }),
    onSuccess: (res, name) => {
      if (res.ok) {
        setGroupName("");
        setGroupError(null);
        setGroupMsg(`Section "${name.trim()}" added.`);
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setGroupMsg(null);
        setGroupError(res.error ?? "That section couldn't be added.");
      }
    },
    onError: () => {
      setGroupMsg(null);
      setGroupError("That section couldn't be added. Try again.");
    },
  });

  function toggleGroup(group: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }

  // One compact row of the search dropdown (the rows the
  // flat search-results list used to render in place): a
  // manifest-only item gets Add to list; an on-list item
  // gets its status pill and stock steppers. Compact —
  // tighter padding, one-line name and meta — so more
  // results fit in the dropdown at once.
  function invSearchResultRow(it: BitItem, score: number) {
    const matchNote =
      score < 1000 && score < invSearchWordCount
        ? `Matches ${score} of ${invSearchWordCount} words`
        : null;
    if (hasManifest && !it.onList) {
      return (
        <div
          key={it.id}
          className="flex items-center gap-2.5 rounded-2xl px-2.5 py-2"
          style={{
            backgroundColor: "var(--surface-alt)",
          }}
        >
          <BitCatChip
            color={catColor(business.colors, sectionOf(it))}
            name={sectionOf(it)}
          />
          <span className="min-w-0 flex-1">
            {/* Balanced search-row typography (Derek's
                request): the name is the row's focal point —
                one fixed 16px semibold size that wraps when
                long, never the fit-to-width shrink that
                dropped long names below their own detail
                line. The detail line sits one step under it
                at 13px. Same treatment as the Checks search
                dropdown's plain names. */}
            <span className="block text-base font-semibold leading-snug text-[var(--text)]">
              {it.starred ? "★ " : ""}
              {it.name}
            </span>
            <span className="block truncate text-[13px] text-[var(--dim)]">
              {sectionOf(it)}
              {it.sku ? ` · Material # ${it.sku}` : ""}
              {` · ${it.unit} · In the manifest`}
              {matchNote ? ` · ${matchNote}` : ""}
            </span>
          </span>
          <BitItemEditButton item={it} onEdit={setEditItem} />
          <button
            type="button"
            aria-label={`Add ${it.name} to the list`}
            className="shrink-0 rounded-full px-2.5 py-1 text-[13px] font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
            onClick={() => setListPopupItem(it)}
          >
            Add to list
          </button>
        </div>
      );
    }
    const status = isTfs
      ? it.onHand <= 0
        ? "out"
        : "ok"
      : it.onHand <= 0
        ? "out"
        : it.onHand <= it.par
          ? "low"
          : "ok";
    const needsOrder = isTfs && it.neededQty > 0;
    return (
      <div
        key={it.id}
        className="flex gap-2.5 rounded-2xl px-2.5 py-2"
        style={{
          backgroundColor: "var(--surface-alt)",
        }}
      >
        <BitCatChip
          color={catColor(business.colors, sectionOf(it))}
          name={sectionOf(it)}
        />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 basis-full">
          <span className="flex min-w-0 items-start gap-1">
            {/* Same balanced typography as the manifest
                row above: fixed 16px semibold name (the
                focal point), wrapping instead of shrinking. */}
            <span className="min-w-0 flex-1 text-base font-semibold leading-snug text-[var(--text)]">
              {it.starred ? "★ " : ""}
              {it.name}
            </span>
            <TagChips tags={it.tags} />
          </span>
          <span className="block truncate text-[13px] text-[var(--dim)]">
            {sectionOf(it)}
            {it.sku
              ? ` · ${business.usesRequisition ? "Material #" : "SKU"} ${it.sku}`
              : ""}
            {matchNote ? ` · ${matchNote}` : ""}
          </span>
        </span>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
          style={
            needsOrder
              ? {
                  backgroundColor: "var(--amber-soft)",
                  color: "var(--amber)",
                }
              : status === "out"
                ? {
                    backgroundColor: "var(--out-bg)",
                    color: "var(--out-text)",
                  }
                : status === "low"
                  ? {
                      backgroundColor: "var(--amber-soft)",
                      color: "var(--amber)",
                    }
                  : {
                      backgroundColor: "var(--ok-bg)",
                      color: "var(--ok-text)",
                    }
          }
        >
          {needsOrder
            ? `Need ${fmtCount(it.neededQty)}`
            : status === "out"
              ? "Out"
              : status === "low"
                ? "At/below par"
                : "In stock"}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label={`Decrease stock for ${it.name}`}
            className="flex h-12 w-12 items-center justify-center rounded-full text-base font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
            }}
            disabled={it.onHand <= 0}
            onClick={() =>
              commitBitCount({
                itemId: it.id,
                itemName: it.name,
                onHand: it.onHand - 1,
              })
            }
          >
            −
          </button>
          <span
            className="min-w-14 rounded-md px-1 py-0.5 text-center text-sm font-bold"
            style={{
              backgroundColor:
                status === "out"
                  ? "var(--out-bg)"
                  : status === "low"
                    ? "var(--amber-soft)"
                    : "var(--ok-bg)",
              color:
                status === "out"
                  ? "var(--out-text)"
                  : status === "low"
                    ? "var(--amber)"
                    : "var(--ok-text)",
            }}
          >
            {fmtCount(it.onHand)} {it.unit}
          </span>
          <button
            type="button"
            aria-label={`Increase stock for ${it.name}`}
            className="flex h-12 w-12 items-center justify-center rounded-full text-base font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
            }}
            onClick={() =>
              commitBitCount({
                itemId: it.id,
                itemName: it.name,
                onHand: it.onHand + 1,
              })
            }
          >
            +
          </button>
        </span>
        <BitItemEditButton item={it} onEdit={setEditItem} />
        </div>
      </div>
    );
  }

  const addField =
    "rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]";
  const addFieldStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;

  return (
    <div className="flex flex-col gap-2 pt-2">
      {/* Template Inventory-screen header (template-led
          rebuild, Derek, 2026-11-27): the screen's name on the
          left and its primary action as the template's teal
          pill on the right — the Add item toggle, moved up
          here from the Short list row below; its behaviour is
          unchanged (it opens and closes the Add item form that
          renders with the panels above the sections). */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xl font-extrabold">Inventory</h3>
        <button
          type="button"
          aria-expanded={showAdd}
          onClick={(e) => {
            togglePanel("add");
            if (showAdd) e.currentTarget.blur();
          }}
          className={
            showAdd
              ? "rounded-full px-4 py-2 text-sm font-bold"
              : "rounded-full px-4 py-2 text-sm font-bold"
          }
          style={
            showAdd
              ? {
                  backgroundColor: "var(--surface-alt)",
                  color: "var(--text)",
                }
              : {
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }
          }
        >
          {showAdd ? "Close" : "⊕ Add item"}
        </button>
      </div>
      {/* Counted-last stamp (audit #16): the business's most
          recent finished check round — "Not counted yet" until
          the first real check is finished. */}
      <p className="text-sm font-semibold text-[var(--dim)]">
        {lastCountedLabel(rounds[0]?.createdAt ?? null)}
      </p>
      {hasManifest && (
        <p className="text-xs text-[var(--dim)]">
          Full manifest — all {allItems.length} items in the
          catalogue, grouped by category. {items.length} of them
          are on the list — the list is what Inventory Checks
          walks. Tap “Add to list” on any other item to put it on
          the list in its category.
        </p>
      )}
      {/* Search row: the bar spans the row beside its
          microphone button (the standing search-bar rule) —
          the "On the order list only" / "Below par only"
          checkbox and the Priority sort toggle that used to
          share this row are gone (Derek's request). While the
          bar holds text, its matches drop down under the bar
          as one flat list — best word matches first, updating
          as you type or dictate — floating over the sections
          below, which stay put; clearing the bar (or pressing
          Escape) closes the dropdown. */}
      <div>
      <div className="flex items-stretch gap-2">
      <div className="relative min-w-0 flex-1" ref={invSearchRef}>
        <input
          ref={invVoice.inputRef}
          type="search"
          value={search}
          onFocus={() => setInvSearchDismissedFor(null)}
          onChange={(e) => {
            // Text landing while the mic hint is armed is the
            // phone keyboard's dictation — a voice entry.
            if (invVoice.hint) setInvVoiceOrigin(true);
            if (e.target.value === "") setInvVoiceOrigin(false);
            setSearch(e.target.value);
            invVoice.clearHint();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setSearch("");
              setInvVoiceOrigin(false);
              invVoice.clearHint();
            }
          }}
          placeholder={invVoice.placeholder("Search inventory…")}
          aria-label="Search inventory"
          aria-expanded={invSearchDropdownOpen}
          className="no-callout w-full rounded-full border px-3 py-2 text-sm"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        />
        <AnimatedDropdown open={invSearchDropdownOpen}>
          <div
            role="region"
            aria-label="Search results"
            className="absolute inset-x-0 top-full z-30 mt-1 flex max-h-[60vh] flex-col gap-1 overflow-y-auto rounded-xl border p-2 shadow-lg"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            {/* Voice update (Derek's request): an item +
                amount proposes ONE count edit on this card;
                the count changes only on Confirm, and the
                change is logged as a voice entry when the
                text arrived by voice. An item the words
                didn't pin down gets "Did you mean…?"
                suggestions instead. */}
            {invVoiceProposal && (
              <VoiceUpdateTopPopup
                label="Confirm the update before it is applied"
              >
              <VoiceUpdateConfirmCard
                viaVoice={invVoiceOrigin}
                busy={countBusy}
                confirmDisabled={
                  invVoiceProposal.target === invVoiceProposal.current
                }
                actionText={
                  invVoiceProposal.mode === "add"
                    ? `Add ${invVoiceProposal.amount} to ${invVoiceProposal.item.name}`
                    : invVoiceProposal.mode === "subtract"
                      ? `Take ${invVoiceProposal.amount} from ${invVoiceProposal.item.name}`
                      : `Set ${invVoiceProposal.item.name} count to ${invVoiceProposal.target}`
                }
                detailText={
                  invVoiceProposal.target === invVoiceProposal.current
                    ? `${invVoiceProposal.item.name} is already at ${fmtCount(invVoiceProposal.current)} — nothing to change.`
                    : `On hand: ${fmtCount(invVoiceProposal.current)} → ${fmtCount(invVoiceProposal.target)} ${invVoiceProposal.item.unit}`
                }
                onConfirm={() => {
                  commitBitCount({
                    itemId: invVoiceProposal.item.id,
                    itemName: invVoiceProposal.item.name,
                    onHand: invVoiceProposal.target,
                    viaVoice: invVoiceOrigin,
                  });
                  setInvVoiceDismissedFor(search);
                  setInvVoicePicked(null);
                }}
                onCancel={() => {
                  setInvVoiceDismissedFor(search);
                  setInvVoicePicked(null);
                }}
              />
              </VoiceUpdateTopPopup>
            )}
            {!invVoiceProposal &&
              invVoiceParse &&
              invVoiceDismissedFor !== search &&
              (invVoiceSuggestions.length > 0 ? (
                <VoiceUpdateTopPopup
                  label="Did you mean one of these items"
                >
                <div
                  role="group"
                  aria-label="Did you mean one of these items"
                  className="rounded-3xl border p-4"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <p className="text-sm font-bold">Did you mean…?</p>
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    That item didn&rsquo;t come up exactly. Tap
                    the one you meant and the update will be
                    ready to confirm.
                  </p>
                  <div className="mt-2 flex flex-col gap-1">
                    {invVoiceSuggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`Use ${s.name} for this update`}
                        onClick={() =>
                          setInvVoicePicked({ text: search, id: s.id })
                        }
                        className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface-alt)",
                        }}
                      >
                        <span className="min-w-0 truncate text-sm font-semibold">
                          {s.name}
                        </span>
                        <span className="shrink-0 text-xs text-[var(--dim)]">
                          {fmtCount(s.onHand)} {s.unit} on hand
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
                        setInvVoiceDismissedFor(search);
                        setInvVoicePicked(null);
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
                invVoiceOrigin && (
                  <p
                    role="status"
                    className="px-1 py-1 text-xs font-semibold text-[var(--dim)]"
                  >
                    That item didn&rsquo;t come up — say the item
                    name again, or type it in the search bar.
                  </p>
                )
              ))}
            {flatSearchResults.length === 0 &&
            manifestMatches.length === 0 ? (
              <p className="px-1 py-1 text-sm font-semibold text-[var(--dim)]">
                No items match “{search.trim()}”.
              </p>
            ) : (
              <>
                {flatSearchResults
                  .slice(0, 40)
                  .map(({ it, score }) =>
                    invSearchResultRow(it, score),
                  )}
                {flatSearchResults.length > 40 && (
                  <p className="mt-1 text-[13px] text-[var(--dim)]">
                    Showing the first 40 of {flatSearchResults.length}{" "}
                    matches — keep typing to narrow it down.
                  </p>
                )}
                {manifestMatches.length > 0 && (
                  <>
                    <p className="mt-1 px-1 text-[13px] font-bold text-[var(--dim)]">
                      In the manifest — not on the list yet
                    </p>
                    {manifestMatches.slice(0, 30).map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center gap-2.5 rounded-2xl px-2.5 py-2"
                        style={{
                          backgroundColor: "var(--surface-alt)",
                        }}
                      >
                        <BitCatChip
                          color={catColor(business.colors, it.category)}
                          name={it.category}
                        />
                        <span className="min-w-0 flex-1">
                          {/* Same fixed 16px focal-point name
                              as the search rows above. */}
                          <span className="block text-base font-semibold leading-snug text-[var(--text)]">
                            {it.starred ? "★ " : ""}
                            {it.name}
                          </span>
                          <span className="block truncate text-[13px] text-[var(--dim)]">
                            {it.category}
                            {it.sku ? ` · Material # ${it.sku}` : ""}
                          </span>
                        </span>
                        <BitItemEditButton item={it} onEdit={setEditItem} />
                        <button
                          type="button"
                          aria-label={`Add ${it.name} to the list`}
                          className="shrink-0 rounded-full px-2.5 py-1 text-[13px] font-bold"
                          style={{
                            backgroundColor: "var(--accent)",
                            color: "var(--accent-text)",
                          }}
                          onClick={() => setListPopupItem(it)}
                        >
                          Add to list
                        </button>
                      </div>
                    ))}
                    {manifestMatches.length > 30 && (
                      <p className="mt-1 text-[13px] text-[var(--dim)]">
                        Showing the first 30 of {manifestMatches.length}{" "}
                        matches — keep typing to narrow it down.
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </AnimatedDropdown>
      </div>
        <VoiceMicButton
          listening={invVoice.listening}
          onToggle={invVoice.toggle}
          subject="an item name"
        />
      </div>
      <VoiceSearchStatus
        listening={invVoice.listening}
        note={invVoice.note}
      />
      </div>
      {/* The four action buttons that used to share a row here
          are gone from this tab (Derek, 2026-11-22): Add item's
          toggle moved DOWN into the Short list / All items row
          below, and Import manifest, Add section and Connect
          POS moved into the BIT Settings drawer — picking one
          there switches to this tab and opens its panel here
          (the panelRequest prop). The panels themselves render
          directly below, exactly as before. */}

      {showPos && (
        // Opened from the BIT Settings drawer since 2026-11-22
        // (its toggle button left this tab), so the panel
        // carries its own Close row — the same pattern as the
        // Connect Cloud panel at the root.
        <div>
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--text)]"
            >
              Close
            </button>
          </div>
          <PosPanel pos={business.pos} items={items} businessId={business.id} />
        </div>
      )}

      {showImport && (
        <div
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-base font-bold">Import manifest</h3>
            {/* Opened from the BIT Settings drawer since
                2026-11-22 (its toggle button left this tab), so
                the panel carries its own Close. */}
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              className="shrink-0 rounded-full px-3 py-1 text-sm font-bold text-[var(--dim)]"
            >
              Close
            </button>
          </div>
          <p className="mt-0.5">
            <BitInfoTextButton
              ariaLabel="About importing a manifest"
              text={
                "An imported manifest is saved as a new file in the app's file storage, and its items join the searchable manifest. The sections here come from the file itself — each category the file names becomes a section. Search for an item and add it to the list when the station actually needs it." +
                (business.driveBackup
                  ? ` Each upload is also backed up as a new file in the connected ${cloudProviderName(business.driveBackup.provider)}.`
                  : "")
              }
            />
          </p>
          <ManifestImport
            businessId={business.id}
            existingNames={[...items, ...manifestItems].map((i) =>
              i.name.toLowerCase(),
            )}
            categories={bizGroups}
            scans={scans}
            onDismissScan={onDismissScan}
            onConfirm={async (rows, scanId, file) => {
              const res = await api.importBitManifest({
                businessId: business.id,
                lines: rows,
                scanId,
              });
              // The uploaded file itself is saved as a new file
              // in the app's file storage (Beta 0.16), and backed
              // up to the connected cloud when there is one
              // (Beta 0.17; any provider since Beta 0.18). Photo
              // manifests were already saved at upload.
              let driveNote = "";
              if (file) {
                const saved = await api.saveBitManifestFile({
                  businessId: business.id,
                  name: file.name,
                  text: file.text,
                  itemCount: rows.length,
                });
                if (saved.driveBackup === "backed-up") {
                  driveNote = ` Backed up to ${cloudProviderName(business.driveBackup?.provider)}.`;
                } else if (saved.driveBackup === "failed") {
                  driveNote =
                    " Saved in the app, but the cloud backup failed — retry it from the Saved manifests list below.";
                }
              }
              void queryClient.invalidateQueries({ queryKey: ["bit"] });
              return `Manifest saved — ${res.added} new item${res.added === 1 ? "" : "s"} in the manifest · ${res.updated} count${res.updated === 1 ? "" : "s"} updated. Search to add items to the list.${driveNote}`;
            }}
          />
          {manifestFiles.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-bold">Saved manifests</p>
              <p className="text-xs text-[var(--dim)]">
                Kept in the app's file storage. Searches read these
                manifests.
                {business.driveBackup
                  ? ` Each one is also backed up to the connected ${cloudProviderName(business.driveBackup.provider)}.`
                  : ""}
              </p>
              <div className="mt-1 flex flex-col">
                {manifestFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 border-b py-1.5 last:border-b-0"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <span className="min-w-0 text-sm">
                      <span className="font-semibold">{f.name}</span>{" "}
                      <span className="text-[var(--dim)]">
                        —{" "}
                        {f.kind === "photo"
                          ? "photo"
                          : f.kind === "builtin"
                            ? "supplied with the app"
                            : "uploaded file"}
                        {" · "}
                        {f.itemCount} item{f.itemCount === 1 ? "" : "s"}
                        {" · "}
                        {roundDate(f.savedAt)}
                      </span>
                      {business.driveBackup && (
                        <span className="block text-xs">
                          {f.driveUrl ? (
                            <a
                              href={f.driveUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="font-semibold underline"
                            >
                              Backed up to{" "}
                              {cloudProviderName(
                                business.driveBackup.provider,
                              )}
                              {f.driveBackedUpAt
                                ? ` · ${roundDate(f.driveBackedUpAt)}`
                                : ""}
                            </a>
                          ) : f.driveBackedUpAt ? (
                            <span className="text-[var(--dim)]">
                              Backed up to{" "}
                              {cloudProviderName(
                                business.driveBackup.provider,
                              )}{" "}
                              · {roundDate(f.driveBackedUpAt)}
                            </span>
                          ) : f.driveError ? (
                            <span className="font-semibold text-[var(--red)]">
                              Cloud backup failed: {f.driveError}
                            </span>
                          ) : (
                            <span className="text-[var(--dim)]">
                              Not backed up to the cloud yet
                            </span>
                          )}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-baseline gap-2">
                      {business.driveBackup &&
                        !f.driveUrl &&
                        !f.driveBackedUpAt && (
                        <button
                          type="button"
                          aria-label={`Back up ${f.name} to the connected cloud`}
                          className="shrink-0 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50"
                          style={{
                            backgroundColor: "var(--surface-alt)",
                            color: "var(--text)",
                          }}
                          disabled={driveBusyId === f.id}
                          onClick={() => void backupManifestToDrive(f)}
                        >
                          {driveBusyId === f.id
                            ? "…"
                            : f.driveError
                              ? "Retry backup"
                              : "Back up"}
                        </button>
                      )}
                      {f.downloadable && (
                        <button
                          type="button"
                          aria-label={`Download ${f.name}`}
                          className="shrink-0 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50"
                          style={{
                            backgroundColor: "var(--surface-alt)",
                            color: "var(--text)",
                          }}
                          disabled={fileBusyId === f.id}
                          onClick={() => void downloadManifestFile(f)}
                        >
                          {fileBusyId === f.id ? "…" : "Download"}
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
              {fileError && (
                <p className="mt-1 text-sm font-semibold text-[var(--red)]">
                  {fileError}
                </p>
              )}
            </div>
          )}
          {manifestImports.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-bold">Recent imports</p>
              <div className="mt-1 flex flex-col">
                {manifestImports.map((imp) => (
                  <div
                    key={imp.id}
                    className={`flex flex-wrap items-baseline justify-between gap-2 border-b py-1.5 last:border-b-0 ${imp.undone ? "opacity-55" : ""}`}
                    style={{ borderColor: "var(--border)" }}
                  >
                    <span className="min-w-0 text-sm">
                      <span className="font-semibold">
                        {imp.scanId != null
                          ? "Manifest photo import"
                          : "Manifest import"}
                      </span>{" "}
                      <span className="text-[var(--dim)]">
                        — {imp.addedNames.length} added
                        {imp.addedNames.length > 0
                          ? ` (${imp.addedNames.join(", ")})`
                          : ""}
                        {" · "}
                        {imp.updatedNames.length} counts set
                        {imp.updatedNames.length > 0
                          ? ` (${imp.updatedNames.join(", ")})`
                          : ""}
                        <ActorTag
                          actor={imp.actor}
                          permanent={imp.permanent}
                        />
                      </span>
                      {imp.undone && (
                        <span className="ml-1 text-xs font-bold text-[var(--dim)]">
                          Undone
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-baseline gap-2">
                      <span className="text-xs text-[var(--dim)]">
                        {roundDate(imp.createdAt)}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {showAdd && (
        <form
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (addForm.name.trim() && addForm.group.trim()) {
              addItem.mutate();
            } else {
              setAddError("Give the item a name and a category.");
            }
          }}
        >
          <h3 className="text-base font-bold">Add item</h3>
          <datalist id="bit-add-groups">
            {bizGroups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="col-span-2 flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              Item name
              <input
                {...FIELDS.addBitItem.name}
                value={addForm.name}
                aria-label="New item name"
                onChange={(e) =>
                  setAddForm({ ...addForm, name: e.target.value })
                }
                className={addField}
                style={addFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              Category
              <input
                {...FIELDS.addBitItem.category}
                value={addForm.group}
                aria-label="New item category"
                onChange={(e) =>
                  setAddForm({ ...addForm, group: e.target.value })
                }
                list="bit-add-groups"
                className={addField}
                style={addFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              Unit
              <input
                {...FIELDS.addBitItem.unit}
                value={addForm.unit}
                aria-label="New item unit"
                onChange={(e) =>
                  setAddForm({ ...addForm, unit: e.target.value })
                }
                className={addField}
                style={addFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              Pack size
              <input
                {...FIELDS.addBitItem.packSize}
                type="number"
                step={1}
                value={addForm.packSize}
                aria-label="New item pack size"
                onChange={(e) =>
                  setAddForm({ ...addForm, packSize: e.target.value })
                }
                className={addField}
                style={addFieldStyle}
              />
            </label>
            {/* Par set box (Derek's request, 2026-11-19): every
                business's Add item setup carries a par field —
                including TFS halls, which previously hid it
                under the no-par model. The value is stored on
                the item like any other business's par. */}
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              Par level
              <input
                {...FIELDS.addBitItem.par}
                type="number"
                step={1}
                value={addForm.par}
                aria-label="New item par level"
                onChange={(e) =>
                  setAddForm({ ...addForm, par: e.target.value })
                }
                className={addField}
                style={addFieldStyle}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              On hand now
              <input
                {...FIELDS.addBitItem.onHand}
                type="number"
                step={1}
                value={addForm.onHand}
                aria-label="New item on hand"
                onChange={(e) =>
                  setAddForm({ ...addForm, onHand: e.target.value })
                }
                className={addField}
                style={addFieldStyle}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              Supplier
              <input
                {...FIELDS.addBitItem.supplier}
                value={addForm.supplier}
                aria-label="New item supplier"
                onChange={(e) =>
                  setAddForm({ ...addForm, supplier: e.target.value })
                }
                className={addField}
                style={addFieldStyle}
                autoComplete="off"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              SKU (optional)
              <input
                {...FIELDS.addBitItem.sku}
                value={addForm.sku}
                aria-label="New item SKU"
                onChange={(e) =>
                  setAddForm({ ...addForm, sku: e.target.value })
                }
                className={addField}
                style={addFieldStyle}
                autoComplete="off"
              />
            </label>
          </div>
          {addError && (
            <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
              {addError}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="submit"
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
              disabled={addItem.isPending}
            >
              {addItem.isPending ? "Adding…" : "Add item"}
            </button>
            <button
              type="button"
              className="rounded-full px-3 py-2 text-sm font-bold text-[var(--dim)]"
              onClick={() => setOpenPanel(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {showGroupMgr && (
        <form
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
          onSubmit={(e) => {
            e.preventDefault();
            const name = groupName.trim();
            if (!name) {
              setGroupMsg(null);
              setGroupError("Give the new section a name.");
              return;
            }
            if (
              bizGroups.some(
                (g) => g.trim().toLowerCase() === name.toLowerCase(),
              )
            ) {
              setGroupMsg(null);
              setGroupError(
                "A section with that name already exists.",
              );
              return;
            }
            addGroup.mutate(name);
          }}
        >
          <h3 className="flex items-center gap-1.5 text-base font-bold">
            Add section
            <BitInfoTextButton
              ariaLabel="About sections"
              text="Sections are the groups the inventory is organised under. A new section starts empty — add items into it with Add item, or pick it in an inventory check."
            />
          </h3>
          <div className="mt-2 flex flex-col gap-1.5">
            {bizGroups.map((g) => {
              const count = allItems.filter(
                (i) => groupOf(i) === g,
              ).length;
              return (
                <div key={g} className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{
                      backgroundColor: catColor(business.colors, g),
                    }}
                  />
                  <span className="min-w-0 flex-1 text-sm font-semibold">
                    {g}{" "}
                    <span className="text-[var(--dim)]">
                      ({count} item{count === 1 ? "" : "s"})
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              {...FIELDS.addBitGroup.name}
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="New section name…"
              aria-label="New section name"
              className="min-w-0 flex-1 rounded-lg border px-2 py-1.5 text-sm"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
              autoComplete="off"
            />
            <button
              type="submit"
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
              disabled={addGroup.isPending || !groupName.trim()}
            >
              {addGroup.isPending ? "Adding…" : "Add section"}
            </button>
            {/* Opened from the BIT Settings drawer since
                2026-11-22 (its toggle button left this tab), so
                the form carries its own Close, like the Add
                item form's Cancel. */}
            <button
              type="button"
              className="rounded-full px-3 py-2 text-sm font-bold text-[var(--dim)]"
              onClick={() => setOpenPanel(null)}
            >
              Close
            </button>
          </div>
          {groupError && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-[var(--red)]"
            >
              {groupError}
            </p>
          )}
          {groupMsg && (
            <p className="mt-2 text-sm font-semibold">{groupMsg}</p>
          )}
        </form>
      )}

      {!hasSections && (
        <p className="px-1 py-2 text-sm text-[var(--dim)]">
          No sections yet. Import a manifest from Settings →
          Import manifest and the sections in the file appear
          here — or add your own from Settings → Add section.
        </p>
      )}

      {/* Short list / All items row (moved from Inventory
          Checks, Alpha 0.23, Derek's request): sits directly
          above the full-inventory sections below. "Short list"
          narrows the sections (and the search results) to the
          products actually used — what needs ordering now,
          plus the last check's order list; "All items" shows
          the whole catalogue. This row replaces the old
          "Short list — products used only" checkbox that sat
          in the search row at the top of this tab — it drives
          the same usedOnly filter. The Add item toggle that
          sat in this row (Derek, 2026-11-22) moved up into the
          title row in the template-led rebuild (2026-11-27). */}
      <div className="flex flex-col gap-1.5">
        {/* The template Inventory screen's mini stat pair
            ("45 Total Items / 21,360€ Total Price"), carrying
            this tab's list-length choice (template-led rebuild,
            Derek, 2026-11-27): the Short list / All items
            switch as two stat cards — tinted chip, big count,
            label — the selected one washed in the accent tint.
            Same usedOnly switch and the same counts the pills
            showed; the Add item toggle that shared this row
            moved up into the screen's title row. */}
        <div
          className="grid grid-cols-2 gap-2"
          role="group"
          aria-label="Inventory list length"
        >
          <button
            type="button"
            aria-pressed={usedOnly}
            onClick={() => setUsedOnly(true)}
            className="flex items-center gap-3 rounded-3xl p-3.5 text-left"
            style={{
              backgroundColor: usedOnly
                ? "var(--accent-soft)"
                : "var(--surface)",
            }}
          >
            <BitIconChip tint="teal" kind="list" round />
            <span className="min-w-0">
              <span className="block text-[26px] font-extrabold leading-none">
                {shortListCount}
              </span>
              <span
                className="mt-1 block text-[13px] font-bold"
                style={{ color: "var(--dim)" }}
              >
                Short list
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-pressed={!usedOnly}
            onClick={() => setUsedOnly(false)}
            className="flex items-center gap-3 rounded-3xl p-3.5 text-left"
            style={{
              backgroundColor: !usedOnly
                ? "var(--accent-soft)"
                : "var(--surface)",
            }}
          >
            <BitIconChip tint="blue" kind="boxes" round />
            <span className="min-w-0">
              <span className="block text-[26px] font-extrabold leading-none">
                {allItems.length}
              </span>
              <span
                className="mt-1 block text-[13px] font-bold"
                style={{ color: "var(--dim)" }}
              >
                All items
              </span>
            </span>
          </button>
        </div>
        <span className="text-xs text-[var(--dim)]">
          {usedOnly
            ? `Short list: the products actually used — what needs ordering now, plus the last check's order list (${filtered.length} of ${allItems.length} items).`
            : shortListCount === 0
              ? "Your short list builds itself from finished checks — showing everything until then."
              : null}
        </span>
      </div>

      {groups.map((g) => {
        // The fraction counts items strictly ABOVE par (onHand >
        // par) — the header label says "above par" to match
        // (Beta 0.02, audit #3).
        const abovePar = g.items.filter((i) => i.onHand > i.par).length;
        const totalInGroup = allItems.filter(
          (i) => sectionOf(i) === g.name,
        ).length;
        const shown = g.items;
        const pct = totalInGroup > 0 ? (abovePar / totalInGroup) * 100 : 100;
        const fracStyle =
          pct >= 75
            ? { backgroundColor: "var(--ok-bg)", color: "var(--ok-text)" }
            : pct >= 25
              ? {
                  backgroundColor: "var(--amber-soft)",
                  color: "var(--amber)",
                }
              : {
                  backgroundColor: "var(--out-bg)",
                  color: "var(--out-text)",
                };
        const isOpen = expanded.has(g.name);
        return (
          <section key={g.name} aria-label={g.name}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => toggleGroup(g.name)}
              className="flex w-full items-center gap-2.5 rounded-3xl px-3.5 py-3 text-left"
              style={{
                backgroundColor: "var(--surface)",
              }}
            >
              {/* One header spec (Beta 0.05, audit #9): chevron on
                  the LEFT and the item count in the title as
                  "- X", like every banner in the app — no count
                  text on the right. The count is the section's
                  items in the CURRENT view (Derek's request):
                  the Short list shows its own smaller count,
                  not the full manifest section's — the full
                  section total only appears in All items, and
                  in the expanded group's "of N" line below. The
                  above-par health figure lives inside the
                  expanded group (below), not in the header.
                  No ⓘ here: expanding the group already shows
                  its items. Template-led rebuild (2026-11-27):
                  the header is now one of the template's
                  borderless dark cards, and the category dot
                  grew into the template's tinted category chip
                  wearing the section's initial. */}
              <Chevron collapsed={!isOpen} />
              <BitCatChip
                color={catColor(business.colors, g.name)}
                name={g.name}
              />
              <span
                className="min-w-0 flex-1 truncate font-bold"
                style={{
                  // Long group names step down so the full name
                  // stays readable (the HIT List's long-name
                  // shrink, applied here).
                  fontSize:
                    g.name.length <= 19
                      ? 20
                      : g.name.length <= 25
                        ? 15
                        : 14,
                }}
              >
                {g.name} - {g.items.length}
              </span>
            </button>
            {isOpen && (
              <div className="mt-1 flex flex-col gap-1">
                {totalInGroup > 0 &&
                  (isTfs ? (
                    <p
                      className="px-2 pt-0.5 text-xs font-bold"
                      style={{ color: "var(--dim)" }}
                    >
                      {
                        allItems.filter(
                          (i) =>
                            sectionOf(i) === g.name && i.neededQty > 0,
                        ).length
                      }{" "}
                      of {totalInGroup} on the order list
                    </p>
                  ) : (
                    <p
                      className="px-2 pt-0.5 text-xs font-bold"
                      style={{ color: fracStyle.color }}
                    >
                      {abovePar} of {totalInGroup} above par
                    </p>
                  ))}
                {shown.length === 0 && (
                  <p className="px-2 py-1.5 text-sm text-[var(--dim)]">
                    No items in this category yet.
                  </p>
                )}
                {shown.map((it) => {
                  // Full-manifest rows (Beta 0.32): a manifest-only
                  // item is a catalogue entry, not stocked — no
                  // steppers, no par, no expiry. Its one action is
                  // "Add to list", which puts it on the hall's
                  // list in its category (the same pop-up the
                  // search matches use).
                  if (hasManifest && !it.onList) {
                    return (
                      <div
                        key={it.id}
                        className="flex gap-3 rounded-3xl px-3 py-2.5"
                        style={{
                          backgroundColor: "var(--surface)",
                        }}
                      >
                        <BitCatChip
                          color={catColor(business.colors, groupOf(it))}
                          name={groupOf(it)}
                        />
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        <div className="min-w-0 flex-1 basis-full">
                          {/* Item name sized to its row
                              (Derek's request): FitItemName
                              grows the font up to the category
                              font size at most (18px, a bit under the category size), and
                              shrinks so it fits the row width
                              in full. */}
                          <div className="flex min-w-0 items-start gap-1">
                            <div className="min-w-0 flex-1">
                              <FitItemName
                                text={`${it.starred ? "★ " : ""}${it.name}`}
                              />
                            </div>
                            <TagChips tags={it.tags} />
                          </div>
                          <p className="text-xs text-[var(--dim)]">
                            {groupOf(it)}
                            {it.sku ? ` · Material # ${it.sku}` : ""}
                            {` · ${it.unit}`}
                          </p>
                        </div>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
                          style={{
                            backgroundColor: "var(--unknown-bg)",
                            color: "var(--unknown-text)",
                          }}
                        >
                          In the manifest
                        </span>
                        <BitItemEditButton item={it} onEdit={setEditItem} />
                        <button
                          type="button"
                          aria-label={`Add ${it.name} to the list`}
                          className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
                          style={{
                            backgroundColor: "var(--accent)",
                            color: "var(--accent-text)",
                          }}
                          onClick={() => setListPopupItem(it)}
                        >
                          Add to list
                        </button>
                        </div>
                      </div>
                    );
                  }
                  // TFS has no par status (Beta 0.24): an item is
                  // out or in stock, and its order-list amount
                  // shows as its own pill.
                  const status = isTfs
                    ? it.onHand <= 0
                      ? "out"
                      : "ok"
                    : it.onHand <= 0
                      ? "out"
                      : it.onHand <= it.par
                        ? "low"
                        : "ok";
                  const needsOrder = isTfs && it.neededQty > 0;
                  return (
                    <div
                      key={it.id}
                      className="flex gap-3 rounded-3xl px-3 py-2.5"
                      style={{
                        backgroundColor: "var(--surface)",
                      }}
                    >
                      <BitCatChip
                        color={catColor(business.colors, groupOf(it))}
                        name={groupOf(it)}
                      />
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1 basis-full">
                        {/* Item name sized to its row — see
                            the manifest row above. */}
                        <div className="flex min-w-0 items-start gap-1">
                          <div className="min-w-0 flex-1">
                            <FitItemName text={it.name} />
                          </div>
                          <TagChips tags={it.tags} />
                        </div>
                        <p className="text-xs text-[var(--dim)]">
                          {isTfs ? (
                            needsOrder ? (
                              <>
                                <span
                                  className="font-bold"
                                  style={{ color: "var(--amber)" }}
                                >
                                  Need {fmtCount(it.neededQty)}
                                </span>{" "}
                                ·{" "}
                              </>
                            ) : null
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-label={`Set par level for ${it.name}`}
                                aria-expanded={parEditId === it.id}
                                className="font-bold underline"
                                style={{ color: "var(--accent)" }}
                                onClick={() =>
                                  setParEditId(
                                    parEditId === it.id ? null : it.id,
                                  )
                                }
                              >
                                Par {it.par}
                              </button>{" "}
                              ·{" "}
                            </>
                          )}
                          {groupOf(it)}
                          {it.supplier ? ` · ${it.supplier}` : ""}
                          {it.sku ? ` · SKU ${it.sku}` : ""}
                          {/* This item's own last-counted date
                              (audit #16), from its check
                              snapshots; absent until a finished
                              check has counted it. */}
                          {it.lastCountedAt
                            ? ` · Counted ${fmtDateDMY(it.lastCountedAt)}`
                            : ""}
                        </p>
                        {!isTfs && parEditId === it.id && (
                          <span className="mt-1 block">
                            <ParEditor
                              itemId={it.id}
                              itemName={it.name}
                              par={it.par}
                              countedValue={it.onHand}
                              shortcutLabel="Par = on hand"
                            />
                          </span>
                        )}
                        {expiryTracking && (
                          <BitItemExpiryRow
                            item={it}
                            onSet={(date) =>
                              setExpiry.mutate({ itemId: it.id, date })
                            }
                          />
                        )}
                      </div>
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
                        style={
                          needsOrder
                            ? {
                                backgroundColor: "var(--amber-soft)",
                                color: "var(--amber)",
                              }
                            : status === "out"
                              ? {
                                  backgroundColor: "var(--out-bg)",
                                  color: "var(--out-text)",
                                }
                              : status === "low"
                                ? {
                                    backgroundColor: "var(--amber-soft)",
                                    color: "var(--amber)",
                                  }
                                : {
                                    backgroundColor: "var(--ok-bg)",
                                    color: "var(--ok-text)",
                                  }
                        }
                      >
                        {needsOrder
                          ? `Need ${fmtCount(it.neededQty)}`
                          : status === "out"
                            ? "Out"
                            : status === "low"
                              ? "At/below par"
                              : "In stock"}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Decrease stock for ${it.name}`}
                          className="h-12 w-12 rounded-full text-lg font-bold"
                          style={{ backgroundColor: "var(--surface-alt)" }}
                          disabled={it.onHand <= 0}
                          onClick={() =>
                            commitBitCount({
                              itemId: it.id,
                              itemName: it.name,
                              onHand: it.onHand - 1,
                            })
                          }
                        >
                          −
                        </button>
                        {/* The template's value position: the
                            stock count as the card's big numeral
                            (the slot the price fills on the
                            template's Inventory cards), the unit
                            as its small caption, the status colour
                            carried on the numeral itself. */}
                        <span className="min-w-14 px-1 text-center">
                          <span
                            className="block text-[22px] font-extrabold leading-none"
                            style={{
                              color:
                                status === "out"
                                  ? "var(--out-text)"
                                  : status === "low"
                                    ? "var(--amber)"
                                    : "var(--ok-text)",
                            }}
                          >
                            {fmtCount(it.onHand)}
                          </span>
                          <span className="mt-1 block text-[11px] font-bold text-[var(--dim)]">
                            {it.unit} on hand
                          </span>
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase stock for ${it.name}`}
                          className="h-12 w-12 rounded-full text-lg font-bold"
                          style={{ backgroundColor: "var(--surface-alt)" }}
                          onClick={() =>
                            commitBitCount({
                              itemId: it.id,
                              itemName: it.name,
                              onHand: it.onHand + 1,
                            })
                          }
                        >
                          +
                        </button>
                      </div>
                      <BitItemEditButton item={it} onEdit={setEditItem} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      {!searching && filtered.length === 0 && (
        // The empty-sections message: nothing in the inventory
        // at all, or an empty short list. A search with no
        // matches says so inside its own dropdown instead.
        <p className="py-4 text-center text-sm text-[var(--dim)]">
          {allItems.length === 0
            ? "Nothing in the inventory yet — add an item, or import a manifest from Settings."
            : "Nothing is on the short list yet — it builds from what needs ordering and your finished checks. Tap “All items” above to see everything."}
        </p>
      )}

      {/* Manifest matches while searching now render inside the
          search bar's dropdown (see the search row above). */}

      {/* Recent changes (audit #5; a dropdown titled "Recent
          changes" by Derek's request): the Inventory tab's own
          count edits, newest first, folded so one action at an
          item's counter is one entry however many taps it took.
          The dropdown is built exactly like the section
          dropdowns above (Medical / Stationary / General
          Supplies) — same header button, same width (Derek's
          request: the old bordered card spanned wider than the
          section dropdowns). */}
      {stockEvents.length > 0 && (
        <section aria-label="Recent changes">
          <button
            type="button"
            aria-expanded={recentOpen}
            aria-controls="bit-recent-changes"
            onClick={() => setRecentOpen((o) => !o)}
            className="flex w-full items-center gap-2.5 rounded-3xl px-3.5 py-3 text-left"
            style={{
              backgroundColor: "var(--surface)",
            }}
          >
            <Chevron collapsed={!recentOpen} />
            <BitIconChip tint="purple" kind="receipt" size={36} />
            <span
              className="min-w-0 flex-1 truncate font-bold"
              style={{ fontSize: 20 }}
            >
              Recent changes - {stockEvents.length}
            </span>
          </button>
          {recentOpen && (
          <div id="bit-recent-changes" className="mt-1 flex flex-col px-1">
            {stockEvents.map((e) => {
              // The shift stamp (Derek, 2026-11-19): beside
              // the entry's time and date, the shift that was
              // on duty when the change was made — from the
              // business's shift rotation for the change's
              // day (shiftOnDuty; the day/morning crew when
              // the rotation names several), lettered and
              // coloured with the same shift colours as the
              // Inventory Checks calendar. No rotation
              // entered, no stamp: the shift isn't known.
              const changeShift = shiftOnDuty(
                business.shiftRotation,
                new Date(e.createdAt),
              );
              const changeShiftLetter = changeShift
                ? (changeShift.split("/")[0] ?? null)
                : null;
              const changeShiftColors =
                shiftColorVars(changeShiftLetter);
              return (
              <div
                key={e.id}
                className={`flex flex-wrap items-baseline justify-between gap-2 border-b py-1.5 last:border-b-0 ${e.undone ? "opacity-55" : ""}`}
                style={{ borderColor: "var(--border)" }}
              >
                <span className="min-w-0 text-sm font-semibold">
                  {e.itemName}{" "}
                  <span className="font-normal text-[var(--dim)]">
                    — {e.delta >= 0 ? "+" : "−"}
                    {fmtCount(Math.abs(e.delta))} ·{" "}
                    {e.source === "voice_count"
                      ? "Voice entry"
                      : "Manual entry"}
                    <ActorTag actor={e.actor} permanent={e.permanent} />
                  </span>
                  {e.undone && (
                    <span className="ml-1 text-xs font-bold text-[var(--dim)]">
                      Undone
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-baseline gap-2">
                  <span className="text-xs text-[var(--dim)]">
                    {roundDate(e.createdAt)}
                  </span>
                  {changeShiftLetter && (
                    <span
                      className="text-xs font-bold"
                      style={{
                        color:
                          changeShiftColors?.fg ?? "var(--dim)",
                      }}
                    >
                      Shift {changeShiftLetter}
                    </span>
                  )}
                </span>
              </div>
              );
            })}
          </div>
          )}
        </section>
      )}

      {/* Waste log (Alpha 0.75): needs profiles with a waste log. */}
      {business.needs.wasteLog && (
        <WasteLogPanel
          business={business}
          items={items}
          wasteLog={wasteLog}
        />
      )}

      {/* The add-to-list pop-up for a manifest item picked from
          search (no par step for TFS). */}
      {listPopupItem && (
        <AddToListPopup
          item={listPopupItem}
          noPar={isTfs}
          onClose={() => setListPopupItem(null)}
        />
      )}
      {editItem && (
        <EditBitItemPopup
          item={editItem}
          categories={business.categories}
          skuLabel={business.usesRequisition ? "Material #" : "SKU"}
          noPar={isTfs}
          onClose={() => setEditItem(null)}
        />
      )}
    </div>
  );
}

// ---- Requisition tab (TFS SOG F-SUPP, requisition businesses only) -----

interface ReqBuildLine {
  key: string;
  itemId: number | null;
  name: string;
  materialNo: string | null;
  qty: number;
  unit: string;
  category: string;
  resubmittedFromLineId: number | null;
  resubmitted: boolean;
  draftExtraId: number | null;
  /** Added by hand from the item search (not auto-built, not a
      resubmission, not a catalogue draft extra): carries a Remove
      control and comes off the draft when removed. */
  manual: boolean;
}

/* The visual-viewport pinning this pop-up's shell needs lives
   in the shared TopPopupShell (TopPopup.tsx) — the same shell
   every pop-up in the app uses. */

/**
 * The requisition review pop-up (the submission flow): opens the
 * moment an inventory check finishes on the TFS requisition
 * business, showing the filled REQ form built from the items the
 * check left at or below par. The header boxes (Division / D.O.)
 * and the D.O.'s typed initials can be adjusted right here — the
 * preview rebuilds to match, so what is reviewed is what gets
 * saved — and "Go to email" records the requisition as sent
 * with exactly this form saved on it
 * (approveBitRequisitionForm), so the Requisition tab's Download
 * PDF button serves the saved copy. There is no approver
 * (District Chief) field on this send-off. Above the form sits
 * a review box — "Review before populating email." — listing
 * recommendations drawn from this requisition (a resubmitted
 * line suggests ordering more; a line with no Material # is
 * flagged), its bullet list scrolling inside its own capped
 * area when long so the form and buttons stay reachable. The
 * D.O. Name field offers a dropdown of the names remembered
 * for this business, at the same width as the Division
 * dropdown. The ✕ in the header row closes the pop-up without
 * saving anything; the draft still waits in the Requisition
 * tab.
 * The pop-up uses the app's shared shell (TopPopupShell in
 * TopPopup.tsx): it opens at the top of the screen, is pinned
 * to the visual viewport, and is itself the scroll container,
 * so the whole pop-up — down to the bottom buttons — stays
 * reachable on a phone, including while the on-screen
 * keyboard is open for the initials field.
 * The form preview itself starts collapsed behind its
 * "Preview form" button (Derek, 2026-11-19): the button
 * expands and collapses it, and tapping into any typing box
 * in the pop-up (D.O. name, D.O. initials, Filled by
 * initials, Notes) collapses it automatically so the field
 * and the keyboard have the room.
 */
function ReqFormReviewPopup({
  business,
  lines,
  shift,
  editingRequisitionId,
  savedFillout,
  onClose,
  onApproved,
}: {
  business: BitBusiness;
  lines: ReqBuildLine[];
  /** The shift that ran the check this requisition is being
      finished from — recorded on the requisition so the
      Requisitions tab files it under that shift's folder. */
  shift: string | null;
  /** The outstanding requisition this check is editing, when
      the day was entered through that requisition's Edit
      button: approving updates and re-sends THAT requisition
      instead of being blocked as a duplicate of it. Null for
      a fresh check's first send. */
  editingRequisitionId?: number | null;
  /** The fill-out retained on the requisition being edited
      (Derek, 2026-11-19): when the review stage is finishing
      the edit of a requisition whose form was already filled
      out and saved once, the pop-up opens AUTO-POPULATED
      with that saved fill-out — Division, D.O. name, D.O.
      initials, Notes, Filled by initials — so none of it has
      to be re-entered. Null for a fresh requisition, whose
      pop-up opens blank exactly as before. */
  savedFillout?: {
    division: string | null;
    doName: string | null;
    doInitials: string | null;
    notes: string | null;
    filledByInitials: string | null;
  } | null;
  onClose: () => void;
  onApproved: (reqNo: string) => void;
}) {
  const [division, setDivision] = useState(
    savedFillout?.division ?? business.division ?? "",
  );
  // The D.O. Name starts BLANK in a fresh requisition's
  // review pop-up (Derek, 2026-11-19): the business's
  // recorded Duty Officer name is NOT pre-populated — the
  // name is typed (or picked from the remembered-names
  // dropdown) fresh for this requisition, so a previous
  // D.O.'s name never rides onto a new form unnoticed.
  // Approving still records the typed name on the business,
  // exactly as before; it just never fills itself in. The
  // one exception is the edit of an already-saved
  // requisition: its own saved name pre-fills (savedFillout
  // above), because that name belongs to THIS form.
  const [doName, setDoName] = useState(savedFillout?.doName ?? "");
  // Typed initials that "sign" the form, exactly as in the
  // Requisition tab: rendered in cursive into the signature
  // box; blank leaves that box blank. On approve they are
  // retained on the requisition with the rest of the
  // fill-out, so an edit of that requisition pre-fills them.
  // No approver initials here — the District Chief signs on
  // their end when they receive the form.
  const [doInitials, setDoInitials] = useState(
    savedFillout?.doInitials ?? "",
  );
  // The form's bottom section (Derek, 2026-11-19): optional
  // Notes for the form's Notes field, and the typed initials
  // of the person who filled out the requisition, signed into
  // the form's "Filled by" box the same cursive way. Both
  // optional; blank leaves that part of the form blank. Both
  // are retained on the requisition at approve time, like
  // the D.O. initials above.
  const [notes, setNotes] = useState(savedFillout?.notes ?? "");
  const [filledByInitials, setFilledByInitials] = useState(
    savedFillout?.filledByInitials ?? "",
  );
  // The width of the row the D.O. signature box sits in,
  // measured so the cursive lettering can be capped at that
  // box's inner width (the row's width less the box's own
  // padding and border) from the first render.
  const sigRowRef = useRef<HTMLDivElement | null>(null);
  const [sigRowW, setSigRowW] = useState(0);
  useEffect(() => {
    const el = sigRowRef.current;
    if (!el) return;
    const update = () => setSigRowW(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // The form preview starts COLLAPSED in the review pop-up
  // (Derek, 2026-11-19): its "Preview form" button expands
  // it, the button (then "Hide form preview") collapses it
  // again, and tapping into any typing box in the pop-up —
  // the D.O. name, the D.O. initials, the Filled by initials
  // or the Notes field — collapses it automatically so the
  // field and the on-screen keyboard have the room.
  const [formExpanded, setFormExpanded] = useState(false);
  const collapseFormOnFocus = () => setFormExpanded(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  // Multi-page forms (Derek, 2026-11-19): the preview can be
  // swiped left / right to turn its pages. The page count
  // comes back with each built preview; the page showing is
  // this state, fed back to the viewer as its initial page
  // (the viewer is remounted per page — its own prev / next
  // buttons keep working between swipes).
  const [previewPages, setPreviewPages] = useState(1);
  const [previewPage, setPreviewPage] = useState(1);
  const swipeRef = useRef<{ x: number; y: number } | null>(null);
  const urlRef = useRef<string | null>(null);
  const seqRef = useRef(0);

  const formLines = lines.filter((l) => l.qty >= 1);
  const linesKey = formLines
    .map((l) => `${l.name}:${l.qty}:${l.unit}`)
    .join("|");

  // Recommendations for the review box, drawn from this
  // requisition itself: a resubmitted line (ordered on the last
  // requisition but never received — the SOG has no back
  // orders) suggests ordering more of it this time, and a line
  // with no Material # goes out with that box blank on the
  // form. Nothing else is inferred; when neither applies the
  // box shows its heading alone.
  const recommendations: string[] = [];
  for (const l of formLines) {
    if (l.resubmitted) {
      recommendations.push(
        `Consider ordering more of ${l.name} — it was ordered on the last requisition but never arrived, so it is going out again.`,
      );
    }
    if (!l.materialNo) {
      recommendations.push(
        `${l.name} has no Material # recorded — that box will be blank on the form.`,
      );
    }
  }

  // Build (and rebuild) the preview of the filled form from the
  // header and initials exactly as they stand, debounced so
  // typing doesn't rebuild on every keystroke.
  useEffect(() => {
    const seq = ++seqRef.current;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await api.getBitRequisitionFormPdf({
            businessId: business.id,
            division: division.trim() || null,
            dutyOfficerName: doName.trim() || null,
            approverName: null,
            doSignaturePng: await renderSignaturePng(doInitials),
            approverSignaturePng: null,
            notes: notes.trim() || null,
            filledBySignaturePng:
              await renderSignaturePng(filledByInitials),
            lines: formLines.map((l) => ({
              name: l.name,
              materialNo: l.materialNo,
              qty: l.qty,
              unit: l.unit,
            })),
          });
          if (seqRef.current !== seq) return;
          if (!res.ok || !res.pdfBase64) {
            setPreviewError(
              res.error ?? "The form preview couldn't be built.",
            );
            return;
          }
          const bytes = Uint8Array.from(atob(res.pdfBase64), (c) =>
            c.charCodeAt(0),
          );
          const url = URL.createObjectURL(
            new Blob([bytes], { type: "application/pdf" }),
          );
          if (urlRef.current) URL.revokeObjectURL(urlRef.current);
          urlRef.current = url;
          setPreviewUrl(url);
          setPreviewPages(Math.max(1, res.pageCount || 1));
          setPreviewPage(1);
          setPreviewError(null);
        } catch {
          if (seqRef.current === seq) {
            setPreviewError("The form preview couldn't be built.");
          }
        }
      })();
    }, 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, division, doName, doInitials, notes, filledByInitials, linesKey]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  const approve = useMutation({
    mutationFn: async () =>
      await api.approveBitRequisitionForm({
        businessId: business.id,
        division: division.trim() || null,
        dutyOfficerName: doName.trim() || null,
        approverName: null,
        shift,
        editingRequisitionId: editingRequisitionId ?? null,
        doSignaturePng: await renderSignaturePng(doInitials),
        approverSignaturePng: null,
        notes: notes.trim() || null,
        filledBySignaturePng:
          await renderSignaturePng(filledByInitials),
        // The typed initials themselves, retained on the
        // requisition so an edit pre-fills them.
        doInitials: doInitials.trim() || null,
        filledByInitials: filledByInitials.trim() || null,
        lines: formLines.map((l) => ({
          itemId: l.itemId,
          name: l.name,
          materialNo: l.materialNo,
          qty: l.qty,
          unit: l.unit,
          category: l.category,
          resubmittedFromLineId: l.resubmittedFromLineId,
        })),
      }),
    onSuccess: (res) => {
      if (res.ok && res.reqNo) {
        onApproved(res.reqNo);
      } else {
        setApproveError(
          res.error ?? "The form couldn't be saved. Try again.",
        );
      }
    },
    onError: () =>
      setApproveError("The form couldn't be saved. Try again."),
  });

  const fieldCls =
    "rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]";
  const fieldStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;

  return (
    <TopPopupShell onBackdropClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Review the requisition form"
        className="w-full max-w-lg rounded-2xl border p-4 pb-5"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-bold">
            Review the requisition form
          </h3>
          <button
            type="button"
            aria-label="Close without sending"
            onClick={onClose}
            className="-mr-2 -mt-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl leading-none"
            style={{ color: "var(--dim)" }}
          >
            ✕
          </button>
        </div>
        {/* No intro / status text here (Derek's request): the
            pop-up opens straight on the review box and the
            form — nothing saying the check is finished or how
            many items it flagged. */}
        {/* Review box (Derek's request): the "Review before
            populating email." heading with this requisition's
            recommendation bullets under it. The bullet list is
            capped and scrolls inside its own area, so a long
            list never pushes the form or the buttons out of
            reach; with no recommendations the heading stands
            alone. */}
        <div
          className="mt-3 rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface-alt)",
          }}
        >
          <p className="text-sm font-bold">
            Review before populating email.
          </p>
          {recommendations.length > 0 && (
            <ul className="mt-1 max-h-32 list-disc space-y-0.5 overflow-y-auto overscroll-contain py-0.5 pl-5 pr-1 text-sm [-webkit-overflow-scrolling:touch] [touch-action:pan-y]">
              {recommendations.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
        </div>
        {/* The form preview's collapse toggle (Derek,
            2026-11-19): the form starts collapsed; this button
            expands it and collapses it again. Typing in any
            box below collapses it on its own (see the fields'
            onFocus). */}
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={formExpanded}
            aria-label={
              formExpanded
                ? "Hide form preview"
                : "Preview form"
            }
            onClick={() => setFormExpanded((v) => !v)}
            className="rounded-full px-4 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
          >
            {formExpanded ? "Hide form preview" : "Preview form"}
          </button>
        </div>
        {previewError ? (
          <p
            role="alert"
            className="mt-2 text-sm font-semibold text-[var(--red)]"
          >
            {previewError}
          </p>
        ) : previewUrl ? (
          formExpanded ? (
          <div
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) swipeRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              const start = swipeRef.current;
              swipeRef.current = null;
              const t = e.changedTouches[0];
              if (!start || !t || previewPages <= 1) return;
              const dx = t.clientX - start.x;
              const dy = t.clientY - start.y;
              // A page turn is a clear horizontal swipe, not
              // a scroll: mostly sideways and far enough.
              if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5)
                return;
              setPreviewPage((p) =>
                dx < 0
                  ? Math.min(previewPages, p + 1)
                  : Math.max(1, p - 1),
              );
            }}
          >
            <PdfViewer
              key={previewPage}
              src={previewUrl}
              initialPage={previewPage}
              ariaLabel="Filled requisition form preview"
              className="mt-2 w-full rounded-lg border"
              style={{ borderColor: "var(--border)", height: 360 }}
            />
            {previewPages > 1 && (
              <p className="mt-1 text-center text-xs text-[var(--dim)]">
                Swipe left or right across the form to turn its
                pages.
              </p>
            )}
          </div>
          ) : null
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Building the filled form…
          </p>
        )}
        {/* Division and D.O. Name: equal halves of the row —
            both boxes fill their column at the same length
            (Derek, 2026-11-19: the D.O. box was bigger than
            the Division box). The D.O. field keeps its
            remembered-names dropdown; its type area starts
            blank (see doName above). */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="flex min-w-0 flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
            Division
            <DivisionSelect value={division} onChange={setDivision} />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
            D.O. Name
            <DutyOfficerNameField
              value={doName}
              onChange={setDoName}
              names={business.dutyOfficerNames}
              fieldProps={{
                ...FIELDS.approveBitRequisitionForm.dutyOfficerName,
                onFocus: collapseFormOnFocus,
              }}
              inputClassName={fieldCls}
              inputStyle={fieldStyle}
            />
          </label>
        </div>
        {/* Signature: the D.O.'s typed-initials box, as in the
            Requisition tab — what is typed here signs the saved
            form in a generic cursive. The approver signature box
            stays blank on this form for the District Chief. The
            type box holds up to 20 characters (Derek's request).
            The preview box below is the SAME SIZE as that type
            box (Derek, 2026-11-19, superseding the earlier
            hug-the-lettering sizing, which left the visible
            preview box far bigger than the box the initials
            are typed into): same full-row width, same height
            as the input (its 24px line + py-2 padding + border
            = 42px), and the cursive is sized to fit inside it
            with clear margin. The form is signed the same way. */}
        <div className="mt-3">
          <div ref={sigRowRef}>
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              D.O. Initials
              <input
                {...FIELDS.approveBitRequisitionForm.doInitials}
                value={doInitials}
                aria-label="Duty Officer initials"
                onFocus={collapseFormOnFocus}
                onChange={(e) => setDoInitials(e.target.value)}
                placeholder="Type initials"
                className="rounded-lg border px-3 py-2 text-base font-normal text-[var(--text)]"
                style={fieldStyle}
                autoComplete="off"
              />
            </label>
            <div
              aria-label="Duty Officer signature"
              className="mt-1 flex h-[42px] w-full items-center overflow-hidden rounded-lg border px-3"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface-alt)",
              }}
            >
              {doInitials.trim() ? (
                <SignaturePreview
                  text={doInitials.trim()}
                  inkTarget={20}
                  maxFont={24}
                  capWidth={sigRowW > 0 ? sigRowW - 26 : undefined}
                />
              ) : (
                <span className="text-sm text-[var(--dim)]">
                  D.O. Signature
                </span>
              )}
            </div>
          </div>
        </div>
        {/* The form's bottom section (Derek, 2026-11-19):
            optional Notes for the form's Notes field, and a
            Filled by initials box signed the same cursive way
            into the form's "Filled by" box. The form's bottom
            date spot is filled with the same date as the top
            one by the form builder — nothing to type for it.
            The Filled by preview box is EXACTLY the D.O.
            preview box (Derek, 2026-11-19): same size as its
            type box (full-row width, 42px tall) and the same
            cursive sizing, so the two signature boxes in this
            pop-up match each other precisely. */}
        <div className="mt-3">
          <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
            Notes (optional)
            <input
              {...FIELDS.approveBitRequisitionForm.notes}
              value={notes}
              aria-label="Notes for the requisition form"
              onFocus={collapseFormOnFocus}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything to note on the form"
              className="rounded-lg border px-3 py-2 text-base font-normal text-[var(--text)]"
              style={fieldStyle}
              autoComplete="off"
            />
          </label>
        </div>
        <div className="mt-3">
          <div>
            <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
              Filled by — Initials
              <input
                {...FIELDS.approveBitRequisitionForm.filledByInitials}
                value={filledByInitials}
                aria-label="Filled by initials"
                onFocus={collapseFormOnFocus}
                onChange={(e) => setFilledByInitials(e.target.value)}
                placeholder="Type initials"
                className="rounded-lg border px-3 py-2 text-base font-normal text-[var(--text)]"
                style={fieldStyle}
                autoComplete="off"
              />
            </label>
            <div
              aria-label="Filled by signature"
              className="mt-1 flex h-[42px] w-full items-center overflow-hidden rounded-lg border px-3"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface-alt)",
              }}
            >
              {filledByInitials.trim() ? (
                <SignaturePreview
                  text={filledByInitials.trim()}
                  inkTarget={20}
                  maxFont={24}
                  capWidth={sigRowW > 0 ? sigRowW - 26 : undefined}
                />
              ) : (
                <span className="text-sm text-[var(--dim)]">
                  Filled by Signature
                </span>
              )}
            </div>
          </div>
        </div>
        {approveError && (
          <p
            role="alert"
            className="mt-2 text-sm font-semibold text-[var(--red)]"
          >
            {approveError}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-full px-4 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
            disabled={approve.isPending || formLines.length === 0}
            onClick={() => {
              setApproveError(null);
              approve.mutate();
            }}
          >
            {approve.isPending ? "Saving…" : "Go to email"}
          </button>
        </div>
      </div>
    </TopPopupShell>
  );
}

/** The requisition build order: the SOG order sequence
    (category rank), then by name. */
function reqLineCompare(a: ReqBuildLine, b: ReqBuildLine): number {
  return (
    reqCategoryRank(a.category) - reqCategoryRank(b.category) ||
    a.name.localeCompare(b.name)
  );
}

/**
 * Merges a requisition draft's seed lines with the not-received
 * lines carried over from the last closed requisition (badged
 * "Resubmitted" — the SOG has no back orders) and the catalogue
 * draft extras, all in the SOG order sequence. Shared by both
 * seed builders below so the Requisition tab and the post-check
 * review pop-up always show the same draft.
 */
function mergeReqLines(
  seed: ReqBuildLine[],
  resubmittedLines: BitState["resubmittedLines"],
  draftExtras: BitState["draftExtras"],
): ReqBuildLine[] {
  const lines: ReqBuildLine[] = [...seed];
  const byItemId = new Map<number, ReqBuildLine>();
  const byName = new Map<string, ReqBuildLine>();
  for (const line of lines) {
    if (line.itemId != null) byItemId.set(line.itemId, line);
    byName.set(line.name.trim().toLowerCase(), line);
  }
  for (const rl of resubmittedLines) {
    const match =
      (rl.itemId != null ? byItemId.get(rl.itemId) : undefined) ??
      byName.get(rl.name.trim().toLowerCase());
    if (match) {
      match.resubmitted = true;
      match.resubmittedFromLineId = rl.id;
    } else {
      lines.push({
        key: `resub-${rl.id}`,
        itemId: rl.itemId,
        name: rl.name,
        materialNo: rl.materialNo,
        qty: rl.qtyOrdered,
        unit: rl.unit,
        category: rl.category,
        resubmittedFromLineId: rl.id,
        resubmitted: true,
        draftExtraId: null,
        manual: false,
      });
    }
  }
  for (const ex of draftExtras) {
    lines.push({
      key: `extra-${ex.id}`,
      itemId: null,
      name: ex.name,
      materialNo: ex.materialNo,
      qty: ex.qty,
      unit: ex.unit,
      category: "Other",
      resubmittedFromLineId: null,
      resubmitted: false,
      draftExtraId: ex.id,
      manual: false,
    });
  }
  lines.sort(reqLineCompare);
  return lines;
}

/**
 * The seed for the requisition build list (Beta 0.24): the
 * amounts flagged as needed — in an inventory check (the
 * finish response's neededItems, used by the post-check review
 * pop-up) or standing on the items (neededQty, used by the
 * Requisition tab) — at exactly the quantities entered. TFS
 * doesn't count against pars: the crew walks the storage
 * areas, enters how many of an item to order, and that number
 * is the order quantity. (Before Beta 0.24 the seed was
 * par-based — items at or below par at par − on hand.)
 */
function buildReqNeedLines(
  items: BitItem[],
  needs: { itemId: number; qty: number }[],
  resubmittedLines: BitState["resubmittedLines"],
  draftExtras: BitState["draftExtras"],
): ReqBuildLine[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  const seed: ReqBuildLine[] = [];
  for (const n of needs) {
    const it = byId.get(n.itemId);
    if (!it || n.qty < 1) continue;
    seed.push({
      key: `item-${it.id}`,
      itemId: it.id,
      name: it.name,
      materialNo: it.sku,
      qty: n.qty,
      unit: it.unit,
      category: it.category,
      resubmittedFromLineId: null,
      resubmitted: false,
      draftExtraId: null,
      manual: false,
    });
  }
  return mergeReqLines(seed, resubmittedLines, draftExtras);
}


/** The ⓘ button beside the saved-place line in a saved
    requisition form's panel (Derek's correction): the line
    itself stays short — "Saved to:" plus the clickable file
    name — and this button carries the full detail the line
    used to print: where the file was saved on this device,
    that this copy is the one to attach when the email is
    sent, and that tapping the file name copies it. Same
    ⓘ pattern as BitInfoListButton (the app's one info-popup
    spec, popupHooks.ts), with wrapped lines for the
    sentences. The box is width-capped to the screen and
    clamped inside the viewport by the hook's popupRef —
    Derek flagged an earlier build whose text ran off the
    screen edge. */
function SavedPlaceInfoButton({ where }: { where: string }) {
  const hold = useHoldInfo();
  return (
    <span
      data-hold-info-root=""
      className="relative inline-flex shrink-0 items-center align-middle"
    >
      {hold.visible && (
        <span
          ref={hold.popupRef}
          role="tooltip"
          className="info-popover pointer-events-none absolute bottom-full left-0 z-50 mb-1 w-60 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg"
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
          <span className="block font-semibold">
            Saved in {where}.
          </span>
          <span className="mt-0.5 block">
            That's the copy on this device to attach when you
            send the email. Tap the file name to copy it.
          </span>
        </span>
      )}
      <button
        type="button"
        aria-label="About where this form was saved"
        {...hold.buttonProps}
        className="hit24 inline-flex shrink-0 items-center justify-center rounded-full leading-none"
        style={{
          width: 18,
          height: 18,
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

/** The requisition Edit button's one look (Derek, 2026-11-19):
    the small pill that sits in the same row as the "Saved to:"
    line in a saved requisition's dropdown — the Requisitions
    tab's Shift A dropdown is the reference he named — shared
    by every requisition dropdown in the app (the saved-form
    preview with or without a remembered save, and the
    Inventory Checks completed-day unlock), so the button is
    the same length and style everywhere it appears. The .hit24
    overlay still gives it the standard tappable area. */
const REQ_EDIT_BUTTON_CLASS =
  "hit24 inline-flex min-h-0 items-center rounded-full px-2 py-0.5 align-middle text-xs font-bold";
const REQ_EDIT_BUTTON_STYLE = {
  backgroundColor: "var(--surface-alt)",
  color: "var(--text)",
  border: "1px solid var(--border)",
} as const;

/** The saved approved requisition form, previewed in place in
    the Requisition tab (Derek's request): the exact PDF the
    review pop-up saved on the requisition, fetched on first
    open and shown with the same viewer the pop-up uses, so the
    form can be looked over without downloading it.
    The preview is also the tab's single gateway to the form
    (Derek's consolidation): there is no standalone Download
    PDF or Send email button in the tab anymore — the bottom
    of the open preview carries both. Download PDF runs the
    save-location flow (the desktop Save As dialog, or the
    in-app save-where pop-up) and the save is remembered;
    Send email hands the loaded form to the tab's email
    handler, which puts it through the native share sheet —
    the Save to Files route — so it can go out as a real
    attachment (the mailto reminder flow remains only where
    file sharing doesn't exist). Both actions are the tab's
    own handlers, passed in as props. */
function SavedRequisitionFormPreview({
  businessId,
  requisitionId,
  onDownloadPdf,
  onSendEmail,
  emailBusy,
  consolidateSaveButton,
  savedPlace,
  shift,
  onAssignShift,
  onEdit,
  titleSlot,
}: {
  businessId: number;
  requisitionId?: number;
  onDownloadPdf: (pdf: {
    base64: string;
    filename: string;
    pageCount: number;
  }) => void;
  onSendEmail?: (pdf: {
    base64: string;
    filename: string;
    pageCount: number;
  }) => void;
  emailBusy?: boolean;
  /** Consolidate the save buttons into one (Derek's call,
      first for the Inventory Checks day view, then extended
      to the Requisitions tab's completed-requisition
      dropdown): the separate "Save file" button and the
      "Download PDF" button in the button row run the
      identical save flow on the same loaded PDF — one
      action with two entry points — so where this is set,
      the standalone Save file button is not rendered and
      the single surviving button is the row's "Download
      PDF", keeping the full working save behaviour. */
  consolidateSaveButton?: boolean;
  /** Where this requisition's form was saved on this device,
      when the app remembers a save — shown under the buttons
      as the save LOCATION, so the attach step in the email
      can go straight to that copy. Derek asked for a link to
      where the file was saved: a web page cannot open or
      link into the device's own folders (browsers block it,
      and no API reveals the folder), so the note shows the
      recorded location itself — never an in-app copy dressed
      up as the device folder. The note's line stays short
      (Derek's tidy-up, corrected the same day): "Saved to:"
      plus the file name only — the name itself is the copy
      button, tapping it copies the exact name so it can be
      pasted into the Files / Downloads search — and an ⓘ
      button beside it (SavedPlaceInfoButton) carries the
      full detail the line used to print: where the file was
      saved and that this copy is the one to attach. */
  savedPlace?: ReqFormSavePlace | null;
  /** The shift recorded as having saved this requisition,
      and the picker beside the saved file name: A / B / C / D
      buttons in the saved-place note assign the shift —
      requisitions sent before shifts were recorded sit in the
      Requisitions tab's "No shift recorded" folder, and
      picking a shift files the requisition under that shift's
      folder. The picker renders only when no shift is
      recorded (Derek, 2026-11-19): with a shift already
      selected when the requisition was made, its finished
      dropdown shows no selection. Optional: only the
      Requisitions tab passes it. */
  shift?: string | null;
  onAssignShift?: (shift: "A" | "B" | "C" | "D") => void;
  /** The panel's title line, when the caller has one (the
      Inventory Checks day panel: requisition number, date and
      "Saved by Shift …"). When given, the Preview form button
      moves INTO that title's row (Derek, 2026-11-19), sized
      like the Edit pill (REQ_EDIT_BUTTON_CLASS) so the button
      matches the length of the text in its row — the same
      row-and-size standard as the Edit button. Without it the
      button stands on its own row, as in the Requisitions
      tab. */
  titleSlot?: ReactNode;
  /** The Edit button (Derek, 2026-11-19): in the "Saved to"
      row when a save is remembered, and beside the save
      buttons when none is, so it is always there once the
      form has loaded. From the Requisitions tab it goes back
      to this requisition's day in Inventory Checks to edit
      the requisition there; in the Checks day panel itself it
      unlocks that completed day for editing (a completed day
      is otherwise not a fresh check — new items go through
      the edit). Optional: the Requisitions tab and the Checks
      day panel pass it. One look everywhere
      (REQ_EDIT_BUTTON_CLASS): the small pill from the
      "Saved to:" row. */
  onEdit?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Once the panel is open, its toggle hides ONLY the form
  // preview itself (Derek's call): the Download PDF / Send
  // email buttons and the saved-place note stay visible.
  const [previewShown, setPreviewShown] = useState(true);
  const [url, setUrl] = useState<string | null>(null);
  const [pdf, setPdf] = useState<{
    base64: string;
    filename: string;
    pageCount: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Brief "Copied" confirmation under the saved-place note,
  // shown after its file name is tapped to copy it.
  const [copiedSaveName, setCopiedSaveName] = useState(false);
  const urlRef = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );
  // Form previews start COLLAPSED (Derek, 2026-11-19):
  // wherever a saved form is offered — the Requisitions tab's
  // shift dropdowns and the Inventory Checks day panels — the
  // preview stays shut until its "Preview form" button is
  // tapped, so opening a requisition never pushes the rest of
  // the page (or the day's editing area) down under a full
  // form. The PDF loads on that first tap, as before.
  async function toggle() {
    if (open) {
      // Hide/show only the form preview — the rest of the
      // panel (Download PDF, Send email, saved-place note)
      // stays on screen.
      setPreviewShown((v) => !v);
      return;
    }
    setOpen(true);
    setPreviewShown(true);
    if (url || loading) return;
    setLoading(true);
    try {
      const res = await api.downloadBitSavedRequisitionForm({
        businessId,
        requisitionId,
      });
      if (!res.ok || !res.pdfBase64) {
        setError(res.error ?? "The saved form couldn't be loaded.");
        return;
      }
      const bytes = Uint8Array.from(atob(res.pdfBase64), (c) =>
        c.charCodeAt(0),
      );
      const u = URL.createObjectURL(
        new Blob([bytes], { type: "application/pdf" }),
      );
      urlRef.current = u;
      setUrl(u);
      setPdf({
        base64: res.pdfBase64,
        filename: res.filename ?? "Requisition form.pdf",
        pageCount: res.pageCount,
      });
      setError(null);
    } catch {
      setError("The saved form couldn't be loaded.");
    } finally {
      setLoading(false);
    }
  }
  // The shift picker: A / B / C / D buttons beside the saved
  // file name — picking one files this requisition under that
  // shift. Rendered in the saved-place note when a save is
  // remembered, and on its own under the buttons when none
  // is. It shows ONLY when no shift was recorded for the
  // requisition (Derek, 2026-11-19): a requisition whose shift
  // was selected when it was made needs no selection in its
  // finished dropdown — the recorded shift already names its
  // folder and its entry line — while one with no shift sits
  // in the "No shift recorded" folder and keeps the picker
  // there so a shift can still be assigned.
  const shiftPicker = onAssignShift && !shift?.trim() ? (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-bold text-[var(--dim)]">
        Shift:
      </span>
      {(["A", "B", "C", "D"] as const).map((s) => {
        const active = shift?.trim() === s;
        const colors = shiftColorVars(s);
        return (
          <button
            key={s}
            type="button"
            aria-label={`Assign Shift ${s} to this requisition`}
            aria-pressed={active}
            className="min-h-0 rounded-full border px-3 py-1 text-xs font-bold"
            style={
              active && colors
                ? {
                    borderColor: colors.fg,
                    backgroundColor: colors.bg,
                    color: colors.fg,
                  }
                : {
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                    color: "var(--accent)",
                  }
            }
            onClick={() => onAssignShift(s)}
          >
            {s}
          </button>
        );
      })}
    </div>
  ) : null;
  // The one-click save (Derek's request): a clearly
  // clickable Save file button in the saved-form area that
  // saves the form PDF straight away through the tab's
  // existing environment-aware save flow (onDownloadPdf —
  // the desktop Save As picker, or the in-app save-where
  // pop-up), no other steps. Rendered in the saved-place
  // note when a save is remembered, and under the buttons
  // when none is, like the shift picker. It runs the exact
  // same flow as the button row's Download PDF — where
  // consolidateSaveButton is set (the Inventory Checks day
  // view and the Requisitions tab's completed-requisition
  // dropdown, Derek's call) it is not rendered at all,
  // leaving Download PDF as the one save button.
  const saveFileButton = pdf && !consolidateSaveButton ? (
    <button
      type="button"
      aria-label={`Save the form file ${pdf.filename}`}
      className="rounded-full px-4 py-2 text-sm font-bold"
      style={{
        backgroundColor: "var(--accent)",
        color: "var(--accent-text)",
      }}
      onClick={() => onDownloadPdf(pdf)}
    >
      Save file
    </button>
  ) : null;
  const previewButtonLabel = open
    ? previewShown
      ? "Hide form preview"
      : "Show form preview"
    : "Preview form";
  return (
    <div className={titleSlot ? undefined : "mt-2"}>
      {titleSlot ? (
        // The title row (Derek, 2026-11-19): the requisition
        // number / date / "Saved by Shift …" line and the
        // Preview form button share one row, the button sized
        // to the row's text like the Edit pill.
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">{titleSlot}</div>
          <button
            type="button"
            aria-expanded={open && previewShown}
            aria-label={previewButtonLabel}
            onClick={() => void toggle()}
            className={`${REQ_EDIT_BUTTON_CLASS} shrink-0`}
            style={REQ_EDIT_BUTTON_STYLE}
          >
            {previewButtonLabel}
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={open && previewShown}
          onClick={() => void toggle()}
          className="rounded-full px-4 py-2 text-sm font-bold"
          style={{
            backgroundColor: "var(--surface-alt)",
            color: "var(--text)",
          }}
        >
          {previewButtonLabel}
        </button>
      )}
      {open &&
        (error ? (
          <p
            role="alert"
            className="mt-2 text-sm font-semibold text-[var(--red)]"
          >
            {error}
          </p>
        ) : url ? (
          <>
            {previewShown && (
              <PdfViewer
                src={url}
                ariaLabel="Saved requisition form preview"
                className="mt-2 w-full rounded-lg border"
                style={{ borderColor: "var(--border)", height: 420 }}
              />
            )}
            {pdf && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="rounded-full px-4 py-2 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--text)",
                  }}
                  onClick={() => onDownloadPdf(pdf)}
                >
                  Download PDF
                </button>
                {onSendEmail && (
                  <button
                    type="button"
                    className="rounded-full px-4 py-2 text-sm font-bold"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }}
                    disabled={emailBusy}
                    onClick={() => onSendEmail(pdf)}
                  >
                    {emailBusy ? "Preparing…" : "Send email"}
                  </button>
                )}
              </div>
            )}
            {pdf && savedPlace && (
              <div className="mt-1.5">
                <p className="text-xs text-[var(--dim)]">
                  Saved to:{" "}
                  <button
                    type="button"
                    aria-label={`Copy the saved file name ${savedPlace.filename}`}
                    className="hit24 min-h-0 font-bold text-[var(--text)] underline"
                    onClick={() => {
                      void (async () => {
                        try {
                          await navigator.clipboard.writeText(
                            savedPlace.filename,
                          );
                          setCopiedSaveName(true);
                          window.setTimeout(
                            () => setCopiedSaveName(false),
                            2000,
                          );
                        } catch {
                          // Clipboard unavailable — the name stays
                          // on screen to read as-is.
                        }
                      })();
                    }}
                  >
                    {savedPlace.filename}
                  </button>{" "}
                  <SavedPlaceInfoButton where={savedPlace.where} />
                  {onEdit && (
                    <button
                      type="button"
                      aria-label="Edit this requisition in Inventory Checks"
                      onClick={onEdit}
                      className={`${REQ_EDIT_BUTTON_CLASS} ml-1.5`}
                      style={REQ_EDIT_BUTTON_STYLE}
                    >
                      Edit
                    </button>
                  )}
                </p>
                <div className="mt-2">{saveFileButton}</div>
                {shiftPicker}
                {copiedSaveName && (
                  <p
                    className="mt-1 text-xs font-bold"
                    style={{ color: "var(--accent)" }}
                    role="status"
                  >
                    Copied
                  </p>
                )}
              </div>
            )}
            {pdf && !savedPlace && (
              <>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {saveFileButton}
                  {onEdit && (
                    <button
                      type="button"
                      aria-label="Edit this requisition in Inventory Checks"
                      onClick={onEdit}
                      className={REQ_EDIT_BUTTON_CLASS}
                      style={REQ_EDIT_BUTTON_STYLE}
                    >
                      Edit
                    </button>
                  )}
                </div>
                {shiftPicker}
              </>
            )}
          </>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Loading the saved form…
          </p>
        ))}
    </div>
  );
}

/** Saved-form access from an Inventory Checks day (Derek's
    request): when a calendar day that has a sent requisition
    is opened, the day's view carries the same saved-form
    access as the Requisitions tab — the form preview with
    Download PDF / Save file, Send email, and the saved-place
    line — so the saved file can be reached again from the
    date it belongs to, not only from the Requisitions tab.
    The flow is the Requisitions tab's own, kept in step with
    it: the environment-aware save (desktop Save As picker,
    in-app save-where pop-up), every save remembered on this
    device, and Send email through the native share sheet —
    the Save to Files route — with the mailto reminder flow
    kept only where file sharing doesn't exist. This
    component owns that flow's state for one requisition in
    the day view; the tab's own copy stays in
    RequisitionTab. */
function DayRequisitionFormPanel({
  business,
  req,
  onEdit,
  titleSlot,
}: {
  business: BitBusiness;
  req: BitRequisition;
  /** The same Edit button the Requisitions tab carries
      (Derek, 2026-11-19): here it unlocks the completed day
      for editing — new items are added through the edit of
      the day's requisition form, not a fresh check. */
  onEdit?: () => void;
  /** The panel's title line (requisition number, date and
      "Saved by Shift …"), rendered by the preview in the
      same row as its Preview form button (Derek, 2026-11-19). */
  titleSlot?: ReactNode;
}) {
  const stationNo = stationNoOf(business);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [saveChoice, setSaveChoice] = useState<{
    base64: string;
    filename: string;
    pageCount: number;
    requisitionId: number;
  } | null>(null);
  const [emailReminder, setEmailReminder] = useState<{
    mailtoHref: string;
    filename: string;
    where: string;
  } | null>(null);
  // Bumped whenever a form save is remembered, so the
  // saved-place note re-reads.
  const [, bumpSavePlaces] = useState(0);

  const downloadedMsg = (pageCount: number) =>
    pageCount > 1
      ? `Saved REQ form downloaded — ${pageCount} pages, numbered page by page.`
      : "Saved REQ form downloaded.";

  /** Download PDF / Save file from the preview: the same
      environment-aware save as the Requisitions tab — the
      desktop Save As picker where it exists, otherwise the
      in-app save-where pop-up. Every completed save is
      remembered on this device. */
  async function handleFormReady(pdf: {
    base64: string;
    filename: string;
    pageCount: number;
  }) {
    setError(null);
    setMsg(null);
    if (desktopSavePickerAvailable()) {
      const outcome = await savePdfWithPicker(pdf.base64, pdf.filename);
      if (outcome.outcome === "saved") {
        rememberReqFormSave(
          business.id,
          req.id,
          {
            filename: outcome.savedName,
            where: "the folder you picked",
          },
          outcome.handle,
        );
        bumpSavePlaces((n) => n + 1);
        setMsg(
          pdf.pageCount > 1
            ? `Saved REQ form saved as "${outcome.savedName}" — ${pdf.pageCount} pages, numbered page by page.`
            : `Saved REQ form saved as "${outcome.savedName}" in the folder you picked.`,
        );
        return;
      }
      if (outcome.outcome === "cancelled") {
        setMsg("Save cancelled — the form wasn't saved.");
        return;
      }
      if (downloadPdfBase64(pdf.base64, pdf.filename)) {
        rememberReqFormSave(business.id, req.id, {
          filename: pdf.filename,
          where: "your Downloads folder",
        });
        bumpSavePlaces((n) => n + 1);
        setMsg(downloadedMsg(pdf.pageCount));
      } else {
        setError("The saved form couldn't be downloaded.");
      }
      return;
    }
    setSaveChoice({ ...pdf, requisitionId: req.id });
  }

  /** The email's subject and header-only body (no items,
      no reminder line): one composition feeding both Send
      email routes — the share sheet's title and text on the
      phone, and the mailto fallback's subject and body
      where file sharing doesn't exist. */
  function reqEmailParts(): { subject: string; body: string } {
    const sentLong = fmtDateDMY(req.sentAt);
    const subject = reqEmailSubject({
      division: business.division ?? "",
      stationNo,
      dateLong: sentLong,
      doName: req.preparedBy ?? "",
    });
    const body = [
      "Send to: tfsqm@toronto.ca",
      "",
      `Division: ${business.division ?? ""}`,
      `Station: ${stationNo}`,
      `Date: ${sentLong}`,
      `Req. No.: ${req.reqNo}`,
      `D.O. Name: ${req.preparedBy ?? ""}`,
    ].join("\n");
    return { subject, body };
  }

  function reqMailtoHref(): string {
    const { subject, body } = reqEmailParts();
    return `mailto:tfsqm@toronto.ca?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /** Send email from the preview (Derek's direction): the
      same route as Save to Files — the form goes out
      through the native share sheet as a real attachment,
      the composed subject and header riding along as the
      share's title and text; the user picks Mail in the
      sheet. Only where file sharing doesn't exist does the
      old flow run: the reminder pop-up naming the remembered
      saved copy — or, when none is remembered, the form
      downloads first and the reminder names that copy — and
      the mail app opens from the reminder's Continue
      anchor. */
  async function startReqEmail(pdf: {
    base64: string;
    filename: string;
    pageCount: number;
  }) {
    setMsg(null);
    setError(null);
    if (canSharePdfFile(pdf.base64, pdf.filename)) {
      setEmailBusy(true);
      try {
        const { subject, body } = reqEmailParts();
        const outcome = await sharePdfFileWithText(
          pdf.base64,
          pdf.filename,
          subject,
          body,
        );
        if (outcome === "shared") {
          setMsg(
            "Form shared — if you picked Mail, the form is attached to the email; send it to tfsqm@toronto.ca.",
          );
          return;
        }
        if (outcome === "cancelled") {
          // Dismissing the share sheet without choosing
          // anything is silent (Derek's direction): no
          // "Share cancelled" status is added.
          return;
        }
      } finally {
        setEmailBusy(false);
      }
    }
    const place = readReqFormSave(business.id, req.id);
    if (place) {
      setEmailReminder({
        mailtoHref: reqMailtoHref(),
        filename: place.filename,
        where: place.where,
      });
      return;
    }
    setEmailBusy(true);
    try {
      const res = await api.downloadBitSavedRequisitionForm({
        businessId: business.id,
        requisitionId: req.id,
      });
      if (!res.ok || !res.pdfBase64) {
        setError(
          res.error ?? "The saved form couldn't be loaded for email.",
        );
        return;
      }
      const filename = res.filename ?? `Requisition ${req.reqNo}.pdf`;
      if (!downloadPdfBase64(res.pdfBase64, filename)) {
        setError("The saved form couldn't be downloaded.");
        return;
      }
      const newPlace: ReqFormSavePlace = {
        filename,
        where: "your Downloads folder",
      };
      rememberReqFormSave(business.id, req.id, newPlace);
      bumpSavePlaces((n) => n + 1);
      setEmailReminder({
        mailtoHref: reqMailtoHref(),
        filename: newPlace.filename,
        where: newPlace.where,
      });
    } catch {
      setError("The email couldn't be prepared. Try again.");
    } finally {
      setEmailBusy(false);
    }
  }

  /** Bookkeeping for the reminder pop-up's Continue tap —
      the anchor's own navigation opens the mail app; this
      only dismisses the pop-up and sets the status line. */
  function noteEmailOpened() {
    if (!emailReminder) return;
    const reminder = emailReminder;
    setEmailReminder(null);
    setMsg(
      `Email opened to tfsqm@toronto.ca with the subject filled in. Attach the form from where you saved it: "${reminder.filename}" in ${reminder.where}.`,
    );
  }

  const savePlace = readReqFormSave(business.id, req.id);

  return (
    <div>
      {error && (
        <p role="alert" className="mt-1 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}
      {msg && (
        <p className="mt-1 text-sm font-semibold" role="status">
          {msg}
        </p>
      )}
      <SavedRequisitionFormPreview
        businessId={business.id}
        requisitionId={req.id}
        onDownloadPdf={(pdf) => void handleFormReady(pdf)}
        onSendEmail={(pdf) => void startReqEmail(pdf)}
        emailBusy={emailBusy}
        consolidateSaveButton
        savedPlace={savePlace}
        onEdit={onEdit}
        titleSlot={titleSlot}
      />
      {saveChoice && (
        <VoiceUpdateTopPopup label="Save the form">
          <div
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <p className="text-sm font-bold">Save the form where?</p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {saveChoice.filename}
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {canSharePdfFile(saveChoice.base64, saveChoice.filename) && (
                <button
                  type="button"
                  aria-label="Save to Files"
                  className="rounded-full px-4 py-2 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--accent)",
                    color: "var(--accent-text)",
                  }}
                  onClick={() => {
                    const choice = saveChoice;
                    setSaveChoice(null);
                    void (async () => {
                      if (
                        await sharePdfFile(choice.base64, choice.filename)
                      ) {
                        rememberReqFormSave(
                          business.id,
                          choice.requisitionId,
                          {
                            filename: choice.filename,
                            where:
                              "Files, where you put it in the share sheet",
                          },
                        );
                        bumpSavePlaces((n) => n + 1);
                        setMsg(
                          "Form shared — it's saved where you picked in the share sheet.",
                        );
                      }
                    })();
                  }}
                >
                  Save to Files
                </button>
              )}
              {/* The plain download is offered only where
                  the share sheet can't take the file: in
                  the in-app view the anchor download is
                  silently ignored by the webview (Derek's
                  report — the button appeared to work and
                  no file ever arrived), while Save to Files
                  above is the working route there. In a
                  full browser without file sharing the
                  download works and stays. */}
              {!canSharePdfFile(saveChoice.base64, saveChoice.filename) && (
                <button
                  type="button"
                  aria-label="Download the form"
                  className="rounded-full px-4 py-2 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--text)",
                  }}
                  onClick={() => {
                    const choice = saveChoice;
                    setSaveChoice(null);
                    if (downloadPdfBase64(choice.base64, choice.filename)) {
                      rememberReqFormSave(
                        business.id,
                        choice.requisitionId,
                        {
                          filename: choice.filename,
                          where: "your Downloads folder",
                        },
                      );
                      bumpSavePlaces((n) => n + 1);
                      setMsg(downloadedMsg(choice.pageCount));
                    } else {
                      setError("The saved form couldn't be downloaded.");
                    }
                  }}
                >
                  Download
                </button>
              )}
              <button
                type="button"
                aria-label="Cancel saving the form"
                className="rounded-full border px-4 py-2 text-sm font-bold"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                }}
                onClick={() => setSaveChoice(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </VoiceUpdateTopPopup>
      )}
      {emailReminder && (
        <VoiceUpdateTopPopup label="Attach the form">
          <div
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <p className="text-sm font-bold">
              Attach the form before sending
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Your mail app will open addressed to
              tfsqm@toronto.ca with the subject filled in. The
              form can't be attached automatically — attach the
              saved copy:{" "}
              <span className="font-bold text-[var(--text)]">
                {emailReminder.filename}
              </span>
              , saved in {emailReminder.where}.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <a
                href={emailReminder.mailtoHref}
                aria-label="Continue to the mail app"
                className="flex min-h-12 items-center justify-center rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
                onClick={noteEmailOpened}
              >
                Continue to email
              </a>
              <button
                type="button"
                aria-label="Cancel sending the email"
                className="rounded-full border px-4 py-2 text-sm font-bold"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                }}
                onClick={() => setEmailReminder(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </VoiceUpdateTopPopup>
      )}
    </div>
  );
}

/**
 * The Requisitions tab (Derek's simplification): just the
 * heading "Requisitions" and the list of recent requisitions —
 * the outstanding one first, then the closed history, newest
 * first. Everything else that used to live here (the draft
 * builder, header fields, form scan, check-off) is gone: a
 * requisition is created and sent from Inventory Checks
 * through the review pop-up, and this tab is its file.
 * The list is filed by month, then by shift (Derek's
 * requests): exactly three month dropdowns always show —
 * the previous month, the current month (highlighted around
 * its border) and the next month (a view-only look-ahead
 * listing its requisition days and the shift on duty for
 * each) — newest month first, the window rolling forward on
 * its own as months turn; inside each month the shift
 * folders — one per shift that saved a requisition that
 * month, the shift recorded when its check was
 * finished — with each requisition's line saying which shift
 * saved it. Requisitions with no shift recorded collect in
 * their month's "No shift recorded" folder. The current
 * month's dropdown starts open; the other months and all
 * shift folders start collapsed. An opened requisition's panel
 * carries
 * A / B / C / D buttons beside the saved file name that
 * assign its shift and file it under that shift's folder. Every row
 * swipes left to delete (the Checks rows' red Delete box):
 * deleting removes the requisition for good, and its day's
 * ✓ Done on the Checks calendar goes with it when no other
 * requisition was sent that day.
 * Tapping a requisition opens its saved form preview (the
 * exact approved PDF) with Download PDF and Send email at the
 * bottom of the preview — the tab's only path to either
 * (Derek's consolidation). A requisition with no saved form
 * (sent before forms were saved) opens its lines instead,
 * shown plainly — name, amount ordered, Material #.
 */
/** One line of the counts editor below: a saved requisition
    line being re-counted, or a line the edit adds. A `locked`
    line was already checked off on the delivery — its count is
    on file (its check-off already moved stock), so the editor
    shows it read-only and the server locks it the same way. */
type ReqEditLine = {
  key: string;
  lineId: number | null;
  itemId: number | null;
  name: string;
  materialNo: string | null;
  qty: number;
  unit: string;
  category: string;
  locked: boolean;
  status: "pending" | "received" | "not_received";
  qtyReceived: number | null;
};

/** Edit the counts on a saved requisition, in place in the
    Requisitions tab (Derek's request — "I forgot to add
    something"): change any pending line's ordered amount,
    take a pending line off, or search the inventory and add
    the item that was missed. Saving runs
    updateBitRequisitionLines, which updates the requisition
    and rebuilds its saved form to match — the requisition
    keeps its number and its sent date; it is the same
    requisition, corrected, not a new send, and nothing goes
    back through an inventory check. */
function RequisitionCountsEditor({
  business,
  req,
  items,
  manifestItems,
  onCancel,
  onSaved,
}: {
  business: BitBusiness;
  req: BitRequisition;
  items: BitItem[];
  manifestItems: BitItem[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const [lines, setLines] = useState<ReqEditLine[]>(() =>
    req.lines.map((l) => ({
      key: `line-${l.id}`,
      lineId: l.id,
      itemId: l.itemId,
      name: l.name,
      materialNo: l.materialNo,
      qty: l.qtyOrdered,
      unit: l.unit,
      category: l.category,
      locked: l.status !== "pending",
      status: l.status,
      qtyReceived: l.qtyReceived,
    })),
  );
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () =>
      await api.updateBitRequisitionLines({
        businessId: business.id,
        requisitionId: req.id,
        // The saved form's signatures, re-rendered from the
        // typed initials retained on the requisition — the
        // same renderings the review pop-up sends — so the
        // rebuilt form keeps them.
        doSignaturePng: await renderSignaturePng(
          req.formFillout?.doInitials ?? "",
        ),
        filledBySignaturePng: await renderSignaturePng(
          req.formFillout?.filledByInitials ?? "",
        ),
        lines: lines.map((l) => ({
          lineId: l.lineId,
          itemId: l.itemId,
          name: l.name,
          materialNo: l.materialNo,
          qty: l.qty,
          unit: l.unit,
          category: l.category,
        })),
      }),
    onSuccess: (res) => {
      if (res.ok) {
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
        onSaved();
      } else {
        setError(res.error ?? "The changes couldn't be saved.");
      }
    },
    onError: () =>
      setError("The changes couldn't be saved. Try again."),
  });

  function setQty(key: string, qty: number) {
    setLines((prev) =>
      prev.map((l) =>
        l.key === key
          ? {
              ...l,
              qty: Math.min(
                100000,
                Math.max(1, Number.isFinite(qty) ? Math.floor(qty) : 1),
              ),
            }
          : l,
      ),
    );
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((l) => l.key !== key));
  }

  function addItem(it: BitItem) {
    setLines((prev) => [
      ...prev,
      {
        key: `new-${it.id}`,
        lineId: null,
        itemId: it.id,
        name: it.name,
        materialNo: it.sku,
        qty: 1,
        unit: it.unit,
        category: it.category,
        locked: false,
        status: "pending",
        qtyReceived: null,
      },
    ]);
    setSearch("");
    setError(null);
  }

  // Add-an-item search: the same full-inventory matching the
  // Inventory Checks search uses (the active list and the
  // manifest together, scored by matched words), leaving out
  // items already standing on this requisition.
  const searching = search.trim().length > 0;
  const results = useMemo(() => {
    if (!searching) return [] as BitItem[];
    const taken = new Set(
      lines
        .map((l) => l.itemId)
        .filter((id): id is number => id != null),
    );
    const seen = new Set<number>();
    const scored: { it: BitItem; score: number }[] = [];
    for (const it of [...items, ...manifestItems]) {
      if (taken.has(it.id) || seen.has(it.id)) continue;
      seen.add(it.id);
      const score = bitItemSearchScore(search, it.name, it.sku);
      if (score > 0) scored.push({ it, score });
    }
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.it.onList) - Number(a.it.onList) ||
        a.it.name.localeCompare(b.it.name),
    );
    return scored.slice(0, 8).map((s) => s.it);
  }, [searching, search, items, manifestItems, lines]);

  return (
    <div className="mt-2 flex flex-col gap-2">
      <p className="text-sm font-bold">Edit the counts</p>
      <p className="text-xs text-[var(--dim)]">
        Change any count, take an item off, or add one you
        forgot — the requisition and its saved form are updated
        together. Items already checked off on the delivery are
        locked.
      </p>
      {lines.length === 0 && (
        <p className="text-sm text-[var(--dim)]">
          Nothing is on this requisition now. Add an item below
          to keep it — or Cancel, and delete the requisition
          instead.
        </p>
      )}
      {lines.map((l) => (
        <div
          key={l.key}
          className="flex items-center gap-2 rounded-2xl px-2.5 py-1.5"
          style={{ backgroundColor: "var(--surface-alt)" }}
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-tight">
              {l.name}
            </p>
            <p className="text-xs text-[var(--dim)]">
              {l.materialNo ? `Material # ${l.materialNo} · ` : ""}
              {l.unit}
              {l.locked
                ? l.status === "received"
                  ? ` · Received${l.qtyReceived != null ? ` ${l.qtyReceived}` : ""} — locked`
                  : " · Not received — locked"
                : ""}
            </p>
          </div>
          {l.locked ? (
            <span
              className="shrink-0 rounded-lg px-2 py-1.5 text-sm font-bold"
              style={{ backgroundColor: "var(--surface)" }}
            >
              {l.qty}
            </span>
          ) : (
            <>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-label={`Order fewer of ${l.name}`}
                  className="h-12 w-12 rounded-full text-lg font-bold"
                  style={{ backgroundColor: "var(--surface)" }}
                  disabled={l.qty <= 1}
                  onClick={() => setQty(l.key, l.qty - 1)}
                >
                  −
                </button>
                <input
                  {...FIELDS.updateBitRequisitionLines.lines.qty}
                  type="number"
                  aria-label={`Amount to order of ${l.name}`}
                  value={l.qty}
                  onChange={(e) =>
                    setQty(l.key, e.target.valueAsNumber)
                  }
                  className="w-16 rounded-lg px-1 py-1.5 text-center text-sm font-bold"
                  style={{
                    backgroundColor: "var(--surface)",
                    color: "var(--text)",
                  }}
                />
                <button
                  type="button"
                  aria-label={`Order more of ${l.name}`}
                  className="h-12 w-12 rounded-full text-lg font-bold"
                  style={{ backgroundColor: "var(--surface)" }}
                  onClick={() => setQty(l.key, l.qty + 1)}
                >
                  +
                </button>
              </div>
              <button
                type="button"
                aria-label={`Take ${l.name} off this requisition`}
                className="hit24 shrink-0 px-1 text-sm font-bold"
                style={{ color: "var(--red)" }}
                onClick={() => removeLine(l.key)}
              >
                Remove
              </button>
            </>
          )}
        </div>
      ))}
      <div>
        <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
          Add an item
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search items to add to this requisition"
            placeholder="Search the inventory…"
            className="rounded-lg border px-2 py-2 text-sm font-normal text-[var(--text)]"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
            autoComplete="off"
          />
        </label>
        {searching && (
          <div className="mt-1 flex flex-col gap-1">
            {results.length === 0 && (
              <p className="px-1 py-1 text-sm text-[var(--dim)]">
                No items match that search.
              </p>
            )}
            {results.map((it) => (
              <button
                key={it.id}
                type="button"
                aria-label={`Add ${it.name} to this requisition`}
                onClick={() => addItem(it)}
                className="flex min-h-0 w-full items-center gap-2 rounded-2xl px-3 py-2 text-left"
                style={{ backgroundColor: "var(--surface-alt)" }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {it.name}
                  </span>
                  <span className="block text-xs text-[var(--dim)]">
                    {it.sku ? `Material # ${it.sku} · ` : ""}
                    {it.unit}
                  </span>
                </span>
                <span
                  className="shrink-0 text-sm font-bold"
                  style={{ color: "var(--accent)" }}
                >
                  Add
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="text-sm font-semibold text-[var(--red)]"
        >
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-full px-4 py-2 text-sm font-bold"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
          disabled={save.isPending || lines.length === 0}
          onClick={() => {
            setError(null);
            save.mutate();
          }}
        >
          {save.isPending ? "Saving…" : "Save changes"}
        </button>
        <button
          type="button"
          aria-label="Cancel editing the counts"
          className="rounded-full border px-4 py-2 text-sm font-bold"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
            color: "var(--text)",
          }}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function RequisitionTab({
  business,
  items,
  manifestItems,
  requisition,
  history,
  onEditRequisition,
}: {
  business: BitBusiness;
  /** The business's inventory (active list and manifest), for
      the counts editor's add-an-item search. */
  items: BitItem[];
  manifestItems: BitItem[];
  requisition: BitRequisition | null;
  history: BitState["requisitionHistory"];
  /** The Edit button in an opened requisition's "Saved to"
      row (Derek, 2026-11-19): goes back to that requisition's
      day in Inventory Checks, where the requisition is edited
      (the day view with the Shift picker, search and barcode).
      Wired by BitApp, which owns the tab state. */
  onEditRequisition?: (req: BitRequisition) => void;
}) {
  const stationNo = stationNoOf(business);
  const allRequisitions: BitRequisition[] = [
    ...(requisition ? [requisition] : []),
    ...history,
  ];
  const [openReqId, setOpenReqId] = useState<number | null>(null);
  // The requisition whose counts are being edited in place
  // (the Edit counts button on an opened outstanding
  // requisition): while set, that requisition's panel shows
  // the counts editor instead of its lines and form preview.
  const [editingCountsId, setEditingCountsId] = useState<
    number | null
  >(null);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  // The in-app save-where choice (Derek's request): on the
  // phone there is no Save As dialog, so Download PDF from a
  // preview opens this pop-up (top of the screen) offering
  // where the PDF goes — Save to Files through the share
  // sheet, or a plain download. On desktop the Save As picker
  // opens instead and this never appears.
  const [saveChoice, setSaveChoice] = useState<{
    base64: string;
    filename: string;
    pageCount: number;
    requisitionId: number;
  } | null>(null);
  // The Send-email reminder (Derek's plan): set when Send
  // email is tapped and the saved copy is known — the
  // top-of-screen pop-up names that file and where it was
  // saved, and its Continue button opens the mail app with
  // this mailto (whose body names the same file and place).
  const [emailReminder, setEmailReminder] = useState<{
    mailtoHref: string;
    filename: string;
    where: string;
  } | null>(null);
  // Bumped whenever a form save is remembered, so the
  // remembered-place notes under the previews re-read.
  const [, bumpSavePlaces] = useState(0);

  const downloadedMsg = (pageCount: number) =>
    pageCount > 1
      ? `Saved REQ form downloaded — ${pageCount} pages, numbered page by page.`
      : "Saved REQ form downloaded.";

  const queryClient = useQueryClient();
  // Month dropdowns start with the CURRENT month open and
  // every other month COLLAPSED (Derek, 2026-11-19: "have the
  // months collapse every one except for the current month");
  // the shift folders inside still all start collapsed, as
  // before. The states track what the user has expanded or
  // shut themselves from there. Shift folder keys are scoped
  // by month ("2026-11:A"), so the same shift's folder in
  // different months opens independently.
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(
    // The current month is the app zone's current month.
    () => new Set([todayKeyInZone().slice(0, 7)]),
  );
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    new Set(),
  );

  function toggleMonth(key: string) {
    setExpandedMonths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleFolder(key: string) {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // Shift folders (Derek's request): the requisitions are
  // filed under the shift that saved each one — the shift
  // recorded when its check was finished. The four shift
  // folders are auto-populated as the shift set stands
  // (Derek's request): Shift A, B, C and D always show, even
  // before any requisition is filed under them, then any
  // other recorded shift, and requisitions carrying no shift
  // (sent before shifts were recorded) in their own folder
  // last — that one shows only when it holds something. The
  // headers carry the folder name only (Derek's tidy-up: no
  // hyphen, no requisition count).
  type ShiftFolder = {
    key: string;
    title: string;
    reqs: BitRequisition[];
  };
  const buildShiftFolders = (
    reqs: BitRequisition[],
  ): ShiftFolder[] => {
    const byKey = new Map<string, BitRequisition[]>();
    for (const req of reqs) {
      const key = req.shift?.trim() ? req.shift.trim() : "";
      const list = byKey.get(key);
      if (list) list.push(req);
      else byKey.set(key, [req]);
    }
    const rank = (key: string) => {
      if (key === "") return 99;
      const i = "ABCD".indexOf(key);
      return i >= 0 ? i : 50;
    };
    const keys = ["A", "B", "C", "D", ...byKey.keys()];
    return [...new Set(keys)]
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
      .filter((key) => key !== "" || (byKey.get(key)?.length ?? 0) > 0)
      .map((key) => ({
        key: key || "none",
        title: key ? `Shift ${key}` : "No shift recorded",
        reqs: byKey.get(key) ?? [],
      }));
  };

  // Month groups (Derek, 2026-11-19): the tab's requisitions
  // are grouped FIRST by the month each was sent — one
  // collapsible dropdown per month, newest month first — and
  // the shift folders above are built inside each month from
  // that month's requisitions, so a month's "No shift
  // recorded" folder holds only that month's unshifted
  // requisitions. Months and folders both start collapsed.
  // EXACTLY THREE month dropdowns always show (Derek,
  // 2026-11-19): the previous month (kept for reference), the
  // current month (its dropdown is highlighted around the
  // border), and the next month (a look-ahead: its requisition
  // days with the shift the rotation puts on duty — nothing
  // can be added to it; requisitions are still made in
  // Inventory Checks). The window is computed from today on
  // every render, so it rolls forward on its own when a new
  // month starts: the month two months back drops out of the
  // tab and the new upcoming month appears. Requisitions from
  // months outside the window are NOT deleted — they stay on
  // file (their days keep their ✓ on the Checks calendar);
  // they simply have no dropdown here any more.
  const monthGroups: {
    key: string;
    title: string;
    isCurrent: boolean;
    isNext: boolean;
    folders: ShiftFolder[];
  }[] = (() => {
    const byMonth = new Map<string, BitRequisition[]>();
    for (const req of allRequisitions) {
      const sent = new Date(req.sentAt);
      if (Number.isNaN(sent.getTime())) continue;
      // A requisition files under the month it was sent in the
      // app's configured time zone (the one app-wide clock).
      const key = dayKeyInZone(sent).slice(0, 7);
      const list = byMonth.get(key);
      if (list) list.push(req);
      else byMonth.set(key, [req]);
    }
    // The current month is the app zone's current month.
    const [curY = 1970, curM = 1] = todayKeyInZone().split("-").map(Number);
    const keyOfParts = (yy: number, mm: number) =>
      `${yy}-${String(mm).padStart(2, "0")}`;
    const nextY = curM === 12 ? curY + 1 : curY;
    const nextM = curM === 12 ? 1 : curM + 1;
    const prevY = curM === 1 ? curY - 1 : curY;
    const prevM = curM === 1 ? 12 : curM - 1;
    const currentKey = keyOfParts(curY, curM);
    const nextKey = keyOfParts(nextY, nextM);
    // Newest first: next month, current month, previous month.
    const windowKeys = [nextKey, currentKey, keyOfParts(prevY, prevM)];
    return windowKeys.map((key) => {
      const [y = 1970, m = 1] = key.split("-").map(Number);
      const title = new Date(y, m - 1, 1).toLocaleDateString(
        "en-CA",
        { month: "long", year: "numeric" },
      );
      return {
        key,
        title,
        isCurrent: key === currentKey,
        isNext: key === nextKey,
        folders: buildShiftFolders(byMonth.get(key) ?? []),
      };
    });
  })();

  // Next month's requisition days, for its look-ahead (Derek,
  // 2026-11-19): the same Sunday rule the Checks calendar
  // uses — the SOG's ordering Sundays, 1st and 3rd of the
  // month, or 2nd and 4th when the division names North or
  // West Command — each with the shift the entered rotation
  // puts on duty that day (the day/morning crew when the
  // rotation names several), so the month ahead shows which
  // shift works each requisition day before the month starts.
  const nextMonthReqDays: { label: string; shift: string | null }[] =
    (() => {
      if (!business.usesRequisition) return [];
      // The current month is the app zone's current month.
      const [y = 1970, m = 1] = todayKeyInZone().split("-").map(Number);
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const divisionText = (business.division ?? "").toLowerCase();
      const secondFourth = /\b(north|west)\b/.test(divisionText);
      const out: { label: string; shift: string | null }[] = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(y, m, d);
        if (date.getDay() !== 0) continue;
        const nthSunday = Math.ceil(d / 7);
        const isReqDay = secondFourth
          ? nthSunday === 2 || nthSunday === 4
          : nthSunday === 1 || nthSunday === 3;
        if (!isReqDay) continue;
        const onDuty = shiftOnDuty(business.shiftRotation, date);
        out.push({
          label: date.toLocaleDateString("en-CA", {
            weekday: "long",
            month: "long",
            day: "numeric",
          }),
          shift: onDuty ? (onDuty.split("/")[0] ?? null) : null,
        });
      }
      return out;
    })();

  /** Swipe-to-delete on a requisition row (Derek's request):
      the row slides left onto the same red Delete box the
      Checks rows use; tapping it runs deleteBitRequisition,
      which removes the requisition, its lines and its saved
      form. The Checks calendar's Done marks derive from the
      sent requisitions on file, so the refetch that follows
      takes the day's ✓ Done away when no other requisition
      was sent that day. The form's remembered save place on
      this device goes with the requisition. */
  const deleteReq = useMutation({
    mutationFn: async (req: BitRequisition) =>
      await api.deleteBitRequisition({
        businessId: business.id,
        requisitionId: req.id,
      }),
    onSuccess: (res, req) => {
      if (res.ok) {
        setOpenReqId((cur) => (cur === req.id ? null : cur));
        forgetReqFormSave(business.id, req.id);
        bumpSavePlaces((n) => n + 1);
        setFormError(null);
        setFormMsg(`Requisition ${req.reqNo} deleted.`);
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setFormError(
          res.error ?? "The requisition couldn't be deleted.",
        );
      }
    },
    onError: () =>
      setFormError("The requisition couldn't be deleted."),
  });

  /** Assign a shift to a requisition (Derek's request): the
      A / B / C / D buttons beside the saved file name in a
      requisition's panel record that shift as the one that
      saved it, and the refetch files the requisition under
      that shift's folder — out of "No shift recorded" when
      it had none. */
  const assignShift = useMutation({
    mutationFn: async (input: {
      req: BitRequisition;
      shift: "A" | "B" | "C" | "D";
    }) =>
      await api.setBitRequisitionShift({
        businessId: business.id,
        requisitionId: input.req.id,
        shift: input.shift,
      }),
    onSuccess: (res, input) => {
      if (res.ok) {
        setFormError(null);
        setFormMsg(
          `Requisition ${input.req.reqNo} filed under Shift ${input.shift}.`,
        );
        void queryClient.invalidateQueries({ queryKey: ["bit"] });
      } else {
        setFormError(res.error ?? "The shift couldn't be saved.");
      }
    },
    onError: () => setFormError("The shift couldn't be saved."),
  });

  /** Download PDF from a form preview (Derek's requests):
      desktop gets the browser's Save As dialog so the place
      is chosen (Desktop, the PC's drive, a folder); the
      in-app view gets the save-where pop-up. Every completed
      save is remembered (rememberReqFormSave) — the file's
      name and where it went — so Send email can point the
      attach step back at this copy. */
  async function handleFormReady(
    pdf: {
      base64: string;
      filename: string;
      pageCount: number;
    },
    req: BitRequisition,
  ) {
    setFormError(null);
    setFormMsg(null);
    if (desktopSavePickerAvailable()) {
      const outcome = await savePdfWithPicker(pdf.base64, pdf.filename);
      if (outcome.outcome === "saved") {
        rememberReqFormSave(
          business.id,
          req.id,
          {
            filename: outcome.savedName,
            where: "the folder you picked",
          },
          outcome.handle,
        );
        bumpSavePlaces((n) => n + 1);
        setFormMsg(
          pdf.pageCount > 1
            ? `Saved REQ form saved as "${outcome.savedName}" — ${pdf.pageCount} pages, numbered page by page.`
            : `Saved REQ form saved as "${outcome.savedName}" in the folder you picked.`,
        );
        return;
      }
      if (outcome.outcome === "cancelled") {
        setFormMsg("Save cancelled — the form wasn't saved.");
        return;
      }
      // The picker reported itself unavailable after all —
      // fall back to a plain download.
      if (downloadPdfBase64(pdf.base64, pdf.filename)) {
        rememberReqFormSave(business.id, req.id, {
          filename: pdf.filename,
          where: "your Downloads folder",
        });
        bumpSavePlaces((n) => n + 1);
        setFormMsg(downloadedMsg(pdf.pageCount));
      } else {
        setFormError("The saved form couldn't be downloaded.");
      }
      return;
    }
    setSaveChoice({ ...pdf, requisitionId: req.id });
  }

  /** The email's subject and body for a requisition: the
      subject composed as Division · Station · Date · D.O.,
      the body carrying the header information only — the
      items are never listed in the email (Derek's rule);
      they live on the form. One composition feeding both
      Send email routes: the share sheet's title and text on
      the phone, and the mailto fallback's subject and body
      where file sharing doesn't exist (whose attach-the-form
      reminder lives in the pre-mail pop-up only, so the
      email body itself stays clean). */
  function reqEmailParts(req: BitRequisition): {
    subject: string;
    body: string;
  } {
    const sentLong = fmtDateDMY(req.sentAt);
    const subject = reqEmailSubject({
      division: business.division ?? "",
      stationNo,
      dateLong: sentLong,
      doName: req.preparedBy ?? "",
    });
    const body = [
      "Send to: tfsqm@toronto.ca",
      "",
      `Division: ${business.division ?? ""}`,
      `Station: ${stationNo}`,
      `Date: ${sentLong}`,
      `Req. No.: ${req.reqNo}`,
      `D.O. Name: ${req.preparedBy ?? ""}`,
    ].join("\n");
    return { subject, body };
  }

  function reqMailtoHref(req: BitRequisition): string {
    const { subject, body } = reqEmailParts(req);
    return `mailto:tfsqm@toronto.ca?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /** Send email from a form preview (Derek's direction):
      the same route as Save to Files — the form goes out
      through the native share sheet as a real attachment,
      the composed subject and header riding along as the
      share's title and text; the user picks Mail in the
      sheet. Only where file sharing doesn't exist does the
      older reminder plan run: a top-of-screen reminder
      pop-up names the saved form file and where it was
      saved, and the mail app opens only from the reminder's
      Continue tap — the real anchor's own navigation —
      never directly from here. When a save is remembered on
      this device, the reminder points at that copy; when
      none is, the form downloads first (into the Downloads
      folder), that save is remembered, and the reminder
      names the just-downloaded copy. */
  async function startReqEmail(
    pdf: { base64: string; filename: string; pageCount: number },
    req: BitRequisition,
  ) {
    setFormMsg(null);
    setFormError(null);
    if (canSharePdfFile(pdf.base64, pdf.filename)) {
      setEmailBusy(true);
      try {
        const { subject, body } = reqEmailParts(req);
        const outcome = await sharePdfFileWithText(
          pdf.base64,
          pdf.filename,
          subject,
          body,
        );
        if (outcome === "shared") {
          setFormMsg(
            "Form shared — if you picked Mail, the form is attached to the email; send it to tfsqm@toronto.ca.",
          );
          return;
        }
        if (outcome === "cancelled") {
          // Dismissing the share sheet without choosing
          // anything is silent (Derek's direction): no
          // "Share cancelled" status is added.
          return;
        }
      } finally {
        setEmailBusy(false);
      }
    }
    const place = readReqFormSave(business.id, req.id);
    if (place) {
      setEmailReminder({
        mailtoHref: reqMailtoHref(req),
        filename: place.filename,
        where: place.where,
      });
      return;
    }
    setEmailBusy(true);
    try {
      const res = await api.downloadBitSavedRequisitionForm({
        businessId: business.id,
        requisitionId: req.id,
      });
      if (!res.ok || !res.pdfBase64) {
        setFormError(
          res.error ?? "The saved form couldn't be loaded for email.",
        );
        return;
      }
      const filename = res.filename ?? `Requisition ${req.reqNo}.pdf`;
      if (!downloadPdfBase64(res.pdfBase64, filename)) {
        setFormError("The saved form couldn't be downloaded.");
        return;
      }
      const newPlace: ReqFormSavePlace = {
        filename,
        where: "your Downloads folder",
      };
      rememberReqFormSave(business.id, req.id, newPlace);
      bumpSavePlaces((n) => n + 1);
      setEmailReminder({
        mailtoHref: reqMailtoHref(req),
        filename: newPlace.filename,
        where: newPlace.where,
      });
    } catch {
      setFormError("The email couldn't be prepared. Try again.");
    } finally {
      setEmailBusy(false);
    }
  }

  /** Bookkeeping for the reminder pop-up's Continue tap:
      the Continue control is a real anchor whose href is
      the mailto (see the mailto handoff note earlier in
      this file), so the tap itself opens the mail app —
      this handler never navigates and never calls
      preventDefault; it dismisses the pop-up and sets the
      status line repeating where the saved copy lives. */
  function noteEmailOpened() {
    if (!emailReminder) return;
    const reminder = emailReminder;
    setEmailReminder(null);
    setFormMsg(
      `Email opened to tfsqm@toronto.ca with the subject filled in. Attach the form from where you saved it: "${reminder.filename}" in ${reminder.where}.`,
    );
  }

  return (
    <div className="flex flex-col gap-2 pt-2">
      {/* Template screen title (template-led rebuild, Derek,
          2026-11-27): the tab's name at the template's title
          size, like the Inventory screen's. */}
      <h3 className="text-xl font-extrabold">Requisitions</h3>
      {formError && (
        <p role="alert" className="text-sm font-semibold text-[var(--red)]">
          {formError}
        </p>
      )}
      {formMsg && (
        <p className="text-sm font-semibold" role="status">
          {formMsg}
        </p>
      )}
      {allRequisitions.length === 0 && (
        <p className="py-4 text-center text-sm text-[var(--dim)]">
          No requisitions yet. Finish an inventory check and review
          the form — the requisition you send is filed here.
        </p>
      )}
      {(
        <div className="flex flex-col gap-3">
          {monthGroups.map((month) => {
            const monthCollapsed = !expandedMonths.has(month.key);
            return (
              <section
                key={month.key}
                aria-label={
                  month.isNext
                    ? `Looking ahead to ${month.title}`
                    : month.isCurrent
                      ? `Requisitions sent in ${month.title} (current month)`
                      : `Requisitions sent in ${month.title}`
                }
              >
                <button
                  type="button"
                  aria-expanded={!monthCollapsed}
                  onClick={() => toggleMonth(month.key)}
                  className="flex w-full items-center gap-2 rounded-2xl border-2 px-3 py-2 text-left"
                  style={{
                    borderColor: "var(--accent)",
                    // Unfilled (Derek, 2026-11-19): no colour
                    // fill inside any month dropdown — the
                    // previous and coming months wear just
                    // their border, and the current month
                    // keeps its highlighted border only: an
                    // extra accent ring outside the border,
                    // plus the "Current month" pill, so this
                    // month stands out at a glance.
                    backgroundColor: "transparent",
                    boxShadow: month.isCurrent
                      ? "0 0 0 2px var(--accent)"
                      : undefined,
                  }}
                >
                  <Chevron collapsed={monthCollapsed} />
                  <span className="min-w-0 flex-1 truncate font-bold">
                    {month.title}
                  </span>
                  {month.isCurrent && (
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
                      style={{
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-text)",
                      }}
                    >
                      Current month
                    </span>
                  )}
                  {month.isNext && (
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
                      style={{
                        backgroundColor: "var(--surface)",
                        color: "var(--dim)",
                      }}
                    >
                      Coming up
                    </span>
                  )}
                </button>
                {!monthCollapsed && (
                  <div className="mt-2 flex flex-col gap-3 pl-3">
                    {month.isNext &&
                      nextMonthReqDays.length > 0 && (
                        <div
                          className="rounded-3xl border px-3.5 py-3"
                          style={{
                            borderColor: "var(--border)",
                            backgroundColor: "var(--surface)",
                          }}
                        >
                          <p className="text-sm font-bold">
                            Requisition days in {month.title}
                          </p>
                          <ul className="mt-1 flex flex-col gap-0.5">
                            {nextMonthReqDays.map((rd) => (
                              <li key={rd.label} className="text-sm">
                                {rd.label}
                                <span className="text-[var(--dim)]">
                                  {rd.shift
                                    ? ` · Shift ${rd.shift} on duty`
                                    : " · shift rotation not entered"}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <p className="mt-1">
                            <BitInfoTextButton
                              ariaLabel="About next month's requisition days"
                              text="Looking ahead only — nothing is added here. Requisitions are made in Inventory Checks when the day comes."
                            />
                          </p>
                        </div>
                      )}
                    {month.folders.map((folder) => {
                      const folderId = `${month.key}:${folder.key}`;
                      const collapsed =
                        !expandedFolders.has(folderId);
                      // Colour-coordinated with the Inventory
                      // Checks calendar (Derek, 2026-11-19): a
                      // shift folder wears its shift's colour
                      // on its BORDER and stays unfilled,
                      // exactly like the calendar's day squares
                      // (same shiftColorVars mapping: A red,
                      // B grey, C blue, D yellow). A folder
                      // with no shift colour of its own ("No
                      // shift recorded", or a recorded shift
                      // outside A–D) keeps the plain border,
                      // also unfilled.
                      const folderColors = shiftColorVars(
                        folder.key === "none" ? null : folder.key,
                      );
                      return (
                        <section
                          key={folderId}
                          aria-label={`${folder.title} requisitions in ${month.title}`}
                        >
                          <button
                            type="button"
                            aria-expanded={!collapsed}
                            onClick={() => toggleFolder(folderId)}
                            className="flex w-full items-center gap-2 rounded-2xl border-2 px-3 py-2 text-left"
                            style={{
                              borderColor:
                                folderColors?.fg ?? "var(--border)",
                              backgroundColor: "transparent",
                            }}
                          >
                            <Chevron collapsed={collapsed} />
                            <span className="min-w-0 flex-1 truncate font-bold">
                              {folder.title}
                            </span>
                          </button>
                {!collapsed && (
                  <div className="mt-1 flex flex-col gap-1">
                    {folder.reqs.length === 0 && (
                      <p className="px-3 py-2 text-sm text-[var(--dim)]">
                        No requisitions filed under this shift yet.
                      </p>
                    )}
                    {folder.reqs.map((req) => {
                      const open = openReqId === req.id;
                      const sentLong = fmtDateDMY(req.sentAt);
                      const savePlace = readReqFormSave(
                        business.id,
                        req.id,
                      );
                      return (
                        <SwipeToDeleteRow
                          key={req.id}
                          itemName={`requisition ${req.reqNo}`}
                          deleteLabel={`Delete requisition ${req.reqNo}`}
                          onDelete={() => deleteReq.mutate(req)}
                        >
                          <div
                            className="rounded-3xl border px-3.5 py-3"
                            style={{
                              borderColor: "var(--border)",
                              backgroundColor: "var(--surface)",
                            }}
                          >
                            <button
                              type="button"
                              aria-expanded={open}
                              onClick={() => {
                                if (open) {
                                  setEditingCountsId((cur) =>
                                    cur === req.id ? null : cur,
                                  );
                                }
                                setOpenReqId(open ? null : req.id);
                              }}
                              className="flex min-h-0 w-full items-center gap-2 text-left"
                            >
                              <Chevron collapsed={!open} />
                              {/* Template status row (template-led
                                  rebuild, Derek, 2026-11-27): the
                                  requisition's row leads with the
                                  tinted document chip, its number
                                  and sent line beside it, the
                                  Outstanding pill in the value
                                  position. */}
                              <BitIconChip tint="teal" kind="doc" size={36} />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-bold">
                                  Requisition {req.reqNo}
                                </span>
                                <span className="block text-xs text-[var(--dim)]">
                                  {sentLong} · {req.lines.length}{" "}
                                  {req.lines.length === 1
                                    ? "item"
                                    : "items"}
                                  {req.shift
                                    ? ` · Saved by Shift ${req.shift}`
                                    : ""}
                                </span>
                              </span>
                              {req.status === "outstanding" && (
                                <span
                                  className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
                                  style={{
                                    backgroundColor:
                                      "var(--accent-soft)",
                                    color: "var(--accent)",
                                  }}
                                >
                                  Outstanding
                                </span>
                              )}
                            </button>
                            {open &&
                              (editingCountsId === req.id ? (
                                <RequisitionCountsEditor
                                  business={business}
                                  req={req}
                                  items={items}
                                  manifestItems={manifestItems}
                                  onCancel={() =>
                                    setEditingCountsId(null)
                                  }
                                  onSaved={() => {
                                    setEditingCountsId(null);
                                    setFormError(null);
                                    setFormMsg(
                                      `Requisition ${req.reqNo} updated — its counts and saved form now match what you entered.`,
                                    );
                                  }}
                                />
                              ) : (
                                <>
                                  {/* The requisition's lines and
                                      their counts, on view whenever
                                      the requisition is open — with
                                      a saved form too, not only
                                      without one — and, on the
                                      outstanding requisition, the
                                      Edit counts button that edits
                                      them in place (Derek's
                                      request). */}
                                  <div className="mt-2 flex flex-col gap-1">
                                    <div className="flex items-center gap-2">
                                      <p className="min-w-0 flex-1 text-sm font-bold">
                                        Items ordered
                                      </p>
                                      {req.status ===
                                        "outstanding" && (
                                        <button
                                          type="button"
                                          aria-label={`Edit the counts on requisition ${req.reqNo}`}
                                          className={
                                            REQ_EDIT_BUTTON_CLASS
                                          }
                                          style={REQ_EDIT_BUTTON_STYLE}
                                          onClick={() =>
                                            setEditingCountsId(req.id)
                                          }
                                        >
                                          Edit counts
                                        </button>
                                      )}
                                    </div>
                                    {req.lines.map((l) => (
                                      <p key={l.id} className="text-sm">
                                        <span className="font-semibold">
                                          {l.name}
                                        </span>
                                        <span className="text-[var(--dim)]">
                                          {" "}
                                          · Ordered {l.qtyOrdered}{" "}
                                          {l.unit}
                                          {l.materialNo
                                            ? ` · Material # ${l.materialNo}`
                                            : ""}
                                          {l.status === "received"
                                            ? ` · Received${l.qtyReceived != null ? ` ${l.qtyReceived}` : ""}`
                                            : l.status ===
                                                "not_received"
                                              ? " · Not received"
                                              : ""}
                                        </span>
                                      </p>
                                    ))}
                                  </div>
                                  {req.hasSavedForm ? (
                                    <SavedRequisitionFormPreview
                                      // Remount when the lines
                                      // change (an Edit counts
                                      // save), so the preview
                                      // reloads the rebuilt form
                                      // instead of the copy it
                                      // already loaded.
                                      key={req.lines
                                        .map(
                                          (l) =>
                                            `${l.id}x${l.qtyOrdered}`,
                                        )
                                        .join(",")}
                                      businessId={business.id}
                                      requisitionId={req.id}
                                      onDownloadPdf={(pdf) =>
                                        void handleFormReady(pdf, req)
                                      }
                                      onSendEmail={(pdf) =>
                                        void startReqEmail(pdf, req)
                                      }
                                      emailBusy={emailBusy}
                                      consolidateSaveButton
                                      savedPlace={savePlace}
                                      shift={req.shift}
                                      onAssignShift={(s) =>
                                        assignShift.mutate({
                                          req,
                                          shift: s,
                                        })
                                      }
                                      onEdit={
                                        onEditRequisition
                                          ? () =>
                                              onEditRequisition(req)
                                          : undefined
                                      }
                                    />
                                  ) : (
                                    <p className="mt-1 text-xs text-[var(--dim)]">
                                      No filled form was saved for
                                      this requisition.
                                    </p>
                                  )}
                                </>
                              ))}
                          </div>
                        </SwipeToDeleteRow>
                      );
                    })}
                  </div>
                )}
                        </section>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {/* Save-where pop-up (in-app view): where the downloaded
          form goes — Save to Files through the share sheet,
          or (only where the share sheet can't take files) a
          plain download. A pop-up at the top of the screen,
          like every pop-up in this app. */}
      {saveChoice && (
        <VoiceUpdateTopPopup label="Save the form">
          <div
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <p className="text-sm font-bold">Save the form where?</p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {saveChoice.filename}
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {canSharePdfFile(saveChoice.base64, saveChoice.filename) && (
                <button
                  type="button"
                  aria-label="Save to Files"
                  className="rounded-full px-4 py-2 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--accent)",
                    color: "var(--accent-text)",
                  }}
                  onClick={() => {
                    const choice = saveChoice;
                    setSaveChoice(null);
                    void (async () => {
                      if (
                        await sharePdfFile(choice.base64, choice.filename)
                      ) {
                        rememberReqFormSave(
                          business.id,
                          choice.requisitionId,
                          {
                            filename: choice.filename,
                            where:
                              "Files, where you put it in the share sheet",
                          },
                        );
                        bumpSavePlaces((n) => n + 1);
                        setFormMsg(
                          "Form shared — it's saved where you picked in the share sheet.",
                        );
                      }
                    })();
                  }}
                >
                  Save to Files
                </button>
              )}
              {/* The plain download is offered only where
                  the share sheet can't take the file: in
                  the in-app view the anchor download is
                  silently ignored by the webview (Derek's
                  report — the button appeared to work and
                  no file ever arrived), while Save to Files
                  above is the working route there. In a
                  full browser without file sharing the
                  download works and stays. */}
              {!canSharePdfFile(saveChoice.base64, saveChoice.filename) && (
                <button
                  type="button"
                  aria-label="Download the form"
                  className="rounded-full px-4 py-2 text-sm font-bold"
                  style={{
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--text)",
                  }}
                  onClick={() => {
                    const choice = saveChoice;
                    setSaveChoice(null);
                    if (downloadPdfBase64(choice.base64, choice.filename)) {
                      rememberReqFormSave(
                        business.id,
                        choice.requisitionId,
                        {
                          filename: choice.filename,
                          where: "your Downloads folder",
                        },
                      );
                      bumpSavePlaces((n) => n + 1);
                      setFormMsg(downloadedMsg(choice.pageCount));
                    } else {
                      setFormError(
                        "The saved form couldn't be downloaded.",
                      );
                    }
                  }}
                >
                  Download
                </button>
              )}
              <button
                type="button"
                aria-label="Cancel saving the form"
                className="rounded-full border px-4 py-2 text-sm font-bold"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                }}
                onClick={() => setSaveChoice(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </VoiceUpdateTopPopup>
      )}
      {/* Send-email reminder (Derek's plan): shown BEFORE the
          mail app opens — it names the saved form file and
          where it was saved, since the email can't carry the
          file itself; Continue opens the mail app from this
          tap. A pop-up at the top of the screen, like every
          pop-up in this app. */}
      {emailReminder && (
        <VoiceUpdateTopPopup label="Attach the form">
          <div
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <p className="text-sm font-bold">
              Attach the form before sending
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Your mail app will open addressed to
              tfsqm@toronto.ca with the subject filled in. The
              form can't be attached automatically — attach the
              saved copy:{" "}
              <span className="font-bold text-[var(--text)]">
                {emailReminder.filename}
              </span>
              , saved in {emailReminder.where}.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <a
                href={emailReminder.mailtoHref}
                aria-label="Continue to the mail app"
                className="flex min-h-12 items-center justify-center rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
                onClick={noteEmailOpened}
              >
                Continue to email
              </a>
              <button
                type="button"
                aria-label="Cancel sending the email"
                className="rounded-full border px-4 py-2 text-sm font-bold"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                }}
                onClick={() => setEmailReminder(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </VoiceUpdateTopPopup>
      )}
    </div>
  );
}

// ---- Order Email tab ----------------------------------------------------

function suggestedOrderQty(it: BitItem): number {
  const need = Math.max(0, it.par - it.onHand);
  if (need === 0) return 0;
  const pack = Math.max(1, it.packSize);
  return Math.ceil(need / pack) * pack;
}

/** The in-app group label for items with no supplier on file.
    It is a grouping label ONLY (audit #8): it never appears in
    the outgoing email body — supplier-less items are listed
    there under their category groups instead. */
const NO_SUPPLIER_LABEL = "No supplier recorded";

function OrderEmailTab({
  business,
  items,
  rounds,
  composerOpen,
  onComposerOpenChange,
  supplierEmailTarget,
  onSupplierEmailClose,
}: {
  business: BitBusiness;
  items: BitItem[];
  rounds: BitState["rounds"];
  /** The orders email composer is a pop-up window (Derek,
      2026-12-08), opened by the Orders email button in the
      Suppliers section of the Inventory Checks tab — the open
      state lives with that button (RoundsTab owns both
      buttons since the order email moved to Checks, Derek,
      2026-12-10). The typed fields stay in this component's
      state, so closing and reopening the pop-up keeps what
      was typed. */
  composerOpen: boolean;
  onComposerOpenChange: (open: boolean) => void;
  /** The supplier whose own Order email button (on their
      card in the Checks Suppliers section) was tapped, or
      null. That button opens a second composer pop-up
      pre-populated for THIS supplier only — addressed to the
      profile's email, greeted by the profile's contact name,
      listing only their need-ordering items at the quantities
      set in the groups below (Derek, 2026-12-10). The open
      state lives in RoundsTab, which owns both buttons. */
  supplierEmailTarget?: BitSupplierProfile | null;
  onSupplierEmailClose?: () => void;
}) {
  // ONE par definition app-wide (Beta 0.02, audit #3): an item
  // needs ordering when it is at or below par AND a par is set
  // (par > 0) — the same rule the Requisition build list uses.
  const needItems = items.filter(
    (it) => it.onHand <= it.par && it.par > 0,
  );
  const [qtyEdits, setQtyEdits] = useState<Record<number, number>>({});
  const [to, setTo] = useState("");
  const [subjectEdit, setSubjectEdit] = useState<string | null>(null);
  const [bodyOverride, setBodyOverride] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Pre-send completeness popup (audit #8): opened by "Open in
  // email app" when the To field is empty or any item being
  // ordered has no supplier recorded.
  const [emailPopupOpen, setEmailPopupOpen] = useState(false);
  // Per-supplier composer fields (Derek, 2026-12-10): the same
  // To / Subject / Message editing as the all-suppliers
  // composer, held separately and re-seeded from the tapped
  // supplier's profile whenever a different supplier's button
  // is tapped.
  const [supplierTo, setSupplierTo] = useState("");
  const [supplierSubjectEdit, setSupplierSubjectEdit] = useState<string | null>(null);
  const [supplierBodyOverride, setSupplierBodyOverride] = useState<string | null>(null);
  const [supplierCopied, setSupplierCopied] = useState(false);
  const [supplierSendWarn, setSupplierSendWarn] = useState(false);
  useEffect(() => {
    if (supplierEmailTarget) {
      setSupplierTo(supplierEmailTarget.email ?? "");
      setSupplierSubjectEdit(null);
      setSupplierBodyOverride(null);
      setSupplierCopied(false);
      setSupplierSendWarn(false);
    }
    // Re-seed only when a different supplier is targeted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierEmailTarget?.id]);
  // Supplier groups collapse exactly like the category groups on
  // the Inventory tab: a set of the expanded group names, empty
  // (all collapsed) by default. View-only — the email body is
  // computed from every group regardless of collapse state.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Supplier profiles for this business — the same query the
  // Suppliers tab runs (shared cache key), read here only for
  // the contact names the email greeting uses (Derek,
  // 2026-12-08).
  const suppliersQuery = useQuery({
    queryKey: ["bit-suppliers", business.id],
    queryFn: async () =>
      await api.getBitSuppliers({ businessId: business.id }),
  });
  const suppliers = suppliersQuery.data?.suppliers ?? [];
  // The composer itself is a pop-up now (Derek, 2026-12-08):
  // its open state arrives via props from the Orders email
  // button in the Inventory Checks Suppliers section.

  function toggleGroup(supplier: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(supplier)) next.delete(supplier);
      else next.add(supplier);
      return next;
    });
  }

  const today = fmtDateDMY(new Date());
  const defaultSubject = `Inventory order — ${business.name} — ${today}`;
  const subject = subjectEdit ?? defaultSubject;

  // One email-body line for an item at its current order
  // quantity (the stepper value, or the suggested quantity when
  // untouched) — shared by the all-suppliers body below and the
  // per-supplier body, so both always agree on quantities and
  // wording. A line whose order quantity is 0 returns null
  // (Beta 0.02, audit #3): an item sitting exactly at par needs
  // nothing ordered.
  const lineFor = (it: BitItem): string | null => {
    const qty = qtyEdits[it.id] ?? suggestedOrderQty(it);
    if (qty <= 0) return null;
    return `  • ${it.name} — order ${qty} ${it.unit} (on hand: ${it.onHand}, par: ${it.par}${it.sku ? `, SKU ${it.sku}` : ""})`;
  };

  const groups = useMemo(() => {
    const map = new Map<string, BitItem[]>();
    for (const it of needItems) {
      const key = it.supplier?.trim() || NO_SUPPLIER_LABEL;
      if (!map.has(key)) map.set(key, []);
      map.get(key)?.push(it);
    }
    return [...map.entries()].map(([supplier, list]) => ({
      supplier,
      items: list,
    }));
    // needItems is derived from props each render; grouping is cheap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // Whether the all-suppliers email actually lists any items:
  // at least one below-par item whose order quantity is above
  // 0. When it lists none — nothing below par at all, or every
  // quantity stepped down to 0 — the email still sends (Derek,
  // 2026-12-10: "send an email even if theres nothing below
  // par"): the auto-written body says so instead of presenting
  // an empty order list, and the composer stays fully usable.
  const anyOrderLines = groups.some((g) =>
    g.items.some((it) => lineFor(it) != null),
  );

  // Freezer alerts only exist for food & beverage businesses.
  const latestAlerts = isFoodAndBeverageType(business.type)
    ? (rounds[0]?.freezerReadings ?? []).filter((f) => f.alert)
    : [];

  const computedBody = useMemo(() => {
    // Greeting (Derek, 2026-12-08): this email goes to
    // suppliers, so it opens "Hello," — never "Hi team,". When
    // everything actually being ordered (quantity above 0)
    // belongs to ONE supplier whose profile carries a contact
    // name, the greeting names that person: "Hello <name>,".
    // No contact name on file — or more than one supplier in
    // the order — and it stays just "Hello,".
    const orderedSupplierNames = new Set<string>();
    for (const g of groups) {
      if (g.supplier === NO_SUPPLIER_LABEL) continue;
      if (
        g.items.some(
          (it) => (qtyEdits[it.id] ?? suggestedOrderQty(it)) > 0,
        )
      ) {
        orderedSupplierNames.add(g.supplier);
      }
    }
    let greeting = "Hello,";
    if (orderedSupplierNames.size === 1) {
      const [onlySupplier] = orderedSupplierNames;
      const profile = suppliers.find(
        (s) => s.name.trim().toLowerCase() === onlySupplier?.trim().toLowerCase(),
      );
      const contactName = profile?.contactName?.trim();
      if (contactName) greeting = `Hello ${contactName},`;
    }
    // The opening line: with items to list it introduces the
    // order list as before; with none it says plainly why the
    // email carries no list — the email still sends either way
    // (Derek, 2026-12-10).
    const intro = anyOrderLines
      ? `Here's the inventory order list for ${business.name} (${today}) — everything at or below par after the latest count:`
      : needItems.length > 0
        ? `Update from ${business.name} (${today}): every item on the order list has its order quantity set to 0 right now, so no items are listed with this email.`
        : `Update from ${business.name} (${today}): nothing is at or below par right now, so there's no order list to include with this email.`;
    const lines: string[] = [greeting, "", intro, ""];
    // A group left with no lines is omitted entirely, heading
    // included.
    for (const g of groups) {
      if (g.supplier === NO_SUPPLIER_LABEL) {
        // "No supplier recorded" is an in-app grouping ONLY
        // (audit #8): the heading never appears in the email a
        // supplier reads. Supplier-less items are listed under
        // their category groups, with no supplier heading.
        const byCategory = new Map<string, string[]>();
        for (const it of g.items) {
          const line = lineFor(it);
          if (!line) continue;
          const list = byCategory.get(it.category);
          if (list) list.push(line);
          else byCategory.set(it.category, [line]);
        }
        for (const [category, itemLines] of byCategory) {
          lines.push(`${category}:`, ...itemLines, "");
        }
        continue;
      }
      const itemLines: string[] = [];
      for (const it of g.items) {
        const line = lineFor(it);
        if (line) itemLines.push(line);
      }
      if (itemLines.length === 0) continue;
      lines.push(`${g.supplier}:`, ...itemLines, "");
    }
    if (latestAlerts.length > 0) {
      lines.push(
        `Freezer check alert: ${latestAlerts
          .map((f) => `${f.freezer} at ${f.tempC}°C (warmer than −18°C)`)
          .join("; ")}.`,
        "",
      );
    }
    lines.push("Thanks,", `${business.name} · sent from BIT — Business Inventory Tracker`);
    return lines.join("\n");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, qtyEdits, business.name, suppliers]);

  const body = bodyOverride ?? computedBody;
  // The recipient goes into the mailto LITERALLY — never
  // encodeURIComponent'd (Derek, 2026-12-10: "there is an
  // email in the email field… the button doesn't open
  // anything"). Encoding turns the address's @ into %40,
  // which is not a valid mailto address, and the phone's
  // mail handoff silently does nothing with it — the tap
  // opens nothing at all. The 226 requisition href, the one
  // that works on Derek's phone, keeps its address literal
  // for the same reason; only the subject and body are
  // encoded. Every supplier composer in this file follows
  // that pattern.
  const mailto = `mailto:${to.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  // ---- Per-supplier composer (Derek, 2026-12-10) ----
  // The same live computation as the all-suppliers body above,
  // narrowed to the targeted supplier's group: the greeting
  // names the profile's contact ("Hello <name>," — the same
  // rule the all-suppliers body uses when one supplier is being
  // ordered from), and the lines are that group's lines at the
  // quantities set in the steppers below, via the shared
  // lineFor. No supplier heading (the email is only to them)
  // and no freezer-alert block (that is the business's own
  // note, not part of a supplier's items).
  const supplierTarget = supplierEmailTarget ?? null;
  const supplierGroup = supplierTarget
    ? groups.find(
        (g) =>
          g.supplier.trim().toLowerCase() ===
          supplierTarget.name.trim().toLowerCase(),
      )
    : undefined;
  const supplierLines = supplierGroup
    ? supplierGroup.items
        .map(lineFor)
        .filter((l): l is string => l != null)
    : [];
  const supplierSubject = supplierSubjectEdit ?? defaultSubject;
  // The per-supplier opening line mirrors the all-suppliers
  // one: with items it introduces their order list; with none
  // (nothing of theirs below par, or every quantity at 0) it
  // says so — the email still sends either way (Derek,
  // 2026-12-10).
  const supplierIntro = !supplierTarget
    ? ""
    : supplierLines.length > 0
      ? `Here's the inventory order list for ${business.name} (${today}) — everything at or below par after the latest count:`
      : supplierGroup
        ? `Update from ${business.name} (${today}): the order quantities for your items are all set to 0 in our order list right now, so no items are listed with this email.`
        : `Update from ${business.name} (${today}): nothing you supply is at or below par right now, so there's no order list to include with this email.`;
  const supplierComputedBody = supplierTarget
    ? [
        supplierTarget.contactName?.trim()
          ? `Hello ${supplierTarget.contactName.trim()},`
          : "Hello,",
        "",
        supplierIntro,
        "",
        ...supplierLines,
        ...(supplierLines.length > 0 ? [""] : []),
        "Thanks,",
        `${business.name} · sent from BIT — Business Inventory Tracker`,
      ].join("\n")
    : "";
  const supplierBody = supplierBodyOverride ?? supplierComputedBody;
  const supplierMailto = supplierTarget
    ? `mailto:${supplierTo.trim()}?subject=${encodeURIComponent(supplierSubject)}&body=${encodeURIComponent(supplierBody)}`
    : "";

  async function copySupplierBody() {
    try {
      await navigator.clipboard.writeText(
        `To: ${supplierTo}\nSubject: ${supplierSubject}\n\n${supplierBody}`,
      );
      setSupplierCopied(true);
      window.setTimeout(() => setSupplierCopied(false), 2500);
    } catch {
      setSupplierCopied(false);
    }
  }

  // What the pre-send popup checks (audit #8): an empty recipient
  // and the items actually being ordered (quantity above 0) that
  // have no supplier recorded.
  const missingTo = to.trim() === "";
  const supplierlessOrdered = needItems.filter(
    (it) =>
      !it.supplier?.trim() &&
      (qtyEdits[it.id] ?? suggestedOrderQty(it)) > 0,
  );
  const emailIncomplete = missingTo || supplierlessOrdered.length > 0;

  /** Bookkeeping for the popup's "Send anyway" tap — the
      send itself goes through the share sheet, the 226
      connection (see ShareSheetEmailButton); this handler
      only dismisses the popup once the email has left,
      whether by the sheet or by the mailto fallback anchor
      where no sheet exists. */
  function noteSendAnyway() {
    setEmailPopupOpen(false);
  }

  async function copyBody() {
    try {
      await navigator.clipboard.writeText(
        `To: ${to}\nSubject: ${subject}\n\n${body}`,
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 pt-2">
      {/* ---- Orders email (a pop-up window) ----
          Derek, 2026-12-08: the composer is a pop-up window in
          the shared shell, not a dropdown on the page — the
          Orders email button in the Inventory Checks Suppliers
          section header opens it. The message still recomputes
          live from the quantities set in the groups below,
          whether or not the pop-up is open. The shell is
          position:fixed, so rendering it here in the flow is
          fine. */}
      {composerOpen && (
        <TopPopupShell
          onBackdropClick={() => onComposerOpenChange(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Orders email"
            className="w-full max-w-md rounded-2xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <h3 className="text-base font-bold">Orders email</h3>
              <button
                type="button"
                aria-label="Close orders email"
                onClick={() => onComposerOpenChange(false)}
                className="-mr-2 -mt-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl leading-none"
                style={{ color: "var(--dim)" }}
              >
                ✕
              </button>
            </div>
            {!anyOrderLines && (
              <p className="mb-3 text-sm text-[var(--dim)]">
                {needItems.length > 0
                  ? "Every item on the order list has its quantity set to 0 right now — you can still send an email. Edit the message below to say whatever you need."
                  : "Nothing is at or below par right now — you can still send an email. The message below starts by saying there's no order list, and you can edit it to say whatever you need."}
              </p>
            )}
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                To
                <input
                  type="email"
                  value={to}
                  aria-label="Order email recipient"
                  onChange={(e) => setTo(e.target.value)}
                  placeholder="supervisor@example.com"
                  className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                  autoComplete="off"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                Subject
                <input
                  value={subject}
                  aria-label="Order email subject"
                  onChange={(e) => setSubjectEdit(e.target.value)}
                  className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                  autoComplete="off"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                Message
                <textarea
                  value={body}
                  aria-label="Order email message"
                  onChange={(e) => setBodyOverride(e.target.value)}
                  rows={12}
                  className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                />
              </label>
              {bodyOverride != null && (
                <button
                  type="button"
                  className="self-start text-xs font-bold"
                  style={{ color: "var(--accent)" }}
                  onClick={() => setBodyOverride(null)}
                >
                  Reset message to the auto-written version
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {/* The send goes through the phone's share
                  sheet — the 226 connection (see
                  ShareSheetEmailButton): the sheet's Mail
                  button opens the mail composer with this
                  email in it. Pre-send completeness (audit
                  #8): anything unfilled, the tap opens the
                  popup listing it instead. */}
              <ShareSheetEmailButton
                to={to}
                subject={subject}
                body={body}
                mailto={mailto}
                label="Open in email app"
                blocked={emailIncomplete}
                onBlocked={() => setEmailPopupOpen(true)}
              />
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--surface-alt)",
                  color: "var(--text)",
                }}
                onClick={() => void copyBody()}
              >
                Copy email text
              </button>
              {copied && (
                <span className="text-sm font-bold text-[var(--ok-text)]">
                  Copied ✓
                </span>
              )}
            </div>
          </div>
        </TopPopupShell>
      )}

      {/* ---- Per-supplier order email (a pop-up window) ----
          Opened by the Order email button on a supplier's
          card in the Checks Suppliers section (Derek,
          2026-12-10). Same shell
          and fields as the Orders email pop-up, pre-populated
          for that supplier only. A supplier with nothing at or
          below par still gets the full composer (Derek,
          2026-12-10: send an email even if there's nothing
          below par) — a note above the fields says the order
          list is empty, and the auto-written message says the
          same and stays editable. */}
      {supplierTarget && (
        <TopPopupShell
          onBackdropClick={() => onSupplierEmailClose?.()}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Order email to ${supplierTarget.name}`}
            className="w-full max-w-md rounded-2xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <h3 className="text-base font-bold">
                Order email — {supplierTarget.name}
              </h3>
              <button
                type="button"
                aria-label="Close supplier order email"
                onClick={() => onSupplierEmailClose?.()}
                className="-mr-2 -mt-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl leading-none"
                style={{ color: "var(--dim)" }}
              >
                ✕
              </button>
            </div>
            {supplierLines.length === 0 && (
              <p className="mb-3 text-sm text-[var(--dim)]">
                {supplierGroup
                  ? `Every item from ${supplierTarget.name} on the order list has its quantity set to 0 right now — you can still send them an email. Edit the message below to say whatever you need.`
                  : `Nothing from ${supplierTarget.name} is at or below par right now — you can still send them an email. The message below starts by saying there's no order list, and you can edit it to say whatever you need.`}
              </p>
            )}
            <>
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                    To
                    <input
                      type="email"
                      value={supplierTo}
                      aria-label={`Order email recipient for ${supplierTarget.name}`}
                      onChange={(e) => {
                        setSupplierTo(e.target.value);
                        setSupplierSendWarn(false);
                      }}
                      className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--surface)",
                      }}
                      autoComplete="off"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                    Subject
                    <input
                      value={supplierSubject}
                      aria-label={`Order email subject for ${supplierTarget.name}`}
                      onChange={(e) => setSupplierSubjectEdit(e.target.value)}
                      className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--surface)",
                      }}
                      autoComplete="off"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
                    Message
                    <textarea
                      value={supplierBody}
                      aria-label={`Order email message for ${supplierTarget.name}`}
                      onChange={(e) => setSupplierBodyOverride(e.target.value)}
                      rows={12}
                      className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--surface)",
                      }}
                    />
                  </label>
                  {supplierBodyOverride != null && (
                    <button
                      type="button"
                      className="self-start text-xs font-bold"
                      style={{ color: "var(--accent)" }}
                      onClick={() => setSupplierBodyOverride(null)}
                    >
                      Reset message to the auto-written version
                    </button>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {/* The share-sheet send — the 226
                      connection (see ShareSheetEmailButton);
                      an empty recipient warns instead of
                      sending, as the mailto version did. */}
                  <ShareSheetEmailButton
                    to={supplierTo}
                    subject={supplierSubject}
                    body={supplierBody}
                    mailto={supplierMailto}
                    label="Open in email app"
                    blocked={supplierTo.trim() === ""}
                    onBlocked={() => setSupplierSendWarn(true)}
                  />
                  <button
                    type="button"
                    className="rounded-full px-4 py-2 text-sm font-bold"
                    style={{
                      backgroundColor: "var(--surface-alt)",
                      color: "var(--text)",
                    }}
                    onClick={() => void copySupplierBody()}
                  >
                    Copy email text
                  </button>
                  {supplierCopied && (
                    <span className="text-sm font-bold text-[var(--ok-text)]">
                      Copied ✓
                    </span>
                  )}
                </div>
                {supplierSendWarn && (
                  <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
                    The recipient (To) field is empty — add the email
                    address to send to first.
                  </p>
                )}
            </>
          </div>
        </TopPopupShell>
      )}

      {groups.length === 0 ? (
        <p
          className="rounded-3xl px-3 py-3 text-sm font-semibold"
          style={{
            backgroundColor: "var(--ok-bg)",
            color: "var(--ok-text)",
          }}
        >
          Nothing to order — every item is above par. You can still
          send an email with the Orders email button above, or the
          Order email button on any supplier&rsquo;s card.
        </p>
      ) : (
        groups.map((g) => {
          const isOpen = expanded.has(g.supplier);
          return (
          <section key={g.supplier} aria-label={`Order from ${g.supplier}`}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => toggleGroup(g.supplier)}
              className="flex w-full items-center gap-2.5 rounded-3xl px-3.5 py-3 text-left"
              style={{
                backgroundColor: "var(--surface)",
              }}
            >
              {/* One header spec (Beta 0.05, audit #9): chevron on
                  the LEFT, item count in the title as "- X", no
                  right-side count. Template-led rebuild
                  (2026-11-27): the header is one of the
                  template's borderless dark cards, with the
                  order chip leading — the same treatment as the
                  Inventory tab's section headers. */}
              <Chevron collapsed={!isOpen} />
              <BitIconChip tint="orange" kind="cart" size={36} />
              <span className="min-w-0 flex-1 truncate font-bold">
                {g.supplier} - {g.items.length}
              </span>
            </button>
            {isOpen && (
            <div className="mt-1 flex flex-col gap-1">
              {g.items.map((it) => {
                const qty = qtyEdits[it.id] ?? suggestedOrderQty(it);
                return (
                  <div
                    key={it.id}
                    className="flex items-center gap-2.5 rounded-3xl px-3 py-2.5"
                    style={{
                      backgroundColor: "var(--surface)",
                    }}
                  >
                    <BitCatChip
                      color={catColor(business.colors, it.category)}
                      name={it.category}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-tight">
                        {it.name}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        On hand {it.onHand} {it.unit} · par {it.par}
                        {it.packSize > 1
                          ? ` · packs of ${it.packSize}`
                          : ""}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-[var(--dim)]">
                      Order
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Order fewer of ${it.name}`}
                        className="h-12 w-12 rounded-full text-lg font-bold"
                        style={{ backgroundColor: "var(--surface-alt)" }}
                        disabled={qty <= 0}
                        onClick={() =>
                          setQtyEdits((prev) => ({
                            ...prev,
                            [it.id]: Math.max(0, qty - 1),
                          }))
                        }
                      >
                        −
                      </button>
                      <span className="min-w-10 rounded-lg px-1 py-1.5 text-center text-sm font-bold" style={{ backgroundColor: "var(--surface-alt)" }}>
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Order more of ${it.name}`}
                        className="h-12 w-12 rounded-full text-lg font-bold"
                        style={{ backgroundColor: "var(--surface-alt)" }}
                        onClick={() =>
                          setQtyEdits((prev) => ({
                            ...prev,
                            [it.id]: qty + 1,
                          }))
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </section>
          );
        })
      )}

      {latestAlerts.length > 0 && (
        <p
          className="rounded-3xl px-3 py-2 text-sm font-bold"
          style={{
            backgroundColor: "var(--red-soft)",
            color: "var(--red)",
          }}
        >
          🧊 Freezer alert from the latest inventory check:{" "}
          {latestAlerts
            .map((f) => `${f.freezer} at ${f.tempC}°C`)
            .join(", ")}{" "}
          — included in the orders email.
        </p>
      )}

      {/* Pre-send completeness popup (audit #8): an empty To field
          and any items with no supplier recorded are listed
          before the email goes out; both can be waived with
          "Send anyway" — the same share-sheet send as the
          composer's own button (the 226 connection; see
          ShareSheetEmailButton), with the mailto anchor as
          its fallback where no sheet exists. The popup holds
          no typed input, so its backdrop closes it freely. */}
      {emailPopupOpen && (
        <TopPopupShell
          zIndex={60}
          onBackdropClick={() => setEmailPopupOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Before you send"
            className="w-full max-w-md rounded-2xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">Before you send</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Before this email goes out:
            </p>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm font-semibold">
              {missingTo && <li>The recipient (To) field is empty</li>}
              {supplierlessOrdered.length > 0 && (
                <li>
                  No supplier recorded for:{" "}
                  {supplierlessOrdered.map((it) => it.name).join(", ")}
                </li>
              )}
            </ul>
            <p className="mt-2 text-sm text-[var(--dim)]">
              You can go back and fill these in, or send anyway.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--surface-alt)",
                  color: "var(--text)",
                }}
                onClick={() => setEmailPopupOpen(false)}
              >
                Go back
              </button>
              {/* The same share-sheet send as the composer's
                  own button (see ShareSheetEmailButton) —
                  the 226 connection; onOpened dismisses the
                  popup as bookkeeping once the email has
                  left. */}
              <ShareSheetEmailButton
                to={to}
                subject={subject}
                body={body}
                mailto={mailto}
                label="Send anyway"
                ariaLabel="Send anyway — open in email app"
                onOpened={noteSendAnyway}
              />
            </div>
          </div>
        </TopPopupShell>
      )}
    </div>
  );
}


// ---- Suppliers & Orders tab (Derek, 2026-12-07) ---------------------
// Keep tabs on the business's suppliers: a profile per supplier
// (contact, lead time, notes), the orders placed with them
// (order date, expected delivery, actual delivery, status,
// total), a dated price log per item whose changes read as
// price fluctuations, and sale scans — dated sale observations
// recorded against a supplier. Everything comes from
// getBitSuppliers; the supplier names already carried by
// inventory items are offered as one-tap adds. Nothing is
// fetched or priced automatically — every record here is one
// the user entered.
//
// The old standalone Orders tab was incorporated into this
// tab to consolidate (Derek, 2026-12-07): BitApp passes the
// ordering workflow in as `orderSection` — the Requisition
// tab's content for a requisition business, the Order Email
// tab's content for every other — and it renders below the
// supplier profiles, above the Orders & deliveries log, so
// the page reads: who you order from, placing the order, then
// the record of orders and deliveries.

type BitSuppliersData = ApiResponse<typeof api, "getBitSuppliers">;
type BitSupplierProfile = BitSuppliersData["suppliers"][number];
type BitSupplierOrderRow = BitSuppliersData["orders"][number];
type BitSupplierPriceRow = BitSuppliersData["prices"][number];
type BitSupplierScanRow = BitSuppliersData["saleScans"][number];

const SUPPLIER_ORDER_STATUS_LABELS: Record<
  BitSupplierOrderRow["status"],
  string
> = {
  ordered: "Ordered",
  in_transit: "In transit",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const supplierInputClass =
  "mt-1 w-full rounded-lg border px-2.5 py-2 text-sm text-[var(--text)]";
const supplierInputStyle = {
  borderColor: "var(--border)",
  backgroundColor: "var(--surface)",
} as const;
const supplierLabelClass =
  "mt-2 block text-xs font-bold text-[var(--text)]";

/** The supplier pick shared by the order / price / sale-scan
    forms: a dropdown of the profiles on file, or "Someone
    else" with a name field — the pick resolves to the
    (supplierId, supplierName) pair the save actions store. */
function SupplierPicker({
  idPrefix,
  suppliers,
  value,
  customName,
  onChange,
  onCustomNameChange,
}: {
  idPrefix: string;
  suppliers: BitSupplierProfile[];
  value: string;
  customName: string;
  onChange: (key: string) => void;
  onCustomNameChange: (name: string) => void;
}) {
  return (
    <>
      <label className={supplierLabelClass} htmlFor={`${idPrefix}-supplier`}>
        Supplier
      </label>
      <select
        id={`${idPrefix}-supplier`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={supplierInputClass}
        style={supplierInputStyle}
      >
        {suppliers.map((s) => (
          <option key={s.id} value={String(s.id)}>
            {s.name}
          </option>
        ))}
        <option value="custom">Someone else…</option>
      </select>
      {value === "custom" && (
        <>
          <label
            className={supplierLabelClass}
            htmlFor={`${idPrefix}-supplier-name`}
          >
            Supplier name
          </label>
          <input
            id={`${idPrefix}-supplier-name`}
            value={customName}
            onChange={(e) => onCustomNameChange(e.target.value)}
            className={supplierInputClass}
            style={supplierInputStyle}
          />
        </>
      )}
    </>
  );
}

function resolveSupplierPick(
  suppliers: BitSupplierProfile[],
  key: string,
  customName: string,
): { supplierId: number | null; supplierName: string } {
  if (key !== "custom") {
    const found = suppliers.find((s) => String(s.id) === key);
    if (found) return { supplierId: found.id, supplierName: found.name };
  }
  return { supplierId: null, supplierName: customName.trim() };
}

/** A two-tap delete button: the first tap arms it ("Tap again
    to delete"), the second deletes — the in-page replacement
    for a confirm dialog. */
function SupplierDeleteButton({
  label,
  confirmKey,
  armedKey,
  onArm,
  onDelete,
  pending,
}: {
  label: string;
  confirmKey: string;
  armedKey: string | null;
  onArm: (key: string | null) => void;
  onDelete: () => void;
  pending: boolean;
}) {
  const armed = armedKey === confirmKey;
  return (
    <button
      type="button"
      aria-label={label}
      disabled={pending}
      onClick={() => {
        if (armed) {
          onArm(null);
          onDelete();
        } else {
          onArm(confirmKey);
        }
      }}
      className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60"
      style={
        armed
          ? { backgroundColor: "var(--red)", color: "#ffffff" }
          : {
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }
      }
    >
      {armed ? "Tap again to delete" : "Delete"}
    </button>
  );
}

/** The Suppliers tab's price-fluctuation section: the dated
    price log, newest first, each entry showing its change from
    the previous entry for the same supplier + item when there
    is one — up in red, down in green, so a creeping price
    reads at a glance. */
function SupplierPricesSection({
  business,
  suppliers,
  prices,
  items,
}: {
  business: BitBusiness;
  suppliers: BitSupplierProfile[];
  prices: BitSupplierPriceRow[];
  items: BitItem[];
}) {
  const queryClient = useQueryClient();
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    supplierKey: "custom",
    customName: "",
    itemName: "",
    price: "",
    unit: "units",
    recordedDate: todayKeyInZone(),
    note: "",
  });
  const addPrice = useMutation({
    mutationFn: async (input: {
      supplierId: number | null;
      supplierName: string;
      itemName: string;
      price: number;
      unit: string;
      recordedDate: string;
      note: string | null;
    }) => await api.addBitSupplierPrice({ businessId: business.id, ...input }),
    onSuccess: (res) => {
      if (res.ok) {
        setFormOpen(false);
        setError(null);
        setForm({
          supplierKey:
            suppliers.length > 0 ? String(suppliers[0]?.id ?? "custom") : "custom",
          customName: "",
          itemName: "",
          price: "",
          unit: "units",
          recordedDate: todayKeyInZone(),
          note: "",
        });
        void queryClient.invalidateQueries({ queryKey: ["bit-suppliers"] });
      } else {
        setError(res.error ?? "That price couldn't be recorded.");
      }
    },
    onError: () => setError("That price couldn't be recorded. Try again."),
  });
  const deletePrice = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteBitSupplierPrice({ businessId: business.id, id }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["bit-suppliers"] }),
    onError: () => setError("That price entry couldn't be deleted."),
  });

  // Previous entry per supplier + item, for the change chips:
  // walk the log oldest-first and remember each group's last
  // price before the current entry.
  const previousById = new Map<number, BitSupplierPriceRow>();
  const lastByGroup = new Map<string, BitSupplierPriceRow>();
  const chronological = [...prices].sort((a, b) =>
    a.recordedDate === b.recordedDate
      ? a.id - b.id
      : a.recordedDate < b.recordedDate
        ? -1
        : 1,
  );
  for (const p of chronological) {
    const group = `${p.supplierName.trim().toLowerCase()}::${p.itemName.trim().toLowerCase()}`;
    const prev = lastByGroup.get(group);
    if (prev) previousById.set(p.id, prev);
    lastByGroup.set(group, p);
  }

  return (
    <section
      aria-label="Price fluctuations"
      className="rounded-3xl border p-4"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface)",
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-base font-bold">Price fluctuations</h4>
        <button
          type="button"
          onClick={() => {
            setError(null);
            if (!formOpen) {
              setForm((f) => ({
                ...f,
                supplierKey:
                  suppliers.length > 0
                    ? String(suppliers[0]?.id ?? "custom")
                    : "custom",
              }));
            }
            setFormOpen((v) => !v);
          }}
          className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
          style={{
            backgroundColor: "var(--surface-alt)",
            color: "var(--text)",
          }}
        >
          {formOpen ? "Close" : "Record price"}
        </button>
      </div>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        Each price you record is kept with its date — the change from the
        last price for the same item shows beside it.
      </p>
      {formOpen && (
        <form
          aria-label="Record a supplier price"
          className="mt-2 rounded-2xl p-3"
          style={{ backgroundColor: "var(--surface-alt)" }}
          onSubmit={(e) => {
            e.preventDefault();
            const pick = resolveSupplierPick(
              suppliers,
              form.supplierKey,
              form.customName,
            );
            if (!pick.supplierName) {
              setError("Name the supplier for this price.");
              return;
            }
            if (!form.itemName.trim()) {
              setError("Name the item this price is for.");
              return;
            }
            const price = Number(form.price);
            if (form.price.trim() === "" || Number.isNaN(price) || price < 0) {
              setError("Enter the price as a number.");
              return;
            }
            if (!form.recordedDate) {
              setError("Pick the date this price was seen.");
              return;
            }
            addPrice.mutate({
              supplierId: pick.supplierId,
              supplierName: pick.supplierName,
              itemName: form.itemName,
              price,
              unit: form.unit.trim() ? form.unit : "units",
              recordedDate: form.recordedDate,
              note: form.note.trim() ? form.note : null,
            });
          }}
        >
          <SupplierPicker
            idPrefix="price"
            suppliers={suppliers}
            value={form.supplierKey}
            customName={form.customName}
            onChange={(key) => setForm({ ...form, supplierKey: key })}
            onCustomNameChange={(name) =>
              setForm({ ...form, customName: name })
            }
          />
          <label className={supplierLabelClass} htmlFor="price-item">
            Item
          </label>
          <input
            {...FIELDS.addBitSupplierPrice.itemName}
            id="price-item"
            list="supplier-price-items"
            value={form.itemName}
            onChange={(e) => setForm({ ...form, itemName: e.target.value })}
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          <datalist id="supplier-price-items">
            {items.map((it) => (
              <option key={it.id} value={it.name} />
            ))}
          </datalist>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={supplierLabelClass} htmlFor="price-value">
                Price
              </label>
              <input
                {...FIELDS.addBitSupplierPrice.price}
                id="price-value"
                type="text"
                inputMode="decimal"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className={supplierInputClass}
                style={supplierInputStyle}
              />
            </div>
            <div>
              <label className={supplierLabelClass} htmlFor="price-unit">
                Per (unit)
              </label>
              <input
                {...FIELDS.addBitSupplierPrice.unit}
                id="price-unit"
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className={supplierInputClass}
                style={supplierInputStyle}
              />
            </div>
          </div>
          <label className={supplierLabelClass} htmlFor="price-date">
            Date seen
          </label>
          <input
            {...FIELDS.addBitSupplierPrice.recordedDate}
            id="price-date"
            type="date"
            value={form.recordedDate}
            onChange={(e) =>
              setForm({ ...form, recordedDate: e.target.value })
            }
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          <label className={supplierLabelClass} htmlFor="price-note">
            Note (optional)
          </label>
          <input
            {...FIELDS.addBitSupplierPrice.note}
            id="price-note"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          {error && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-[var(--red)]"
            >
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={addPrice.isPending}
            className="mt-3 w-full rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {addPrice.isPending ? "Saving…" : "Record price"}
          </button>
        </form>
      )}
      {!formOpen && error && (
        <p
          role="alert"
          className="mt-2 text-sm font-semibold text-[var(--red)]"
        >
          {error}
        </p>
      )}
      {prices.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          No prices recorded yet. Record a price each time one changes and
          the movement shows here.
        </p>
      ) : (
        <ul className="mt-2 flex flex-col">
          {prices.map((p) => {
            const prev = previousById.get(p.id);
            const diff = prev ? p.price - prev.price : null;
            const pct =
              prev && prev.price > 0
                ? ((p.price - prev.price) / prev.price) * 100
                : null;
            return (
              <li
                key={p.id}
                className="border-b py-2.5 last:border-b-0"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-sm font-semibold">
                    {p.itemName}
                    <span className="font-normal text-[var(--dim)]">
                      {" "}
                      · {p.supplierName} · {formatExpiryDate(p.recordedDate)}
                    </span>
                  </p>
                  <span className="shrink-0 text-sm font-bold">
                    {fmtMoney(p.price)}
                    <span className="font-normal text-[var(--dim)]">
                      {" "}
                      / {p.unit}
                    </span>
                  </span>
                </div>
                {diff != null && pct != null && diff !== 0 && (
                  <p
                    className="mt-0.5 text-xs font-bold"
                    style={{
                      color: diff > 0 ? "var(--red)" : "var(--ok-text)",
                    }}
                  >
                    {diff > 0 ? "▲" : "▼"} {fmtMoney(Math.abs(diff))} (
                    {pct > 0 ? "+" : ""}
                    {pct.toFixed(1)}%) since {fmtMoney(prev?.price ?? 0)} on{" "}
                    {formatExpiryDate(prev?.recordedDate ?? p.recordedDate)}
                  </p>
                )}
                {diff === 0 && (
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    Unchanged since the last recorded price.
                  </p>
                )}
                {p.note && <p className="mt-0.5 text-sm">{p.note}</p>}
                <div className="mt-1.5">
                  <SupplierDeleteButton
                    label={`Delete the ${p.itemName} price from ${p.recordedDate}`}
                    confirmKey={`price:${p.id}`}
                    armedKey={confirmKey}
                    onArm={setConfirmKey}
                    onDelete={() => deletePrice.mutate(p.id)}
                    pending={deletePrice.isPending}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The Suppliers tab's sale-scans section: dated sale / offer
    observations recorded against a supplier, with the saving
    against the regular price when both were noted. */
function SupplierSaleScansSection({
  business,
  suppliers,
  saleScans,
  items,
}: {
  business: BitBusiness;
  suppliers: BitSupplierProfile[];
  saleScans: BitSupplierScanRow[];
  items: BitItem[];
}) {
  const queryClient = useQueryClient();
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    supplierKey: "custom",
    customName: "",
    title: "",
    itemName: "",
    salePrice: "",
    regularPrice: "",
    validFrom: "",
    validTo: "",
    note: "",
  });
  const addScan = useMutation({
    mutationFn: async (input: {
      supplierId: number | null;
      supplierName: string;
      itemName: string | null;
      title: string;
      salePrice: number | null;
      regularPrice: number | null;
      validFrom: string | null;
      validTo: string | null;
      note: string | null;
    }) =>
      await api.addBitSupplierSaleScan({ businessId: business.id, ...input }),
    onSuccess: (res) => {
      if (res.ok) {
        setFormOpen(false);
        setError(null);
        setForm({
          supplierKey:
            suppliers.length > 0 ? String(suppliers[0]?.id ?? "custom") : "custom",
          customName: "",
          title: "",
          itemName: "",
          salePrice: "",
          regularPrice: "",
          validFrom: "",
          validTo: "",
          note: "",
        });
        void queryClient.invalidateQueries({ queryKey: ["bit-suppliers"] });
      } else {
        setError(res.error ?? "That sale scan couldn't be saved.");
      }
    },
    onError: () => setError("That sale scan couldn't be saved. Try again."),
  });
  const deleteScan = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteBitSupplierSaleScan({ businessId: business.id, id }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["bit-suppliers"] }),
    onError: () => setError("That sale scan couldn't be deleted."),
  });
  const parseMoney = (v: string): number | null => {
    if (v.trim() === "") return null;
    const n = Number(v);
    return Number.isNaN(n) || n < 0 ? Number.NaN : n;
  };

  return (
    <section
      aria-label="Sale scans"
      className="rounded-3xl border p-4"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface)",
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-base font-bold">Sale scans</h4>
        <button
          type="button"
          onClick={() => {
            setError(null);
            if (!formOpen) {
              setForm((f) => ({
                ...f,
                supplierKey:
                  suppliers.length > 0
                    ? String(suppliers[0]?.id ?? "custom")
                    : "custom",
              }));
            }
            setFormOpen((v) => !v);
          }}
          className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
          style={{
            backgroundColor: "var(--surface-alt)",
            color: "var(--text)",
          }}
        >
          {formOpen ? "Close" : "Record sale scan"}
        </button>
      </div>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        Sales and offers you spot from a supplier — a flyer, a rep&rsquo;s
        sheet, their site — kept with the dates they run.
      </p>
      {formOpen && (
        <form
          aria-label="Record a sale scan"
          className="mt-2 rounded-2xl p-3"
          style={{ backgroundColor: "var(--surface-alt)" }}
          onSubmit={(e) => {
            e.preventDefault();
            const pick = resolveSupplierPick(
              suppliers,
              form.supplierKey,
              form.customName,
            );
            if (!pick.supplierName) {
              setError("Name the supplier this sale is from.");
              return;
            }
            if (!form.title.trim()) {
              setError("Give the sale a title — what is on offer.");
              return;
            }
            const salePrice = parseMoney(form.salePrice);
            const regularPrice = parseMoney(form.regularPrice);
            if (
              (salePrice != null && Number.isNaN(salePrice)) ||
              (regularPrice != null && Number.isNaN(regularPrice))
            ) {
              setError("Prices need to be numbers, or left blank.");
              return;
            }
            addScan.mutate({
              supplierId: pick.supplierId,
              supplierName: pick.supplierName,
              itemName: form.itemName.trim() ? form.itemName : null,
              title: form.title,
              salePrice,
              regularPrice,
              validFrom: form.validFrom || null,
              validTo: form.validTo || null,
              note: form.note.trim() ? form.note : null,
            });
          }}
        >
          <SupplierPicker
            idPrefix="scan"
            suppliers={suppliers}
            value={form.supplierKey}
            customName={form.customName}
            onChange={(key) => setForm({ ...form, supplierKey: key })}
            onCustomNameChange={(name) =>
              setForm({ ...form, customName: name })
            }
          />
          <label className={supplierLabelClass} htmlFor="scan-title">
            What&rsquo;s on sale
          </label>
          <input
            {...FIELDS.addBitSupplierSaleScan.title}
            id="scan-title"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          <label className={supplierLabelClass} htmlFor="scan-item">
            Item (optional)
          </label>
          <input
            {...FIELDS.addBitSupplierSaleScan.itemName}
            id="scan-item"
            list="supplier-scan-items"
            value={form.itemName}
            onChange={(e) => setForm({ ...form, itemName: e.target.value })}
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          <datalist id="supplier-scan-items">
            {items.map((it) => (
              <option key={it.id} value={it.name} />
            ))}
          </datalist>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={supplierLabelClass} htmlFor="scan-sale-price">
                Sale price (optional)
              </label>
              <input
                {...FIELDS.addBitSupplierSaleScan.salePrice}
                id="scan-sale-price"
                type="text"
                inputMode="decimal"
                value={form.salePrice}
                onChange={(e) =>
                  setForm({ ...form, salePrice: e.target.value })
                }
                className={supplierInputClass}
                style={supplierInputStyle}
              />
            </div>
            <div>
              <label
                className={supplierLabelClass}
                htmlFor="scan-regular-price"
              >
                Regular price (optional)
              </label>
              <input
                {...FIELDS.addBitSupplierSaleScan.regularPrice}
                id="scan-regular-price"
                type="text"
                inputMode="decimal"
                value={form.regularPrice}
                onChange={(e) =>
                  setForm({ ...form, regularPrice: e.target.value })
                }
                className={supplierInputClass}
                style={supplierInputStyle}
              />
            </div>
            <div>
              <label className={supplierLabelClass} htmlFor="scan-from">
                Runs from (optional)
              </label>
              <input
                {...FIELDS.addBitSupplierSaleScan.validFrom}
                id="scan-from"
                type="date"
                value={form.validFrom}
                onChange={(e) =>
                  setForm({ ...form, validFrom: e.target.value })
                }
                className={supplierInputClass}
                style={supplierInputStyle}
              />
            </div>
            <div>
              <label className={supplierLabelClass} htmlFor="scan-to">
                Runs to (optional)
              </label>
              <input
                {...FIELDS.addBitSupplierSaleScan.validTo}
                id="scan-to"
                type="date"
                value={form.validTo}
                onChange={(e) => setForm({ ...form, validTo: e.target.value })}
                className={supplierInputClass}
                style={supplierInputStyle}
              />
            </div>
          </div>
          <label className={supplierLabelClass} htmlFor="scan-note">
            Note — where you saw it (optional)
          </label>
          <input
            {...FIELDS.addBitSupplierSaleScan.note}
            id="scan-note"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          {error && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-[var(--red)]"
            >
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={addScan.isPending}
            className="mt-3 w-full rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {addScan.isPending ? "Saving…" : "Record sale scan"}
          </button>
        </form>
      )}
      {!formOpen && error && (
        <p
          role="alert"
          className="mt-2 text-sm font-semibold text-[var(--red)]"
        >
          {error}
        </p>
      )}
      {saleScans.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          No sale scans recorded yet.
        </p>
      ) : (
        <ul className="mt-2 flex flex-col">
          {saleScans.map((s) => {
            const savingPct =
              s.salePrice != null &&
              s.regularPrice != null &&
              s.regularPrice > 0 &&
              s.salePrice < s.regularPrice
                ? ((s.regularPrice - s.salePrice) / s.regularPrice) * 100
                : null;
            return (
              <li
                key={s.id}
                className="border-b py-2.5 last:border-b-0"
                style={{ borderColor: "var(--border)" }}
              >
                <p className="text-sm font-semibold">
                  {s.title}
                  <span className="font-normal text-[var(--dim)]">
                    {" "}
                    · {s.supplierName}
                    {s.itemName ? ` · ${s.itemName}` : ""}
                  </span>
                </p>
                {(s.salePrice != null || s.regularPrice != null) && (
                  <p className="mt-0.5 text-sm">
                    {s.salePrice != null && (
                      <span className="font-bold">{fmtMoney(s.salePrice)}</span>
                    )}
                    {s.regularPrice != null && (
                      <span className="text-[var(--dim)]">
                        {" "}
                        (regular {fmtMoney(s.regularPrice)})
                      </span>
                    )}
                    {savingPct != null && (
                      <span
                        className="font-bold"
                        style={{ color: "var(--ok-text)" }}
                      >
                        {" "}
                        · save {savingPct.toFixed(0)}%
                      </span>
                    )}
                  </p>
                )}
                {(s.validFrom || s.validTo) && (
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    {s.validFrom
                      ? formatExpiryDate(s.validFrom)
                      : "…"}
                    {" – "}
                    {s.validTo ? formatExpiryDate(s.validTo) : "…"}
                  </p>
                )}
                {s.note && <p className="mt-0.5 text-sm">{s.note}</p>}
                <div className="mt-1.5">
                  <SupplierDeleteButton
                    label={`Delete the sale scan ${s.title}`}
                    confirmKey={`scan:${s.id}`}
                    armedKey={confirmKey}
                    onArm={setConfirmKey}
                    onDelete={() => deleteScan.mutate(s.id)}
                    pending={deleteScan.isPending}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The lesser supplier email (Derek, 2026-12-10): opened by
    the Email button on a supplier's card in the Suppliers &
    Orders tab. Deliberately NOT the order email — no order
    list, no quantities, no on-hand figures: just the
    recipient from the profile, a plain subject, and a short
    message that opens with the profile's contact greeting
    and closes with the business sign-off, with room between
    for whatever the user writes. The order-specific email
    (the full order list) lives in the Inventory Checks tab's
    Suppliers section, where ordering follows the check. */
function SupplierSimpleEmailPopup({
  business,
  supplier,
  onClose,
}: {
  business: BitBusiness;
  supplier: BitSupplierProfile;
  onClose: () => void;
}) {
  const [to, setTo] = useState(supplier.email ?? "");
  const [subject, setSubject] = useState(
    `Message from ${business.name}`,
  );
  const [body, setBody] = useState(
    [
      supplier.contactName?.trim()
        ? `Hello ${supplier.contactName.trim()},`
        : "Hello,",
      "",
      "",
      "Thanks,",
      `${business.name} · sent from BIT — Business Inventory Tracker`,
    ].join("\n"),
  );
  const [copied, setCopied] = useState(false);
  const [sendWarn, setSendWarn] = useState(false);
  // Recipient literal, subject/body encoded — the same
  // mailto rule as the Orders composer above: an encoded
  // address (%40 for @) is not a valid mailto address and
  // the phone's mail handoff silently opens nothing.
  const mailto = `mailto:${to.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  async function copyText() {
    try {
      await navigator.clipboard.writeText(
        `To: ${to}\nSubject: ${subject}\n\n${body}`,
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <TopPopupShell onBackdropClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Email to ${supplier.name}`}
        className="w-full max-w-md rounded-2xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <h3 className="text-base font-bold">
            Email — {supplier.name}
          </h3>
          <button
            type="button"
            aria-label="Close email"
            onClick={onClose}
            className="-mr-2 -mt-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl leading-none"
            style={{ color: "var(--dim)" }}
          >
            ✕
          </button>
        </div>
        <p className="mb-3 text-sm text-[var(--dim)]">
          A short message to {supplier.name} — no order list in
          it. To place an order, use the Order email button in
          the Suppliers section of Inventory Checks, which
          includes their items and quantities.
        </p>
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
            To
            <input
              type="email"
              value={to}
              aria-label={`Email recipient for ${supplier.name}`}
              onChange={(e) => {
                setTo(e.target.value);
                setSendWarn(false);
              }}
              className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
              autoComplete="off"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
            Subject
            <input
              value={subject}
              aria-label={`Email subject for ${supplier.name}`}
              onChange={(e) => setSubject(e.target.value)}
              className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
              autoComplete="off"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-xs font-semibold text-[var(--dim)]">
            Message
            <textarea
              value={body}
              aria-label={`Email message for ${supplier.name}`}
              onChange={(e) => setBody(e.target.value)}
              rows={8}
              className="rounded-lg border px-2 py-1.5 text-sm font-normal text-[var(--text)]"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {/* The share-sheet send — the 226 connection (see
              ShareSheetEmailButton): the sheet's Mail button
              opens the mail composer with this message in it.
              An empty recipient warns instead of sending, as
              the mailto version did. */}
          <ShareSheetEmailButton
            to={to}
            subject={subject}
            body={body}
            mailto={mailto}
            label="Open in email app"
            blocked={to.trim() === ""}
            onBlocked={() => setSendWarn(true)}
          />
          <button
            type="button"
            className="rounded-full px-4 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
            onClick={() => void copyText()}
          >
            Copy email text
          </button>
          {copied && (
            <span className="text-sm font-bold text-[var(--ok-text)]">
              Copied ✓
            </span>
          )}
        </div>
        {sendWarn && (
          <p
            role="alert"
            className="mt-2 text-sm font-semibold text-[var(--red)]"
          >
            The recipient (To) field is empty — add the email
            address to send to first.
          </p>
        )}
      </div>
    </TopPopupShell>
  );
}

/** The Suppliers & Orders tab for a non-requisition business
    (Derek, 2026-12-10): owns the LESSER email target — each
    supplier card's Email button names its supplier here, and
    the short email composer (SupplierSimpleEmailPopup)
    renders over the tab. The order-specific email used to
    live here; it moved to the Inventory Checks tab's
    Suppliers section, where ordering follows the check, so
    this tab no longer carries an order section or an Orders
    email header button for these businesses. */
function SuppliersWithOrderEmail({
  business,
  items,
}: {
  business: BitBusiness;
  items: BitItem[];
}) {
  const [emailTarget, setEmailTarget] =
    useState<BitSupplierProfile | null>(null);
  return (
    <>
      <SuppliersTab
        business={business}
        items={items}
        onSupplierEmail={(s) => setEmailTarget(s)}
      />
      {emailTarget && (
        <SupplierSimpleEmailPopup
          business={business}
          supplier={emailTarget}
          onClose={() => setEmailTarget(null)}
        />
      )}
    </>
  );
}

function SuppliersTab({
  business,
  items,
  orderSection,
  headerAction,
  onSupplierEmail,
}: {
  business: BitBusiness;
  items: BitItem[];
  /** The ordering workflow folded in from the old Orders
      tab (Derek, 2026-12-07): Requisitions for a requisition
      business — rendered below the supplier profiles, above
      Orders & deliveries. Non-requisition businesses pass
      nothing since the order email moved to the Inventory
      Checks tab's Suppliers section (Derek, 2026-12-10). */
  orderSection?: ReactNode;
  /** An extra header button rendered to the LEFT of Add
      supplier. Nothing passes one anymore — the Orders email
      header button left with the order email's move to
      Inventory Checks (Derek, 2026-12-10) — the slot stays
      for symmetry with the header row's layout. */
  headerAction?: ReactNode;
  /** When set (non-requisition businesses only), every
      supplier profile card carries its own Email button
      (Derek, 2026-12-10): a supplier WITH an email on their
      profile is handed to this callback, which opens the
      LESSER email composer — a short general message, no
      order list (the order-specific email lives in the
      Inventory Checks tab's Suppliers section); a supplier
      WITHOUT one gets this tab's own prompt to add the
      address to their profile first. Requisition businesses
      pass nothing and get no buttons. */
  onSupplierEmail?: (supplier: BitSupplierProfile) => void;
}) {
  const queryClient = useQueryClient();
  const suppliersQuery = useQuery({
    queryKey: ["bit-suppliers", business.id],
    queryFn: async () =>
      await api.getBitSuppliers({ businessId: business.id }),
  });
  const data = suppliersQuery.data;
  const suppliers = data?.suppliers ?? [];
  const orders = data?.orders ?? [];
  const invalidateSuppliers = () => {
    void queryClient.invalidateQueries({ queryKey: ["bit-suppliers"] });
    void queryClient.invalidateQueries({ queryKey: ["bit"] });
  };

  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  // The supplier whose Order email button was tapped while
  // their profile has no email address on file (Derek,
  // 2026-12-10): they get a prompt to add the address to the
  // profile first, never a composer with nowhere to send.
  const [emailPromptSupplier, setEmailPromptSupplier] =
    useState<BitSupplierProfile | null>(null);
  const supplierFormRef = useRef<HTMLFormElement | null>(null);

  // ---- Supplier profile form ----
  const emptySupplierForm = {
    name: "",
    contactName: "",
    email: "",
    phone: "",
    website: "",
    notes: "",
  };
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<number | null>(
    null,
  );
  const [supplierForm, setSupplierForm] = useState(emptySupplierForm);
  const [supplierError, setSupplierError] = useState<string | null>(null);
  const saveSupplier = useMutation({
    mutationFn: async () =>
      await api.saveBitSupplier({
        businessId: business.id,
        id: editingSupplierId,
        name: supplierForm.name,
        contactName: supplierForm.contactName.trim()
          ? supplierForm.contactName
          : null,
        email: supplierForm.email.trim() ? supplierForm.email : null,
        phone: supplierForm.phone.trim() ? supplierForm.phone : null,
        website: supplierForm.website.trim() ? supplierForm.website : null,
        notes: supplierForm.notes.trim() ? supplierForm.notes : null,
        // The lead-time field was removed from this form (Derek,
        // 2026-12-07); an edit passes the stored value back
        // unchanged so saving other fields never wipes it.
        leadTimeDays:
          editingSupplierId != null
            ? (suppliers.find((s) => s.id === editingSupplierId)
                ?.leadTimeDays ?? null)
            : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setSupplierFormOpen(false);
        setEditingSupplierId(null);
        setSupplierForm(emptySupplierForm);
        setSupplierError(null);
        invalidateSuppliers();
      } else {
        setSupplierError(res.error ?? "That supplier couldn't be saved.");
      }
    },
    onError: () =>
      setSupplierError("That supplier couldn't be saved. Try again."),
  });
  const addSuggested = useMutation({
    mutationFn: async (name: string) =>
      await api.saveBitSupplier({
        businessId: business.id,
        id: null,
        name,
      }),
    onSuccess: (res) => {
      if (res.ok) invalidateSuppliers();
      else
        setSupplierError(res.error ?? "That supplier couldn't be added.");
    },
    onError: () => setSupplierError("That supplier couldn't be added."),
  });
  const deleteSupplier = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteBitSupplier({ businessId: business.id, id }),
    onSuccess: () => invalidateSuppliers(),
    onError: () => setSupplierError("That supplier couldn't be removed."),
  });

  /** Opens the supplier form in edit mode for this profile,
      scrolled into view (the form renders under the header,
      above the cards) — shared by the card's Edit button and
      the no-email prompt's "Add email address". */
  const openEditSupplier = (s: BitSupplierProfile) => {
    setEditingSupplierId(s.id);
    setSupplierError(null);
    setSupplierForm({
      name: s.name,
      contactName: s.contactName ?? "",
      email: s.email ?? "",
      phone: s.phone ?? "",
      website: s.website ?? "",
      notes: s.notes ?? "",
    });
    setSupplierFormOpen(true);
    requestAnimationFrame(() => {
      supplierFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  // ---- Order form ----
  const emptyOrderForm = {
    supplierKey: "custom",
    customName: "",
    orderDate: todayKeyInZone(),
    expectedDate: "",
    deliveredDate: "",
    status: "ordered" as BitSupplierOrderRow["status"],
    total: "",
    notes: "",
  };
  const [orderFormOpen, setOrderFormOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [orderForm, setOrderForm] = useState(emptyOrderForm);
  const [orderError, setOrderError] = useState<string | null>(null);
  const saveOrder = useMutation({
    mutationFn: async (input: {
      id: number | null;
      supplierId: number | null;
      supplierName: string;
      orderDate: string;
      expectedDate: string | null;
      deliveredDate: string | null;
      status: BitSupplierOrderRow["status"];
      total: number | null;
      notes: string | null;
    }) => await api.saveBitSupplierOrder({ businessId: business.id, ...input }),
    onSuccess: (res) => {
      if (res.ok) {
        setOrderFormOpen(false);
        setEditingOrderId(null);
        setOrderForm({
          ...emptyOrderForm,
          supplierKey:
            suppliers.length > 0 ? String(suppliers[0]?.id ?? "custom") : "custom",
        });
        setOrderError(null);
        invalidateSuppliers();
      } else {
        setOrderError(res.error ?? "That order couldn't be saved.");
      }
    },
    onError: () => setOrderError("That order couldn't be saved. Try again."),
  });
  const deleteOrder = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteBitSupplierOrder({ businessId: business.id, id }),
    onSuccess: () => invalidateSuppliers(),
    onError: () => setOrderError("That order couldn't be deleted."),
  });

  const openNewOrder = () => {
    setEditingOrderId(null);
    setOrderError(null);
    setOrderForm({
      ...emptyOrderForm,
      supplierKey:
        suppliers.length > 0 ? String(suppliers[0]?.id ?? "custom") : "custom",
    });
    setOrderFormOpen(true);
  };
  const openEditOrder = (o: BitSupplierOrderRow) => {
    setEditingOrderId(o.id);
    setOrderError(null);
    setOrderForm({
      supplierKey: o.supplierId != null ? String(o.supplierId) : "custom",
      customName: o.supplierId != null ? "" : o.supplierName,
      orderDate: o.orderDate,
      expectedDate: o.expectedDate ?? "",
      deliveredDate: o.deliveredDate ?? "",
      status: o.status,
      total: o.total != null ? String(o.total) : "",
      notes: o.notes ?? "",
    });
    setOrderFormOpen(true);
  };
  const submitOrder = () => {
    const pick = resolveSupplierPick(
      suppliers,
      orderForm.supplierKey,
      orderForm.customName,
    );
    if (!pick.supplierName) {
      setOrderError("Name the supplier for this order.");
      return;
    }
    if (!orderForm.orderDate) {
      setOrderError("Pick the date the order was placed.");
      return;
    }
    const total =
      orderForm.total.trim() === "" ? null : Number(orderForm.total);
    if (total != null && (Number.isNaN(total) || total < 0)) {
      setOrderError("The order total needs to be a number, or left blank.");
      return;
    }
    saveOrder.mutate({
      id: editingOrderId,
      supplierId: pick.supplierId,
      supplierName: pick.supplierName,
      orderDate: orderForm.orderDate,
      expectedDate: orderForm.expectedDate || null,
      deliveredDate: orderForm.deliveredDate || null,
      status: orderForm.status,
      total,
      notes: orderForm.notes.trim() ? orderForm.notes : null,
    });
  };

  const today = todayKeyInZone();
  const itemsBySupplier = new Map<string, number>();
  for (const it of items) {
    const name = it.supplier?.trim().toLowerCase();
    if (name) itemsBySupplier.set(name, (itemsBySupplier.get(name) ?? 0) + 1);
  }

  return (
    <div className="flex flex-col gap-3 pt-3">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 items-center gap-2">
          {headerAction}
          <button
            type="button"
            onClick={() => {
              setEditingSupplierId(null);
              setSupplierForm(emptySupplierForm);
              setSupplierError(null);
              setSupplierFormOpen((v) => !v);
            }}
            className="flex-1 rounded-full px-4 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {supplierFormOpen && editingSupplierId == null
              ? "Close"
              : "Add supplier"}
          </button>
        </div>
      </div>

      {suppliersQuery.isPending && (
        <p className="py-4 text-center text-sm text-[var(--dim)]">
          Loading suppliers…
        </p>
      )}
      {suppliersQuery.isError && (
        <p role="alert" className="text-sm font-semibold text-[var(--red)]">
          Suppliers couldn&rsquo;t load. Please try again.
        </p>
      )}

      {/* The add / edit supplier form renders here, directly
          under the header (Derek, 2026-12-07). The supplier
          suggestions live inside this form, under the Add
          supplier button — not on the page itself (Derek,
          2026-12-07). */}
      {supplierFormOpen && (
        <form
          ref={supplierFormRef}
          aria-label={
            editingSupplierId == null ? "Add supplier" : "Edit supplier"
          }
          className="rounded-3xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!supplierForm.name.trim()) {
              setSupplierError("Give the supplier a name.");
              return;
            }
            saveSupplier.mutate();
          }}
        >
          <h4 className="text-base font-bold">
            {editingSupplierId == null ? "Add supplier" : "Edit supplier"}
          </h4>
          {/* Suggestions (Derek, 2026-12-07): supplier names
              already on inventory items but not on file yet are
              offered here, inside the Add supplier form — one
              tap adds one. They no longer sit on the page. */}
          {editingSupplierId == null &&
            data &&
            data.suggestedNames.length > 0 && (
              <div className="mt-2">
                <p className="text-sm font-bold">
                  Named on your items, not on file yet
                </p>
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  These suppliers already appear on inventory items. Add
                  one to start keeping its orders, prices and sale scans
                  here.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {data.suggestedNames.map((name) => (
                    <button
                      key={name}
                      type="button"
                      disabled={addSuggested.isPending}
                      onClick={() => addSuggested.mutate(name)}
                      className="rounded-full px-3 py-1.5 text-sm font-bold disabled:opacity-60"
                      style={{
                        backgroundColor: "var(--surface-alt)",
                        color: "var(--text)",
                      }}
                    >
                      + {name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          <label className={supplierLabelClass} htmlFor="supplier-name">
            Supplier name
          </label>
          <input
            {...FIELDS.saveBitSupplier.name}
            id="supplier-name"
            value={supplierForm.name}
            onChange={(e) =>
              setSupplierForm({ ...supplierForm, name: e.target.value })
            }
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          <label className={supplierLabelClass} htmlFor="supplier-contact">
            Contact name (optional)
          </label>
          <input
            {...FIELDS.saveBitSupplier.contactName}
            id="supplier-contact"
            value={supplierForm.contactName}
            onChange={(e) =>
              setSupplierForm({
                ...supplierForm,
                contactName: e.target.value,
              })
            }
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={supplierLabelClass} htmlFor="supplier-email">
                Email (optional)
              </label>
              <input
                {...FIELDS.saveBitSupplier.email}
                id="supplier-email"
                type="email"
                value={supplierForm.email}
                onChange={(e) =>
                  setSupplierForm({ ...supplierForm, email: e.target.value })
                }
                className={supplierInputClass}
                style={supplierInputStyle}
              />
            </div>
            <div>
              <label className={supplierLabelClass} htmlFor="supplier-phone">
                Phone (optional)
              </label>
              <input
                {...FIELDS.saveBitSupplier.phone}
                id="supplier-phone"
                type="tel"
                value={supplierForm.phone}
                onChange={(e) =>
                  setSupplierForm({ ...supplierForm, phone: e.target.value })
                }
                className={supplierInputClass}
                style={supplierInputStyle}
              />
            </div>
          </div>
          <label className={supplierLabelClass} htmlFor="supplier-website">
            Website (optional)
          </label>
          <input
            {...FIELDS.saveBitSupplier.website}
            id="supplier-website"
            value={supplierForm.website}
            onChange={(e) =>
              setSupplierForm({ ...supplierForm, website: e.target.value })
            }
            className={supplierInputClass}
            style={supplierInputStyle}
          />
          <label className={supplierLabelClass} htmlFor="supplier-notes">
            Notes (optional)
          </label>
          <textarea
            {...FIELDS.saveBitSupplier.notes}
            id="supplier-notes"
            value={supplierForm.notes}
            onChange={(e) =>
              setSupplierForm({ ...supplierForm, notes: e.target.value })
            }
            className={supplierInputClass}
            style={supplierInputStyle}
            rows={2}
          />
          {supplierError && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-[var(--red)]"
            >
              {supplierError}
            </p>
          )}
          <button
            type="submit"
            disabled={saveSupplier.isPending}
            className="mt-3 w-full rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {saveSupplier.isPending
              ? "Saving…"
              : editingSupplierId == null
                ? "Add supplier"
                : "Save supplier"}
          </button>
        </form>
      )}
      {!supplierFormOpen && supplierError && (
        <p role="alert" className="text-sm font-semibold text-[var(--red)]">
          {supplierError}
        </p>
      )}

      {/* The suggestions no longer render on the page: they
          live inside the Add supplier form above (Derek,
          2026-12-07). */}

      {data && suppliers.length === 0 && data.suggestedNames.length === 0 && (
        <div
          className="rounded-3xl border p-4 text-center"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <p className="text-base font-bold">No suppliers on file yet</p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Add the suppliers this business orders from, then keep their
            order dates, delivery dates, price changes and sale scans
            here.
          </p>
        </div>
      )}

      {suppliers.map((s) => {
        const itemCount =
          itemsBySupplier.get(s.name.trim().toLowerCase()) ?? 0;
        const supplierOrders = orders.filter(
          (o) => o.supplierId === s.id || o.supplierName === s.name,
        );
        const openOrders = supplierOrders.filter(
          (o) => o.status === "ordered" || o.status === "in_transit",
        ).length;
        const lastOrder = supplierOrders[0];
        return (
          <section
            key={s.id}
            aria-label={`Supplier ${s.name}`}
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-base font-bold">{s.name}</h4>
                <p className="text-sm text-[var(--dim)]">
                  {itemCount} item{itemCount === 1 ? "" : "s"} supplied
                  {s.leadTimeDays != null
                    ? ` · usually ${s.leadTimeDays} day${s.leadTimeDays === 1 ? "" : "s"} lead time`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  aria-label={`Edit ${s.name}`}
                  onClick={() => openEditSupplier(s)}
                  className="rounded-full px-3 py-1.5 text-xs font-bold"
                  style={{
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--text)",
                  }}
                >
                  Edit
                </button>
                <SupplierDeleteButton
                  label={`Delete supplier ${s.name}`}
                  confirmKey={`supplier:${s.id}`}
                  armedKey={confirmKey}
                  onArm={setConfirmKey}
                  onDelete={() => deleteSupplier.mutate(s.id)}
                  pending={deleteSupplier.isPending}
                />
              </div>
            </div>
            {(s.contactName || s.email || s.phone) && (
              <p className="mt-1 text-sm">
                {[s.contactName, s.email, s.phone]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            {s.website && (
              <p className="mt-0.5 text-sm">
                <a
                  href={
                    s.website.startsWith("http")
                      ? s.website
                      : `https://${s.website}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold underline"
                  style={{ color: "var(--accent)" }}
                >
                  {s.website}
                </a>
              </p>
            )}
            {s.notes && <p className="mt-1 text-sm">{s.notes}</p>}
            <p className="mt-2 text-xs text-[var(--dim)]">
              {supplierOrders.length} order
              {supplierOrders.length === 1 ? "" : "s"} on record
              {openOrders > 0 ? ` · ${openOrders} open` : ""}
              {lastOrder
                ? ` · last ordered ${formatExpiryDate(lastOrder.orderDate)}`
                : ""}
            </p>
            {onSupplierEmail && (
              <button
                type="button"
                aria-label={`Email ${s.name}`}
                onClick={() => {
                  if (s.email?.trim()) onSupplierEmail(s);
                  else setEmailPromptSupplier(s);
                }}
                className="mt-3 w-full rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--surface-alt)",
                  color: "var(--text)",
                }}
              >
                Email
              </button>
            )}
          </section>
        );
      })}

      {/* No-email prompt (Derek, 2026-12-10): a supplier whose
          profile has no email address gets this clean prompt —
          never a composer with nowhere to send. "Add email
          address" opens that supplier's profile in the edit
          form above; once the address is saved, their Email
          button opens the short-message composer. */}
      {emailPromptSupplier && (
        <TopPopupShell
          zIndex={60}
          onBackdropClick={() => setEmailPromptSupplier(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`No email address for ${emailPromptSupplier.name}`}
            className="w-full max-w-md rounded-2xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">No email address yet</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {emailPromptSupplier.name} doesn&rsquo;t have an email
              address on their profile yet, so there&rsquo;s nowhere to
              send them an email. Add one to the profile and this
              button will open a short message addressed to them.
              (For an order, the Order email button in the
              Suppliers section of Inventory Checks uses the same
              address and includes their order list.)
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--surface-alt)",
                  color: "var(--text)",
                }}
                onClick={() => setEmailPromptSupplier(null)}
              >
                Not now
              </button>
              <button
                type="button"
                className="rounded-full px-4 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
                onClick={() => {
                  const s = emailPromptSupplier;
                  setEmailPromptSupplier(null);
                  openEditSupplier(s);
                }}
              >
                Add email address
              </button>
            </div>
          </div>
        </TopPopupShell>
      )}

      {/* ---- Place an order (the folded-in Orders tab) ----
          The ordering workflow itself, between the supplier
          profiles above and the order record below: for a
          requisition business it is the Requisitions list and
          its saved forms. For every other business nothing
          renders here anymore — their ordering workflow (the
          need-ordering list and the order email composer)
          moved to the Inventory Checks tab's Suppliers
          section (Derek, 2026-12-10). */}
      {orderSection}

      {/* ---- Orders ---- */}
      <section
        aria-label="Supplier orders"
        className="rounded-3xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-base font-bold">Orders &amp; deliveries</h4>
          <button
            type="button"
            onClick={() => {
              if (orderFormOpen && editingOrderId == null) {
                setOrderFormOpen(false);
              } else {
                openNewOrder();
              }
            }}
            className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
          >
            {orderFormOpen && editingOrderId == null ? "Close" : "Log order"}
          </button>
        </div>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          When each order went in, when it was due, and when it actually
          arrived.
        </p>
        {orderFormOpen && (
          <form
            aria-label={editingOrderId == null ? "Log order" : "Edit order"}
            className="mt-2 rounded-2xl p-3"
            style={{ backgroundColor: "var(--surface-alt)" }}
            onSubmit={(e) => {
              e.preventDefault();
              submitOrder();
            }}
          >
            <SupplierPicker
              idPrefix="order"
              suppliers={suppliers}
              value={orderForm.supplierKey}
              customName={orderForm.customName}
              onChange={(key) =>
                setOrderForm({ ...orderForm, supplierKey: key })
              }
              onCustomNameChange={(name) =>
                setOrderForm({ ...orderForm, customName: name })
              }
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={supplierLabelClass} htmlFor="order-date">
                  Order date
                </label>
                <input
                  {...FIELDS.saveBitSupplierOrder.orderDate}
                  id="order-date"
                  type="date"
                  value={orderForm.orderDate}
                  onChange={(e) =>
                    setOrderForm({ ...orderForm, orderDate: e.target.value })
                  }
                  className={supplierInputClass}
                  style={supplierInputStyle}
                />
              </div>
              <div>
                <label className={supplierLabelClass} htmlFor="order-status">
                  Status
                </label>
                <select
                  id="order-status"
                  value={orderForm.status}
                  onChange={(e) =>
                    setOrderForm({
                      ...orderForm,
                      status: e.target.value as BitSupplierOrderRow["status"],
                    })
                  }
                  className={supplierInputClass}
                  style={supplierInputStyle}
                >
                  {(
                    Object.keys(
                      SUPPLIER_ORDER_STATUS_LABELS,
                    ) as BitSupplierOrderRow["status"][]
                  ).map((st) => (
                    <option key={st} value={st}>
                      {SUPPLIER_ORDER_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={supplierLabelClass} htmlFor="order-expected">
                  Expected delivery (optional)
                </label>
                <input
                  {...FIELDS.saveBitSupplierOrder.expectedDate}
                  id="order-expected"
                  type="date"
                  value={orderForm.expectedDate}
                  onChange={(e) =>
                    setOrderForm({
                      ...orderForm,
                      expectedDate: e.target.value,
                    })
                  }
                  className={supplierInputClass}
                  style={supplierInputStyle}
                />
              </div>
              <div>
                <label
                  className={supplierLabelClass}
                  htmlFor="order-delivered"
                >
                  Delivered on (optional)
                </label>
                <input
                  {...FIELDS.saveBitSupplierOrder.deliveredDate}
                  id="order-delivered"
                  type="date"
                  value={orderForm.deliveredDate}
                  onChange={(e) =>
                    setOrderForm({
                      ...orderForm,
                      deliveredDate: e.target.value,
                    })
                  }
                  className={supplierInputClass}
                  style={supplierInputStyle}
                />
              </div>
            </div>
            <label className={supplierLabelClass} htmlFor="order-total">
              Order total (optional)
            </label>
            <input
              {...FIELDS.saveBitSupplierOrder.total}
              id="order-total"
              type="text"
              inputMode="decimal"
              value={orderForm.total}
              onChange={(e) =>
                setOrderForm({ ...orderForm, total: e.target.value })
              }
              className={supplierInputClass}
              style={supplierInputStyle}
            />
            <label className={supplierLabelClass} htmlFor="order-notes">
              Notes (optional)
            </label>
            <input
              {...FIELDS.saveBitSupplierOrder.notes}
              id="order-notes"
              value={orderForm.notes}
              onChange={(e) =>
                setOrderForm({ ...orderForm, notes: e.target.value })
              }
              className={supplierInputClass}
              style={supplierInputStyle}
            />
            {orderError && (
              <p
                role="alert"
                className="mt-2 text-sm font-semibold text-[var(--red)]"
              >
                {orderError}
              </p>
            )}
            <button
              type="submit"
              disabled={saveOrder.isPending}
              className="mt-3 w-full rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {saveOrder.isPending
                ? "Saving…"
                : editingOrderId == null
                  ? "Log order"
                  : "Save order"}
            </button>
          </form>
        )}
        {!orderFormOpen && orderError && (
          <p
            role="alert"
            className="mt-2 text-sm font-semibold text-[var(--red)]"
          >
            {orderError}
          </p>
        )}
        {orders.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">
            No orders recorded yet.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col">
            {orders.map((o) => {
              const overdue =
                o.expectedDate != null &&
                o.expectedDate < today &&
                o.status !== "delivered" &&
                o.status !== "cancelled";
              const lateDelivery =
                o.deliveredDate != null &&
                o.expectedDate != null &&
                o.deliveredDate > o.expectedDate;
              return (
                <li
                  key={o.id}
                  className="border-b py-2.5 last:border-b-0"
                  style={{ borderColor: "var(--border)" }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-sm font-semibold">
                      {o.supplierName}
                      <span className="font-normal text-[var(--dim)]">
                        {" "}
                        · ordered {formatExpiryDate(o.orderDate)}
                      </span>
                    </p>
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold"
                      style={{
                        backgroundColor:
                          o.status === "delivered"
                            ? "var(--ok-soft, var(--surface-alt))"
                            : "var(--surface-alt)",
                        color:
                          o.status === "delivered"
                            ? "var(--ok-text)"
                            : "var(--text)",
                      }}
                    >
                      {SUPPLIER_ORDER_STATUS_LABELS[o.status]}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--dim)]">
                    {o.expectedDate
                      ? `Expected ${formatExpiryDate(o.expectedDate)}`
                      : "No expected date"}
                    {o.deliveredDate
                      ? ` · delivered ${formatExpiryDate(o.deliveredDate)}`
                      : ""}
                    {o.total != null ? ` · ${fmtMoney(o.total)}` : ""}
                    {overdue ? " · overdue" : ""}
                    {lateDelivery ? " · arrived late" : ""}
                  </p>
                  {o.notes && <p className="mt-0.5 text-sm">{o.notes}</p>}
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {o.status !== "delivered" && o.status !== "cancelled" && (
                      <button
                        type="button"
                        aria-label={`Mark the ${o.supplierName} order from ${o.orderDate} delivered`}
                        disabled={saveOrder.isPending}
                        onClick={() =>
                          saveOrder.mutate({
                            id: o.id,
                            supplierId: o.supplierId,
                            supplierName: o.supplierName,
                            orderDate: o.orderDate,
                            expectedDate: o.expectedDate,
                            deliveredDate: o.deliveredDate ?? today,
                            status: "delivered",
                            total: o.total,
                            notes: o.notes,
                          })
                        }
                        className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                        style={{
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-text)",
                        }}
                      >
                        Mark delivered
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Edit the ${o.supplierName} order from ${o.orderDate}`}
                      onClick={() => openEditOrder(o)}
                      className="rounded-full px-3 py-1.5 text-xs font-bold"
                      style={{
                        backgroundColor: "var(--surface-alt)",
                        color: "var(--text)",
                      }}
                    >
                      Edit
                    </button>
                    <SupplierDeleteButton
                      label={`Delete the ${o.supplierName} order from ${o.orderDate}`}
                      confirmKey={`order:${o.id}`}
                      armedKey={confirmKey}
                      onArm={setConfirmKey}
                      onDelete={() => deleteOrder.mutate(o.id)}
                      pending={deleteOrder.isPending}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {data && (
        <SupplierPricesSection
          business={business}
          suppliers={suppliers}
          prices={data.prices}
          items={items}
        />
      )}
      {data && (
        <SupplierSaleScansSection
          business={business}
          suppliers={suppliers}
          saleScans={data.saleScans}
          items={items}
        />
      )}
    </div>
  );
}

/**
 * An uploaded SOG document, shown in place (Derek, 2026-11-19):
 * a PDF renders with the app's PDF viewer, a photo as an image,
 * and any other accepted file (plain text) as a plain link to
 * the stored file. Used where the SOG is followed from — the
 * Inventory Checks calendar and the business's Settings
 * Specifics.
 */
function SogDocumentView({
  sog,
}: {
  sog: NonNullable<BitBusiness["sog"]>;
}) {
  if (!sog.url) {
    return (
      <p className="text-sm text-[var(--dim)]">
        The uploaded SOG couldn't be opened. Try uploading it again
        from Settings.
      </p>
    );
  }
  if (sog.mimeType === "application/pdf") {
    return (
      <PdfViewer
        src={sog.url}
        ariaLabel={`Uploaded SOG ${sog.name}`}
        className="w-full rounded-lg border"
        style={{ borderColor: "var(--border)", height: 420 }}
      />
    );
  }
  if (sog.mimeType?.startsWith("image/")) {
    return (
      <img
        src={sog.url}
        alt={`Uploaded SOG ${sog.name}`}
        loading="lazy"
        decoding="async"
        className="max-h-[420px] w-full rounded-lg border object-contain"
        style={{ borderColor: "var(--border)" }}
      />
    );
  }
  return (
    <a
      href={sog.url}
      target="_blank"
      rel="noreferrer"
      className="text-sm font-bold underline"
      style={{ color: "var(--accent)" }}
    >
      Open {sog.name}
    </a>
  );
}

// ---- Business profiles (Derek, 2026-12-07) ----------------------
// The Business page's second tab: researched business setups.
// Each curated profile (BIT_CURATED_PROFILES in bitPacks.ts)
// applies in one tap through the same completeBitSetup path the
// setup wizard finishes with: add-only, it creates the business
// alongside the existing ones and the pick switches to it.
// The curated list is EMPTY in the bare app (Derek, 2026-12-11):
// Ed's Real Scoop and the two Mimico restaurant samples that
// used to be offered here are specific to Derek's own copy, so
// a fresh install offers no ready-made real businesses — the
// generic templates and the prospect intake are the starting
// points. Independent Restaurant is one generic business type;
// its card hands over to the setup questions, where that type
// is one of the choices.
function CuratedProfileCard({
  profile,
  businesses,
  activeBusinessId,
  onPick,
}: {
  profile: BitCuratedProfile;
  businesses: BitBusinessSummary[];
  activeBusinessId: number;
  onPick: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const existing = businesses.find(
    (b) =>
      b.name.trim().toLowerCase() ===
      profile.businessName.toLowerCase(),
  );
  const [applyError, setApplyError] = useState<string | null>(null);
  const apply = useMutation({
    mutationFn: async () =>
      await api.completeBitSetup({
        businessType: profile.businessType,
        customType: null,
        name: profile.businessName,
        teamSize: null,
        shiftRotation: null,
        categories: profile.categories,
        freezers: profile.freezers,
        colors: { ...profile.colors },
        items: profile.items.map((t) => ({
          name: t[0],
          category: t[1],
          // The item keeps the profile's own area as its zone
          // (Smoke/prep area, Dish pit, Dipping Cabinet…);
          // categories remain the organizing concept — grouping
          // and check filters run off the category, not the zone.
          zone: t[2],
          onHand: t[3],
          unit: t[4],
          par: t[5],
          packSize: 1,
          supplier: t[7] ? t[7] : null,
          sku: t[8] ? t[8] : null,
          tags: [...t[9]],
          onList: true,
        })),
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
      onPick(result.businessId);
    },
    onError: (error) => {
      setApplyError(
        error instanceof Error
          ? error.message
          : "That didn't go through — try again.",
      );
    },
  });
  return (
    <section
      aria-label={`${profile.businessName} profile`}
      className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
    >
      <h3 className="text-base font-bold">{profile.businessName}</h3>
      <p className="pt-0.5 text-sm text-[var(--dim)]">
        {profile.businessType} · {profile.location}
      </p>
      <p className="pt-2 text-sm">{profile.about}</p>
      <ul className="flex list-disc flex-col gap-1 pt-2 pl-5 text-sm">
        {profile.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
      <p className="pt-3 text-xs font-bold tracking-wide text-[var(--dim)]">
        The setup
      </p>
      <p className="pt-1 text-sm">
        {profile.items.length} starter items in{" "}
        {profile.categories.length} categories:{" "}
        {profile.categories.join(" · ")}
      </p>
      <p className="pt-1 text-sm">
        Freezer checks on: {profile.freezers.join(", ")}. Areas:{" "}
        {profile.areas.join(", ")}.
      </p>
      <p className="pt-3 text-xs font-bold tracking-wide text-[var(--dim)]">
        Researched from
      </p>
      <ul className="flex flex-col gap-1 pt-1 text-sm">
        {profile.sources.map((s) => (
          <li key={s.url}>
            <a
              href={s.url}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[var(--accent)] underline"
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
      {existing ? (
        existing.id === activeBusinessId ? (
          <p className="pt-3 text-sm font-semibold">
            Added — you&rsquo;re working on this business.
          </p>
        ) : (
          <button
            type="button"
            className="mt-3 w-full rounded-2xl px-4 py-3 text-base font-bold disabled:opacity-60"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
            onClick={() => onPick(existing.id)}
          >
            Switch to {profile.businessName}
          </button>
        )
      ) : (
        <button
          type="button"
          className="mt-3 w-full rounded-2xl px-4 py-3 text-base font-bold disabled:opacity-60"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
          disabled={apply.isPending}
          onClick={() => {
            setApplyError(null);
            apply.mutate();
          }}
        >
          {apply.isPending
            ? "Adding…"
            : `Add ${profile.businessName} with this setup`}
        </button>
      )}
      {applyError && (
        <p role="alert" className="pt-2 text-sm font-semibold text-[var(--red)]">
          {applyError}
        </p>
      )}
    </section>
  );
}

function BusinessProfilesPanel({
  businesses,
  activeBusinessId,
  onPick,
  onAdd,
}: {
  businesses: BitBusinessSummary[];
  activeBusinessId: number;
  onPick: (id: number) => void;
  onAdd: () => void;
}) {
  const restaurantPack = PACKS_TYPED["Independent Restaurant"];
  return (
    <div className="flex flex-col gap-3">
      {/* Quick prospect intake (Derek, 2026-12-07): the short
          question set that builds a sample business from a
          prospect's own answers — it leads this tab because
          it's the fast path to showing a business their setup. */}
      <SampleIntakeCard onPick={onPick} />
      {BIT_CURATED_PROFILES.length > 0 && (
        <p className="text-sm text-[var(--dim)]">
          Researched setups, ready to apply. Applying one creates the
          business with its categories and starter stock — counts and
          pars are starting points to adjust after the first real
          count, and on the sample businesses they are placeholders,
          not the restaurant&rsquo;s real stock.
        </p>
      )}
      {BIT_CURATED_PROFILES.map((p) => (
        <CuratedProfileCard
          key={p.businessName}
          profile={p}
          businesses={businesses}
          activeBusinessId={activeBusinessId}
          onPick={onPick}
        />
      ))}
      <section
        aria-label="Independent Restaurant template"
        className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
      >
        <h3 className="text-base font-bold">Independent Restaurant</h3>
        <p className="pt-0.5 text-sm text-[var(--dim)]">
          New business type · for independent small restaurants
        </p>
        <p className="pt-2 text-sm">
          A generic starting template for a small independent
          restaurant — the categories most of these kitchens share,
          not tied to any one cuisine or any one real business. In
          setup, keep only the categories the place actually stocks.
        </p>
        <p className="pt-3 text-xs font-bold tracking-wide text-[var(--dim)]">
          The setup
        </p>
        <p className="pt-1 text-sm">
          {restaurantPack
            ? `${restaurantPack.items.length} starter items in ${Object.keys(restaurantPack.colors).length} categories: ${Object.keys(restaurantPack.colors).join(" · ")}`
            : ""}
        </p>
        <p className="pt-1 text-sm">
          {bitNeedsProfile("Independent Restaurant").note}
        </p>
        <button
          type="button"
          className="mt-3 w-full rounded-2xl px-4 py-3 text-base font-bold disabled:opacity-60"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
          onClick={onAdd}
        >
          Start setup with this type
        </button>
        <p className="pt-2 text-sm text-[var(--dim)]">
          Opens the setup questions — choose Independent Restaurant
          as the business type.
        </p>
      </section>
    </div>
  );
}

// ---- Business page: switch + nested specifics (Beta 0.37) ---------------
//
// ONE control in the BIT settings drawer: "Business: …". It opens
// the Business page, and everything specific to a business is
// changed from inside that business's own entry on the page —
// the nesting the user asked for (Beta 0.37, superseding the
// Beta 0.35 two-entry split, which itself replaced the Beta 0.33
// combined "Hall: …" entry):
//   - TFS is one entry; opening it reveals the hall pick INSIDE
//     it ("Change hall") — there is no separate Hall entry in the
//     drawer anymore. The Scoop has no halls, so it never shows
//     a hall pick; that separation stays TFS-specific.
//   - The same trend holds for the specifics each business's
//     template put in place: the active business's entry carries
//     a "Specifics" section with a Change option for each one —
//     name, team size and freezers (updateBitBusinessSpecifics),
//     categories (renameBitCategory / addBitGroup), and, for a
//     TFS hall, the requisition header's Division / D.O. /
//     Approver (updateBitRequisitionProfile).
// In the stored data each TFS hall is its own requisition
// business ("TFS station 226 Inventory"), so "TFS" as a business
// is the group of requisition businesses, and the hall pick
// chooses among them. Every other business stands alone as its
// own business, with no halls under it.

type BitBusinessSummary = BitState["businesses"][number];

/** The short name for the hall being worked on, shown inside the
    Business page's TFS entry: a requisition business (a TFS fire
    hall) reads as its station — "TFS station 226 Inventory" →
    "Station 226" — and any other business by its full name. */
function hallShortName(b: {
  name: string;
  usesRequisition: boolean;
}): string {
  if (b.usesRequisition) {
    const m = /\bstation\s+(\d+)\b/i.exec(b.name);
    if (m?.[1]) return `Station ${m[1]}`;
  }
  return b.name;
}

/** The name the settings drawer's Business entry shows for the
    business being worked on: a TFS hall belongs to the TFS
    business, so it reads "TFS"; any other business reads as its
    own name ("Ed's Real Scoop"). */
function businessShortName(b: {
  name: string;
  usesRequisition: boolean;
}): string {
  return b.usesRequisition ? "TFS" : b.name;
}

/**
 * One template specific's row inside a business's Specifics
 * section (Beta 0.37): the specific's name and current value,
 * with a Change button that swaps the row for its editor. The
 * editors themselves are rendered by BusinessSpecifics below and
 * passed in as children, shown only while this row is the one
 * being changed.
 */
function SpecificRow({
  label,
  value,
  editing,
  onChange,
  onDone,
  noChange,
  children,
}: {
  label: string;
  value: string;
  editing: boolean;
  onChange: () => void;
  onDone: () => void;
  /** True for a specific that has no Change option (the
      business type): the row then shows no button at all,
      rather than a button that does nothing. */
  noChange?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="block text-sm font-bold text-[var(--text)]">
            {label}
          </span>
          <span className="block truncate text-sm text-[var(--dim)]">
            {value}
          </span>
        </div>
        {!noChange && (
          <button
            type="button"
            aria-expanded={editing}
            onClick={() => (editing ? onDone() : onChange())}
            className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-bold text-[var(--text)]"
          >
            {editing ? "Done" : "Change"}
          </button>
        )}
      </div>
      {editing && <div className="pt-2.5">{children}</div>}
    </div>
  );
}

/** A labelled text field inside a Specifics editor. */
function SpecificField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="block pb-1 text-sm font-semibold text-[var(--text)]">
        {label}
      </span>
      {children}
    </label>
  );
}

const SPECIFIC_INPUT_CLASS =
  "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)]";

/**
 * The active business's template specifics, each with its own
 * Change option (Beta 0.37 — the user's "keep this trend with
 * the template": every specific the setup template put in place
 * is changeable from inside that business's own entry, not from
 * separate top-level controls). Rendered inside the Business
 * page, under the entry of the business being worked on — the
 * full profile is only loaded for the active business, so the
 * specifics live there; switching to a business brings its own
 * specifics with it.
 *
 * The specifics and their save paths:
 *   - Hall (TFS only): the hall radio list — picking one switches
 *     the active business to that hall (onPickHall).
 *   - Business name / Team size / Freezers:
 *     updateBitBusinessSpecifics (freezers only for food &
 *     beverage businesses — the only ones with freezer checks).
 *   - Categories: rename via renameBitCategory (items follow the
 *     new name), add via addBitGroup.
 *   - Division / D.O. / Approver (TFS only): the requisition
 *     header, via updateBitRequisitionProfile — the same fields
 *     the Requisition tab edits.
 *   - Shift rotation (TFS only): the anchor date and repeating
 *     shift pattern, via updateBitBusinessSpecifics — the same
 *     editor the setup questionnaire's rotation step uses,
 *     including its dropdown of preset rotations; the Checks
 *     calendar colours requisition days by it.
 *   - SOG (TFS only): the hall's uploaded standard operating
 *     guideline document (uploadBitSog / removeBitSog) — the
 *     Checks calendar's SOG link opens it so it can be followed.
 * Business type itself is not editable here: it drives the
 * business's needs profile and template, so it stays what setup
 * chose; it is shown for reference.
 */
function BusinessSpecifics({
  business,
  halls,
  onPickHall,
  onAddHall,
}: {
  business: BitBusiness;
  halls: BitBusinessSummary[];
  onPickHall: (id: number) => void;
  onAddHall: () => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeIsError, setNoticeIsError] = useState(false);
  // Editor drafts: seeded from the business when an editor opens
  // (never a standing copy of server data — each Change tap
  // re-seeds from the current business before showing its form).
  const [nameDraft, setNameDraft] = useState("");
  const [teamDraft, setTeamDraft] = useState("");
  const [freezersDraft, setFreezersDraft] = useState("");
  const [renameDrafts, setRenameDrafts] = useState<
    Record<string, string>
  >({});
  const [newCategory, setNewCategory] = useState("");
  const [divisionDraft, setDivisionDraft] = useState("");
  const [dutyDraft, setDutyDraft] = useState("");
  const [approverDraft, setApproverDraft] = useState("");
  const [rotationDraft, setRotationDraft] =
    useState<BitShiftRotation | null>(null);
  // The uploaded SOG opened for a look from its Specifics
  // editor (the same in-place view the Checks calendar uses).
  const [sogViewOpen, setSogViewOpen] = useState(false);

  const saved = (msg: string) => {
    setNotice(msg);
    setNoticeIsError(false);
    setEditing(null);
    void queryClient.invalidateQueries({ queryKey: ["bit"] });
  };
  const failed = (msg: string) => {
    setNotice(msg);
    setNoticeIsError(true);
  };

  const specifics = useMutation({
    mutationFn: async (args: {
      name?: string;
      teamSize?: string | null;
      freezers?: string[];
      shiftRotation?: BitShiftRotation | null;
    }) => await api.updateBitBusinessSpecifics({
      businessId: business.id,
      ...args,
    }),
    onSuccess: (res) => {
      if (res.ok) saved("Saved.");
      else failed(res.error ?? "That change couldn't be saved.");
    },
    onError: (e) =>
      failed(e instanceof Error ? e.message : "That change couldn't be saved."),
  });
  const renameCategory = useMutation({
    mutationFn: async (args: { from: string; to: string }) =>
      await api.renameBitCategory({
        businessId: business.id,
        from: args.from,
        to: args.to,
      }),
    onSuccess: () => saved("Category renamed."),
    onError: (e) =>
      failed(e instanceof Error ? e.message : "That rename couldn't be saved."),
  });
  const addCategory = useMutation({
    mutationFn: async (name: string) =>
      await api.addBitGroup({ businessId: business.id, name }),
    onSuccess: (res) => {
      if (res.ok) {
        setNewCategory("");
        saved("Category added.");
      } else {
        failed(res.error ?? "That category couldn't be added.");
      }
    },
    onError: (e) =>
      failed(e instanceof Error ? e.message : "That category couldn't be added."),
  });
  const reqProfile = useMutation({
    mutationFn: async () =>
      await api.updateBitRequisitionProfile({
        businessId: business.id,
        division: divisionDraft.trim() ? divisionDraft.trim() : null,
        dutyOfficerName: dutyDraft.trim() ? dutyDraft.trim() : null,
        approverName: approverDraft.trim() ? approverDraft.trim() : null,
      }),
    onSuccess: (res) => {
      if (res.ok) saved("Requisition header saved.");
      else failed(res.error ?? "That change couldn't be saved.");
    },
    onError: (e) =>
      failed(e instanceof Error ? e.message : "That change couldn't be saved."),
  });
  const sogUpload = useMutation({
    mutationFn: async (file: File) => {
      const encoded = await fileToBase64(file);
      return await api.uploadBitSog({
        businessId: business.id,
        fileName: file.name,
        mimeType: file.type || encoded.mimeType,
        dataBase64: encoded.dataBase64,
      });
    },
    onSuccess: (res) => {
      if (res.ok) saved("SOG uploaded.");
      else failed(res.error ?? "That SOG couldn't be uploaded.");
    },
    onError: (e) =>
      failed(e instanceof Error ? e.message : "That SOG couldn't be uploaded."),
  });
  const sogRemove = useMutation({
    mutationFn: async () =>
      await api.removeBitSog({ businessId: business.id }),
    onSuccess: (res) => {
      if (res.ok) saved("SOG removed.");
      else failed(res.error ?? "That SOG couldn't be removed.");
    },
    onError: (e) =>
      failed(e instanceof Error ? e.message : "That SOG couldn't be removed."),
  });

  const openEditor = (key: string) => {
    setNotice(null);
    if (key === "name") setNameDraft(business.name);
    if (key === "team") setTeamDraft(business.teamSize ?? "");
    if (key === "freezers") setFreezersDraft(business.freezers.join(", "));
    if (key === "categories") {
      setRenameDrafts(
        Object.fromEntries(business.categories.map((c) => [c, c])),
      );
      setNewCategory("");
    }
    if (key === "reqheader") {
      setDivisionDraft(business.division ?? "");
      setDutyDraft(business.dutyOfficerName ?? "");
      setApproverDraft(business.approverName ?? "");
    }
    if (key === "rotation")
      setRotationDraft(business.shiftRotation ?? null);
    setEditing(key);
  };

  const typeDisplay =
    business.type === "Other" && business.customType
      ? business.customType
      : business.type;
  const busy =
    specifics.isPending ||
    renameCategory.isPending ||
    addCategory.isPending ||
    reqProfile.isPending ||
    sogUpload.isPending ||
    sogRemove.isPending;

  return (
    <div className="flex flex-col gap-2 pt-3">
      <h3 className="text-base font-bold text-[var(--text)]">Specifics</h3>

      {business.usesRequisition && (
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="block text-sm font-bold text-[var(--text)]">
                Hall
              </span>
              <span className="block truncate text-sm text-[var(--dim)]">
                {hallShortName(business)}
              </span>
            </div>
            <button
              type="button"
              aria-expanded={editing === "hall"}
              onClick={() =>
                editing === "hall" ? setEditing(null) : openEditor("hall")
              }
              className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-bold text-[var(--text)]"
            >
              {editing === "hall" ? "Done" : "Change hall"}
            </button>
          </div>
          {editing === "hall" && (
            <div
              className="flex flex-col gap-2 pt-2.5"
              role="radiogroup"
              aria-label="Halls"
            >
              {halls.map((h) => {
                const active = h.id === business.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onPickHall(h.id)}
                    className="rounded-[var(--radius)] border-2 px-3 py-2.5 text-left"
                    style={
                      active
                        ? {
                            borderColor: "var(--accent)",
                            backgroundColor: "var(--accent-soft)",
                          }
                        : {
                            borderColor: "var(--border)",
                            backgroundColor: "var(--surface)",
                          }
                    }
                  >
                    <span className="block text-base font-bold text-[var(--text)]">
                      {h.name}
                    </span>
                    <span className="block pt-0.5 text-sm text-[var(--dim)]">
                      Fire hall · requisitions
                      {active ? " · You're working on this one" : ""}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onAddHall}
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-base font-semibold text-[var(--text)]"
              >
                Add another hall
              </button>
            </div>
          )}
        </div>
      )}

      {business.usesRequisition && (
        <SpecificRow
          label="Shift rotation"
          value={
            business.shiftRotation
              ? shiftRotationSummary(business.shiftRotation)
              : "Not set"
          }
          editing={editing === "rotation"}
          onChange={() => openEditor("rotation")}
          onDone={() => setEditing(null)}
        >
          <div className="flex flex-col gap-2">
            <ShiftRotationEditor
              value={rotationDraft}
              onChange={setRotationDraft}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                specifics.mutate({ shiftRotation: rotationDraft })
              }
              className="rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {specifics.isPending ? "Saving…" : "Save rotation"}
            </button>
          </div>
        </SpecificRow>
      )}

      {business.usesRequisition && (
        <SpecificRow
          label="SOG"
          value={business.sog ? business.sog.name : "None uploaded"}
          editing={editing === "sog"}
          onChange={() => openEditor("sog")}
          onDone={() => setEditing(null)}
        >
          <div className="flex flex-col gap-2">
            <p>
              <BitInfoTextButton
                ariaLabel="About the SOG upload"
                text="Upload this hall's SOG (standard operating guideline) so the crew can follow it: the SOG link on the Inventory Checks calendar opens the uploaded document. A PDF, a photo, or a plain-text file works."
              />
            </p>
            {business.sog && (
              <>
                <p className="text-sm text-[var(--text)]">
                  On file:{" "}
                  <span className="font-bold">{business.sog.name}</span>
                  {business.sog.uploadedAt
                    ? ` · Uploaded ${fmtDateDMY(business.sog.uploadedAt)}`
                    : ""}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-expanded={sogViewOpen}
                    onClick={() => setSogViewOpen((o) => !o)}
                    className="rounded-full px-4 py-2 text-sm font-bold"
                    style={{
                      backgroundColor: "var(--surface-alt)",
                      color: "var(--text)",
                    }}
                  >
                    {sogViewOpen ? "Hide SOG" : "View SOG"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => sogRemove.mutate()}
                    className="rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--red-soft)",
                      color: "var(--red)",
                    }}
                  >
                    {sogRemove.isPending ? "Removing…" : "Remove SOG"}
                  </button>
                </div>
                {sogViewOpen && <SogDocumentView sog={business.sog} />}
              </>
            )}
            <label
              className="inline-flex cursor-pointer items-center self-start rounded-full px-4 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {sogUpload.isPending
                ? "Uploading…"
                : business.sog
                  ? "Replace SOG"
                  : "Upload an SOG"}
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.txt,application/pdf,image/jpeg,image/png,text/plain"
                className="sr-only"
                aria-label="Upload an SOG document"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) sogUpload.mutate(f);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </SpecificRow>
      )}

      <SpecificRow
        label="Business name"
        value={business.name}
        editing={editing === "name"}
        onChange={() => openEditor("name")}
        onDone={() => setEditing(null)}
      >
        <div className="flex flex-col gap-2">
          <SpecificField label="Business name">
            <input
              {...FIELDS.updateBitBusinessSpecifics.name}
              aria-label="Business name"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className={SPECIFIC_INPUT_CLASS}
            />
          </SpecificField>
          {!nameDraft.trim() && (
            <p className="text-sm font-semibold text-[var(--red)]">
              Give the business a name first.
            </p>
          )}
          <button
            type="button"
            disabled={busy || !nameDraft.trim()}
            onClick={() => specifics.mutate({ name: nameDraft.trim() })}
            className="rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {specifics.isPending ? "Saving…" : "Save name"}
          </button>
        </div>
      </SpecificRow>

      <SpecificRow
        label="Business type"
        value={typeDisplay}
        editing={false}
        onChange={() => undefined}
        onDone={() => undefined}
        noChange
      />
      <p className="-mt-1 px-1">
        <BitInfoTextButton
          ariaLabel="About the business type"
          text="The type drives this business's template and features, so it stays what setup chose."
        />
      </p>

      <SpecificRow
        label="Team size"
        value={business.teamSize ?? "Not set"}
        editing={editing === "team"}
        onChange={() => openEditor("team")}
        onDone={() => setEditing(null)}
      >
        <div className="flex flex-col gap-2">
          <SpecificField label="Team size">
            <input
              {...FIELDS.updateBitBusinessSpecifics.teamSize}
              aria-label="Team size"
              value={teamDraft}
              onChange={(e) => setTeamDraft(e.target.value)}
              className={SPECIFIC_INPUT_CLASS}
            />
          </SpecificField>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              specifics.mutate({
                teamSize: teamDraft.trim() ? teamDraft.trim() : null,
              })
            }
            className="rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {specifics.isPending ? "Saving…" : "Save team size"}
          </button>
        </div>
      </SpecificRow>

      {isFoodAndBeverageType(business.type) && (
        <SpecificRow
          label="Freezers"
          value={
            business.freezers.length > 0
              ? business.freezers.join(", ")
              : "None"
          }
          editing={editing === "freezers"}
          onChange={() => openEditor("freezers")}
          onDone={() => setEditing(null)}
        >
          <div className="flex flex-col gap-2">
            <SpecificField label="Freezers, separated by commas">
              <input
                aria-label="Freezers, separated by commas"
                value={freezersDraft}
                onChange={(e) => setFreezersDraft(e.target.value)}
                className={SPECIFIC_INPUT_CLASS}
              />
            </SpecificField>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                specifics.mutate({
                  freezers: freezersDraft
                    .split(",")
                    .map((f) => f.trim())
                    .filter(Boolean),
                })
              }
              className="rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {specifics.isPending ? "Saving…" : "Save freezers"}
            </button>
          </div>
        </SpecificRow>
      )}

      <SpecificRow
        label="Categories"
        value={
          business.categories.length > 0
            ? business.categories.join(", ")
            : "None yet"
        }
        editing={editing === "categories"}
        onChange={() => openEditor("categories")}
        onDone={() => setEditing(null)}
      >
        <div className="flex flex-col gap-3">
          {business.categories.map((c) => (
            <div key={c} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <SpecificField label={`Rename ${c}`}>
                  <input
                    {...FIELDS.renameBitCategory.to}
                    aria-label={`Rename ${c}`}
                    value={renameDrafts[c] ?? c}
                    onChange={(e) =>
                      setRenameDrafts((d) => ({
                        ...d,
                        [c]: e.target.value,
                      }))
                    }
                    className={SPECIFIC_INPUT_CLASS}
                  />
                </SpecificField>
              </div>
              <button
                type="button"
                disabled={
                  busy ||
                  !(renameDrafts[c] ?? c).trim() ||
                  (renameDrafts[c] ?? c).trim() === c
                }
                onClick={() =>
                  renameCategory.mutate({
                    from: c,
                    to: (renameDrafts[c] ?? c).trim(),
                  })
                }
                className="shrink-0 rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                Rename
              </button>
            </div>
          ))}
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <SpecificField label="Add a category">
                <input
                  {...FIELDS.addBitGroup.name}
                  aria-label="Add a category"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className={SPECIFIC_INPUT_CLASS}
                />
              </SpecificField>
            </div>
            <button
              type="button"
              disabled={busy || !newCategory.trim()}
              onClick={() => addCategory.mutate(newCategory.trim())}
              className="shrink-0 rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              Add
            </button>
          </div>
        </div>
      </SpecificRow>

      {business.usesRequisition && (
        <SpecificRow
          label="Requisition header"
          value={[
            business.division,
            business.dutyOfficerName
              ? `D.O. ${business.dutyOfficerName}`
              : null,
            business.approverName
              ? `Approver ${business.approverName}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ") || "Not set"}
          editing={editing === "reqheader"}
          onChange={() => openEditor("reqheader")}
          onDone={() => setEditing(null)}
        >
          <div className="flex flex-col gap-2">
            <SpecificField label="Division">
              <input
                {...FIELDS.updateBitRequisitionProfile.division}
                aria-label="Division"
                value={divisionDraft}
                onChange={(e) => setDivisionDraft(e.target.value)}
                className={SPECIFIC_INPUT_CLASS}
              />
            </SpecificField>
            <SpecificField label="Duty Officer">
              <DutyOfficerNameField
                value={dutyDraft}
                onChange={setDutyDraft}
                names={business.dutyOfficerNames}
                fieldProps={FIELDS.updateBitRequisitionProfile.dutyOfficerName}
                inputClassName={SPECIFIC_INPUT_CLASS}
                ariaLabel="Duty Officer"
                placeholder=""
              />
            </SpecificField>
            <SpecificField label="Approver">
              <input
                {...FIELDS.updateBitRequisitionProfile.approverName}
                aria-label="Approver"
                value={approverDraft}
                onChange={(e) => setApproverDraft(e.target.value)}
                className={SPECIFIC_INPUT_CLASS}
              />
            </SpecificField>
            <button
              type="button"
              disabled={busy}
              onClick={() => reqProfile.mutate()}
              className="rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {reqProfile.isPending
                ? "Saving…"
                : "Save requisition header"}
            </button>
          </div>
        </SpecificRow>
      )}

      {notice && (
        <p
          className="px-1 text-sm font-semibold"
          style={{ color: noticeIsError ? "var(--red)" : "var(--accent)" }}
          role="status"
        >
          {notice}
        </p>
      )}
    </div>
  );
}

/**
 * The entry business pick (Derek, 2026-12-07): the page that
 * follows picking the BIT side, shown only when the user has
 * more than one business. It lists the businesses the same way
 * the Settings Business page does — TFS once, as a single
 * business (its pick lands on the hall last worked on, or the
 * first hall), plus every standalone business by name — and
 * tapping one makes it the business being worked on and lands
 * on Inventory Checks, the tab BIT opens on. Switching later
 * still lives in Settings, on the Business page.
 */
function EntryBusinessPicker({
  businesses,
  activeBusiness,
  lastHallId,
  onPick,
}: {
  businesses: BitBusinessSummary[];
  activeBusiness: BitBusiness;
  lastHallId: number | null;
  onPick: (id: number) => void;
}) {
  const halls = businesses.filter((b) => b.usesRequisition);
  const standalone = businesses.filter((b) => !b.usesRequisition);
  const activeId = activeBusiness.id;
  const activeIsHall = activeBusiness.usesRequisition;
  const rememberedHall =
    halls.find((b) => b.id === lastHallId) ?? halls[0] ?? null;
  const entries: {
    key: string;
    title: string;
    sub: string;
    isActive: boolean;
    targetId: number;
  }[] = [];
  if (halls.length > 0 && rememberedHall) {
    entries.push({
      key: "tfs",
      title: "TFS",
      sub: activeIsHall
        ? `Fire department · you're working on ${hallShortName(activeBusiness)}`
        : `Fire department · ${halls.length} hall${halls.length === 1 ? "" : "s"}`,
      isActive: activeIsHall,
      targetId: activeIsHall ? activeId : rememberedHall.id,
    });
  }
  for (const b of standalone) {
    entries.push({
      key: `business-${b.id}`,
      title: b.name,
      sub: b.isSample ? `${b.type} · Sample` : b.type,
      isActive: b.id === activeId,
      targetId: b.id,
    });
  }
  return (
    <div className="pt-4">
      <h2 className="text-xl font-bold">Choose your business</h2>
      <p className="pt-1 text-sm text-[var(--dim)]">
        You have more than one business — tap the one you&rsquo;re
        working on. You can switch any time in Settings, under
        Business.
      </p>
      <div className="flex flex-col gap-2 pt-4">
        {entries.map((e) => (
          <button
            key={e.key}
            type="button"
            onClick={() => onPick(e.targetId)}
            className="flex w-full items-center gap-3 rounded-3xl border-2 px-4 py-3 text-left"
            style={
              e.isActive
                ? {
                    borderColor: "var(--accent)",
                    backgroundColor: "var(--accent-soft)",
                  }
                : {
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }
            }
          >
            <BitIconChip
              tint={e.isActive ? "teal" : "blue"}
              kind="building"
              round
            />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-[var(--text)]">
                {e.title}
              </span>
              <span className="block pt-0.5 text-sm text-[var(--dim)]">
                {e.sub}
                {e.isActive ? " · You're working on this one" : ""}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The Business page (Beta 0.37): an in-flow page opened from the
 * "Business: …" entry in the BIT settings drawer — now the
 * drawer's ONLY business control. It lists the businesses as
 * entries: TFS once, as a single business, plus every standalone
 * business by name (Ed's Real Scoop). Tapping TFS opens its
 * entry, where the hall is changed ("Change hall" in its
 * Specifics) — picking a hall lands on that hall: the hall last
 * worked on when there is one (held by App as lastTfsHallId),
 * otherwise the first TFS hall. Tapping a standalone business
 * makes it the active one. Whichever business is being worked on
 * carries its Specifics section inside its own entry (see
 * BusinessSpecifics): every BIT tab (Inventory, Inventory
 * Checks, Requisition / Order Email) reads the active business's
 * state, so a pick repopulates the tabs. "Add another business"
 * hands over to the existing Add New Business setup flow.
 *
 * The page carries two tabs (Derek, 2026-12-07): this switch
 * list ("Your businesses"), and "Business profiles"
 * (BusinessProfilesPanel): the prospect intake and the generic
 * templates. The researched one-tap profiles that used to sit
 * there (Ed's Real Scoop and the Mimico restaurant samples)
 * were removed from the bare app on 2026-12-11 — they are
 * specific to Derek's own copy.
 */
function BusinessPicker({
  businesses,
  activeBusiness,
  lastHallId,
  onPick,
  onAdd,
}: {
  businesses: BitBusinessSummary[];
  activeBusiness: BitBusiness;
  lastHallId: number | null;
  /** Picks a business (or a TFS hall). With `stay`, the Business
      page stays open on the newly picked business so its own
      specifics show inside its entry; without it, the pick lands
      on the Inventory tab. */
  onPick: (id: number, opts?: { stay?: boolean }) => void;
  onAdd: () => void;
}) {
  const halls = businesses.filter((b) => b.usesRequisition);
  const standalone = businesses.filter((b) => !b.usesRequisition);
  const activeId = activeBusiness.id;
  const activeIsHall = activeBusiness.usesRequisition;
  const rememberedHall =
    halls.find((b) => b.id === lastHallId) ?? halls[0] ?? null;
  // Which entry is open: TFS starts open while a TFS hall is the
  // business being worked on, so the hall pick is right there;
  // tapping another entry's header opens it instead (switching to
  // that business when it isn't already the active one).
  const [openEntry, setOpenEntry] = useState<string | null>(
    activeIsHall ? "tfs" : `business-${activeId}`,
  );
  // The page's tabs (Derek, 2026-12-07): the business switch
  // list, and Business profiles — the researched setups
  // (BusinessProfilesPanel).
  const [pickerTab, setPickerTab] = useState<
    "businesses" | "profiles"
  >("businesses");
  const entries: {
    key: string;
    title: string;
    sub: string;
    isActive: boolean;
    targetId: number | null;
  }[] = [];
  if (halls.length > 0 && rememberedHall) {
    entries.push({
      key: "tfs",
      title: "TFS",
      sub: activeIsHall
        ? `Fire department · you're working on ${hallShortName(activeBusiness)}`
        : `Fire department · ${halls.length} hall${halls.length === 1 ? "" : "s"}`,
      isActive: activeIsHall,
      targetId: activeIsHall ? activeId : rememberedHall.id,
    });
  }
  for (const b of standalone) {
    entries.push({
      key: `business-${b.id}`,
      title: b.name,
      // A quick-intake sample is labelled as one in the list
      // (Derek, 2026-12-07), so it never reads as one of the
      // live businesses.
      sub: b.isSample ? `${b.type} · Sample` : b.type,
      isActive: b.id === activeId,
      targetId: b.id,
    });
  }
  return (
    <div className="pt-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Business</h2>
        {/* No Back button of its own (Derek, 2026-11-28): the
            Settings panel header's Back button above this page
            does the same job. */}
      </div>
      <div
        role="tablist"
        aria-label="Business page sections"
        className="flex flex-wrap gap-2 pt-3"
      >
        {(
          [
            ["businesses", "Your businesses"],
            ["profiles", "Business profiles"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={pickerTab === id}
            onClick={() => setPickerTab(id)}
            className="rounded-full px-4 py-2 text-sm font-bold"
            style={
              pickerTab === id
                ? {
                    backgroundColor: "var(--accent)",
                    color: "var(--accent-text)",
                  }
                : {
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--text)",
                  }
            }
          >
            {label}
          </button>
        ))}
      </div>
      {pickerTab === "profiles" ? (
        <div className="pt-3">
          <BusinessProfilesPanel
            businesses={businesses}
            activeBusinessId={activeId}
            onPick={(id) => onPick(id)}
            onAdd={onAdd}
          />
        </div>
      ) : (
        <>
      <div className="flex flex-col gap-2 pt-3">
        {entries.map((e) => {
          const open = openEntry === e.key;
          return (
            <div
              key={e.key}
              className="rounded-3xl border-2 px-4 py-3"
              style={
                e.isActive
                  ? {
                      borderColor: "var(--accent)",
                      backgroundColor: "var(--accent-soft)",
                    }
                  : {
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface)",
                    }
              }
            >
              <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                  if (open) {
                    setOpenEntry(null);
                    return;
                  }
                  setOpenEntry(e.key);
                  // Opening an entry for a business that isn't the
                  // one being worked on switches to it, so its own
                  // specifics show inside its entry.
                  if (!e.isActive && e.targetId != null) {
                    onPick(e.targetId, { stay: true });
                  }
                }}
                className="flex w-full items-center gap-3 text-left"
              >
                {/* Template Menu row (template-led rebuild,
                    Derek, 2026-11-27): tinted icon chip, name,
                    sub-line — the Business page's entries wear
                    the Menu screen's row format. */}
                <BitIconChip
                  tint={e.isActive ? "teal" : "blue"}
                  kind="building"
                  round
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold text-[var(--text)]">
                    {e.title}
                  </span>
                  <span className="block pt-0.5 text-sm text-[var(--dim)]">
                    {e.sub}
                    {e.isActive ? " · You're working on this one" : ""}
                  </span>
                </span>
              </button>
              {open && e.isActive && (
                <BusinessSpecifics
                  business={activeBusiness}
                  halls={halls}
                  onPickHall={(id) => onPick(id)}
                  onAddHall={onAdd}
                />
              )}
              {open && !e.isActive && (
                <p className="pt-2 text-sm text-[var(--dim)]">
                  Switching to this business…
                </p>
              )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onAdd}
        className="mt-3 w-full rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base font-semibold text-[var(--text)]"
      >
        Add another business
      </button>
        </>
      )}
    </div>
  );
}

// ---- BIT root -----------------------------------------------------------

// Tab order (Derek, 2026-12-07; Staff and Suppliers & Orders
// swapped 2026-12-08): Dashboard at the far left —
// the day-at-a-glance tab (today's staffing, the day's urgent
// items, and the business's headline stats) — then Inventory
// Checks, then Inventory, then Suppliers & Orders, then Staff,
// then Analytics furthest to the right (the old Trends view,
// renamed Analytics, is a header tab and holds all the
// statistical history). Dashboard shows for every business,
// like Staff. The standalone Orders tab (Requisitions for a
// requisition business, Order Email otherwise) was folded
// into the Suppliers tab to consolidate (Derek, 2026-12-07):
// that tab is now "Suppliers & Orders", carries the ordering
// workflow at its top, and shows for every business, since
// the ordering workflow it absorbed always did. Analytics
// stays Ed's-only (see bitTabsFor).
const BIT_TABS: { id: BitTab; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "rounds", label: "Inventory Checks" },
  { id: "inventory", label: "Inventory" },
  { id: "suppliers", label: "Suppliers & Orders" },
  { id: "staff", label: "Staff" },
  { id: "analytics", label: "Analytics" },
  // Diagnostics & data health (producer tracker): the tab is in
  // the full set, but BitApp filters it out of the tab bar unless
  // this copy acts as the Primary (producer) role — and the
  // server returns it no data either way.
  { id: "diagnostics", label: "Diagnostics" },
];


/** The tabs a business shows: the full set for Ed's Real
    Scoop; for every other business, the same set minus
    Analytics only. Suppliers & Orders is NOT part of that
    restriction anymore (Derek, 2026-12-07): folding the
    Orders tab into it made it the home of every business's
    ordering workflow, so every business shows it. Staff &
    Scheduling is likewise universal: it was built as a
    generic template for every business first, with any Ed's
    customisation to come later. */
function bitTabsFor(b: { name: string }): { id: BitTab; label: string }[] {
  if (isEdsRealScoop(b)) return BIT_TABS;
  return BIT_TABS.filter((t) => t.id !== "analytics");
}

/**
 * Tab icons for the BIT tab bar (Derek, 2026-11-22): the same
 * template and treatment the household tab bar got — a line
 * icon above the tab's name, the name kept as text under it,
 * the icon at a definite 44px inside an icon/label band
 * split so it is always fully contained in the tab (h-20
 * since the two-line "Inventory Checks" label landed).
 * Drawn in the current colour, so the active tab's icon
 * takes the active colour and the others the dim colour,
 * exactly as the labels do. Inventory Checks is a clipboard
 * with a checkmark (modelled on the clipboard the household
 * Meal Planner tab used until it became a calendar on
 * 2026-11-27, with a tick instead of lines), Requisitions /
 * Order Email is a
 * document / form, and Inventory is shelves with boxes. The
 * doorway snapshot shows this same tab bar (the snapshot is
 * the real BitApp rendered inertly), so it picks the icons up
 * with no separate copy to keep in step.
 *
 * Icon-only tabs (Derek, 2026-11-28): the names under the
 * icons are gone — the bar is h-16 again, each button's
 * aria-label carries the full name, and the current tab's
 * name shows as a label under the "Business Inventory
 * Tracker" header title instead (the header title shrank so
 * both lines fit the strip's existing height).
 */
function BitTabIcon({ id }: { id: BitTab }) {
  const common = {
    className: "h-11 w-11 shrink-0",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (id === "dashboard") {
    // A gauge: the day at a glance — an arc with a needle,
    // the dashboard's whole job in one mark.
    return (
      <svg {...common}>
        <path d="M4.2 16.8a8.4 8.4 0 1 1 15.6 0" />
        <path d="M12 15.6l3.6-4.4" />
        <circle cx="12" cy="15.8" r="1.3" />
        <path d="M5.6 19.6h12.8" />
      </svg>
    );
  }
  if (id === "rounds") {
    return (
      <svg {...common}>
        <rect x="6.5" y="4.5" width="11" height="16" rx="2" />
        <rect x="9.7" y="2.4" width="4.6" height="3.9" rx="1.2" />
        <path d="M9.4 13.4l2 2 3.4-4" />
      </svg>
    );
  }
  if (id === "analytics") {
    // A bar chart: three bars on a baseline (the statistical
    // history the tab holds).
    return (
      <svg {...common}>
        <path d="M4 20.2h16.4" />
        <path d="M7.2 20.2v-5.4" />
        <path d="M12 20.2V9.6" />
        <path d="M16.8 20.2V5.4" />
      </svg>
    );
  }
  if (id === "staff") {
    // Two people: the team the Staff & Scheduling tab holds.
    return (
      <svg {...common}>
        <circle cx="9" cy="8.2" r="3.2" />
        <path d="M3.6 19.6c.6-3 2.8-4.6 5.4-4.6s4.8 1.6 5.4 4.6" />
        <circle cx="17" cy="9.2" r="2.6" />
        <path d="M15.9 15.2c2.3.2 4 1.7 4.5 4.4" />
      </svg>
    );
  }
  if (id === "suppliers") {
    // A delivery truck: the suppliers the business orders from.
    return (
      <svg {...common}>
        <path d="M3.4 6.8h10.4v9.6H3.4z" />
        <path d="M13.8 10.2h3.4l3.2 3.4v2.8h-6.6" />
        <circle cx="7.2" cy="18" r="1.7" />
        <circle cx="16.9" cy="18" r="1.7" />
      </svg>
    );
  }
  if (id === "diagnostics") {
    // A pulse line: the health of the data itself.
    return (
      <svg {...common}>
        <path d="M3 12h4l2.2-5.4 3.6 10.4L15 12h6" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="5" y="3.6" width="5.6" height="5.4" rx="0.7" />
      <rect x="13.4" y="3.6" width="5.6" height="5.4" rx="0.7" />
      <path d="M3.8 10.2h16.4" />
      <rect x="5" y="12.6" width="5.6" height="5.4" rx="0.7" />
      <rect x="13.4" y="12.6" width="5.6" height="5.4" rx="0.7" />
      <path d="M3.8 19.2h16.4" />
    </svg>
  );
}

// ---- Dashboard tab (Derek, 2026-12-07) --------------------
// The far-left BIT tab: the day at a glance for the business
// being worked on. Three bands, top to bottom: today's
// staffing (from the same getBitStaff data the Staff &
// Scheduling tab runs on — today's shifts in start order,
// call-ins and their named backups flagged, who's off today),
// the day's urgent items (a called-in shift with no backup
// named, open shifts today, expired / expiring
// certifications, out-of-stock and need-ordering items,
// expired / expiring stock, an outstanding requisition,
// manifest scans waiting for review — each row goes to the
// tab that owns it), then — for Ed's Real Scoop only — the
// production snapshot (flavours on by family and the
// always-on standard flavours checklist — the pieces Derek
// kept; moved here from the Analytics tab, Derek,
// 2026-12-07: production is dashboard content, Analytics is
// charts — sales, trends, budget), and a stats
// strip at the bottom (stock and check figures for every
// business, the week's scheduled hours and labour estimate
// from the week's shifts, and — for a business with a sales
// dataset — the latest month's and past quarter's sales,
// from the same getBitAnalytics data the Analytics tab runs
// on).
// Everything is read from data the app already holds; the
// Dashboard keeps no copy of its own. It shows for every
// business, like Staff & Scheduling; the sales tiles simply
// never appear where there is no sales dataset.
// Explanatory text lives in each section heading's ⓘ
// (Derek, 2026-12-08 — the same cleanup the Analytics tab
// got): the cards carry only today's shifts, flags, figures
// and statuses.

function dashParseKey(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}
function dashAddDays(key: string, days: number): string {
  const d = dashParseKey(key);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** The Monday (YYYY-MM-DD) of the week containing `key`. */
function dashMondayOf(key: string): string {
  const dow = dashParseKey(key).getUTCDay(); // 0 Sun … 6 Sat
  return dashAddDays(key, -((dow + 6) % 7));
}
function dashMinutesOf(t: string): number {
  const [hRaw = "0", mRaw = "0"] = t.split(":");
  return Number(hRaw) * 60 + Number(mRaw);
}
function dashShiftHours(s: { startTime: string; endTime: string }): number {
  return Math.max(
    0,
    (dashMinutesOf(s.endTime) - dashMinutesOf(s.startTime)) / 60,
  );
}
function dashFmtTime(t: string): string {
  const mins = dashMinutesOf(t);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? "p.m." : "a.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}
function dashFmtHours(n: number): string {
  return `${Number.isInteger(n) ? n : n.toFixed(1)} hrs`;
}

function BitDashboardTab({
  business,
  items,
  rounds,
  requisition,
  scans,
  onGoTab,
}: {
  business: BitBusiness;
  items: BitItem[];
  rounds: BitState["rounds"];
  requisition: BitRequisition | null;
  scans: BitScan[];
  onGoTab: (t: BitTab) => void;
}) {
  const staffQuery = useQuery({
    queryKey: ["bit-staff", business.id],
    queryFn: async () => await api.getBitStaff({ businessId: business.id }),
  });
  const eds = isEdsRealScoop(business);
  const analyticsQuery = useQuery({
    queryKey: ["bit-analytics", business.id],
    queryFn: async () => await api.getBitAnalytics({ businessId: business.id }),
    enabled: eds,
  });

  const today = todayKeyInZone();
  const todayLabel = dashParseKey(today).toLocaleDateString("en-CA", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  const employees = staffQuery.data?.employees ?? [];
  const shifts = staffQuery.data?.shifts ?? [];
  const certs = staffQuery.data?.certifications ?? [];
  const timeOff = staffQuery.data?.timeOff ?? [];
  const empById = new Map(employees.map((e) => [e.id, e]));

  const todaysShifts = shifts
    .filter((s) => s.date === today)
    .sort((a, b) =>
      a.startTime < b.startTime ? -1 : a.startTime > b.startTime ? 1 : 0,
    );
  const offToday = timeOff.filter(
    (t) =>
      // Only time off in force (2026-12-11): a still-waiting
      // employee request isn't "off today" until approved.
      t.status === "approved" && t.startDate <= today && today <= t.endDate,
  );

  const weekStart = dashMondayOf(today);
  const weekEnd = dashAddDays(weekStart, 6);
  const weekShifts = shifts.filter(
    (s) => s.date >= weekStart && s.date <= weekEnd,
  );
  const weekHours = weekShifts.reduce((sum, s) => sum + dashShiftHours(s), 0);
  let labourCost = 0;
  let labourKnown = false;
  for (const s of weekShifts) {
    if (s.employeeId == null) continue;
    const wage = empById.get(s.employeeId)?.hourlyWage;
    if (wage != null) {
      labourCost += dashShiftHours(s) * wage;
      labourKnown = true;
    }
  }

  // ---- The day's urgent items --------------------------------
  type Urgent = {
    key: string;
    text: string;
    go: BitTab;
    tone: "red" | "amber";
  };
  const urgent: Urgent[] = [];
  for (const s of todaysShifts) {
    if (s.calledIn) {
      urgent.push({
        key: `calledin-${s.id}`,
        tone: s.backupEmployeeName ? "amber" : "red",
        go: "staff",
        text: s.backupEmployeeName
          ? `${s.employeeName ?? "Someone"} called in for the ${dashFmtTime(s.startTime)} shift — ${s.backupEmployeeName} is the named backup.`
          : `${s.employeeName ?? "Someone"} called in for the ${dashFmtTime(s.startTime)} shift — no backup named yet.`,
      });
    } else if (s.employeeId == null) {
      urgent.push({
        key: `open-${s.id}`,
        tone: "amber",
        go: "staff",
        text: `Open shift today at ${dashFmtTime(s.startTime)}${s.role ? ` (${s.role})` : ""} — nobody assigned.`,
      });
    }
  }
  const expiredCerts = certs.filter(
    (c) => c.expiryDate != null && c.expiryDate < today,
  );
  const expiringCerts = certs.filter(
    (c) =>
      c.expiryDate != null &&
      c.expiryDate >= today &&
      c.expiryDate <= dashAddDays(today, 30),
  );
  if (expiredCerts.length > 0) {
    urgent.push({
      key: "certs-expired",
      tone: "red",
      go: "staff",
      text: `${expiredCerts.length} certification${expiredCerts.length === 1 ? " has" : "s have"} expired — ${expiredCerts
        .slice(0, 3)
        .map((c) => `${c.employeeName} (${c.name})`)
        .join(", ")}${expiredCerts.length > 3 ? "…" : ""}`,
    });
  }
  if (expiringCerts.length > 0) {
    urgent.push({
      key: "certs-expiring",
      tone: "amber",
      go: "staff",
      text: `${expiringCerts.length} certification${expiringCerts.length === 1 ? "" : "s"} expire${expiringCerts.length === 1 ? "s" : ""} within 30 days — ${expiringCerts
        .slice(0, 3)
        .map((c) => `${c.employeeName} (${c.name})`)
        .join(", ")}${expiringCerts.length > 3 ? "…" : ""}`,
    });
  }
  const outItems = items.filter((i) => i.onHand <= 0);
  const needItems = business.usesRequisition
    ? items.filter((i) => i.neededQty > 0)
    : items.filter((i) => i.par > 0 && i.onHand <= i.par);
  const expiredItems = items.filter(
    (i) => i.expiryDate != null && daysUntilExpiry(i.expiryDate) < 0,
  );
  const expiringItems = items.filter((i) => {
    if (i.expiryDate == null) return false;
    const d = daysUntilExpiry(i.expiryDate);
    return d >= 0 && d <= 3;
  });
  if (outItems.length > 0) {
    urgent.push({
      key: "items-out",
      tone: "red",
      go: "inventory",
      text: `Out of stock: ${outItems.length} item${outItems.length === 1 ? "" : "s"} — ${outItems
        .slice(0, 3)
        .map((i) => i.name)
        .join(", ")}${outItems.length > 3 ? "…" : ""}`,
    });
  }
  if (expiredItems.length > 0) {
    urgent.push({
      key: "items-expired",
      tone: "red",
      go: "inventory",
      text: `Expired stock: ${expiredItems.length} item${expiredItems.length === 1 ? "" : "s"} past their expiry date.`,
    });
  }
  if (expiringItems.length > 0) {
    urgent.push({
      key: "items-expiring",
      tone: "amber",
      go: "inventory",
      text: `Expiring within 3 days: ${expiringItems
        .slice(0, 3)
        .map((i) => i.name)
        .join(", ")}${expiringItems.length > 3 ? "…" : ""}`,
    });
  }
  if (needItems.length > 0) {
    urgent.push({
      key: "items-need",
      tone: "amber",
      go: "suppliers",
      text: business.usesRequisition
        ? `${needItems.length} item${needItems.length === 1 ? "" : "s"} on the order list for the next requisition.`
        : `${needItems.length} item${needItems.length === 1 ? "" : "s"} at or below par — need ordering.`,
    });
  }
  if (requisition) {
    urgent.push({
      key: "requisition-outstanding",
      tone: "amber",
      go: "suppliers",
      text: "A requisition is outstanding — sent and not yet closed.",
    });
  }
  const pendingScans = scans.filter((s) => s.status === "pending");
  if (pendingScans.length > 0) {
    urgent.push({
      key: "scans-pending",
      tone: "amber",
      go: "inventory",
      text: `${pendingScans.length} manifest scan${pendingScans.length === 1 ? "" : "s"} waiting for review.`,
    });
  }

  // ---- Stats strip --------------------------------------------
  const checksThisWeek = rounds.filter((r) => {
    const k = r.createdAt.slice(0, 10);
    return k >= weekStart && k <= weekEnd;
  }).length;
  const tiles: { label: string; value: string; sub: string; go: BitTab }[] = [
    {
      label: "Tracked items",
      value: String(items.length),
      sub: `${items.length - outItems.length} in stock · ${outItems.length} out`,
      go: "inventory",
    },
    {
      label: "Need ordering",
      value: String(needItems.length),
      sub: business.usesRequisition ? "on the order list" : "at or below par",
      go: "suppliers",
    },
    {
      label: "Checks this week",
      value: String(checksThisWeek),
      sub: `${rounds.length} on record`,
      go: "rounds",
    },
    {
      label: "Scheduled this week",
      value: dashFmtHours(weekHours),
      sub: labourKnown
        ? `about ${fmtMoney(labourCost)} in labour`
        : `${weekShifts.length} shift${weekShifts.length === 1 ? "" : "s"}`,
      go: "staff",
    },
  ];
  const analytics = analyticsQuery.data;
  if (eds && analytics?.available && analytics.months.length > 0) {
    const latest = analytics.months[analytics.months.length - 1];
    const quarter = analytics.months.slice(-3);
    if (latest) {
      tiles.push({
        label: `Sales — ${latest.label}`,
        value: fmtMoney(latest.revenue),
        sub: `${latest.transactions.toLocaleString("en-CA")} transactions`,
        go: "analytics",
      });
    }
    tiles.push({
      label: "Sales — past 3 months",
      value: fmtMoney(quarter.reduce((a, m) => a + m.revenue, 0)),
      sub: `${quarter
        .reduce((a, m) => a + m.transactions, 0)
        .toLocaleString("en-CA")} transactions`,
      go: "analytics",
    });
  }

  const cardCls = "mt-3 rounded-3xl p-4";
  const cardStyle = { backgroundColor: "var(--surface)" } as const;
  const headingCls = "text-base font-extrabold";

  return (
    <section aria-label="Dashboard" className="pb-2">
      <p
        className="pt-3 text-sm font-bold"
        style={{ color: "var(--dim)" }}
      >
        {todayLabel} · {business.name}
      </p>

      {/* Staffing today */}
      <div className={cardCls} style={cardStyle}>
        <h3 className={`${headingCls} flex items-center gap-1.5`}>
          Staffing today
          <BitInfoTextButton
            ariaLabel="About Staffing today"
            text="Today's shifts in start order, from Staff & Scheduling. Call-ins are flagged on the shift, and anyone on time off today is listed under the shifts. Add employees and build the week in Staff & Scheduling."
          />
        </h3>
        {staffQuery.isLoading ? (
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            Loading today's staffing…
          </p>
        ) : employees.length === 0 ? (
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            No team on file yet.
          </p>
        ) : todaysShifts.length === 0 ? (
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            Nobody is scheduled today.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {todaysShifts.map((s) => (
              <li
                key={s.id}
                className="flex items-baseline justify-between gap-3"
              >
                <span className="min-w-0 text-sm">
                  <span className="font-bold">
                    {s.employeeName ?? "Open shift"}
                  </span>
                  {s.role ? (
                    <span style={{ color: "var(--dim)" }}> · {s.role}</span>
                  ) : null}
                  {s.area ? (
                    <span style={{ color: "var(--dim)" }}> · {s.area}</span>
                  ) : null}
                  {s.calledIn ? (
                    <span
                      className="ml-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: "var(--red-soft)",
                        color: "var(--red)",
                      }}
                    >
                      Called in
                    </span>
                  ) : null}
                </span>
                <span
                  className="shrink-0 text-[13px] font-semibold"
                  style={{ color: "var(--dim)" }}
                >
                  {dashFmtTime(s.startTime)} – {dashFmtTime(s.endTime)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {offToday.length > 0 && (
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            Off today: {offToday.map((t) => t.employeeName).join(", ")}
          </p>
        )}
        <button
          type="button"
          onClick={() => onGoTab("staff")}
          className="mt-3 text-sm font-bold"
          style={{ color: "var(--accent)" }}
          aria-label="Open Staff and Scheduling"
        >
          Open Staff &amp; Scheduling ›
        </button>
      </div>

      {/* The day's urgent items */}
      <div className={cardCls} style={cardStyle}>
        <h3 className={`${headingCls} flex items-center gap-1.5`}>
          Needs attention today
          <BitInfoTextButton
            ariaLabel="About Needs attention today"
            text="Today's flags: call-ins and whether a backup is named, open shifts, expired or expiring certifications, out-of-stock and expired or expiring stock, items that need ordering, an outstanding requisition, and manifest scans waiting for review. Tap a row to open the tab that owns it."
          />
        </h3>
        {urgent.length === 0 ? (
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            Nothing urgent — no call-ins, open shifts, stock or
            certification flags for today.
          </p>
        ) : (
          <ul className="mt-1 flex flex-col">
            {urgent.map((u) => (
              <li key={u.key}>
                <button
                  type="button"
                  onClick={() => onGoTab(u.go)}
                  className="flex w-full items-center gap-2.5 py-2 text-left"
                  aria-label={u.text}
                >
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        u.tone === "red" ? "var(--red)" : "var(--amber)",
                    }}
                  />
                  <span className="min-w-0 flex-1 text-sm font-semibold">
                    {u.text}
                  </span>
                  <span
                    aria-hidden
                    className="shrink-0 font-bold"
                    style={{ color: "var(--dim)" }}
                  >
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Ed's production snapshot (Ed's Real Scoop only): the
          made-in-house picture for today — flavours on by
          family and the always-on standard flavours checklist
          (the two pieces Derek kept when he settled the
          snapshot piece by piece, 2026-12-07; Ready to make
          and the By-category roll-up were dropped, not
          relocated). It led the Analytics tab until Derek
          moved it here: production is dashboard content, and
          Analytics is the charts page (sales, trends,
          budget). */}
      {eds && (
        <Suspense fallback={<BitChunkLoading label="Production" />}>
          <EdsProductionOverview items={items} />
        </Suspense>
      )}

      {/* Stats strip */}
      <h3 className={`${headingCls} mt-4 flex items-center gap-1.5 px-1`}>
        Stats
        <BitInfoTextButton
          ariaLabel="About Stats"
          text="Stock and check figures for this business, plus the week's scheduled hours and labour estimate from the week's shifts. A business with a sales dataset also gets its latest month and past quarter here. Tap a tile to open the tab behind it."
        />
      </h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {tiles.map((t) => (
          <button
            key={t.label}
            type="button"
            onClick={() => onGoTab(t.go)}
            aria-label={`${t.label}: ${t.value} — ${t.sub}`}
            className="rounded-3xl p-3.5 text-left"
            style={{ backgroundColor: "var(--surface)", color: "var(--text)" }}
          >
            <span className="block text-[26px] font-extrabold leading-none">
              {t.value}
            </span>
            <span className="mt-1 block text-[13px] font-bold leading-tight">
              {t.label}
            </span>
            <span
              className="mt-0.5 block text-[13px] leading-tight"
              style={{ color: "var(--dim)" }}
            >
              {t.sub}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function BitApp({
  onSwitch,
  onShowChooser,
  activeBusinessId,
  onActiveBusinessChange,
  lastTfsHallId,
  onLastTfsHallChange,
  openCloudOnMount,
}: {
  onSwitch: () => void;
  /** Back to the launch entry doors (2026-11-27): optional —
      the chooser's inert doorway snapshot omits it. */
  onShowChooser?: () => void;
  activeBusinessId: number | null;
  onActiveBusinessChange: (id: number | null) => void;
  lastTfsHallId: number | null;
  onLastTfsHallChange: (id: number | null) => void;
  openCloudOnMount: boolean;
}) {
  const queryClient = useQueryClient();
  // BIT opens on the Dashboard tab (Derek, 2026-12-07,
  // superseding the 2026-11-19 open-on-Checks rule); the
  // Business page's pick and the entry business pick land
  // on Dashboard explicitly too, as they always land on
  // the tab BIT opens on.
  const [tab, setTab] = useState<BitTab>("dashboard");
  // A request for Inventory Checks to open a specific calendar
  // day, made from outside that tab (the Requisitions tab's
  // Edit button on a saved requisition — Derek, 2026-11-19):
  // the nonce makes every request land, even for the same day
  // twice in a row.
  const [checksEnterDay, setChecksEnterDay] = useState<{
    day: Date;
    requisitionId: number | null;
    nonce: number;
  } | null>(null);
  const editRequisitionDay = (req: BitRequisition) => {
    setChecksEnterDay({
      day: new Date(req.sentAt),
      requisitionId: req.id,
      nonce: Date.now(),
    });
    setTab("rounds");
  };
  // Add-only setup (Alpha 0.88): true while the "Add New Business"
  // flow at the bottom of the BIT view is open. There is no
  // re-run/edit mode for an existing business's setup anymore —
  // once a business is set up, its setup cannot be erased.
  const [addOpen, setAddOpen] = useState(false);
  // Entry business pick (Derek, 2026-12-07): after the user
  // picks the BIT side, when they have more than one business
  // the EntryBusinessPicker page comes first and they choose
  // the business they're working on before any tab shows; with
  // a single business (or none) it never appears. BitApp
  // remounts on every side switch, so the pick is asked on
  // every entry to BIT. Arriving with the Connect Cloud panel
  // already open (from the HIT drawer's Connect entry) starts
  // past the pick — that trip is about the business already
  // in use.
  const [entryPickDone, setEntryPickDone] =
    useState(openCloudOnMount);
  // The active business (Alpha 0.69) — the hall being worked on:
  // null = the first business, exactly the pre-switcher behaviour.
  // Switching swaps every tab — inventory, checks, requisition /
  // order email, POS — to the chosen business. The value is held
  // by App (Beta 0.33) rather than here, so the hall picked in
  // Settings is still the hall in use after switching to HIT and
  // back (this component remounts on every side switch).
  // Settings panel pages (Derek, 2026-11-27): a Settings entry's
  // page opens INSIDE the settings panel itself — the panel fills
  // with the chosen page and the BIT content behind it is never
  // replaced, so the user stays on the tab they were on. Which
  // page fills the panel, or null for the entry list: "policy"
  // (Accessibility — the Primary vs Connected settings page,
  // audit #5 second half, shared with the household side; the
  // policy covers BIT action types too, so it is reachable from
  // here as well as from HIT), "backups" (Backups & safeguards,
  // Beta 0.29 — the whole-app backup / restore page, shared with
  // the household side; a backup covers BOTH sides together) and
  // "business" (the Business page, Beta 0.37).
  const [settingsPage, setSettingsPage] = useState<
    "policy" | "backups" | "business" | "privacy" | "terms" | "deleteAccount" | null
  >(null);
  // Settings category flow (Derek, 2026-11-27): mirroring the
  // HIT drawer — the panel's first view lists the CATEGORIES
  // (General, Appearance & Accessibility, Data & Backup, App);
  // tapping one flows to a page of that category's options,
  // and tapping an option flows on to its page (settingsPage
  // above). settingsCategory is the category whose options are
  // showing (or whose option page is open); null shows the
  // category list itself.
  // "appearance" is deliberately NOT a category here (Derek,
  // 2026-11-28, mirroring the HIT fix): Appearance &
  // Accessibility held exactly one option ("Accessibility /
  // Appearance"), so its category page was just the same button
  // again. Tapping the category row now opens the Accessibility
  // / Appearance page directly (settingsPage "policy", category
  // left null), so the header's Back returns straight to the
  // category list.
  const [settingsCategory, setSettingsCategory] = useState<
    "general" | "data" | "app" | null
  >(null);
  const BIT_SETTINGS_CATEGORIES = [
    { key: "general", label: "General" },
    { key: "appearance", label: "Appearance & Accessibility" },
    { key: "data", label: "Data & Backup" },
    { key: "app", label: "App" },
  ] as const;
  const settingsCategoryLabel =
    BIT_SETTINGS_CATEGORIES.find((c) => c.key === settingsCategory)
      ?.label ?? "Settings";
  // Settings drawer: opened by the gear beside the BIT title; it
  // holds the Accessibility entry, the Switch to HIT control
  // (moved out of this strip and the business box), the Business
  // entry under Switch (Beta 0.37 — it names the business being
  // worked on and opens the Business page, where the hall pick
  // now lives INSIDE the TFS entry and every other template
  // specific is changed from inside its own business's entry;
  // there is no separate Hall entry anymore — Beta 0.35's two
  // entries, themselves replacing the Beta 0.33 combined Hall
  // entry and the Beta 0.19 business switcher dropdown, are one
  // again), the Connect Cloud entry (Beta 0.19 — moved out of
  // the Inventory tab), the Import manifest / Add section /
  // Connect to POS entries (2026-11-22 — moved out of the
  // Inventory tab the same way), and the Undo last action
  // button (Beta 0.15). The BIT entry list is organised under
  // the same titled groups as the HIT drawer's (Derek,
  // 2026-11-27): General, Appearance & Accessibility, Data &
  // Backup, App — organisation only, every entry unchanged.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Closing the panel always lands back on the category list
  // the next time it opens.
  const closeSettings = () => {
    setSettingsOpen(false);
    setSettingsPage(null);
    setSettingsCategory(null);
  };
  // Back steps up ONE level (Derek, 2026-11-27): an option page
  // returns to its category's options, a category page returns
  // to the category list.
  const settingsBack = () => {
    if (settingsPage !== null) setSettingsPage(null);
    else setSettingsCategory(null);
  };
  // Connect Cloud panel (Beta 0.19): opened from the settings
  // drawer's Connect Cloud entry; it renders above the tab
  // content, whatever tab is showing, until closed. Already
  // open on mount when the HIT drawer's Connect Cloud entry
  // brought the user here (Beta 0.35 — both drawers carry the
  // entry; the connection itself is this side's, per business).
  const [cloudOpen, setCloudOpen] = useState(openCloudOnMount);
  // Inventory tools (Derek, 2026-11-22): Import manifest, Add
  // section and Connect POS no longer have buttons on the
  // Inventory tab — they are entries in the settings drawer
  // below. Picking one switches to the Inventory tab and asks
  // it to open the panel (InventoryTab's panelRequest prop);
  // the nonce makes every pick a fresh request.
  const [invPanelRequest, setInvPanelRequest] = useState<{
    panel: "import" | "category" | "pos";
    nonce: number;
  } | null>(null);
  const openInvPanel = (panel: "import" | "category" | "pos") => {
    closeSettings();
    setCloudOpen(false);
    setTab("inventory");
    setInvPanelRequest({ panel, nonce: Date.now() });
  };
  const state = useQuery({
    queryKey: ["bit", activeBusinessId],
    queryFn: () => fetchFullBitState(activeBusinessId),
    refetchInterval: (query) =>
      query.state.data?.scans.some((s) => s.status === "pending")
        ? 5000
        : false,
  });

  const dismissScan = useMutation({
    mutationFn: async (scan: BitScan) =>
      await api.dismissBitManifestScan({ id: scan.id }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["bit"] }),
  });

  const rawData = state.data;
  // Offline counting (2026-11-27 build): every tab is shown
  // the items with any counts still waiting in the on-device
  // outbox folded over the server's numbers, so a count made
  // with no connection is simply the count — dashboard,
  // Inventory, Checks — until it syncs and the server's number
  // becomes the same number.
  const outbox = useOutbox();
  const pendingBitCounts = useMemo(
    () => bitOutboxCounts(outbox.entries),
    [outbox.entries],
  );
  const data = useMemo(() => {
    if (!rawData || pendingBitCounts.size === 0) return rawData;
    return {
      ...rawData,
      items: rawData.items.map((it) => {
        const p = pendingBitCounts.get(it.id);
        return p == null || p === it.onHand ? it : { ...it, onHand: p };
      }),
    };
  }, [rawData, pendingBitCounts]);
  const business = data?.business ?? null;
  // Stale active business (Derek, 2026-12-08): when the held
  // business id names a business that no longer exists — The
  // Daily Scoop was removed from BIT at Derek's direction —
  // land on TFS (the requisition business, his primary) rather
  // than the setup wizard, which is what a null business would
  // otherwise show. Falls back to the first business when no
  // TFS business is on file.
  useEffect(() => {
    if (!data || activeBusinessId == null) return;
    if (data.businesses.some((b) => b.id === activeBusinessId)) return;
    const tfs =
      data.businesses.find((b) => b.usesRequisition) ?? data.businesses[0];
    if (tfs) onActiveBusinessChange(tfs.id);
  }, [data, activeBusinessId, onActiveBusinessChange]);
  const showWizard = business == null || addOpen;
  // The entry pick page (Derek, 2026-12-07): only while the
  // side has just been entered, a business is loaded, the
  // setup wizard isn't up, and there is more than one business
  // to pick from.
  const showEntryPicker =
    !!data &&
    !!business &&
    !showWizard &&
    !entryPickDone &&
    data.businesses.length > 1;
  // The tabs this business shows (Derek, 2026-12-07): the
  // Analytics tab exists only for Ed's Real Scoop; Suppliers
  // & Orders shows for every business since the Orders tab
  // was folded into it.
  // Diagnostics (producer tracker): the tab shows only while
  // this copy acts as the Primary (producer) role — a Connected
  // copy never sees it, and the server returns it no data.
  const accountSettingsQuery = useQuery({
    queryKey: ["account-settings"],
    queryFn: () => api.getAccountSettings({}),
  });
  const isProducer = accountSettingsQuery.data?.role === "primary";
  // Employee side (Derek, 2026-12-11): a Connected copy is an
  // employee's copy — BIT swaps the whole tab set for the
  // bare-bones employee gate (connect / waiting / Scheduling ·
  // Inventory Checks · My Profile), built from the approved
  // scheduling sample on the existing Primary/Connected roles.
  const isEmployeeCopy = accountSettingsQuery.data?.role === "connected";
  const employeeMeQuery = useQuery({
    queryKey: ["bit-employee-me"],
    queryFn: () => api.getBitEmployeeMe({}),
    enabled: isEmployeeCopy,
  });
  // A linked employee copy works on ITS location's business:
  // steer the active business to the linked one whenever it
  // points elsewhere.
  useEffect(() => {
    const linkedBiz = employeeMeQuery.data?.linked?.businessId;
    if (
      isEmployeeCopy &&
      linkedBiz != null &&
      activeBusinessId !== linkedBiz
    ) {
      onActiveBusinessChange(linkedBiz);
    }
  }, [
    isEmployeeCopy,
    employeeMeQuery.data,
    activeBusinessId,
    onActiveBusinessChange,
  ]);
  const visibleTabs = (business ? bitTabsFor(business) : BIT_TABS).filter(
    (t) => t.id !== "diagnostics" || isProducer,
  );
  // If the role flips to Connected while Diagnostics is open,
  // fall back to Dashboard — the tab no longer exists here.
  useEffect(() => {
    if (!isProducer && tab === "diagnostics") setTab("dashboard");
  }, [isProducer, tab]);
  // If the business being worked on isn't Ed's and the current
  // tab is Analytics (left over from working on Ed's), fall
  // back to Inventory Checks — that tab doesn't exist for
  // this business.
  useEffect(() => {
    if (business && !isEdsRealScoop(business) && tab === "analytics") {
      setTab("rounds");
    }
  }, [business, tab]);

  // Swipe tab row (Derek, 2026-12-07): the tab bar no longer
  // squeezes every tab into the screen width — each tab keeps
  // its full-size button and the row itself scrolls sideways,
  // so all the tabs are reached by swiping left and right.
  // The active tab is centred in the row whenever it changes
  // (a tap on a partly-visible tab, a card deep-link, a
  // business switch), and the edge fades track whether more
  // tabs sit off either end.
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const tabBtnRefs = useRef<
    Partial<Record<BitTab, HTMLButtonElement | null>>
  >({});
  const [tabBarEdges, setTabBarEdges] = useState({
    left: false,
    right: false,
  });
  const updateTabBarEdges = () => {
    const el = tabBarRef.current;
    if (!el) return;
    setTabBarEdges({
      left: el.scrollLeft > 4,
      right: el.scrollLeft < el.scrollWidth - el.clientWidth - 4,
    });
  };
  useEffect(() => {
    const scroller = tabBarRef.current;
    const btn = tabBtnRefs.current[tab];
    if (scroller && btn) {
      const target =
        btn.offsetLeft - (scroller.clientWidth - btn.clientWidth) / 2;
      scroller.scrollTo({ left: target, behavior: "smooth" });
    }
    updateTabBarEdges();
  }, [tab, visibleTabs.length]);
  useEffect(() => {
    updateTabBarEdges();
    window.addEventListener("resize", updateTabBarEdges);
    return () => window.removeEventListener("resize", updateTabBarEdges);
  }, []);

  // Remember the TFS hall being worked on (Beta 0.35): whenever
  // the active business is a TFS hall, it becomes the remembered
  // hall, so switching the business to TFS (from the Scoop)
  // lands back on the hall last worked on. Held by App because
  // this component remounts on every side switch.
  useEffect(() => {
    if (business?.usesRequisition && lastTfsHallId !== business.id) {
      onLastTfsHallChange(business.id);
    }
  }, [business, lastTfsHallId, onLastTfsHallChange]);

  // Day / Night appearance (2026-11-22): the BUSINESS side's own
  // choice (per-side — themeMode.ts), stamped on this root so the
  // whole BIT subtree, the doorway snapshot included (it renders
  // this same component), follows BIT's mode and never HIT's.
  const [bitMode] = useThemeMode("bit");

  return (
    <div
      className="bit-scope bit-sneaker"
      data-theme={themeStamp(bitMode)}
      style={{ backgroundColor: "var(--bg)", color: "var(--text)" }}
    >
      {/* Header strip: the BIT title, sized to fill its row on
          one line with all three words showing (same treatment
          as the HIT side's header), with the settings gear
          beside it. The title flexes first — the gear is
          shrink-0 and is never crowded out. The gear opens the settings drawer from the
          left, which holds the Accessibility entry, the Switch to
          HIT control, the Business entry under it naming the
          business being worked on (Beta 0.37 — the hall pick and
          every other specific live inside that business's entry
          on the Business page it opens; the big business box at
          the top of the view is gone since Beta 0.19), the
          Connect Cloud entry (Beta 0.19), and the Undo last
          action button, so there is always exactly one way back
          to HIT, whatever state the business side is in. */}
      <div className="flex items-center gap-2 pt-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <span
            className="whitespace-nowrap font-extrabold"
            style={{
              color: "var(--accent)",
              // Sized to the row like the HIT side's header:
              // small enough that all three words show on one
              // line at phone width (no truncation), growing
              // with the viewport until it caps at desktop
              // size — and, since 2026-11-28, small enough
              // that the current tab's name fits under it
              // inside the strip's existing height (the 48px
              // gear sets the row), the same treatment as the
              // HIT header.
              fontSize: "clamp(15px, 4.4vw, 24px)",
              lineHeight: 1.15,
            }}
          >
            Business Inventory Tracker
          </span>
          {/* The current tab's name (Derek, 2026-11-28): the
              BIT tabs are icon-only now, so the header names
              the tab you're on — shown only while the tab UI
              is live (a business open, no setup wizard), the
              same condition the tab bar itself renders under.
              The consolidated Suppliers & Orders tab is
              named in full, like the others. */}
          {data && business && !showWizard && !isEmployeeCopy && (
            <span
              className="text-[13px] font-bold leading-tight"
              style={{ color: "var(--dim)" }}
            >
              {showEntryPicker
                ? "Choose your business"
                : tab === "dashboard"
                ? "Dashboard"
                : tab === "rounds"
                ? "Inventory Checks"
                : tab === "inventory"
                  ? "Inventory"
                  : tab === "staff"
                    ? "Staff & Scheduling"
                    : tab === "suppliers"
                      ? "Suppliers & Orders"
                      : tab === "diagnostics"
                        ? "Diagnostics"
                        : "Analytics"}
            </span>
          )}
        </div>
        <GearButton
          open={settingsOpen}
          onClick={() => {
            setSettingsPage(null);
            setSettingsCategory(null);
            setSettingsOpen(true);
          }}
        />
      </div>

      {/* The Settings panel (Derek, 2026-11-27): the category
          flow, mirroring the HIT drawer — the panel opens on
          the category list; tapping a category flows to a page
          of that category's options, and choosing an option
          fills THIS panel with its page (settingsPage); the
          BIT content behind the panel is never replaced, so
          the user stays on the tab they were on. Back steps up
          one level at a time — the panel header's Back button
          is the only back control (the pages carry none of
          their own, Derek, 2026-11-28): it returns an option
          page to its category's options, and Back from there
          returns to the category list. */}
      <SettingsDrawer
        open={settingsOpen}
        onClose={closeSettings}
        viewKey={
          settingsPage ??
          (settingsCategory ? `cat:${settingsCategory}` : "list")
        }
        subView={settingsPage !== null || settingsCategory !== null}
        onBack={settingsBack}
        backLabel={
          settingsPage !== null ? settingsCategoryLabel : "Settings"
        }
        wide={settingsPage !== null}
      >
        {settingsPage === "policy" ? (
          <AccountPolicy side="bit" />
        ) : settingsPage === "privacy" ? (
          <Suspense fallback={<BitChunkLoading label="Privacy Policy" />}>
            <PrivacyPolicyPage />
          </Suspense>
        ) : settingsPage === "terms" ? (
          <Suspense fallback={<BitChunkLoading label="Terms of Service" />}>
            <TermsOfServicePage />
          </Suspense>
        ) : settingsPage === "backups" ? (
          <Suspense fallback={<BitChunkLoading label="Backups" />}>
          <BackupsPage
            onConnectCloud={() => {
              // The no-cloud pop-up's Connect button: close
              // Settings and open this side's Connect Cloud
              // panel, the same panel the drawer's Connect
              // Cloud entry opens.
              closeSettings();
              setCloudOpen(true);
            }}
          />
          </Suspense>
        ) : settingsPage === "deleteAccount" ? (
          <Suspense fallback={<BitChunkLoading label="Delete account" />}>
          <DeleteAccountPage
            onGoBackups={() => setSettingsPage("backups")}
            onDeleted={() => {
              // Genuine first-run state (Audit check 45): no
              // business stays selected, and the app returns to
              // the entry chooser — the same landing as the HIT
              // side's deletion.
              closeSettings();
              onActiveBusinessChange(null);
              if (onShowChooser) onShowChooser();
              else onSwitch();
            }}
          />
          </Suspense>
        ) : settingsPage === "business" && data && business ? (
          <BusinessPicker
            businesses={data.businesses}
            activeBusiness={business}
            lastHallId={lastTfsHallId}
            onPick={(id, opts) => {
              // The pick repopulates every tab from the chosen
              // business or hall (the whole BIT state is read per
              // business). A plain pick (a hall chosen under
              // "Change hall") closes the panel and lands on
              // Dashboard, the same tab BIT itself opens on
              // (Derek, 2026-12-07 — the pick follows BIT's
              // opening tab, which was Checks until then); a
              // `stay` pick (opening
              // another business's entry) keeps the Business page
              // open in the panel so that business's own
              // specifics show inside its entry.
              onActiveBusinessChange(id);
              setAddOpen(false);
              if (!opts?.stay) {
                setCloudOpen(false);
                setTab("dashboard");
                closeSettings();
              }
            }}
            onAdd={() => {
              closeSettings();
              setAddOpen(true);
            }}
          />
        ) : settingsCategory === null ? (
          <>
        {/* Category list (Derek, 2026-11-27): the panel's
            first view — each category is a row that flows to
            a page of its options, the same flow the HIT
            drawer's categories use. Every entry keeps its
            content and behaviour and opens in-panel (or its
            panel) exactly as before. */}
        {BIT_SETTINGS_CATEGORIES.map((c) => (
          <SettingsDrawerItem
            key={c.key}
            label={c.label}
            onClick={() => {
              // Appearance & Accessibility goes straight to
              // its page (Derek, 2026-11-28) — no intermediate
              // page holding just the same button again.
              if (c.key === "appearance") setSettingsPage("policy");
              else setSettingsCategory(c.key);
            }}
          />
        ))}
          </>
        ) : settingsCategory === "general" ? (
          <>
        <SettingsDrawerGroupLabel label="General" />
        {/* Business entry (Beta 0.37): the drawer's ONLY
            business control (the Beta 0.35 separate Hall entry
            is gone, at the user's request): it is always here
            while a business is set up, names the business
            currently being worked on (TFS for a TFS hall, the
            business's own name otherwise), and opens the
            Business page. On that page, tapping TFS opens its
            entry, where the hall is changed; every other
            template specific is changed from inside its own
            business's entry the same way. Picking a business or
            hall there swaps every tab — inventory, checks,
            requisition / order email, POS — to it. */}
        {business && (
          <SettingsDrawerItem
            label={`Business: ${businessShortName(business)}`}
            onClick={() => setSettingsPage("business")}
          />
        )}
        {/* Inventory tools (Derek, 2026-11-22): Import manifest
            and Add section used to sit as buttons on the
            Inventory tab; they live in this drawer now — the
            BIT side's Settings is their only home. Each one
            switches to the Inventory tab and opens its panel
            there (openInvPanel); the panels work exactly as
            before and each carries its own Close. */}
        {business && (
          <SettingsDrawerItem
            label="Import manifest"
            onClick={() => openInvPanel("import")}
          />
        )}
        {business && (
          <SettingsDrawerItem
            label="Add section"
            onClick={() => openInvPanel("category")}
          />
        )}
          </>
        ) : settingsCategory === "data" ? (
          <>
        <SettingsDrawerGroupLabel label="Data & Backup" />
        <SettingsDrawerItem
          label="Backups & safeguards"
          onClick={() => setSettingsPage("backups")}
        />
        {/* Connect Cloud (Beta 0.19): moved here from beside
            Import manifest in the Inventory tab. Opens the same
            Connect Cloud panel above the tab content; once
            connected it names the provider, like the old button
            did. */}
        {business && (
          <SettingsDrawerItem
            label={
              business.driveBackup
                ? `Cloud: ${cloudProviderName(business.driveBackup.provider)}`
                : "Connect Cloud"
            }
            onClick={() => {
              closeSettings();
              setCloudOpen(true);
            }}
          />
        )}
        {/* Connect to POS (2026-11-22): the third Inventory-tab
            tool that moved into this drawer; it switches to the
            Inventory tab and opens the POS panel there
            (openInvPanel), and names the connected provider,
            like the old Inventory tab button did. */}
        {business && (
          <SettingsDrawerItem
            label={
              business.pos
                ? `POS: ${posDisplayName(business.pos)}${posEnvironmentSuffix(business.pos)}`
                : "Connect to POS"
            }
            onClick={() => openInvPanel("pos")}
          />
        )}
          </>
        ) : (
          <>
        <SettingsDrawerGroupLabel label="App" />
        <SettingsDrawerItem
          label="⇄ Switch to HIT"
          onClick={() => {
            closeSettings();
            onSwitch();
          }}
        />
        {/* Back to the entry doors (2026-11-27): returns to the
            launch chooser without switching sides — the way
            back to the doors once you're in. It sits directly
            above Undo last action (Derek, 2026-11-28) — the
            same placement as the HIT side. */}
        {onShowChooser && (
          <SettingsDrawerItem
            label="⌂ Back to entry doors"
            onClick={() => {
              closeSettings();
              onShowChooser();
            }}
          />
        )}
        {/* The app's one Undo (Beta 0.15), directly under Back
            to entry doors (Derek, 2026-11-28; it sat directly
            under Switch to HIT before that): reverts the last
            action taken anywhere in the app. There are no
            per-record Undo buttons. */}
        <UndoLastActionItem />
        {/* Delete account (Audit check 45, gate N7): the same
            clearly labelled entry as the HIT drawer's App group
            — the deletion flow is findable from Settings on
            either side. Its page fills this panel. */}
        <SettingsDrawerItem
          label="Delete account"
          onClick={() => setSettingsPage("deleteAccount")}
        />
        {/* Legal pages + reviewer demo (Audit fix sweep,
            2026-12-23 — checks 43/44/72 and 58/71): the same
            entries the HIT drawer carries, so both sides reach
            the Privacy Policy, the Terms of Service and the
            reviewer demo loader. */}
        <SettingsDrawerItem
          label="Privacy Policy"
          onClick={() => setSettingsPage("privacy")}
        />
        <SettingsDrawerItem
          label="Terms of Service"
          onClick={() => setSettingsPage("terms")}
        />
        <ReviewerDemoItem />
          </>
        )}
      </SettingsDrawer>

      {state.isPending && (
        <p className="py-8 text-center text-sm text-[var(--dim)]">
          Loading the business side…
        </p>
      )}
      {state.isError && (
        <div className="py-8 text-center">
          <p className="text-sm font-semibold text-[var(--red)]">
            The business side couldn't load.
          </p>
          <button
            type="button"
            className="mt-2 rounded-full px-4 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
            onClick={() => void state.refetch()}
          >
            Try again
          </button>
        </div>
      )}

      {data && showWizard && !isEmployeeCopy && (
        <BitSetupWizard
          // The wizard only ever creates a NEW business (first
          // run, or an additional one via "Add New Business"), so
          // it is never handed an existing business to prefill
          // from or target — existing setups stay untouched.
          business={null}
          businessId={null}
          scans={addOpen ? [] : data.scans}
          onDone={(newBusinessId) => {
            setAddOpen(false);
            // Land on the business just created; it also appears
            // on the Business page alongside the existing ones,
            // which are completely untouched.
            onActiveBusinessChange(newBusinessId);
          }}
          onCancel={business ? () => setAddOpen(false) : null}
          onDismissScan={(scan) => dismissScan.mutate(scan)}
        />
      )}

      {data && business && !showWizard && showEntryPicker && !isEmployeeCopy && (
        <EntryBusinessPicker
          businesses={data.businesses}
          activeBusiness={business}
          lastHallId={lastTfsHallId}
          onPick={(id) => {
            // The pick makes the chosen business the one being
            // worked on (every tab repopulates from it) and
            // lands on Dashboard, the tab BIT opens on — the
            // same landing as the Settings Business page's
            // pick.
            onActiveBusinessChange(id);
            setTab("dashboard");
            setEntryPickDone(true);
          }}
        />
      )}

      {/* Employee side (2026-12-11): a Connected copy never
          sees the manager tab set — the gate shows the connect
          screen, the waiting-on-approval card, or the
          bare-bones employee shell for its linked location. */}
      {isEmployeeCopy && (
        <Suspense fallback={<BitChunkLoading label="the employee side" />}>
          <BitEmployeeGate business={business} bitData={data ?? null} />
        </Suspense>
      )}

      {data && business && !showWizard && !showEntryPicker && !isEmployeeCopy && (
        <>
          {/* The big business box that used to sit here — the
              active business's name, stats and switcher — is
              gone (Beta 0.19, at the user's request): the
              business is switched from the settings drawer's
              Business entry, under Switch to HIT, and the hall
              is picked inside the TFS entry on the Business
              page it opens (Beta 0.37). */}

          {/* Connect Cloud panel (Beta 0.19): opened from the
              settings drawer's Connect Cloud entry; it sits
              above the tabs until closed. */}
          {cloudOpen && (
            <div className="mt-2">
              <div className="mb-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setCloudOpen(false)}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--text)]"
                >
                  Close
                </button>
              </div>
              <CloudConnectPanel business={business} />
            </div>
          )}

          {/* Sample banner (Derek, 2026-12-07): while the
              business being worked on is a quick-intake sample,
              a slim strip above the tabs says so and carries
              the intake answers that don't live on a tab of
              their own — the order model and the count / order
              rhythm — so the sample reads as theirs at a
              glance. */}
          {business.sampleIntake && (
            <div
              className="mt-3 rounded-3xl border px-4 py-2.5"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--accent-soft)",
              }}
              role="note"
            >
              <p className="text-sm">
                <span className="font-bold">Sample business</span>
                {" — built from a quick intake: orders by "}
                {business.sampleIntake.orderModel === "pars"
                  ? "set pars / reorder points"
                  : "counting what's needed"}
                {` · counts ${business.sampleIntake.countFrequency.toLowerCase()} · orders ${business.sampleIntake.orderFrequency.toLowerCase()}`}
                {business.sampleIntake.staffCount
                  ? ` · about ${business.sampleIntake.staffCount} staff`
                  : ""}
                {". Counts and pars are starting points for their first real count."}
              </p>
            </div>
          )}

          <nav aria-label="Business tracker" className="relative pt-3">
            <div
              ref={tabBarRef}
              onScroll={updateTabBarEdges}
              className="bit-tab-scroll flex snap-x snap-proximity overflow-x-auto scroll-smooth rounded-full border p-1.5"
              style={{
                backgroundColor: "var(--surface)",
                borderColor: "var(--border)",
                boxShadow: "0 10px 28px rgba(0, 0, 0, 0.45)",
                scrollbarWidth: "none",
              }}
              role="group"
            >
              {visibleTabs.map((t) => {
                // The at-or-below-par count rides on the
                // Suppliers & Orders tab now — the tab the old
                // Orders tab folded into, whose ordering
                // section works from that same list.
                const badge =
                  t.id === "suppliers"
                    ? data.items.filter(
                        // Same one par definition as the business-box
                        // subtitle (Beta 0.02, audit #3): at or below
                        // par with a par set (par > 0).
                        (i) => i.onHand <= i.par && i.par > 0,
                      ).length
                    : 0;
                const label = t.label;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      tabBtnRefs.current[t.id] = el;
                    }}
                    type="button"
                    aria-pressed={tab === t.id}
                    aria-label={
                      badge > 0 ? `${label} (${badge})` : label
                    }
                    onClick={() => setTab(t.id)}
                    className="flex h-16 min-w-16 flex-1 snap-center items-center justify-center overflow-hidden rounded-full px-0.5 py-0.5"
                    style={
                      tab === t.id
                        ? {
                            backgroundColor: "var(--accent)",
                            color: "var(--accent-text)",
                          }
                        : { color: "var(--dim)" }
                    }
                  >
                    {/* Icon-only (Derek, 2026-11-28): the label
                        band is gone and the bar is back to h-16 —
                        the current tab's name shows under the
                        header title instead, and each button's
                        aria-label carries its full name (with the
                        count appended, as the visible label used
                        to read). The Suppliers & Orders tab's
                        at-or-below-par count, which rode in the
                        old Orders tab's label text, is a small
                        pill on the icon's corner. */}
                    <span className="relative" aria-hidden>
                      <BitTabIcon id={t.id} />
                      {badge > 0 && (
                        <span
                          className="absolute -right-2.5 -top-1 rounded-full px-1 text-[11px] font-extrabold leading-tight"
                          style={{
                            color: "var(--red)",
                            backgroundColor: "var(--red-soft)",
                          }}
                        >
                          {badge}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {/* Swipe affordances (Derek, 2026-12-07): a fade
                with a chevron at either end of the pill while
                more tabs sit off that side, so the row reads
                as swipeable instead of just cut off. They sit
                over the pill's ends (the nav's pt-3 offset
                matches the pill's top) and never take taps. */}
            {tabBarEdges.left && (
              <div
                aria-hidden
                className="pointer-events-none absolute bottom-0 left-0 top-3 flex w-10 items-center justify-start rounded-l-full pl-1.5"
                style={{
                  background:
                    "linear-gradient(to right, var(--surface) 30%, transparent)",
                  color: "var(--dim)",
                }}
              >
                <svg
                  className="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M14.5 5.5L8 12l6.5 6.5" />
                </svg>
              </div>
            )}
            {tabBarEdges.right && (
              <div
                aria-hidden
                className="pointer-events-none absolute bottom-0 right-0 top-3 flex w-10 items-center justify-end rounded-r-full pr-1.5"
                style={{
                  background:
                    "linear-gradient(to left, var(--surface) 30%, transparent)",
                  color: "var(--dim)",
                }}
              >
                <svg
                  className="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9.5 5.5L16 12l-6.5 6.5" />
                </svg>
              </div>
            )}
          </nav>
          {/* Analytics is a header tab now (Derek, 2026-12-07):
              the standalone Analytics button that sat under the
              tab bar for dataset businesses is gone — Analytics
              sits in the tab bar furthest to the right, with
              Staff beside it (Staff and Suppliers & Orders
              swapped places, Derek, 2026-12-08). Analytics is
              Ed's Real Scoop only (Derek, 2026-12-07
              correction); Suppliers & Orders shows for every
              business since the Orders tab folded into it. */}

          {/* Sneaker dashboard header (Derek, 2026-11-27 —
              the Bakar template leads): the template's
              dashboard structure — a grid of KPI stat cards —
              carrying this business's real figures from the
              same getBitState data the tabs run on. Tapping a
              card goes to the tab that owns the figure. Order
              (Derek, 2026-11-28): the tab bar sits at the very
              top of the BIT screen, above this header; inside
              the header the KPI cards lead, each showing its
              number with an ⓘ beside it that carries the label
              and the card's stats. The wide stock-health card
              that sat between them was removed (Derek,
              2026-12-06), as were the Need ordering and Out of
              stock counters (Derek, 2026-12-06) — only Tracked
              items and Checks on record remain. The business
              profile row that used to lead this header is also
              gone (Derek, 2026-12-07): switching businesses
              lives in Settings, via the drawer's Business
              entry. The two counters no longer sit above every
              tab (Derek, 2026-12-08): they show only on the
              Inventory Checks tab, the tab the Checks on record
              counter points at and where the counts are worked
              with. */}
          {tab === "rounds" && (() => {
            const dashItems = data.items;
            const dashTotal = dashItems.length;
            const dashOut = dashItems.filter((i) => i.onHand <= 0).length;
            const dashIn = dashTotal - dashOut;
            const dashCards: {
              label: string;
              value: string;
              info: string;
              go: BitTab;
              tint: BitTint;
              kind: BitGlyphKind;
            }[] = [
              {
                label: "Tracked items",
                value: String(dashTotal),
                info: `Tracked items: ${dashTotal} on the list — ${dashIn} in stock, ${dashOut} out of stock.`,
                go: "inventory",
                tint: "teal",
                kind: "boxes",
              },
              {
                label: "Checks on record",
                value: String(data.rounds.length),
                info: `Checks on record: ${data.rounds.length} finished check${data.rounds.length === 1 ? "" : "s"} — ${data.requisition ? "1 requisition outstanding" : "0 requisitions outstanding"}.`,
                go: "rounds",
                tint: "blue",
                kind: "clipboard",
              },
            ];
            return (
              <section aria-label="Business dashboard" className="pt-2">
                {/* No business row here anymore (Derek,
                    2026-12-07): the profile card that named the
                    business being worked on and opened the
                    Business page is removed — switching
                    businesses is done in Settings, via the
                    drawer's Business entry. */}
                {/* The template's Statistics KPI cards — the
                    two counters (Derek, 2026-11-28, labels
                    back): a tinted circular icon chip leads, the
                    big numeral sits beside it, and the counter's
                    TEXT LABEL is back on the card under the
                    numeral, so each number says what it counts
                    without opening the ⓘ. The number and label
                    live INSIDE the one tappable counter button
                    itself, which fills the card and goes to the
                    tab that owns the figure. The previous build
                    split this in two — an empty transparent
                    button layered under pointer-events-none
                    content, with the ⓘ tucked snug against the
                    numeral — and the counters read as not
                    working: the ⓘ's invisible 48px hit area
                    (.hit24) sat over the numeral at the card's
                    centre, so a tap on the number landed on the
                    ⓘ (hold-to-show pop-up) instead of the
                    counter, and nothing navigated. The ⓘ now
                    sits in the card's top-right corner, clear of
                    the number, keeping its tight 18px visual box
                    and 48px hit area, and still carries the
                    counter's supporting stats in its pop-up. */}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {dashCards.map((c) => (
                    <div
                      key={c.label}
                      className="relative rounded-3xl"
                      style={{
                        backgroundColor: "var(--surface)",
                      }}
                    >
                      <button
                        type="button"
                        aria-label={`${c.label}: ${c.value}`}
                        onClick={() => setTab(c.go)}
                        className="flex w-full items-center gap-3 rounded-3xl p-3.5 text-left"
                        style={{
                          backgroundColor: "transparent",
                          color: "var(--text)",
                        }}
                      >
                        <BitIconChip tint={c.tint} kind={c.kind} round />
                        <span className="min-w-0">
                          <span className="block text-[26px] font-extrabold leading-none">
                            {c.value}
                          </span>
                          <span
                            className="mt-1 block text-[13px] font-bold leading-tight"
                            style={{ color: "var(--dim)" }}
                          >
                            {c.label}
                          </span>
                        </span>
                      </button>
                      <span className="absolute right-2.5 top-2.5 inline-flex">
                        <BitInfoTextButton
                          text={c.info}
                          ariaLabel={`About ${c.label}`}
                        />
                      </span>
                    </div>
                  ))}
                </div>
                {/* No legend card under the counters anymore
                    (Derek's legend review, 2026-12-07): the
                    colour key sat under these two plain number
                    counters — which use no colours at all — and
                    repeated at the top of EVERY tab, explaining
                    colours that live on other screens. It read
                    as clutter on most tabs. The colour key now
                    lives only where the colours it explains
                    actually appear: beneath the Checks
                    calendar, beside the dedicated shift-colour
                    row there. */}
              </section>
            );
          })()}

          {tab === "dashboard" && (
            <BitDashboardTab
              business={business}
              items={data.items}
              rounds={data.rounds}
              requisition={data.requisition}
              scans={data.scans}
              onGoTab={setTab}
            />
          )}
          {tab === "rounds" && (
            <RoundsTab
              business={business}
              items={data.items}
              manifestItems={data.manifestItems}
              rounds={data.rounds}
              resubmittedLines={data.resubmittedLines}
              draftExtras={data.draftExtras}
              requisition={data.requisition}
              requisitionHistory={data.requisitionHistory}
              productionLog={data.productionLog}
              enterDayRequest={checksEnterDay}
            />
          )}
          {tab === "inventory" && (
            <InventoryTab
              business={business}
              items={data.items}
              manifestItems={data.manifestItems}
              manifestFiles={data.manifestFiles}
              rounds={data.rounds}
              scans={data.scans}
              wasteLog={data.wasteLog}
              stockEvents={data.stockEvents}
              manifestImports={data.manifestImports}
              onDismissScan={(scan) => dismissScan.mutate(scan)}
              panelRequest={invPanelRequest}
            />
          )}
          {/* Analytics renders only for Ed's Real Scoop
              (Derek, 2026-12-07) — the gate here backs the tab
              bar's, so a leftover tab state can never surface
              it for another business. Suppliers & Orders
              renders for every business: Requisitions for a
              requisition business; supplier profiles with the
              lesser Email button for every other — the
              order-specific email moved to the Inventory
              Checks tab's Suppliers section (Derek,
              2026-12-10). */}
          {tab === "analytics" && isEdsRealScoop(business) && (
            <Suspense fallback={<BitChunkLoading label="Analytics" />}>
              <AnalyticsHubTab business={business} />
            </Suspense>
          )}
          {tab === "suppliers" &&
            (business.usesRequisition ? (
              <SuppliersTab
                business={business}
                items={data.items}
                orderSection={
                  <RequisitionTab
                    business={business}
                    items={data.items}
                    manifestItems={data.manifestItems}
                    requisition={data.requisition}
                    history={data.requisitionHistory}
                    onEditRequisition={editRequisitionDay}
                  />
                }
              />
            ) : (
              <SuppliersWithOrderEmail
                business={business}
                items={data.items}
              />
            ))}
          {/* Staff & Scheduling (generic template, Derek,
              2026-12-07): shown for EVERY business — it was
              built generic first, unlike Analytics above, which
              stays Ed's-only until Derek decides otherwise. */}
          {tab === "staff" && (
            <Suspense fallback={<BitChunkLoading label="Staff & Scheduling" />}>
              <StaffTab
                businessId={business.id}
                businessName={business.name}
                areas={business.categories}
              />
            </Suspense>
          )}
          {/* Diagnostics & data health (producer tracker): the
              tab bar only offers it to the Primary (producer)
              role, and this gate backs that — a Connected copy
              never renders it. */}
          {tab === "diagnostics" && isProducer && (
            <Suspense fallback={<BitChunkLoading label="Diagnostics" />}>
              <BitDiagnosticsTab
                businessId={business.id}
                businessName={business.name}
              />
            </Suspense>
          )}

          {/* Help chatbot v1: the floating Help control rides
              over every BIT tab for every role — a Connected
              copy (a pilot shop) needs it most. It answers from
              the curated guide only, logs the conversation for
              the producer's Diagnostics review, and escalates
              via a downloadable support report. Lazy loading
              (Audit #29): the control is a DeferredHelpChat —
              the chat module itself mounts only on the first
              tap of the Help button, not with every tab. */}
          {!showEntryPicker && (
            <DeferredHelpChat
              businessId={business.id}
              businessName={business.name}
            />
          )}

          {/* No "Add New Business" button at the bottom of the
              tabs anymore (Derek's request): adding a business
              lives in Settings — the drawer's Business entry
              opens the Business page, whose Add opens the setup
              wizard in add-only mode alongside the existing
              businesses. */}
        </>
      )}
    </div>
  );
}
