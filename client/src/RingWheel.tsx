import { useEffect, useState } from "react";

/**
 * The ring gauge ("wheel") first built for the Analytics
 * Budget & payday card (HitAnalyticsTab's BudgetWheel): a
 * donut ring that fills around the circle to a fraction, with
 * a short readout in the middle. The fill animates on change
 * (theme.css .budget-wheel-arc). Shared so every surface that
 * shows a percentage as a wheel — the budget fill and the HIT
 * List's Inventory health — renders the SAME component in the
 * same style; only the fraction, the centre text, and the arc
 * colour differ.
 */
export function RingWheel({
  frac,
  centerText,
  ariaLabel,
  arcColor,
}: {
  /** Fill fraction, 0..1 (clamped). */
  frac: number;
  /** Short readout centred in the ring, e.g. "84%". */
  centerText: string;
  ariaLabel: string;
  /** Arc colour (any CSS colour, usually a theme token). */
  arcColor: string;
}) {
  const clamped = Math.max(0, Math.min(1, frac));
  const [shownFrac, setShownFrac] = useState(0);
  useEffect(() => {
    setShownFrac(clamped);
  }, [clamped]);
  const R = 42;
  const C = 2 * Math.PI * R;
  return (
    <div
      className="relative shrink-0"
      style={{ width: 104, height: 104 }}
      role="img"
      aria-label={ariaLabel}
    >
      <svg
        viewBox="0 0 104 104"
        className="h-full w-full"
        style={{ transform: "rotate(-90deg)" }}
        aria-hidden
      >
        <circle
          cx={52}
          cy={52}
          r={R}
          fill="none"
          strokeWidth={11}
          stroke="var(--surface-alt)"
        />
        <circle
          className="budget-wheel-arc"
          cx={52}
          cy={52}
          r={R}
          fill="none"
          strokeWidth={11}
          strokeLinecap="round"
          stroke={arcColor}
          strokeDasharray={C}
          strokeDashoffset={C * (1 - shownFrac)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xl font-extrabold">
        {centerText}
      </span>
    </div>
  );
}
