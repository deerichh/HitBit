// Shared BIT helpers (Audit #27 code-splitting, 2026-12-16):
// the small formatters, types, chips and info buttons that both
// the BIT shell (BitApp.tsx) and the lazily-loaded BIT Analytics
// chunk (BitAnalytics.tsx) use. They live in their own module so
// the Analytics chunk can import them without pulling the whole
// BIT shell in (and without a circular import back into it).
import { api, type ApiResponse } from "./api";
import { fmtDateDMY, fmtDateTimeDMY } from "./dateFormat";
import { INFO_BUTTON_STYLE, useHoldInfo } from "./popupHooks";
import { EDS_REAL_SCOOP_PROFILE } from "./bitPacks";

export type BitState = ApiResponse<typeof api, "getBitState">;
export type BitBusiness = NonNullable<BitState["business"]>;
export type BitItem = BitState["items"][number];

/** A count for display: whole numbers plain, fractional counts
    (Bar / Pub tenths) with their one decimal — 0.7 stays "0.7",
    never "0.7000000001". */
export function fmtCount(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/** Money for the Analytics tab: $1,234.56, negatives -$1,234.56. */
export function fmtMoney(n: number): string {
  const abs = Math.abs(n).toLocaleString("en-CA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${n < 0 ? "-" : ""}$${abs}`;
}

/** Compact axis money: $55k; negatives read -$3k, never $-3k
    (the old form put the minus after the $, which made the
    loss-side axis numbers hard to parse at a glance). Under
    $10k the figure keeps one decimal ($3.4k): on a narrow
    range like the inventory value's, whole-$k rounding made
    neighbouring axis ticks read identically ($3k, $3k, $4k,
    $4k), which marked the axis without saying anything. */
export function fmtMoneyShort(n: number): string {
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  if (a >= 10000) return `${sign}$${Math.round(a / 1000)}k`;
  if (a >= 1000) return `${sign}$${(a / 1000).toFixed(1)}k`;
  return `${sign}$${Math.round(a)}`;
}

export type BitTrends = ApiResponse<typeof api, "getBitTrends">;

export type BitAnalytics = ApiResponse<typeof api, "getBitAnalytics">;
export type BitAnalyticsMonth = BitAnalytics["months"][number];

/** "2026-11-20" -> "[20/11/26]" (the app's date setup). */
export function formatExpiryDate(dateKey: string): string {
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  return fmtDateDMY(new Date(y, m - 1, d));
}

export type BitTint = "teal" | "blue" | "orange" | "purple" | "gold" | "rose";
export const BIT_TINTS: Record<BitTint, { bg: string; fg: string }> = {
  teal: { bg: "rgba(46, 196, 166, 0.15)", fg: "#2ec4a6" },
  blue: { bg: "rgba(79, 143, 247, 0.16)", fg: "#7db1ff" },
  orange: { bg: "rgba(245, 138, 92, 0.15)", fg: "#f59a76" },
  purple: { bg: "rgba(160, 107, 255, 0.16)", fg: "#c4a1ff" },
  gold: { bg: "rgba(227, 179, 65, 0.15)", fg: "#eec95e" },
  rose: { bg: "rgba(224, 96, 122, 0.15)", fg: "#f0839d" },
};

export type BitGlyphKind =
  | "boxes"
  | "cart"
  | "alert"
  | "clipboard"
  | "doc"
  | "chart"
  | "banknote"
  | "percent"
  | "receipt"
  | "trash"
  | "building"
  | "mail"
  | "list";

/** One line glyph in the template's icon language (the same
    stroke treatment as the BIT tab icons), drawn in the current
    colour so a tint chip colours it. */
export function BitGlyph({ kind, size = 22 }: { kind: BitGlyphKind; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (kind) {
    case "boxes":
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
    case "cart":
      return (
        <svg {...common}>
          <path d="M3 4h2.2l2.3 11.4a1.6 1.6 0 0 0 1.6 1.3h7.7a1.6 1.6 0 0 0 1.6-1.3L20 8H6" />
          <circle cx="9.8" cy="20" r="1.2" />
          <circle cx="17.2" cy="20" r="1.2" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <path d="M12 4.2L21 19.5H3z" />
          <path d="M12 10v4.2" />
          <path d="M12 17.2v0.1" />
        </svg>
      );
    case "clipboard":
      return (
        <svg {...common}>
          <rect x="6.5" y="4.5" width="11" height="16" rx="2" />
          <rect x="9.7" y="2.4" width="4.6" height="3.9" rx="1.2" />
          <path d="M9.4 13.4l2 2 3.4-4" />
        </svg>
      );
    case "doc":
      return (
        <svg {...common}>
          <path d="M7 3.8h7l4 4v12.4H7z" />
          <path d="M14 3.8v4h4" />
          <path d="M9.6 12.4h4.8M9.6 15.7h4.8" />
        </svg>
      );
    case "chart":
      return (
        <svg {...common}>
          <path d="M4 4v15.5h16" />
          <path d="M8.5 15.5v-4M12.8 15.5V8M17 15.5v-6" />
        </svg>
      );
    case "banknote":
      return (
        <svg {...common}>
          <rect x="3" y="7" width="18" height="10.5" rx="2" />
          <circle cx="12" cy="12.2" r="2.6" />
          <path d="M6.2 10.2v0.1M17.8 14.2v0.1" />
        </svg>
      );
    case "percent":
      return (
        <svg {...common}>
          <path d="M18 6L6 18" />
          <circle cx="7.2" cy="7.2" r="2.4" />
          <circle cx="16.8" cy="16.8" r="2.4" />
        </svg>
      );
    case "receipt":
      return (
        <svg {...common}>
          <path d="M6 3.5h12V21l-2-1.3L14 21l-2-1.3L10 21l-2-1.3L6 21z" />
          <path d="M9.2 8.5h5.6M9.2 12h5.6" />
        </svg>
      );
    case "trash":
      return (
        <svg {...common}>
          <path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 13h9.2l.9-13" />
          <path d="M10.2 11v5M13.8 11v5" />
        </svg>
      );
    case "building":
      return (
        <svg {...common}>
          <path d="M4.5 20.5v-12L12 3.8l7.5 4.7v12" />
          <path d="M2.8 20.5h18.4" />
          <path d="M10 20.5v-5.5h4v5.5" />
        </svg>
      );
    case "mail":
      return (
        <svg {...common}>
          <rect x="3" y="5.5" width="18" height="13" rx="2" />
          <path d="M3.8 7.2L12 13l8.2-5.8" />
        </svg>
      );
    case "list":
      return (
        <svg {...common}>
          <path d="M9.5 6h10M9.5 12h10M9.5 18h10" />
          <path d="M4.8 6v0.1M4.8 12v0.1M4.8 18v0.1" />
        </svg>
      );
  }
}

/** The template's tinted icon chip: a rounded square (stat
    cards, item rows) or circle (menu rows) washed in its hue,
    the glyph in the full-strength hue. */
export function BitIconChip({
  tint,
  kind,
  round = false,
  size = 40,
}: {
  tint: BitTint;
  kind: BitGlyphKind;
  round?: boolean;
  size?: number;
}) {
  const t = BIT_TINTS[tint];
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center ${
        round ? "rounded-full" : "rounded-2xl"
      }`}
      style={{
        width: size,
        height: size,
        backgroundColor: t.bg,
        color: t.fg,
      }}
    >
      <BitGlyph kind={kind} size={Math.round(size * 0.56)} />
    </span>
  );
}

/** The leading chip on a template item card: the item's
    category colour washed as a tint, the category's initial in
    the full colour — the slot the template's product thumbnail
    fills on its Inventory screen. */
export function BitCatChip({ color, name }: { color: string; name: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-2xl text-base font-extrabold"
      style={{
        backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)`,
        color,
      }}
    >
      {(name.trim()[0] ?? "•").toUpperCase()}
    </span>
  );
}

