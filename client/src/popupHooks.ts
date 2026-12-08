import {
useCallback,
useEffect,
useRef,
useState,
type CSSProperties,
type MouseEvent as ReactMouseEvent,
type PointerEvent as ReactPointerEvent,
type RefObject,
} from "react";

/**
 * Shared popup behaviour (Beta 0.04, audit #6) — one spec for the
 * whole app:
 *
 * - The ⓘ info popups follow Derek's row rule (2026-11-19): a
 *   popup whose content runs to MORE THAN TWO ROWS is
 *   HOLD-TO-SHOW — it appears the moment its button is pressed,
 *   stays up while the button is held, and once the button is
 *   released it fades away, gone within 2 seconds of the
 *   release. A popup of two rows or fewer needs no hold: a tap
 *   opens it and it stays open (latched) until an outside press,
 *   a scroll, Escape, or another tap on its button closes it.
 *   Which side of the rule a popup falls on is measured from
 *   the rendered box itself (see `popupRef` below), so no call
 *   site counts rows by hand. The buttons are real <button>
 *   elements with text selection and the OS touch callout
 *   disabled (see INFO_BUTTON_STYLE), so holding one can never
 *   summon the phone's copy/paste menu — that failure belonged
 *   to holding selectable TEXT, not a button.
 * - Every info popup stays fully on screen: when a popup
 *   mounts, `popupRef` measures it and, if it spills past a
 *   viewport edge, nudges it back inside with an 8px margin.
 * - Dropdown menus (Source, Savings) dismiss on an outside tap,
 *   on scroll, or on Escape — the same dismissal the ⓘ popups
 *   have always had.
 */

/** Style every ⓘ info button carries: no text selection and no
    OS touch callout while held, so a hold stays a hold. */
export const INFO_BUTTON_STYLE: CSSProperties = {
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
  touchAction: "manipulation",
};

/**
 * State for one ⓘ info popup, under Derek's row rule: content
 * of more than two rows is hold-to-show; two rows or fewer
 * latches open on a tap.
 *
 * `visible` renders the popup; `fading` drives its opacity
 * transition (the popup element sets `opacity: fading ? 0 : 1`
 * with a 0.7s transition). On release of a HOLD, the popup
 * holds fully visible for 1.2s, then fades over 0.7s — fully
 * gone 1.9s after the release, inside the 2-second spec.
 *
 * The popup element must carry `ref={popupRef}`: when it
 * mounts, the hook measures its rendered height against two
 * lines of its own text to decide which side of the row rule
 * it is on (long until measured — the hold behaviour is the
 * safe default), and clamps the box inside the viewport so
 * an opened info box always stays fully on screen.
 *
 * A keyboard click (a click with no pointer behind it) toggles
 * the popup instead, so it stays reachable without a pointer;
 * while shown that way it dismisses on an outside press, on
 * scroll, or on Escape, like the menus.
 */
