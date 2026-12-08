import { useLayoutEffect, useRef, useState } from "react";

/**
 * FitItemName — an inventory item name sized to fit its row,
 * capped a bit below the category font size.
 *
 * Derek's requests: the name may grow to fill its whole row,
 * but never be cut off — its font was first capped at the
 * category font size (20px), then he asked for the item name
 * a bit smaller still, so the cap is now 18px. The name does
 * NOT have to fill the row: a short name simply sits at the
 * 18px cap and leaves the rest of the row empty.
 * So this component measures its container (the row's full
 * width) and the name itself (via canvas, at a known
 * reference size) and picks the LARGEST font size — at most
 * `maxFontSize` — at which the complete name still fits on
 * one line inside that width:
 *
 *   fitted = containerWidth / textWidthAtReference * reference
 *
 * A name whose width-fit lands under the cap fills the row
 * edge to edge; a name whose width-fit would exceed the cap
 * stops at the cap. Long names step down just enough to show
 * in full: no truncation, no ellipsis, no wrapping — there
 * is NO lower clamp, so even the longest catalogue name in
 * the narrowest row shrinks below any floor rather than
 * clip. The size re-fits whenever the row resizes (rotation,
 * wider screen, a panel opening beside it) via
 * ResizeObserver, and whenever the text itself changes.
 *
 * Sizes are rounded DOWN to the nearest 0.5px (with 2px of
 * breathing room) so the fitted name never quite touches —
 * or spills past — the box edge.
 */

/** The largest size an item name may render at, on either
    side: a bit smaller than the 20px category font size
    (Derek's request to make the item names a bit small). */
export const CATEGORY_FONT_SIZE = 18;

let measureCtx: CanvasRenderingContext2D | null = null;

function textWidthAt(text: string, font: string): number {
  if (!measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d");
  }
  if (!measureCtx) return text.length * 50;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** A rough starting size from length alone, so the very first
    paint (before measurement runs in the layout effect) is
    already close and the name doesn't flash at the cap size. */
function estimateSize(len: number, maxFontSize: number): number {
  if (len <= 12) return maxFontSize;
  if (len <= 20) return Math.min(maxFontSize, 18);
  if (len <= 30) return Math.min(maxFontSize, 15);
  return Math.min(maxFontSize, 13);
}

export function FitItemName({
  text,
  maxFontSize = CATEGORY_FONT_SIZE,
  className,
}: {
  text: string;
  /** The largest size the name may grow to — 18px by
      default, a bit under the category font size; no call
      site may pass a larger cap. */
  maxFontSize?: number;
  className?: string;
}) {
  // The 18px cap is a hard ceiling, whatever a call site
  // passes.
  const cap = Math.min(maxFontSize, CATEGORY_FONT_SIZE);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<number>(() =>
    estimateSize(text.length, cap),
  );

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let cancelled = false;
    const fit = () => {
      const available = el.clientWidth;
      if (available <= 0 || !text) return;
      const family =
        getComputedStyle(el).fontFamily || "system-ui, sans-serif";
      // Measure at 100px semibold (600) — the weight the name
      // renders at — then scale linearly to the row width.
      const widthAt100 = textWidthAt(text, `600 100px ${family}`);
      if (widthAt100 <= 0) return;
      const fitted = ((available - 2) / widthAt100) * 100;
      let next = Math.floor(fitted * 2) / 2;
      if (next > cap) next = cap;
      // No lower clamp: a name whose fit is very small keeps
      // that exact fitted size, so it is never forced wider
      // than its box and clipped.
      if (next < 1) next = Math.max(1, fitted);
      if (!cancelled) {
        setSize((prev) => (prev === next ? prev : next));
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // Web-font / system-font settling can change text widths
    // after first paint; one delayed re-fit catches that.
    const t = window.setTimeout(fit, 120);
    return () => {
      cancelled = true;
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, [text, cap]);

  return (
    <div
      ref={wrapRef}
      data-fit-item-name=""
      className="w-full min-w-0 overflow-hidden"
    >
      <span
        className={
          className ??
          "block whitespace-nowrap font-semibold text-[var(--text)]"
        }
        style={{ fontSize: size, lineHeight: 1.2 }}
      >
        {text}
      </span>
    </div>
  );
}