export function roundDate(iso: string): string {
  return fmtDateTimeDMY(iso);
}

/** The ⓘ button carrying prose guidance beside a BIT header
    (the BitInfoListButton pattern with prose, via useHoldInfo):
    the popup sits above the button, clamped fully on screen,
    hold-to-show because the text runs past two rows. Its use
    beside the "New requisition" header — carrying the
    walk-the-storage-areas guidance — was removed in the
    2026-11-22 header-ⓘ pass and restored the same day, that
    removal having been meant only for the top two HIT Shopping
    List section banners. */
export function BitInfoTextButton({
  text,
  ariaLabel,
}: {
  text: string;
  ariaLabel: string;
}) {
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
          <span className="block">{text}</span>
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

/** Whether a business is Ed's Real Scoop — the ONLY business
    the Analytics tab belongs to (Derek, 2026-12-07 correction:
    the new tabs were added for Ed's only, not every business).
    Suppliers shared that restriction until the Orders tab was
    folded into it (Derek, 2026-12-07): the consolidated
    Suppliers & Orders tab now shows for every business,
    because the ordering workflow it carries always did.
    Every other business — TFS / Station 226, Barrel House,
    Kitchen On Sixth, any other — keeps the tab set without
    Analytics. A business carries
    no profile marker, so Ed's is identified by the curated
    profile's business name: the name the business is created
    with when that profile is applied. */
export function isEdsRealScoop(b: { name: string }): boolean {
  return (
    b.name.trim().toLowerCase() ===
    EDS_REAL_SCOOP_PROFILE.businessName.trim().toLowerCase()
  );
}

// Ed's Real Scoop curation constants (Derek, 2026-12-07): the
// profile's two made-in-house categories (the tubs the shop
// itself produces, as opposed to everything it buys in), and
// the standard flavours the shop's own site says are on at
// every location all the time — the always-on list the
// production snapshot checks availability against. Both come
// straight from EDS_REAL_SCOOP_PROFILE's researched facts in
// bitPacks.ts; a flavour counts as standard when a tub item's
// name starts with it ("Burnt Marshmallow — 11 L tub").
export const EDS_MADE_IN_HOUSE_CATEGORIES: string[] = [
  "Ice Cream — Made In-House",
  "Gelato & Sorbet — Made In-House",
];
export const EDS_STANDARD_FLAVOURS: string[] = [
  "Burnt Marshmallow",
  "Tahitian Vanilla Bean",
  "Chocolate",
  "Strawberry",
  "Cookies and Cream",
  "French Mint",
  "Tanzanian Dark Chocolate Gelato",
  "Pistachio Gelato",
  "Mango Sorbet",
  "Lemon Sorbet",
];
