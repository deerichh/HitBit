import {
lazy,
Suspense,
useEffect,
useRef,
useState,
type CSSProperties,
type PointerEvent as ReactPointerEvent,
type ReactNode,
type RefObject,
} from "react";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { setAppTimeZone } from "./dateFormat";
import { requestStocktakeStart } from "./stocktakeRequest";
import {
GearButton,
SettingsDrawer,
SettingsDrawerGroupLabel,
SettingsDrawerItem,
UndoLastActionItem,
} from "./SettingsDrawer";
import { HitParSettingsItem } from "./HitParSettings";
import { ReviewerDemoItem } from "./ReviewerDemo";
import {
SaleSearchSettingsItem,
SalesRefreshItem,
} from "./SaleSearchSettings";
import { themeStamp, useThemeMode } from "./themeMode";
import { useOutboxEngine } from "./offlineOutbox";
import { OfflineSyncBar } from "./OfflineSyncBar";

// ---- Lazily-loaded surfaces (Audit #27 code-splitting,
// 2026-12-16): every tab and settings page beyond the entry
// chooser and the side shells loads as its own chunk on demand
// instead of riding in the initial bundle. The chooser's
// doorway previews still pre-warm the HIT and BIT chunks on
// their stagger timers after the chooser paints, so a tap's
// walk-in lands on a ready side exactly as before; the offline
// outbox engine above stays in the initial bundle and runs
// from first paint, untouched.
const BitApp = lazy(
  () => import("./BitApp").then((m) => ({ default: m.BitApp })),
);
const HitDashboard = lazy(
  () => import("./HitDashboard").then((m) => ({ default: m.HitDashboard })),
);
const ShoppingTab = lazy(
  () => import("./ShoppingTab").then((m) => ({ default: m.ShoppingTab })),
);
const HitListTab = lazy(
  () => import("./HitListTab").then((m) => ({ default: m.HitListTab })),
);
const CountStockItem = lazy(
  () =>
    import("./HitListTab").then((m) => ({ default: m.CountStockItem })),
);
const MealPlannerTab = lazy(
  () =>
    import("./MealPlannerTab").then((m) => ({
      default: m.MealPlannerTab,
    })),
);
const HitAnalyticsTab = lazy(
  () =>
    import("./HitAnalyticsTab").then((m) => ({
      default: m.HitAnalyticsTab,
    })),
);
const HouseholdSetup = lazy(
  () =>
    import("./HouseholdSetup").then((m) => ({
      default: m.HouseholdSetup,
    })),
);
const AccountPolicy = lazy(
  () =>
    import("./AccountPolicy").then((m) => ({
      default: m.AccountPolicy,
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
const ActivityPage = lazy(
  () => import("./ActivityLog").then((m) => ({ default: m.ActivityPage })),
);
const MealListPage = lazy(
  () => import("./MealListPage").then((m) => ({ default: m.MealListPage })),
);
const ConnectPage = lazy(
  () =>
    import("./CalendarConnect").then((m) => ({ default: m.ConnectPage })),
);
const CalendarRefreshItem = lazy(
  () =>
    import("./CalendarConnect").then((m) => ({
      default: m.CalendarRefreshItem,
    })),
);
const SwipeSettingsPage = lazy(
  () =>
    import("./RecipeSwipe").then((m) => ({
      default: m.SwipeSettingsPage,
    })),
);
const PrivacyPolicyPage = lazy(
  () =>
    import("./LegalPages").then((m) => ({
      default: m.PrivacyPolicyPage,
    })),
);
const TermsOfServicePage = lazy(
  () =>
    import("./LegalPages").then((m) => ({
      default: m.TermsOfServicePage,
    })),
);

/** Placeholder while a lazily-loaded surface's chunk loads. */
function ChunkLoading({ label }: { label: string }) {
  return (
    <p className="py-12 text-center text-sm text-[var(--dim)]">
      Loading {label}…
    </p>
  );
}

import hitDoorPhoto from "./assets/exterior-door.webp";
import bitCargoPhoto from "./assets/cargo-truck.webp";
import bitCargoOpenPhoto from "./assets/cargo-truck-open.webp";
import entryKeyPhoto from "./assets/key-brass.png";
import bitKeyPhoto from "./assets/key-silver.png";
import hitLockPhoto from "./assets/lock-brass.webp";
import bitLockPhoto from "./assets/lock-steel.webp";

type Tab = "dashboard" | "shopping" | "hit" | "meals";
type Side = "chooser" | "hit" | "bit";

/** The doorway snapshot's on-screen rectangle at the moment
    the expansion takes over (Beta 0.44): the fill overlay
    starts exactly on it and expands from there to fill the
    screen. */
type DoorRect = { left: number; top: number; width: number; height: number };

/** The walk-in's single synchronized timeline (Beta 0.44):
    one continuous approach zoom runs the whole entry; the
    door finishes opening at ~1.15s, when the doorway
    snapshot's expansion takes over; the expansion and the
    zoom end at the same instant, when the chosen side
    mounts. The matching CSS lives in theme.css
    (.scene-zoom-*, .doorway-preview-live, .chooser-fade). */
const ENTRY_TOTAL_MS = 2600;
const ENTRY_EXPAND_START_MS = 1150;
const ENTRY_EXPAND_MS = ENTRY_TOTAL_MS - ENTRY_EXPAND_START_MS;

/** Concept A HIT entry clock (Derek, 2026-11-27): the
    key-unlock walkthrough runs its own beats on the same
    shared-clock pattern — the key slides in over the first
    800ms, turns and unlocks by ~1.42s, and the walking beat
    (when the doorway snapshot's expansion takes over) runs
    from there to the landing. Entry speedup (Derek,
    2026-11-28): the landing was 2.9s; the key beats are
    unchanged but the walking/expansion beat is compressed,
    so the screen populates noticeably faster — and the BIT
    clock below carries the IDENTICAL timings, so both doors
    expand at exactly the same speed. */
const HIT_ENTRY_TOTAL_MS = 2250;
const HIT_ENTRY_KEY_MS = 800;
const HIT_ENTRY_EXPAND_START_MS = 1420;

/** Concept D BIT entry clock (Derek, 2026-11-27): the cargo
    truck key-unlock runs the same beats as Concept A on the
    same timings — the key slides in over the first 800ms,
    turns and unlocks by ~1.42s (the teal seam lights under
    the roll-up door), and the opening/walking beat — the
    door rolled up in the crossfaded photograph, the dolly
    in, and the doorway snapshot's expansion — runs from
    there to the landing at 2.25s (the 2026-11-28 speedup:
    identical to the HIT clock, on purpose). */
const BIT_ENTRY_TOTAL_MS = 2250;
const BIT_ENTRY_KEY_MS = 800;
const BIT_ENTRY_EXPAND_START_MS = 1420;

/** The app's display title, version included. It shows on the
    launch chooser, on one line; inside the app each side's header
    strip shows that side's full name — "Household Inventory
    Tracker" on the household side, "Business Inventory Tracker"
    on the business side (Beta 0.38).
    The version number now changes by WEEK, not per build
    (Derek, 2026-11-18): a new version starts each week when the
    subscription/token allowance resets, and builds within the
    same week keep that week's number. The label went back to
    Alpha at 0.23 — a title change only, no code rollback; the
    app itself is at the former Beta 0.51 feature level. */
export const APP_TITLE = "HitBit Alpha 0.27";

const TABS: { id: Tab; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "meals", label: "Meal Planner" },
  { id: "shopping", label: "Shopping List" },
  { id: "hit", label: "HIT List" },
];

/**
 * Tab icons carried over from the HitBit UI Preview (Derek,
 * 2026-11-22): the preview's tab bar showed a small line icon
 * above each tab's name — a calendar for Meal Planner (a
 * clipboard until 2026-11-27, when Derek asked for a
 * calendar instead), a
 * bookmark for Shopping List, a bulleted list for HIT List —
 * and Derek asked for those images in the real app with the
 * text kept under them. Drawn in the current colour, so the
 * active tab's icon takes the active colour and the others
 * the dim colour, exactly as the labels already do.
 * Analytics is not a tab: it lives at the bottom of the HIT
 * Settings drawer (Derek, 2026-11-22) and opens its monthly-
 * report archive as a Settings page, like Activity and
 * Backups & safeguards.
 *
 * Sizing (Derek, 2026-11-22 follow-up): the icon takes about
 * 75% of the tab's height and the label about 25% — the image
 * clearly bigger than the font, the name still readable
 * underneath. The tab bars (the real one and the doorway
 * snapshot's copy) give the icon a flex band three times the
 * label's.
 *
 * Containment fix (Derek, 2026-11-22): the first cut let this
 * SVG fill its band (h-full w-full), and the band could not
 * shrink below the SVG's intrinsic size — the icons overflowed
 * their tabs and crowded out the names. The icon now has a
 * definite size (44px: most of the tab's content height,
 * roughly three times the 14px label) that always fits inside
 * the tab alongside the label, and the bands carry min-h-0 /
 * overflow-hidden so nothing can spill past the tab's edge.
 *
 * Height trim (Derek, 2026-11-22): the tabs then read a touch
 * too tall, so both tab bars (real and doorway snapshot) went
 * from h-20 / py-2 to h-16 / py-0.5 — the dead space above and
 * below the icon and label is trimmed, the icon and label
 * themselves are unchanged and stay fully visible, and at
 * 64px the tab is still comfortably above the 48px tap floor.
 *
 * Icon-only tabs (Derek, 2026-11-28): the text labels are
 * gone from the tabs entirely — each tab is just its icon
 * (the button's accessible name still carries the full
 * label), the bars are back to h-16 now that no label band
 * needs room, and the CURRENT tab's name shows instead as a
 * small label under the side's header title (see the header
 * strip on each side). The BIT tab bar got the same
 * treatment the same day.
 */
function TabIcon({ id }: { id: Tab }) {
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
  if (id === "meals") {
    // A calendar (Derek, 2026-11-27 — it was a clipboard
    // before): a rounded page with a header band, two hanger
    // rings over the top edge, and a grid of day dots.
    return (
      <svg {...common}>
        <rect x="4.5" y="5.5" width="15" height="14.5" rx="2" />
        <path d="M4.5 10h15" />
        <path d="M8.2 3.4v4M15.8 3.4v4" />
        <circle cx="8.4" cy="13.6" r="1.05" fill="currentColor" stroke="none" />
        <circle cx="12" cy="13.6" r="1.05" fill="currentColor" stroke="none" />
        <circle cx="15.6" cy="13.6" r="1.05" fill="currentColor" stroke="none" />
        <circle cx="8.4" cy="16.9" r="1.05" fill="currentColor" stroke="none" />
        <circle cx="12" cy="16.9" r="1.05" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (id === "dashboard") {
    // The Dashboard tab (Derek, 2026-11-27): the SM Rubel
    // template's own dashboard glyph — four rounded panels
    // in a grid, the same mark the preview's sidebar used.
    return (
      <svg {...common}>
        <rect x="4" y="4" width="7" height="9" rx="1.8" />
        <rect x="13.5" y="4" width="6.5" height="5.5" rx="1.8" />
        <rect x="13.5" y="12" width="6.5" height="8" rx="1.8" />
        <rect x="4" y="15.5" width="7" height="4.5" rx="1.8" />
      </svg>
    );
  }
  if (id === "shopping") {
    return (
      <svg {...common}>
        <path d="M7 3.8h10V20l-5-3.4L7 20z" />
        <path d="M9.7 8.2h4.6M9.7 11.4h4.6" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M9.8 6.8H19M9.8 12H19M9.8 17.2H19" />
      <circle cx="5.2" cy="6.8" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="5.2" cy="12" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="5.2" cy="17.2" r="1.25" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Chooser scene for the household side — Concept A (Derek,
 * 2026-11-27, implemented from the entry-animation preview he
 * approved): a photoreal front door seen from OUTSIDE, standing
 * on the stone path — wooden door centred in the frame, brass
 * fittings, glowing porch lanterns, flower bushes, terracotta
 * tile roof. The photograph is the preview's own
 * (client/src/assets/exterior-door.webp, copied from the
 * preview artifact he picked the concept in).
 *
 * The entry choreography is the preview's, beat for beat:
 *   1. key-in — a brass key slides in from the lower left into
 *      the lock medallion DEAD CENTRE of the scene (Derek:
 *      "center the key lock animation on the screen");
 *   2. unlocking — the key turns a quarter turn, the
 *      medallion's ring flips teal, and warm light blooms at
 *      the door;
 *   3. walking — the photograph dollies forward (scale 2.45,
 *      brightening) in one smooth smart-home-style glide while
 *      the doorway snapshot of the HIT first screen expands out
 *      of the door to fill the screen (the chooser's fill
 *      overlay), landing on the real Dashboard with no cut.
 * The phase is driven by the chooser (HitEntryPhase) on the
 * shared entry clock; the matching CSS lives in theme.css
 * (.hit-photo-*). Under prefers-reduced-motion the chooser
 * skips the walk entirely, as before.
 */
type HitEntryPhase = "idle" | "key-in" | "unlocking" | "walking";

function HousePhotoScene({
  phase,
  doorway,
}: {
  phase: HitEntryPhase;
  doorway?: ReactNode;
}) {
  return (
    <div
      className={`hit-photo-scene hit-photo-${phase} mb-2 min-h-0 w-full flex-1`}
      role="img"
      aria-label="A front door seen from outside, standing on the stone path"
    >
      {/* The walking layer: the photograph itself, plus the
          doorway snapshot riding over the door — both dolly
          forward together on the walking beat. */}
      <div className="hit-photo-zoom">
        <img
          className="hit-photo-img"
          src={hitDoorPhoto}
          alt=""
          draggable={false}
        />
        {doorway}
      </div>
      {/* Warm light answering the unlock, blooming at the door
          and growing through the walk. */}
      <div className="hit-door-glow" aria-hidden="true" />
      <div className="hit-photo-vignette" aria-hidden="true" />
      {/* No HUD text over the picture (Derek, 2026-11-27):
          the HIT · HOUSEHOLD chip and the LOCKED/UNLOCKED pill
          were removed so the chooser is just the pictures and
          the titles under them. The unlock still reads through
          the key turn, the medallion ring and the light bloom. */}
      {/* The lock medallion, dead centre of the scene: a
          photoreal brass deadbolt face (client/src/assets/
          lock-brass.webp — generated in the same photographic
          treatment as the door photo, warm light, brushed
          texture, its keyhole at its centre), clipped to the
          medallion's circle. Photoreal key & lock pass
          (Derek, 2026-11-27): "make the key and lock look
          more realistic like the pictures in the back" —
          photographic imagery matched to the photos, not
          drawn overlays. Its ring flips teal on the unlock
          beat (the CSS glow). */}
      <div className="hit-lock-medallion" aria-hidden="true">
        <img src={hitLockPhoto} alt="" draggable={false} />
      </div>
      {/* The key: a real photograph of a classic antique
          brass skeleton key (client/src/assets/key-brass.png
          — web-sourced photo with its own transparency,
          flipped so the bit leads; source in DATA-PLAN.md),
          resting lower-left on the stone path; it slides
          into the medallion on key-in, turns on unlocking,
          and fades as the walk begins. The lock keeps its
          door-scale size; the key is enlarged and brightened
          so it stays plainly visible through the animation
          (Derek, 2026-11-27 — he could not see the key at
          the earlier door-scale size), same beats and
          framing as before. */}
      <div className="hit-keywrap" aria-hidden="true">
        <img className="hit-key" src={entryKeyPhoto} alt="" draggable={false} />
      </div>
    </div>
  );
}

/**
 * Chooser scene for the business side — Concept D (Derek,
 * 2026-11-27, implemented from the entry-animation preview he
 * approved): the back of a dark cargo box truck at night,
 * seen head-on from behind on wet concrete — corrugated
 * roll-up cargo door centred in the frame, amber marker
 * lights along the top of the box, glowing red tail lights,
 * one dock light overhead. The photographs are the preview's
 * own (client/src/assets/cargo-truck.webp and
 * cargo-truck-open.webp, copied from the preview artifact he
 * picked the concept in): the second shows the same truck
 * with the door rolled up, boxes and crates stacked in teal
 * cargo light.
 *
 * The entry choreography is Concept A's template, beat for
 * beat, exactly as the preview ran it:
 *   1. key-in — a silver padlock key slides in from the lower
 *      left into the lock medallion DEAD CENTRE of the scene
 *      (the cargo lock, centred like every concept's);
 *   2. unlocking — the key turns a quarter turn, the
 *      medallion's ring flips teal, a teal glow blooms at the
 *      door and
 *      a seam of teal light lights along the bottom of the
 *      roll-up door — the cargo bay inside is lit;
 *   3. walking — the closed photograph crossfades to the
 *      rolled-up one while the view dollies forward (scale
 *      2.4, brightening) in the same smooth smart-home-style
 *      glide, and the doorway snapshot of the BIT first
 *      screen expands out of the cargo door to fill the
 *      screen (the chooser's fill overlay), landing on the
 *      real BIT side with no cut.
 * The phase is driven by the chooser (HitEntryPhase, shared
 * with the HIT entry) on the BIT entry clock; the matching
 * CSS lives in theme.css (.bit-cargo-*). Under
 * prefers-reduced-motion the chooser skips the walk entirely,
 * as before.
 */
function CargoPhotoScene({
  phase,
  doorway,
}: {
  phase: HitEntryPhase;
  doorway?: ReactNode;
}) {
  return (
    <div
      className={`bit-cargo-scene bit-cargo-${phase} mb-2 min-h-0 w-full flex-1`}
      role="img"
      aria-label="The back of a cargo truck at night, its roll-up door closed"
    >
      {/* The walking layer: both photographs (closed door,
          and the rolled-up door that crossfades in over it on
          the walking beat), plus the doorway snapshot riding
          over the cargo door — all dolly forward together. */}
      <div className="bit-cargo-zoom">
        <img
          className="bit-cargo-img"
          src={bitCargoPhoto}
          alt=""
          draggable={false}
        />
        <img
          className="bit-cargo-img bit-cargo-open-img"
          src={bitCargoOpenPhoto}
          alt=""
          draggable={false}
        />
        {doorway}
      </div>
      {/* Teal light answering the unlock, blooming at the
          cargo door and growing through the walk. */}
      <div className="bit-cargo-glow" aria-hidden="true" />
      {/* The seam of cargo light along the bottom of the
          roll-up door: lit on the unlock beat, widening as
          the door rolls up. */}
      <div className="bit-cargo-seam" aria-hidden="true" />
      <div className="hit-photo-vignette" aria-hidden="true" />
      {/* No HUD text over the picture (Derek, 2026-11-27):
          the BIT · BUSINESS chip and the LOCKED/UNLOCKED pill
          were removed, same as the HIT scene — just the
          picture and the title under it. */}
      {/* The lock medallion, dead centre of the scene: a
          photoreal brushed-steel lock face (client/src/
          assets/lock-steel.webp — generated in the same
          photographic treatment as the truck photo, cool
          night light with teal reflections, its keyhole at
          its centre), clipped to the medallion's circle.
          Same photoreal key & lock pass as the HIT side
          (Derek, 2026-11-27). Its ring flips teal on the
          unlock beat (the CSS glow). */}
      <div className="bit-lock-medallion" aria-hidden="true">
        <img src={bitLockPhoto} alt="" draggable={false} />
      </div>
      {/* The key: a real photograph of a brushed-silver
          padlock key (client/src/assets/key-silver.png —
          the key lifted out of the Vecteezy padlock photo
          Derek picked as "Look 3 — silver key on black",
          2026-11-28; source in DATA-PLAN.md), bit leading,
          resting lower-left on the roll-up door's lit
          slats; it slides into the medallion on key-in,
          turns on unlocking, and fades as the walk begins.
          Industrial steel to match the BIT side, where the
          HIT side keeps the old English brass key. Same
          visibility pass as the HIT key (Derek,
          2026-11-27): enlarged so it can actually be seen
          against the dark truck, same beats and framing
          as before; its brightness lift is gentler than
          the brass key's (the silver is already bright —
          see .bit-key in theme.css). */}
      <div className="bit-keywrap" aria-hidden="true">
        <img className="bit-key" src={bitKeyPhoto} alt="" draggable={false} />
      </div>
    </div>
  );
}

/**
 * Doorway preview (Beta 0.42): while a walk-in entry plays, the
 * open doorway of the scene carries a live snapshot of the side's
 * actual first screen — the real first-screen components,
 * rendered at a phone-width design size and scaled down to fill
 * the doorway opening exactly. The preview sits inside the
 * scene's zoom frame, so it grows with the walk-in zoom: as the
 * view moves through the doorway, all it sees is the first page
 * of the app, and the side that then mounts is that same screen
 * for real. It is a picture, not a control surface:
 * pointer-events are off and it is hidden from assistive tech.
 * The painted interiors drawn inside the scenes remain behind it
 * as the doorway's first-instant backdrop while the snapshot
 * fades in over the opening door.
 *
 * Pre-warmed (Beta 0.43): the chooser mounts both sides'
 * previews — invisible — shortly after it appears, so the heavy
 * first-screen render is long done before any tap; mounting it
 * mid-walk was what stalled the Beta 0.42 approach. Only the
 * entering side's preview goes `live` (its fade-in runs), and
 * `previewRef` exposes its element so the chooser can measure
 * its on-screen rectangle at the handoff and pass it to the
 * fill overlay (EntryFillOverlay below).
 *
 * The doorway rectangles are the scenes' own door openings, in
 * scene percent: the front door in the Concept A photograph
 * (roughly x 35–65%, y 19–75% of the displayed photo frame)
 * and the roll-up cargo door in the Concept D photograph
 * (roughly x 13–86%, y 17–71% of the displayed photo frame —
 * the landscape photograph is centre-cropped by the portrait
 * scene frame, and the door spans most of what remains).
 */
function DoorwayPreview({
  side,
  live = false,
  previewRef,
  children,
}: {
  side: "hit" | "bit";
  live?: boolean;
  previewRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const setRoot = (el: HTMLDivElement | null) => {
    ref.current = el;
    if (previewRef) previewRef.current = el;
  };
  const [box, setBox] = useState<{ w: number; h: number } | null>(
    null,
  );
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The design width the first screen is rendered at before
  // scaling: a typical phone content width, so the snapshot's
  // layout (header strip, tab bar, first rows) matches what the
  // side itself shows on a phone.
  const DESIGN_W = 400;
  const scale = box ? box.w / DESIGN_W : 0;
  const designH = box && scale > 0 ? box.h / scale : 0;
  const style: CSSProperties =
    side === "hit"
      ? {
          // Concept A (2026-11-27): the doorway is the front
          // door in the photograph — centred, spanning roughly
          // x 35–65% / y 19–75% of the displayed photo frame
          // (the cover crop centres on the door). The snapshot
          // rides inside the photo's walking zoom layer, so it
          // grows with the dolly until the fill overlay takes
          // over from its measured rectangle.
          left: "35%",
          top: "19%",
          width: "30%",
          height: "56%",
          borderRadius: "2px",
        }
      : {
          // Concept D (2026-11-27): the doorway is the roll-up
          // cargo door in the photograph — spanning roughly
          // x 13–86% / y 17–71% of the displayed photo frame
          // (see the header note). The snapshot rides inside
          // the photo's walking zoom layer, so it grows with
          // the dolly until the fill overlay takes over from
          // its measured rectangle.
          left: "13%",
          top: "17%",
          width: "73%",
          height: "54.5%",
          borderRadius: "3px",
        };
  return (
    <div
      ref={setRoot}
      className={`doorway-preview${live ? " doorway-preview-live" : ""}`}
      style={style}
      aria-hidden="true"
    >
      {box && scale > 0 && (
        <div
          className="doorway-preview-inner"
          style={{
            width: DESIGN_W,
            height: designH,
            transform: `scale(${scale})`,
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * Fill overlay (Beta 0.43; synchronized in Beta 0.44): the
 * expanding half of the walk-in. The chooser mounts it the
 * moment the scene's door has finished opening
 * (ENTRY_EXPAND_START_MS after the tap), while the approach
 * zoom is still running, and hands it the doorway snapshot's
 * on-screen rectangle at that instant. This fixed,
 * full-viewport layer renders the side's first screen at its
 * natural size — the same layout the real side is about to
 * mount — initially transform-scaled down onto the doorway
 * rectangle and clipped to it, so it continues the doorway
 * picture exactly; then the transform and the clip both open
 * over ENTRY_EXPAND_MS, timed to end at the same instant the
 * approach zoom ends (ENTRY_TOTAL_MS), when the snapshot
 * fills the whole screen of the device. The chosen side then
 * mounts beneath it and the overlay fades out over the
 * identical real screen (`leaving`), so the last step of the
 * walk is the snapshot becoming the app itself. Inert:
 * pointer-events off, hidden from assistive tech.
 */
function EntryFillOverlay({
  rect,
  leaving,
  startedAt,
  totalMs = ENTRY_TOTAL_MS,
  children,
}: {
  rect: DoorRect;
  leaving: boolean;
  startedAt: number;
  /** The entry clock this overlay lands on:
      HIT_ENTRY_TOTAL_MS for the Concept A key-unlock walk,
      BIT_ENTRY_TOTAL_MS for the Concept D cargo walk
      (2026-11-27). */
  totalMs?: number;
  children: ReactNode;
}) {
  const [go, setGo] = useState(false);
  // The expansion's duration, set when it starts to whatever
  // time remains on the shared walk-in clock, so it lands at
  // ENTRY_TOTAL_MS together with the approach zoom.
  const [expandMs, setExpandMs] = useState(ENTRY_EXPAND_MS);
  const [view] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 0,
    h: typeof window !== "undefined" ? window.innerHeight : 0,
  }));
  useEffect(() => {
    // Start the expansion on the second frame, once the
    // doorway-matched start state has painted, with its
    // duration trimmed to the time left until the zoom ends.
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setExpandMs(
          Math.max(
            0,
            totalMs - (performance.now() - startedAt),
          ),
        );
        setGo(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
    // startedAt is fixed for the life of this overlay.
  }, []);
  // The first screen's natural geometry: the app column is
  // max-w-2xl (672px) centred in the viewport, exactly as the
  // mounted side lays out — so the expanded snapshot lands
  // precisely where the real screen appears.
  const contentW = Math.min(view.w, 672);
  const childLeft = (view.w - contentW) / 2;
  const scale = contentW > 0 ? rect.width / contentW : 1;
  const expanded = go || leaving;
  return (
    <div
      className="entry-fill-overlay"
      aria-hidden="true"
      style={{
        opacity: leaving ? 0 : 1,
        clipPath: expanded
          ? "inset(0px 0px 0px 0px)"
          : `inset(${rect.top}px ${view.w - rect.left - rect.width}px ${view.h - rect.top - rect.height}px ${rect.left}px)`,
        transition: `clip-path ${expandMs}ms cubic-bezier(0.3, 0.7, 0.3, 1), opacity 0.35s ease-out`,
      }}
    >
      <div
        className="entry-fill-inner mx-auto w-full max-w-2xl"
        style={{
          transform: expanded
            ? "none"
            : `translate(${rect.left - childLeft}px, ${rect.top}px) scale(${scale})`,
          transformOrigin: "0 0",
          transition: expanded
            ? `transform ${expandMs}ms cubic-bezier(0.3, 0.7, 0.3, 1)`
            : "none",
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The household side's first screen, as the doorway snapshot
 * shows it (Beta 0.42): the same header strip and tab bar the
 * side itself opens with, over the tab it opens on — the
 * Dashboard (the first tab since the SM Rubel implementation,
 * 2026-11-27; the snapshot wears the same .hit-rubel skin).
 * Rendered inside the doorway preview and, at natural
 * size, in the walk-in fill overlay (Beta 0.43) — both inert,
 * pointer-events off; the real side mounts separately when the
 * walk-in lands.
 */
function HitFirstScreen() {
  // The doorway snapshot shows the household side in ITS OWN
  // Day/Night mode (per-side appearance, themeMode.ts), whatever
  // mode the chooser around it is in.
  const [hitMode] = useThemeMode("hit");
  return (
    <div
      className="hit-rubel px-4 pb-4"
      data-theme={themeStamp(hitMode)}
      style={{ backgroundColor: "var(--bg)" }}
    >
      <div className="flex items-center gap-2 pt-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <span
            className="whitespace-nowrap font-extrabold"
            style={{
              color: "var(--accent)",
              fontSize: "clamp(15px, 4.4vw, 24px)",
              lineHeight: 1.15,
            }}
          >
            Household Inventory Tracker
          </span>
          {/* The snapshot always opens on the Dashboard, so
              its tab-name label is fixed — the real header
              below reads the live tab the same way. */}
          <span
            className="text-[13px] font-bold leading-tight"
            style={{ color: "var(--dim)" }}
          >
            Dashboard
          </span>
        </div>
        <GearButton open={false} onClick={() => {}} />
      </div>
      <nav aria-label="Household lists" className="pt-2">
        <div
          className="flex rounded-full p-1"
          style={{ backgroundColor: "var(--surface)" }}
          role="group"
        >
          {TABS.map((t) => (
            <span
              key={t.id}
              className="flex h-16 min-w-0 flex-1 items-center justify-center overflow-hidden rounded-full px-1 py-0.5"
              style={
                t.id === "dashboard"
                  ? {
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }
                  : { color: "var(--dim)" }
              }
            >
              <TabIcon id={t.id} />
            </span>
          ))}
        </div>
      </nav>
      <Suspense fallback={<ChunkLoading label="Dashboard" />}>
        <HitDashboard onGoTab={() => {}} />
      </Suspense>
    </div>
  );
}

/**
 * The launch chooser: shown on every fresh launch, before any tabs.
 * Two large tappable choices — HIT (the household side, unchanged)
 * and BIT (the business side, its own data). Each side's settings
 * drawer (the gear beside its title) carries the switch control
 * that goes straight to the other side — "Switch to BIT" on the
 * household side lands directly on BIT, "Switch to HIT" on the
 * business side lands directly on HIT; neither returns here.
 *
 * Walk-through entry (Beta 0.40): tapping a choice does not jump
 * straight in. The scene's door opens — the house's front door
 * swings in to a warm-lit hall, the truck's cargo side door
 * slides back to its shelved interior (the truck stops first) —
 * and the view walks forward through the doorway, the scene
 * zooming in on the opening until it fills the frame; only then
 * does the chosen side mount, so stepping through the door lands
 * on that side's first screen. The other card fades back while
 * this plays. Under prefers-reduced-motion there is no walk:
 * the tap goes straight in, as before.
 *
 * Smoothed handoff (Beta 0.41): the zoom's easing no longer
 * accelerates into a dead stop — it eases in, builds, and
 * settles at the doorway — and the mounted side fades in
 * (.side-enter in theme.css) as the chooser finishes fading
 * out, so the swap reads as one continuous crossfade.
 *
 * Doorway snapshot (Beta 0.42): the open doorway no longer
 * shows a painted interior — it carries a live snapshot of the
 * side's actual first screen (DoorwayPreview above), which
 * fills the doorway and grows with the zoom, so walking in,
 * all you see is the first page of the app. No text shows
 * during the transition.
 *
 * Smooth entry (Beta 0.43): the Beta 0.42 walk stalled
 * mid-approach — the snapshot mounted 350ms after the tap,
 * dropping a full first-screen render onto the main thread
 * mid-zoom, and the zoom's keyframes crawled before jumping.
 * Both snapshots now pre-render, hidden, shortly after the
 * chooser appears (HIT at 400ms, BIT at 900ms, staggered so
 * the chooser's own first paint stays light), so a tap starts
 * a walk in which nothing heavy mounts.
 *
 * Synchronized finish (Beta 0.44): the approach and the
 * expansion are one motion on a single clock
 * (ENTRY_TOTAL_MS). The zoom runs continuously for the whole
 * entry while the snapshot fades in over the opening door;
 * the moment the door has finished opening
 * (ENTRY_EXPAND_START_MS) the chooser measures the doorway
 * snapshot where it sits on screen at that instant and hands
 * it to App's fill overlay (EntryFillOverlay), which starts
 * expanding the snapshot out of the doorway while the zoom
 * keeps approaching; the expansion's duration is trimmed to
 * the time remaining, so the zoom and the expansion finish
 * at the same instant (ENTRY_TOTAL_MS), when the real side
 * mounts under the full-screen snapshot, which fades out
 * over it.
 *
 * Concept A entry (Derek, 2026-11-27): the HIT card is no
 * longer the drawn house — it is the approved preview's
 * photoreal front door from outside (HousePhotoScene), and
 * its entry is the preview's key-unlock choreography on its
 * own clock (HIT_ENTRY_* above): the brass key slides into
 * the lock medallion centred on the scene, turns, the pill
 * flips to UNLOCKED and warm light blooms; then the photo
 * dollies in while the same doorway-snapshot fill overlay
 * expands the HIT first screen out of the door, landing on
 * the Dashboard at HIT_ENTRY_TOTAL_MS. Both sides' Settings
 * also gained "Back to entry doors", so the chooser is
 * reachable again from inside.
 *
 * Concept D entry (Derek, 2026-11-27): the BIT card is no
 * longer the drawn truck — it is the approved preview's
 * photoreal cargo truck from behind at night
 * (CargoPhotoScene), running the same key-unlock template
 * on the BIT clock (BIT_ENTRY_* above): the brass key
 * slides into the cargo lock medallion centred on the
 * scene, turns, the pill flips to UNLOCKED, a teal glow
 * blooms and the seam of light lights under the roll-up
 * door; then the photograph crossfades to the door rolled
 * up and dollies in while the same fill overlay expands
 * the BIT first screen out of the cargo door, landing on
 * the BIT side at BIT_ENTRY_TOTAL_MS. The drawn TruckScene
 * and the Beta 0.40–0.44 truck walk are retired.
 *
 * First-tap fix (Beta 0.47): the cards used to enter on the
 * synthesized `click` alone, and on touch webviews that click
 * is unreliable as the FIRST tap on this screen — it is only
 * dispatched ~300ms after the finger lifts, and it is dropped
 * entirely when the tapped card's contents shift or repaint
 * between touch-down and touch-up (these cards hold
 * constantly animating scenes, and the pre-warm timers mount
 * two full first-screen renders inside them at 400ms/900ms).
 * The swallowed click read as "the first touch isn't
 * acknowledged; press twice". The cards now enter on
 * `pointerdown` — the instant the finger lands, before any
 * click synthesis — with `touch-action: manipulation` so no
 * double-tap-zoom delay applies, and a synchronous ref guard
 * in pick() so the click that still follows a tap (and a
 * keyboard click, which arrives with no pointerdown) can
 * neither restart nor double the entry.
 *
 * Fixed screen + release-to-open (Derek, 2026-11-28,
 * superseding the pointerdown entry above): the entry screen
 * cannot be scrolled AT ALL — it stays fixed with no bounce
 * or rubber-banding, even mid-gesture — and a door opens on
 * the finger's RELEASE, resolved from where the finger is
 * when it lifts, NOT where it landed. Pressing on BIT,
 * sliding up onto HIT and releasing there opens HIT;
 * releasing outside both doors opens nothing. The chooser
 * root is position:fixed over the whole viewport, the
 * document's scroll and overscroll are locked for as long as
 * it is mounted, touchmove on it is swallowed outright, and
 * the whole surface is touch-action:none. The gesture is
 * tracked on the chooser container (pointerdown records the
 * active pointer, pointermove tracks which door is currently
 * under the finger and highlights it, pointerup resolves the
 * door from the release point against the doors' on-screen
 * rectangles, pointercancel abandons the gesture); a window
 * pointerup backstop resolves a release that lands outside
 * the container the same way. Keyboard / assistive activation
 * still enters through the buttons' click, and pick()'s ref
 * guard keeps the click that follows a release from entering
 * twice. Reduced-motion is untouched: pick() still goes
 * straight in with no walk.
 */
function LaunchChooser({
  onPick,
  onEnterFill,
  hitPreview,
  bitPreview,
}: {
  onPick: (side: Side) => void;
  onEnterFill: (
    side: "hit" | "bit",
    rect: DoorRect,
    startedAt: number,
  ) => void;
  hitPreview: ReactNode;
  bitPreview: ReactNode;
}) {
  const [entering, setEntering] = useState<"hit" | "bit" | null>(null);
  // Concept A key-unlock phases (2026-11-27): the HIT entry's
  // beats — the brass key slides into the centred lock
  // (key-in), turns and unlocks (unlocking), then the photo
  // walks in (walking). Driven by timers in pick() on the
  // HIT entry clock; idle whenever HIT is not entering.
  const [hitPhase, setHitPhase] = useState<HitEntryPhase>("idle");
  // Concept D key-unlock phases (2026-11-27): the BIT entry's
  // beats — the brass key slides into the centred cargo lock
  // (key-in), turns and unlocks with the teal seam lit
  // (unlocking), then the door rolls up and the photo walks
  // in (walking). Driven by timers in pick() on the BIT entry
  // clock; idle whenever BIT is not entering.
  const [bitPhase, setBitPhase] = useState<HitEntryPhase>("idle");
  // Pre-warmed doorway snapshots (Beta 0.43): each side's
  // preview mounts — invisible, opacity 0 — on its stagger
  // timer after the chooser appears, so its first-screen
  // render is done before any tap. A tap that lands before a
  // side's timer still mounts that side's preview at the tap
  // (the entering check in the doorway props below), just
  // without the head start.
  const [hitWarmed, setHitWarmed] = useState(false);
  const [bitWarmed, setBitWarmed] = useState(false);
  const hitPreviewRef = useRef<HTMLDivElement | null>(null);
  const bitPreviewRef = useRef<HTMLDivElement | null>(null);
  const [reducedMotion] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const timer = useRef<number | null>(null);
  const fillTimer = useRef<number | null>(null);
  const phaseTimers = useRef<number[]>([]);
  // Synchronous entry guard (Beta 0.47): the release fires
  // pick() on pointerup and the click that follows it lands
  // before the `entering` state has committed, so this ref is
  // what makes the pair act as exactly one entry. It also
  // turns a genuine double-tap into a no-op instead of a
  // restarted walk.
  const pickedRef = useRef(false);
  const warmTimers = useRef<number[]>([]);
  // Release-to-open gesture tracking (Derek, 2026-11-28): the
  // chooser surface element, the two door buttons (their
  // on-screen rectangles decide which door a release opens),
  // the pointer currently down, and the door currently under
  // that pointer (highlighted, so the target visibly follows
  // the finger as it slides between the doors).
  const chooserRef = useRef<HTMLDivElement | null>(null);
  const hitDoorRef = useRef<HTMLButtonElement | null>(null);
  const bitDoorRef = useRef<HTMLButtonElement | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const [pressedDoor, setPressedDoor] = useState<"hit" | "bit" | null>(
    null,
  );
  useEffect(() => {
    warmTimers.current = [
      window.setTimeout(() => setHitWarmed(true), 400),
      window.setTimeout(() => setBitWarmed(true), 900),
    ];
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (fillTimer.current !== null)
        window.clearTimeout(fillTimer.current);
      phaseTimers.current.forEach((t) => window.clearTimeout(t));
      warmTimers.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // Fixed entry screen (Derek, 2026-11-28): while the chooser
  // is mounted the document itself cannot scroll or
  // rubber-band — html/body overflow and overscroll are locked
  // (restored on unmount, when a side takes over) — and every
  // touchmove over the chooser surface is swallowed with a
  // non-passive listener, so no gesture can move the screen
  // even mid-press. The surface is also touch-action:none and
  // the App root is position:fixed while the chooser shows.
  useEffect(() => {
    const doc = document.documentElement;
    const body = document.body;
    const prev = {
      docOverflow: doc.style.overflow,
      docOverscroll: doc.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior,
    };
    doc.style.overflow = "hidden";
    doc.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";
    const el = chooserRef.current;
    const stopMove = (e: TouchEvent) => e.preventDefault();
    el?.addEventListener("touchmove", stopMove, { passive: false });
    return () => {
      doc.style.overflow = prev.docOverflow;
      doc.style.overscrollBehavior = prev.docOverscroll;
      body.style.overflow = prev.bodyOverflow;
      body.style.overscrollBehavior = prev.bodyOverscroll;
      el?.removeEventListener("touchmove", stopMove);
    };
  }, []);

  const pick = (side: "hit" | "bit") => {
    if (pickedRef.current || entering !== null) return;
    pickedRef.current = true;
    if (reducedMotion) {
      onPick(side);
      return;
    }
    setEntering(side);
    // The walk-in's shared clock starts at the release; the
    // overlay times its expansion against it so both motions
    // finish together.
    const startedAt = performance.now();
    // Concept A (2026-11-27): the HIT entry runs the
    // key-unlock beats — key-in at the release, unlocking when the
    // slide lands (HIT_ENTRY_KEY_MS), walking when the turn
    // lands (HIT_ENTRY_EXPAND_START_MS) — and lands on the
    // HIT clock. Concept D (2026-11-27) runs the BIT entry on
    // the same beats on its own clock (BIT_ENTRY_*).
    const expandStartMs =
      side === "hit" ? HIT_ENTRY_EXPAND_START_MS : BIT_ENTRY_EXPAND_START_MS;
    const totalMs = side === "hit" ? HIT_ENTRY_TOTAL_MS : BIT_ENTRY_TOTAL_MS;
    if (side === "hit") {
      setHitPhase("key-in");
      phaseTimers.current = [
        window.setTimeout(
          () => setHitPhase("unlocking"),
          HIT_ENTRY_KEY_MS,
        ),
        window.setTimeout(
          () => setHitPhase("walking"),
          HIT_ENTRY_EXPAND_START_MS,
        ),
      ];
    }
    if (side === "bit") {
      setBitPhase("key-in");
      phaseTimers.current = [
        window.setTimeout(
          () => setBitPhase("unlocking"),
          BIT_ENTRY_KEY_MS,
        ),
        window.setTimeout(
          () => setBitPhase("walking"),
          BIT_ENTRY_EXPAND_START_MS,
        ),
      ];
    }
    // Takeover (Beta 0.44): the moment the door has finished
    // opening, measure the doorway snapshot where it sits on
    // screen at that instant — mid-zoom — and hand that
    // rectangle to the fill overlay, which starts expanding
    // the snapshot from there while the zoom continues. If
    // the preview never mounted (no element to measure), the
    // entry simply ends with the side mounting, as before.
    fillTimer.current = window.setTimeout(() => {
      const el =
        side === "hit" ? hitPreviewRef.current : bitPreviewRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        onEnterFill(
          side,
          {
            left: r.left,
            top: r.top,
            width: r.width,
            height: r.height,
          },
          startedAt,
        );
      }
    }, expandStartMs);
    timer.current = window.setTimeout(() => onPick(side), totalMs);
  };

  // Release-to-open (Derek, 2026-11-28; see the header note):
  // a press alone opens NOTHING. pointerdown only records the
  // active pointer; pointermove tracks which door is under it
  // (highlighted via pressedDoor, so the target visibly
  // follows the finger); pointerup resolves the door from the
  // RELEASE point against the doors' on-screen rectangles and
  // enters that door — press BIT, slide up to HIT, release,
  // and HIT opens. A release outside both doors (the gap
  // between them, the padding around them) opens nothing, and
  // pointercancel abandons the gesture. The buttons' click
  // stays for keyboard / assistive activation, which produces
  // a click with no pointer gesture; pick()'s ref guard keeps
  // the click that follows a release from entering twice.
  const doorAtPoint = (x: number, y: number): "hit" | "bit" | null => {
    const hit = hitDoorRef.current?.getBoundingClientRect();
    if (
      hit &&
      x >= hit.left &&
      x <= hit.right &&
      y >= hit.top &&
      y <= hit.bottom
    )
      return "hit";
    const bit = bitDoorRef.current?.getBoundingClientRect();
    if (
      bit &&
      x >= bit.left &&
      x <= bit.right &&
      y >= bit.top &&
      y <= bit.bottom
    )
      return "bit";
    return null;
  };
  const trackDoor = (door: "hit" | "bit" | null) =>
    setPressedDoor((prev) => (prev === door ? prev : door));
  const gestureDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pickedRef.current || entering !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (activePointerRef.current !== null) return;
    activePointerRef.current = e.pointerId;
    trackDoor(doorAtPoint(e.clientX, e.clientY));
  };
  const gestureMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current !== e.pointerId) return;
    trackDoor(doorAtPoint(e.clientX, e.clientY));
  };
  const resolveRelease = (pointerId: number, x: number, y: number) => {
    if (activePointerRef.current !== pointerId) return;
    activePointerRef.current = null;
    trackDoor(null);
    const target = doorAtPoint(x, y);
    if (target) pick(target);
  };
  const gestureUp = (e: ReactPointerEvent<HTMLDivElement>) =>
    resolveRelease(e.pointerId, e.clientX, e.clientY);
  const cancelGesture = (pointerId: number) => {
    if (activePointerRef.current !== pointerId) return;
    activePointerRef.current = null;
    trackDoor(null);
  };
  const gestureCancel = (e: ReactPointerEvent<HTMLDivElement>) =>
    cancelGesture(e.pointerId);
  // Window backstop: a release that lands outside the chooser
  // surface (over the top scrim, or the pointer leaving the
  // webview mid-gesture) still resolves — or abandons — the
  // tracked gesture by the same release-point rule, instead
  // of leaving it stuck. Re-registered every render so the
  // closures stay current; resolveRelease's pointer check
  // makes a release already handled on the surface a no-op.
  useEffect(() => {
    const up = (e: PointerEvent) =>
      resolveRelease(e.pointerId, e.clientX, e.clientY);
    const cancel = (e: PointerEvent) => cancelGesture(e.pointerId);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  });

  return (
    <div
      ref={chooserRef}
      onPointerDown={gestureDown}
      onPointerMove={gestureMove}
      onPointerUp={gestureUp}
      onPointerCancel={gestureCancel}
      className={`flex min-h-0 flex-1 flex-col touch-none py-2 select-none ${entering !== null ? "chooser-fade chooser-fade-long" : ""}`}
    >
      {/* Pictures only (Derek, 2026-11-27): no header at the
          top and no instructions — the two entry pictures fill
          the screen, each with only its title under it. The
          chooser is FIXED (Derek, 2026-11-28): the App root is
          position:fixed while it shows, the document scroll
          and overscroll are locked, touchmove is swallowed and
          the surface is touch-action:none, so nothing scrolls
          or rubber-bands — and a door opens on the finger's
          release, on whichever door is under it at that moment
          (the gesture handlers on this surface). */}
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <button
          ref={hitDoorRef}
          type="button"
          onClick={() => pick("hit")}
          disabled={entering === "bit"}
          aria-label="HIT — Household Inventory Tracker"
          className={`flex min-h-0 flex-1 flex-col touch-none rounded-2xl border-2 p-2 text-left ${entering === "bit" ? "chooser-card-away" : ""}`}
          style={{
            borderColor: "var(--accent)",
            backgroundColor: "var(--surface)",
            // The door currently under the finger carries an
            // inset ring, so the release target visibly
            // follows the finger between the doors.
            ...(pressedDoor === "hit"
              ? { boxShadow: "inset 0 0 0 4px var(--accent)" }
              : {}),
          }}
        >
          {/* Concept A (2026-11-27): the photoreal front door
              from outside, with the centred key lock — no
              scene-zoom frame; the photograph does its own
              dolly on the walking beat. The doorway snapshot
              goes live as the walk begins, and the fill
              overlay expands it out of the door. */}
          <HousePhotoScene
            phase={hitPhase}
            doorway={
              hitWarmed || entering === "hit" ? (
                <DoorwayPreview
                  side="hit"
                  live={hitPhase === "walking"}
                  previewRef={hitPreviewRef}
                >
                  {hitPreview}
                </DoorwayPreview>
              ) : undefined
            }
          />
          <span className="shrink-0 text-xl font-bold">
            HIT — Household Inventory Tracker
          </span>
        </button>
        <div className="bit-scope flex min-h-0 flex-1 flex-col">
          <button
            ref={bitDoorRef}
            type="button"
            onClick={() => pick("bit")}
            disabled={entering === "hit"}
            aria-label="BIT — Business Inventory Tracker"
            className={`flex h-full min-h-0 w-full flex-1 flex-col touch-none rounded-2xl border-2 p-2 text-left ${entering === "hit" ? "chooser-card-away" : ""}`}
            style={{
              borderColor: "var(--accent)",
              backgroundColor: "var(--surface)",
              ...(pressedDoor === "bit"
                ? { boxShadow: "inset 0 0 0 4px var(--accent)" }
                : {}),
            }}
          >
            {/* Concept D (2026-11-27): the photoreal cargo
                truck from behind at night, with the centred
                key lock — no scene-zoom frame; the photographs
                do their own crossfade and dolly on the walking
                beat. The doorway snapshot goes live as the walk
                begins, and the fill overlay expands it out of
                the cargo door. */}
            <CargoPhotoScene
              phase={bitPhase}
              doorway={
                bitWarmed || entering === "bit" ? (
                  <DoorwayPreview
                    side="bit"
                    live={bitPhase === "walking"}
                    previewRef={bitPreviewRef}
                  >
                    <div
                      className="px-4 pb-4"
                      style={{ backgroundColor: "#0a0e0c" }}
                    >
                      {bitPreview}
                    </div>
                  </DoorwayPreview>
                ) : undefined
              }
            />
            <span className="shrink-0 text-xl font-bold">
              BIT — Business Inventory Tracker
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  // Offline counting (2026-11-27 build): counts tapped with no
  // connection wait in the on-device outbox; the engine replays
  // them on launch / reconnect / foreground, and the bar at the
  // bottom of the screen carries the plain-language prompts
  // (saved on this device / waiting to sync / all caught up).
  useOutboxEngine();
  // A fresh launch lands on the chooser; entering a side shows that
  // side's interface, and each side's switch control jumps straight
  // to the other side (never back here). Component state only —
  // nothing is persisted, so relaunching the app always shows the
  // chooser again.
  const [side, setSide] = useState<Side>("chooser");
  // Day / Night appearance (2026-11-22): PER SIDE — each side's
  // own Accessibility / Appearance tab holds its toggle and each
  // choice is remembered separately (themeMode.ts). The HIT
  // side's root below carries the HIT stamp; BitApp's root
  // carries the BIT stamp. This effect mirrors the OPEN side's
  // mode onto <html> so the page backdrop and the safe-area
  // scrim behind the side follow it; the chooser is always Day.
  const [hitMode] = useThemeMode("hit");
  const [bitMode] = useThemeMode("bit");
  // The app's one clock (Derek, 2026-11-22): ONE time zone for
  // the whole app, chosen in Settings on either side and saved
  // on the account settings row (default America/Toronto).
  // As soon as the saved zone lands, it stamps dateFormat.ts's
  // active zone, so every timestamp, "today", and day boundary
  // on both sides is figured in it; until then the cached zone
  // (or the Eastern default) applies. The Settings picker's own
  // save stamps it immediately and refreshes every query, so a
  // change re-renders the whole app in the new zone at once.
  const accountSettings = useQuery({
    queryKey: ["account-settings"],
    queryFn: () => api.getAccountSettings({}),
  });
  // First-run setup gate (Derek, 2026-12-11): the HIT
  // questionnaire is PART of the app and stays dormant — it
  // presents itself only when the household side is entered and
  // setup has never been completed on this install: on the
  // inaugural entry, or on the first HIT entry after the user
  // started on the BIT side and later opens this one. (Mark's
  // fresh install never saw it: it used to exist only as a
  // Settings entry that nothing ever opened.) Once presented,
  // finishing it — or tapping its "Set up later" — closes the
  // gate for the rest of the launch; a later launch presents it
  // again only while setup is still unfinished, and a completed
  // setup never triggers it. It stays re-runnable any time from
  // HIT Settings → Household Setup. The BIT side's counterpart
  // is its setup wizard, which already presents itself on entry
  // whenever no business exists yet — so each side's
  // questionnaire fires on that side's own first entry, in
  // whichever order the doors are first opened. The query starts
  // here, on the chooser, so the answer is in hand by the time a
  // door is picked; the shared ["household-setup"] key is the
  // same one the questionnaire itself reads and invalidates.
  const householdSetupGate = useQuery({
    queryKey: ["household-setup"],
    queryFn: () => api.getHouseholdSetup({}),
  });
  const [hitSetupGateClosed, setHitSetupGateClosed] =
    useState(false);
  // The gate latches open once presented: finishing the
  // questionnaire saves the setup, which flips hitSetupNeeded
  // off — without the latch the gate would vanish the instant
  // the save lands and the user would never see the
  // questionnaire's own "Setup saved" screen. Only its close
  // (the finish screen's Back, or "Set up later") lets the HIT
  // side take over.
  const [hitSetupGateHeld, setHitSetupGateHeld] = useState(false);
  const hitSetupNeeded =
    householdSetupGate.data != null &&
    (householdSetupGate.data.setup == null ||
      householdSetupGate.data.setup.completedAt == null);
  const showHitSetupGate =
    side === "hit" &&
    !hitSetupGateClosed &&
    (hitSetupNeeded || hitSetupGateHeld);
  useEffect(() => {
    if (showHitSetupGate) setHitSetupGateHeld(true);
  }, [showHitSetupGate]);
  // While the gate's answer is still loading, the HIT side waits
  // rather than flashing its tabs and then swapping in the
  // questionnaire; a failed read never gates (the side opens as
  // usual and setup stays one tap away in Settings).
  const hitSetupGateLoading =
    side === "hit" &&
    householdSetupGate.data == null &&
    !householdSetupGate.isError;
  const savedTimeZone = accountSettings.data?.timeZone;
  useEffect(() => {
    if (savedTimeZone) setAppTimeZone(savedTimeZone);
  }, [savedTimeZone]);
  useEffect(() => {
    const stamp =
      side === "hit"
        ? themeStamp(hitMode)
        : side === "bit"
          ? themeStamp(bitMode)
          : undefined;
    if (stamp) document.documentElement.dataset.theme = stamp;
    else delete document.documentElement.dataset.theme;
    // The open side is stamped too (Derek, 2026-12-07): the
    // shell root (.hatch-space-root) paints its bottom
    // safe-area strip and the overscroll backdrop from the
    // :root tokens — the Day beige — because BIT's dark tokens
    // only exist inside .bit-scope. theme.css keys off this
    // stamp to hold the whole page backdrop at the BIT ground
    // colour while BIT is open, so scrolling to the end of a
    // BIT page never shows beige.
    document.documentElement.dataset.side = side;
  }, [side, hitMode, bitMode]);
  // Walk-in fill overlay (Beta 0.43; synchronized in
  // Beta 0.44): when the door has finished opening the
  // chooser reports the doorway snapshot's on-screen
  // rectangle and the tap's timestamp; the overlay
  // (EntryFillOverlay) expands the snapshot from there to
  // fill the screen, timed to finish with the approach zoom,
  // and once the real side has mounted beneath it, the
  // overlay fades out and clears.
  const [fill, setFill] = useState<{
    side: "hit" | "bit";
    rect: DoorRect;
    startedAt: number;
  } | null>(null);
  const [fillLeaving, setFillLeaving] = useState(false);
  useEffect(() => {
    if (side === "chooser" || fill === null || fillLeaving) return;
    setFillLeaving(true);
    const t = window.setTimeout(() => {
      setFill(null);
      setFillLeaving(false);
    }, 420);
    return () => window.clearTimeout(t);
  }, [side, fill, fillLeaving]);
  // The HIT side opens on the Dashboard tab (Derek,
  // 2026-11-27 — the new tab at the top of the menu).
  const [tab, setTab] = useState<Tab>("dashboard");
  // The BIT business being worked on (Beta 0.33): held here, above
  // the sides, because BitApp remounts on every side switch —
  // the business picked in BIT Settings must still be the one in
  // use after a trip to HIT and back. Null = the first business,
  // the pre-switcher behaviour.
  const [bitBusinessId, setBitBusinessId] = useState<number | null>(null);
  // The TFS hall last worked on (Beta 0.35): switching the
  // business back to TFS needs to know which hall to land on
  // (the hall pick itself lives inside the TFS entry on the
  // Business page since Beta 0.37). Held here for the same
  // remount reason; BitApp keeps it current whenever a TFS
  // hall is the active business. Null = no hall worked on yet
  // this launch; the business switcher then lands on the first
  // TFS hall.
  const [bitTfsHallId, setBitTfsHallId] = useState<number | null>(null);
  // The Cloud connection inside the HIT settings drawer's
  // Connect page (Beta 0.35; the entry was renamed from
  // "Connect Cloud" to "Connect" on 2026-11-27 and now also
  // holds the Google Calendar and Gmail connections): the Cloud
  // connection itself lives on the BIT side, per business — so
  // its button switches straight to BIT with its Connect Cloud
  // panel already open. The plain "Switch to BIT" entry sets
  // this back to false.
  const [bitOpenCloud, setBitOpenCloud] = useState(false);
  // Settings panel pages (Derek, 2026-11-27): a Settings entry's
  // page opens INSIDE the settings panel itself — the panel fills
  // with the chosen page and the app screen behind it is never
  // replaced, so the user stays on the tab they were on. Which
  // page fills the panel, or null for the entry list:
  // "account" (Accessibility / Appearance), "setup" (Household
  // Setup — the Alpha 0.90 questionnaire; from here it can be
  // re-run any time, and on an install where setup was never
  // completed it also presents itself on HIT entry — the
  // first-run gate above), "backups" (Backups &
  // safeguards, Beta 0.29 — the same page opens from the BIT
  // side's drawer; a backup covers both sides together),
  // "activity" (the Activity log, moved out of the HIT List tab;
  // it keeps only the 15 most recent entries), "meals" (the Meal
  // List, moved out of the Meal Planner tab 2026-11-27) and
  // "analytics" (the monthly-report archive, moved out of the
  // tab bar 2026-11-22 — same archive, same monthly generation).
  const [settingsPage, setSettingsPage] = useState<
    | "account"
    | "setup"
    | "backups"
    | "activity"
    | "meals"
    | "analytics"
    | "swipe"
    | "connect"
    | "privacy"
    | "terms"
    | "deleteAccount"
    | null
  >(null);
  // Settings category flow (Derek, 2026-11-27): the drawer's
  // first view lists the CATEGORIES (General, Appearance &
  // Accessibility, Data & Backup, Insights, App); tapping one
  // flows to a page of that category's options, and tapping an
  // option flows on to its page (settingsPage above) — the
  // Household Setup step-through pattern applied to the whole
  // drawer. settingsCategory is the category whose options are
  // showing (or whose option page is open); null shows the
  // category list itself.
  // "appearance" is deliberately NOT a category here (Derek,
  // 2026-11-28): Appearance & Accessibility held exactly one
  // option ("Accessibility / Appearance"), so its category page
  // was just the same button again. Tapping the category row
  // now opens the Accessibility / Appearance page directly
  // (settingsPage "account", category left null), so the
  // header's Back returns straight to the category list.
  const [settingsCategory, setSettingsCategory] = useState<
    "general" | "refresh" | "data" | "insights" | "app" | null
  >(null);
  const HIT_SETTINGS_CATEGORIES = [
    { key: "general", label: "General" },
    { key: "refresh", label: "Refresh" },
    { key: "appearance", label: "Appearance & Accessibility" },
    { key: "data", label: "Data & Backup" },
    { key: "insights", label: "Insights" },
    { key: "app", label: "App" },
  ] as const;
  const settingsCategoryLabel =
    HIT_SETTINGS_CATEGORIES.find((c) => c.key === settingsCategory)
      ?.label ?? "Settings";
  // Settings drawer: opened by the gear beside the app title; it
  // holds the category list, each category's options page, and
  // whichever page a chosen option fills it with.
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

  // The two sides' first screens, as snapshots: the chooser's
  // doorway previews show them scaled into the door openings,
  // and the walk-in fill overlay (Beta 0.43) shows the entering
  // side's at natural size as it expands to fill the screen.
  // The same elements feed both — each place mounts its own
  // instance.
  const hitFirstScreenEl = <HitFirstScreen />;
  const bitPreviewEl = (
    <Suspense fallback={<ChunkLoading label="BIT" />}>
      <BitApp
      onSwitch={() => {}}
      activeBusinessId={bitBusinessId}
      onActiveBusinessChange={() => {}}
      lastTfsHallId={bitTfsHallId}
      onLastTfsHallChange={() => {}}
      openCloudOnMount={false}
      />
    </Suspense>
  );

  return (
    <div
      className={
        side === "chooser"
          ? // Fixed entry screen (Derek, 2026-11-28): the
            // chooser root is pinned over the whole viewport —
            // it cannot scroll, bounce or rubber-band at all;
            // the document lock in LaunchChooser backs this up.
            "fixed inset-0 overflow-hidden overscroll-none bg-[var(--bg)]"
          : // Page bottom lock (Derek, 2026-12-07):
            // .page-bottom-lock stretches the page to the
            // screen's bottom edge (100dvh + the shell root's
            // bottom safe-area padding), so no strip past the
            // page end can show the :root beige.
            "page-bottom-lock min-h-screen bg-[var(--bg)]"
      }
      style={
        side === "hit"
          ? {
              backgroundColor:
                hitMode === "night" ? "#101215" : "#f3f3f0",
            }
          : side === "bit"
            ? { backgroundColor: "#0a0e0c" }
            : undefined
      }
    >
      <SafeAreaTopScrim
        backgroundColor={
          side === "hit"
            ? hitMode === "night"
              ? "#101215"
              : "#f3f3f0"
            : side === "bit"
              ? "#0a0e0c"
              : "var(--bg)"
        }
      />
      <OfflineSyncBar />
      <main
        className={
          side === "chooser"
            ? "mx-auto flex h-full min-h-0 w-full max-w-2xl flex-col touch-none px-2"
            : "mx-auto w-full max-w-2xl px-4 pb-4"
        }
      >
        {side === "chooser" && (
          <LaunchChooser
            onPick={(s) => setSide(s)}
            onEnterFill={(s, rect, startedAt) =>
              setFill({ side: s, rect, startedAt })
            }
            hitPreview={hitFirstScreenEl}
            bitPreview={bitPreviewEl}
          />
        )}

        {side === "bit" && (
          <div className="side-enter">
            <Suspense fallback={<ChunkLoading label="BIT" />}>
              <BitApp
              onSwitch={() => setSide("hit")}
              onShowChooser={() => setSide("chooser")}
              activeBusinessId={bitBusinessId}
              onActiveBusinessChange={setBitBusinessId}
              lastTfsHallId={bitTfsHallId}
              onLastTfsHallChange={setBitTfsHallId}
              openCloudOnMount={bitOpenCloud}
              />
            </Suspense>
          </div>
        )}

        {side === "hit" && hitSetupGateLoading && (
          <p className="py-12 text-center text-sm text-[var(--dim)]">
            Loading…
          </p>
        )}

        {side === "hit" && showHitSetupGate && (
          <div
            className="side-enter hit-rubel -mx-4 px-4"
            data-theme={themeStamp(hitMode)}
            style={{ backgroundColor: "var(--bg)", color: "var(--text)" }}
          >
            {/* First-run gate view (Derek, 2026-12-11): the
                side's title strip, then the questionnaire itself
                in place of the tabs — finishing it (or "Set up
                later") closes the gate and the HIT side below
                takes over, with anything setup seeded already on
                the list. */}
            <div className="flex items-center gap-2 pt-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <span
                  className="whitespace-nowrap font-extrabold"
                  style={{
                    color: "var(--accent)",
                    fontSize: "clamp(15px, 4.4vw, 24px)",
                    lineHeight: 1.15,
                  }}
                >
                  Household Inventory Tracker
                </span>
                <span
                  className="text-[13px] font-bold leading-tight"
                  style={{ color: "var(--dim)" }}
                >
                  Household Setup
                </span>
              </div>
            </div>
            <Suspense fallback={<ChunkLoading label="Household Setup" />}>
              <HouseholdSetup
                onClose={() => setHitSetupGateClosed(true)}
              />
            </Suspense>
          </div>
        )}

        {side === "hit" && !hitSetupGateLoading && !showHitSetupGate && (
          <div
            className="side-enter hit-rubel -mx-4 px-4"
            data-theme={themeStamp(hitMode)}
            style={{ backgroundColor: "var(--bg)", color: "var(--text)" }}
          >
            {/* Side strip: the app title with the settings gear
                beside it. The title flexes and truncates first —
                the gear is shrink-0 and is never crowded out. The
                gear opens the settings drawer from the left, which
                holds the grouped settings entries and the switch
                control that goes straight to the BIT side (all
                moved out of this strip).
                Under the title, the current tab's name (Derek,
                2026-11-28): the tabs are icon-only now, so the
                header names the tab you're on. Title and label
                together fit the strip's existing height — the
                48px gear sets the row, and the title font shrank
                (clamp(15px, 4.4vw, 24px)) so the two lines stack
                inside it without pushing anything down. */}
            <div className="flex items-center gap-2 pt-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <span
                  className="whitespace-nowrap font-extrabold"
                  style={{
                    color: "var(--accent)",
                    // Sized to the row: small enough that all
                    // three words show on one line at phone
                    // width (no truncation), growing with the
                    // viewport — and small enough that the
                    // tab-name label under it fits the strip.
                    fontSize: "clamp(15px, 4.4vw, 24px)",
                    lineHeight: 1.15,
                  }}
                >
                  Household Inventory Tracker
                </span>
                <span
                  className="text-[13px] font-bold leading-tight"
                  style={{ color: "var(--dim)" }}
                >
                  {TABS.find((t) => t.id === tab)?.label}
                </span>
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

            {/* The Settings panel (Derek, 2026-11-27): the
                category flow — the panel opens on the category
                list (General, Appearance & Accessibility, Data
                & Backup, Insights, App); tapping a category
                flows to a page listing that category's options,
                and tapping an option fills THIS panel with its
                page (settingsPage); the tab content behind the
                panel is never replaced, so the user stays on the
                app screen they were on. Back steps up one level
                at a time — the panel header's Back button is the
                only back control (the pages carry none of their
                own, Derek, 2026-11-28): it returns an option page
                to its category's options, and Back from there
                returns to the category list. The two switch
                entries are the exception: they leave for the BIT
                side, as they always have. */}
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
              {settingsPage === "account" ? (
                <Suspense fallback={<ChunkLoading label="Account" />}><AccountPolicy side="hit" /></Suspense>
              ) : settingsPage === "setup" ? (
                <Suspense fallback={<ChunkLoading label="Household Setup" />}><HouseholdSetup onClose={() => setSettingsPage(null)} /></Suspense>
              ) : settingsPage === "backups" ? (
                <Suspense fallback={<ChunkLoading label="Backups" />}>
                <BackupsPage
                  onConnectCloud={() => {
                    // Same jump as the Connect page's Cloud
                    // entry: over to BIT with its Connect Cloud
                    // panel open (the cloud connection lives on
                    // the BIT side, per business).
                    closeSettings();
                    setBitOpenCloud(true);
                    setSide("bit");
                  }}
                />
                </Suspense>
              ) : settingsPage === "deleteAccount" ? (
                <Suspense fallback={<ChunkLoading label="Delete account" />}>
                <DeleteAccountPage
                  onGoBackups={() => setSettingsPage("backups")}
                  onDeleted={() => {
                    // Genuine first-run state (Audit check 45):
                    // back to the entry chooser with no side,
                    // business or setup-gate state carried over —
                    // both questionnaires arm themselves from
                    // the now-empty server state on entry.
                    closeSettings();
                    setBitBusinessId(null);
                    setBitTfsHallId(null);
                    setTab("dashboard");
                    setHitSetupGateClosed(false);
                    setHitSetupGateHeld(false);
                    setSide("chooser");
                  }}
                />
                </Suspense>
              ) : settingsPage === "activity" ? (
                <Suspense fallback={<ChunkLoading label="Activity" />}><ActivityPage /></Suspense>
              ) : settingsPage === "meals" ? (
                <Suspense fallback={<ChunkLoading label="Meal List" />}><MealListPage /></Suspense>
              ) : settingsPage === "analytics" ? (
                <Suspense fallback={<ChunkLoading label="Analytics" />}><HitAnalyticsTab /></Suspense>
              ) : settingsPage === "swipe" ? (
                <Suspense fallback={<ChunkLoading label="Recipe Swipe" />}><SwipeSettingsPage /></Suspense>
              ) : settingsPage === "privacy" ? (
                <Suspense fallback={<ChunkLoading label="Privacy Policy" />}><PrivacyPolicyPage /></Suspense>
              ) : settingsPage === "terms" ? (
                <Suspense fallback={<ChunkLoading label="Terms of Service" />}><TermsOfServicePage /></Suspense>
              ) : settingsPage === "connect" ? (
                <Suspense fallback={<ChunkLoading label="Connect" />}>
                <ConnectPage
                  onOpenCloud={() => {
                    closeSettings();
                    setBitOpenCloud(true);
                    setSide("bit");
                  }}
                />
                </Suspense>
              ) : settingsCategory === null ? (
                <>
                  {/* Category list (Derek, 2026-11-27): the
                      panel's first view — each category is a
                      row that flows to a page of its options,
                      the Household Setup step-through pattern. */}
                  {HIT_SETTINGS_CATEGORIES.map((c) => (
                    <SettingsDrawerItem
                      key={c.key}
                      label={c.label}
                      onClick={() => {
                        // Appearance & Accessibility goes
                        // straight to its page (Derek,
                        // 2026-11-28) — no intermediate page
                        // holding just the same button again.
                        if (c.key === "appearance")
                          setSettingsPage("account");
                        else setSettingsCategory(c.key);
                      }}
                    />
                  ))}
                </>
              ) : settingsCategory === "general" ? (
                <>
                  <SettingsDrawerGroupLabel label="General" />
                  <SettingsDrawerItem
                    label="Household Setup"
                    onClick={() => setSettingsPage("setup")}
                  />
                  {/* Item Pars (Derek's request, 2026-11-19): the
                      "Turn on Item Pars" toggle lives in HIT
                      Settings. Turning it on opens the par-setup
                      pop-up (the HIT List with a par dropdown per
                      item and a Done button that auto-saves);
                      turning it off hides the pars but remembers
                      them. While on, below-par items join the
                      Shopping List like out-of-stock items. */}
                  <HitParSettingsItem />
                  {/* Sale Search Area (Derek, 2026-11-22): just
                      the household's address + search radius the
                      sale searches are anchored on, and the
                      per-store flyer tracking those searches
                      maintain (found / provisionally flyerless /
                      confirmed flyerless after 7 more no-flyer
                      searches). The sales Refresh + Updated stamp
                      moved out to the Refresh category
                      (2026-11-28), with the Calendar refresh. */}
                  <SaleSearchSettingsItem />
                  {/* Meal List (Derek, 2026-11-27): the Meal List
                      moved out of the Meal Planner tab into
                      Settings — all the meals at the top, with
                      the Add and Scan buttons kept. Its page now
                      fills this panel. */}
                  <SettingsDrawerItem
                    label="Meal List"
                    onClick={() => setSettingsPage("meals")}
                  />
                  {/* Recipe Swipe (Derek, 2026-11-27): the home
                      for anything that needs adjusting for the
                      Meal Planner's Suggest-a-meal swipe —
                      starting with the include-recipes-already-
                      in-my-list choice. Its page fills this panel
                      like the other entries'. */}
                  <SettingsDrawerItem
                    label="Recipe Swipe"
                    onClick={() => setSettingsPage("swipe")}
                  />
                </>
              ) : settingsCategory === "refresh" ? (
                <>
                  <SettingsDrawerGroupLabel label="Refresh" />
                  {/* Refresh category (Derek, 2026-11-28): the
                      refresh-type actions grouped together in
                      their own Settings category — the sales
                      Refresh (with its Updated stamp, out of the
                      Sale Search Area, which now holds just the
                      address / radius search settings), the
                      Calendar refresh (out of General), and
                      Count stock: the HIT List stocktake counts
                      as a refresh-type action too, so it lives
                      here as well (its button in the HIT List
                      header stays). The Calendar item re-runs
                      the Google Calendar sync (last-checked time
                      underneath) without opening the planner;
                      while the calendar isn't connected its
                      button jumps to the Connect page, where the
                      connection itself is managed. Count stock
                      raises the shared stocktake request, closes
                      Settings, and jumps to the HIT List tab,
                      which starts the stocktake on arrival. */}
                  <SalesRefreshItem />
                  <Suspense fallback={null}>
                  <CalendarRefreshItem
                    onGoConnect={() => {
                      setSettingsCategory("data");
                      setSettingsPage("connect");
                    }}
                  />
                  </Suspense>
                  <Suspense fallback={null}>
                  <CountStockItem
                    onCountStock={() => {
                      requestStocktakeStart();
                      closeSettings();
                      setTab("hit");
                    }}
                  />
                  </Suspense>
                </>
              ) : settingsCategory === "data" ? (
                <>
                  <SettingsDrawerGroupLabel label="Data & Backup" />
                  <SettingsDrawerItem
                    label="Backups & safeguards"
                    onClick={() => setSettingsPage("backups")}
                  />
                  {/* Connect (Derek, 2026-11-27 — renamed from
                      "Connect Cloud"): ONE entry holding every
                      connection — the Cloud connection (the BIT
                      side's per-business manifest backup
                      connection, opened from inside the page),
                      the Google Calendar connection (the Meal
                      Planner's clash check), and the Gmail
                      connection. Its page fills this panel like
                      the other entries' pages. */}
                  <SettingsDrawerItem
                    label="Connect"
                    onClick={() => setSettingsPage("connect")}
                  />
                </>
              ) : settingsCategory === "insights" ? (
                <>
                  <SettingsDrawerGroupLabel label="Insights" />
                  {/* Analytics (Derek, 2026-11-22): the
                      monthly-report archive moved out of the tab
                      bar into Settings. Its page now fills this
                      panel — same archive, same monthly
                      generation. */}
                  <SettingsDrawerItem
                    label="Analytics"
                    onClick={() => setSettingsPage("analytics")}
                  />
                  {/* Activity (Derek's request): the Activity log
                      moved out of the bottom of the HIT List tab
                      into Settings, grouped under Insights as
                      the other look back at what's happened. The
                      page it opens shows the 15 most recent
                      entries only. */}
                  <SettingsDrawerItem
                    label="Activity"
                    onClick={() => setSettingsPage("activity")}
                  />
                </>
              ) : (
                <>
                  <SettingsDrawerGroupLabel label="App" />
                  <SettingsDrawerItem
                    label="⇄ Switch to BIT"
                    onClick={() => {
                      closeSettings();
                      setBitOpenCloud(false);
                      setSide("bit");
                    }}
                  />
                  {/* Back to the entry doors (2026-11-27): with
                      the Concept A entry implemented, the
                      chooser is reachable again from inside —
                      this returns to the launch doors without
                      switching sides. It sits directly above
                      Undo last action (Derek, 2026-11-28). */}
                  <SettingsDrawerItem
                    label="⌂ Back to entry doors"
                    onClick={() => {
                      closeSettings();
                      setSide("chooser");
                    }}
                  />
                  {/* The app's one Undo (Beta 0.15), directly
                      under Back to entry doors (Derek,
                      2026-11-28; it sat directly under Switch
                      to before that): reverts the last action
                      taken anywhere in the app. There are no
                      per-record Undo buttons. */}
                  <UndoLastActionItem />
                  {/* Delete account (Audit check 45, gate N7):
                      a clearly labelled entry in the App group,
                      mirrored in the BIT drawer's App group, so
                      the deletion flow is findable from Settings
                      on either side without instructions. Its
                      page fills this panel like the others. */}
                  <SettingsDrawerItem
                    label="Delete account"
                    onClick={() => setSettingsPage("deleteAccount")}
                  />
                  {/* Legal pages + reviewer demo (Audit fix
                      sweep, 2026-12-23 — checks 43/44/72 and
                      58/71): the Privacy Policy (with the
                      privacy label) and Terms of Service as
                      in-app pages, and the one-tap reviewer
                      demo loader documented in REVIEW-NOTES.md. */}
                  <SettingsDrawerItem
                    label="Privacy Policy"
                    onClick={() => setSettingsPage("privacy")}
                  />
                  <SettingsDrawerItem
                    label="Terms of Service"
                    onClick={() => setSettingsPage("terms")}
                  />
                  <ReviewerDemoItem />
                  {/* No hall/business entry here (Beta 0.35): the
                      HIT and BIT settings are separate — the
                      business switch and the TFS hall pick live
                      only in the BIT side's settings drawer. */}
                  {/* Recipe Videos removed from Settings (Derek,
                      2026-11-27): the collapsible section that
                      lived here is gone from the drawer. */}
                </>
              )}
            </SettingsDrawer>

            {/* Tab bar — icon-only (Derek, 2026-11-28): the
                text labels are gone; each button is just its
                icon (aria-label keeps the full name), the bar
                is back to h-16 without a label band to house,
                and the current tab's name shows under the
                header title above instead. */}
            <nav aria-label="Household lists" className="pt-2">
              <div
                className="flex rounded-full p-1"
                style={{ backgroundColor: "var(--surface)" }}
                role="group"
              >
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={tab === t.id}
                    aria-label={t.label}
                    onClick={() => setTab(t.id)}
                    className="flex h-16 min-w-0 flex-1 items-center justify-center overflow-hidden rounded-full px-1 py-0.5"
                    style={
                      tab === t.id
                        ? {
                            backgroundColor: "var(--accent)",
                            color: "var(--accent-text)",
                          }
                        : { color: "var(--dim)" }
                    }
                  >
                    <TabIcon id={t.id} />
                  </button>
                ))}
              </div>
            </nav>

            {tab === "dashboard" && (
              <Suspense fallback={<ChunkLoading label="Dashboard" />}>
                <HitDashboard
                onGoTab={setTab}
                onOpenAnalytics={() => {
                  setSettingsCategory("insights");
                  setSettingsPage("analytics");
                  setSettingsOpen(true);
                }}
                />
              </Suspense>
            )}
            {tab === "shopping" && (
              <Suspense fallback={<ChunkLoading label="Shopping List" />}>
                <ShoppingTab />
              </Suspense>
            )}
            {tab === "hit" && (
              <Suspense fallback={<ChunkLoading label="HIT List" />}>
                <HitListTab />
              </Suspense>
            )}
            {tab === "meals" && (
              <Suspense fallback={<ChunkLoading label="Meal Planner" />}>
                <MealPlannerTab />
              </Suspense>
            )}
          </div>
        )}
      </main>
      {fill !== null && (
        <EntryFillOverlay
          rect={fill.rect}
          leaving={fillLeaving}
          startedAt={fill.startedAt}
          totalMs={
            fill.side === "hit" ? HIT_ENTRY_TOTAL_MS : BIT_ENTRY_TOTAL_MS
          }
        >
          {fill.side === "hit" ? (
            hitFirstScreenEl
          ) : (
            <div
              className="bit-scope px-4 pb-4"
              data-theme={themeStamp(bitMode)}
            >
              {bitPreviewEl}
            </div>
          )}
        </EntryFillOverlay>
      )}
    </div>
  );
}
