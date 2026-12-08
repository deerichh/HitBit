import {
useLayoutEffect,
useState,
type CSSProperties,
type ReactNode,
} from "react";

/**
 * The shared pop-up shell — Derek's app-wide pop-up rule
 * (2026-11-18, extended 2026-11-25): EVERY pop-up in the app
 * opens anchored at the TOP of the screen and SCROLLS within
 * the visible screen, so all of its buttons (Confirm, Cancel,
 * Add, ✕, …) can always be reached and tapped. No pop-up is
 * centred or bottom-anchored, and none may be cut off with
 * unreachable buttons — including while the on-screen keyboard
 * is open.
 *
 * The pattern is the one the voice stock-adjustment pop-up
 * (voiceUpdate.tsx) proved on Derek's phone, now shared by
 * every pop-up instead of copied per pop-up:
 *
 * 1. The dim layer itself is the scroll container
 *    (`overflow-y-auto`): the whole layer scrolls and the card
 *    keeps its natural height — the card carries no max-height
 *    of its own and no inner scroller, so there is exactly one
 *    scroller and it always reaches the card's last button.
 * 2. The card sits at the TOP of that layer: the inner wrap is
 *    `min-h-full` with `items-start`, padded clear of the
 *    notch / status bar (`env(safe-area-inset-top)`).
 * 3. The layer is pinned to the VISUAL viewport
 *    (useVisualViewportBox below): `fixed inset-0` anchors to
 *    the full layout viewport, but iOS pans the visual viewport
 *    when the keyboard opens, leaving the layout viewport's top
 *    and bottom off screen. Tracking window.visualViewport
 *    keeps the shell covering exactly the visible area, so the
 *    card's top is on screen with the keyboard up and the shell
 *    scrolls within the visible height until its buttons are
 *    in view.
 *
 * Backdrop behaviour stays each pop-up's own: pass
 * `onBackdropClick` for the pop-ups a backdrop tap closes, and
 * omit it for the ones only their own buttons close (the voice
 * confirmation). The card keeps its own onClick
 * stopPropagation, as before.
 *
 * Small non-modal pop-overs are not shells and keep their own
 * rules: the ⓘ info boxes (popupHooks.ts — clamped fully on
 * screen, hold-to-show past two rows), the dropdown menus and
 * search-results dropdowns (capped height, internally
 * scrolling), and the Settings drawer (a full-height panel
 * anchored to the top-left, scrolling internally). Each of
 * those is still capped so it can never run off the visible
 * screen.
 */

/**
 * The box the device is actually showing: window.
 * visualViewport's offset and size, as a style for a
 * position:fixed element. Empty until measured (and on
 * browsers without visualViewport), where the element's
 * inset-0 classes remain the fallback. Updated on every
 * visual-viewport resize and pan — the events the on-screen
 * keyboard opening, closing, or the page shifting under it
 * produce.
 */
export function useVisualViewportBox(): CSSProperties {
  const [box, setBox] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () =>
      setBox({
        top: vv.offsetTop,
        left: vv.offsetLeft,
        width: vv.width,
        height: vv.height,
      });
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return box;
}

export function TopPopupShell({
  label,
  role = "dialog",
  zIndex = 50,
  onBackdropClick,
  children,
}: {
  /** Accessible name for the pop-up. When given, the shell
      itself carries role / aria-modal / aria-label (the
      pattern the older pop-ups used); when omitted, the card
      inside carries its own role and label, as the pop-ups
      that already did so keep doing. */
  label?: string;
  role?: "dialog" | "alertdialog";
  zIndex?: number;
  /** Backdrop tap handler. Omit for pop-ups only their own
      buttons may close. */
  onBackdropClick?: () => void;
  children: ReactNode;
}) {
  const viewBox = useVisualViewportBox();
  return (
    <div
      className="fixed inset-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] [touch-action:pan-y]"
      style={{ backgroundColor: "rgba(0,0,0,0.45)", zIndex, ...viewBox }}
      role={label != null ? role : undefined}
      aria-modal={label != null ? true : undefined}
      aria-label={label}
      onClick={onBackdropClick}
    >
      <div
        className="flex min-h-full items-start justify-center p-4"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
      >
        {children}
      </div>
    </div>
  );
}