export function useHoldInfo() {
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);
  // Shown without a hold (short content released, or keyboard
  // toggle): stays up until dismissed.
  const [latched, setLatched] = useState(false);
  const heldRef = useRef(false);
  const latchedRef = useRef(false);
  // Whether the popup's content runs past two rows. True
  // until the popup has been measured — hold-to-show is the
  // default the rule wants for anything unmeasured.
  const longRef = useRef(true);
  // A press that landed on the button while its popup was
  // latched open closes it; the rest of that press (release,
  // click) must not reopen it.
  const swallowedRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) window.clearTimeout(t);
    timersRef.current = [];
  }, []);

  const hideNow = useCallback(() => {
    clearTimers();
    heldRef.current = false;
    latchedRef.current = false;
    setLatched(false);
    setFading(false);
    setVisible(false);
  }, [clearTimers]);

  const show = useCallback(() => {
    clearTimers();
    heldRef.current = true;
    latchedRef.current = false;
    setLatched(false);
    setFading(false);
    setVisible(true);
  }, [clearTimers]);

  const release = useCallback(() => {
    if (!heldRef.current) return;
    heldRef.current = false;
    clearTimers();
    if (!longRef.current) {
      // Two rows or fewer: no hold needed — the popup stays
      // open, latched, until it is dismissed.
      latchedRef.current = true;
      setLatched(true);
      return;
    }
    timersRef.current.push(
      window.setTimeout(() => setFading(true), 1200),
      window.setTimeout(() => {
        setFading(false);
        setVisible(false);
      }, 1900),
    );
  }, [clearTimers]);

  // Unmount: no timer may fire into a gone component.
  useEffect(() => clearTimers, [clearTimers]);

  // While the popup is latched open, an outside press, a
  // scroll, or Escape dismisses it — the same dismissal the
  // dropdown menus use.
  useEffect(() => {
    if (!visible || !latched) return;
    const onPress = (e: PointerEvent) => {
      const t = e.target;
      if (
        t instanceof Element &&
        t.closest("[data-hold-info-root]")
      )
        return;
      hideNow();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hideNow();
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("scroll", hideNow, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("scroll", hideNow, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [visible, latched, hideNow]);

  /** Spread onto the popup element. Measures the rendered box
      for the row rule and clamps it inside the viewport. */
  const popupRef = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const cs = window.getComputedStyle(el);
    const fontSize = parseFloat(cs.fontSize) || 13;
    const parsedLh = parseFloat(cs.lineHeight);
    const lineHeight =
      Number.isFinite(parsedLh) && parsedLh > 0
        ? parsedLh
        : fontSize * 1.3;
    const innerHeight =
      el.offsetHeight -
      (parseFloat(cs.paddingTop) || 0) -
      (parseFloat(cs.paddingBottom) || 0) -
      (parseFloat(cs.borderTopWidth) || 0) -
      (parseFloat(cs.borderBottomWidth) || 0);
    longRef.current = innerHeight > lineHeight * 2 + 3;
    // Keep the box fully on screen: if it spills past any
    // viewport edge, shift it back inside with an 8px margin.
    // A box taller than the viewport pins to the top margin.
    el.style.transform = "";
    const r = el.getBoundingClientRect();
    const margin = 8;
    let dx = 0;
    let dy = 0;
    if (r.left < margin) dx = margin - r.left;
    else if (r.right > window.innerWidth - margin)
      dx = window.innerWidth - margin - r.right;
    if (r.height > window.innerHeight - margin * 2)
      dy = margin - r.top;
    else if (r.top < margin) dy = margin - r.top;
    else if (r.bottom > window.innerHeight - margin)
      dy = window.innerHeight - margin - r.bottom;
    if (dx !== 0 || dy !== 0)
      el.style.transform = `translate(${dx}px, ${dy}px)`;
  }, []);

  /** Spread onto the ⓘ <button>. */
  const buttonProps = {
    "aria-expanded": visible,
    onPointerDown: (e: ReactPointerEvent) => {
      // Holding must never start a text selection or a scroll.
      e.preventDefault();
      if (visible && latchedRef.current) {
        // A tap on the button of a latched-open popup closes
        // it; the rest of this press is swallowed so the
        // release / click can't reopen it.
        swallowedRef.current = true;
        hideNow();
        return;
      }
      show();
    },
    onPointerUp: release,
    onPointerLeave: release,
    onPointerCancel: release,
    onContextMenu: (e: ReactMouseEvent) => e.preventDefault(),
    onClick: (e: ReactMouseEvent) => {
      if (swallowedRef.current) {
        swallowedRef.current = false;
        return;
      }
      // Pointer clicks already ran the hold cycle above; only a
      // keyboard-generated click (detail 0) toggles.
      if (e.detail !== 0) return;
      if (visible) hideNow();
      else {
        clearTimers();
        heldRef.current = false;
        latchedRef.current = true;
        setLatched(true);
        setFading(false);
        setVisible(true);
      }
    },
  };

  return { visible, fading, buttonProps, popupRef };
}

/**
 * The one dismissal spec for dropdown menus: while `open`, a
 * press outside `ref`'s element, a scroll anywhere, or Escape
 * closes the menu. (Capture-phase, matching the ⓘ popups'
 * long-standing dismissal.)
 */
export function useMenuDismiss(
  open: boolean,
  ref: RefObject<HTMLElement | null>,
  close: () => void,
) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const dismiss = () => closeRef.current();
    const onPress = (e: PointerEvent) => {
      if (
        ref.current &&
        e.target instanceof Node &&
        ref.current.contains(e.target)
      )
        return;
      dismiss();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, ref]);
}

