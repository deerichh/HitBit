import {
Children,
cloneElement,
useEffect,
useState,
type ReactElement,
} from "react";

/**
 * Search-results dropdown motion (Derek, 2026-11-19): every
 * search bar's results dropdown — HIT List, BIT Inventory,
 * BIT Inventory Checks, and any search bar added later — opens
 * and closes with the same gentle motion: a soft fade with a
 * slight slide, quick and never bouncy (the keyframes live in
 * theme.css as .search-dropdown / .search-dropdown-out).
 *
 * The open/close conditions and the tap-away-to-close
 * behaviour stay with each search bar; this wrapper only
 * keeps the dropdown mounted for the short close so the exit
 * motion can play before it leaves the tree, and adds the
 * motion class to the dropdown element itself (no extra box,
 * so the dropdown's absolute positioning is untouched).
 *
 * Under reduced motion there is no animation and no delay:
 * the dropdown appears and disappears at once, as it did
 * before the motion was added.
 */
export function AnimatedDropdown({
  open,
  children,
}: {
  open: boolean;
  children: ReactElement<{ className?: string }>;
}) {
  const [render, setRender] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setRender(true);
      setClosing(false);
      return;
    }
    if (!render) return;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setRender(false);
      return;
    }
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRender(false);
      setClosing(false);
    }, 140);
    return () => window.clearTimeout(timer);
    // `render` is read for the already-gone case only; the
    // open/close edge is what drives this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  if (!render) return null;
  const child = Children.only(children);
  return cloneElement(child, {
    className: `${child.props.className ?? ""} search-dropdown${
      closing ? " search-dropdown-out" : ""
    }`,
  });
}