/**
 * The dismissal spec for SEARCH-BAR results dropdowns (Derek's
 * request, 2026-11-19): while a search bar's results dropdown
 * is open, tapping anywhere outside the search bar's own area
 * (the bar, its buttons and the dropdown itself, wrapped in
 * `ref`) closes the dropdown — the same tap-outside pattern as
 * the D.O. remembered-names dropdown fix, so the tap lands on
 * whatever it was aimed at instead of being eaten by the
 * dropdown floating over it. Escape closes it too. Unlike
 * useMenuDismiss there is NO scroll dismissal: a search
 * dropdown scrolls its own results internally, and scrolling
 * them must not close it. Callers gate `open` off while a
 * voice-counting confirmation card (or its "Did you mean…?"
 * picker) is showing — that card is never tap-away dismissed;
 * only its own Confirm or Cancel closes it.
 */
/**
 * State for a LIST info popup (Derek, 2026-11-28 — the
 * Dashboard's stock rows): an ⓘ button whose popup lists
 * items (out of stock / running low / meals planned) instead
 * of holding a short explanation. It deliberately breaks two
 * of the ⓘ rules that make a long list unusable:
 *
 * - NO hold-to-show and NO fade timer: a tap latches the
 *   popup open and it stays open until the user dismisses
 *   it, so it can never time out mid-scroll.
 * - NO scroll dismissal: the latched ⓘ popups and the
 *   dropdown menus close on ANY window scroll, which would
 *   kill the popup the moment its own list scrolls (an inner
 *   scroll bubbles to the window's capture-phase listener).
 *   This hook registers no scroll listener at all — the
 *   popup's own scroller carries `overscroll-contain`, so
 *   scrolling the list neither closes the popup nor scrolls
 *   the page behind it.
 *
 * Dismissal is an outside press, Escape, or another tap on
 * the button. The popup still opens ABOVE its button and is
 * clamped fully on screen by `popupRef`, like every ⓘ.
 */
export function useListInfo() {
  const [visible, setVisible] = useState(false);

  const hideNow = useCallback(() => setVisible(false), []);
  const toggle = useCallback(() => setVisible((v) => !v), []);

  useEffect(() => {
    if (!visible) return;
    const onPress = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest("[data-list-info-root]"))
        return;
      hideNow();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hideNow();
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [visible, hideNow]);

  /** Spread onto the popup element: clamps the box inside
      the viewport (same measure as the ⓘ popupRef). */
  const popupRef = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    el.style.transform = "";
    const r = el.getBoundingClientRect();
    const margin = 8;
    let dx = 0;
    let dy = 0;
    if (r.left < margin) dx = margin - r.left;
    else if (r.right > window.innerWidth - margin)
      dx = window.innerWidth - margin - r.right;
    if (r.height > window.innerHeight - margin * 2)
      dy = margin - r.top;
    else if (r.top < margin) dy = margin - r.top;
    else if (r.bottom > window.innerHeight - margin)
      dy = window.innerHeight - margin - r.bottom;
    if (dx !== 0 || dy !== 0)
      el.style.transform = `translate(${dx}px, ${dy}px)`;
  }, []);

  const buttonProps = {
    "aria-expanded": visible,
    onClick: toggle,
  };

  return { visible, hideNow, buttonProps, popupRef };
}

export function useTapAwayDismiss(
  open: boolean,
  ref: RefObject<HTMLElement | null>,
  close: () => void,
) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const dismiss = () => closeRef.current();
    const onPress = (e: PointerEvent) => {
      if (
        ref.current &&
        e.target instanceof Node &&
        ref.current.contains(e.target)
      )
        return;
      dismiss();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, ref]);
}
