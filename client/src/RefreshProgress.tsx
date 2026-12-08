import { useEffect, useRef, useState } from "react";

// Slim progress line that sits along the bottom edge INSIDE a
// button while its work is in flight — first the Shopping List
// Refresh button, and (2026-11-28, for continuity) the backup
// Restore buttons in Backups & safeguards. The button
// must be `relative overflow-hidden` so the fill clips to the
// button's rounded shape. The refresh runs as a background job
// (a sale search takes minutes), so its exact percentage is
// unknowable — and the fill must NEVER look finished while the
// search is still running (Derek, 2026-11-28: the old fill
// raced to ~92% within seconds on a small button, which read
// as "complete" long before the search was done). So while
// waiting, the line creeps SLOWLY toward a cap of 80% — a
// clearly visible gap always remains — and 100% is set in
// exactly one place: the moment `active` ends without failure
// (the search is actually done). It then holds briefly and
// fades out. On failure it simply stops where it is and fades
// away alongside the failure note — it never snaps to full.
// No numeric readout.
const RUNNING_CAP = 80;

export function RefreshProgress({
  active,
  failed,
  label = "Refresh in progress",
}: {
  active: boolean;
  failed: boolean;
  label?: string;
}) {
  const [visible, setVisible] = useState(false);
  const [width, setWidth] = useState(0);
  const [opacity, setOpacity] = useState(1);
  const [snapping, setSnapping] = useState(false);
  const startRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);
  const wasActiveRef = useRef(false);
  // The failure flag is read through a ref at the moment the
  // run ends, NOT as an effect dependency: a `failed` change
  // mid-run must neither restart the fill nor trigger the
  // completion snap — only the active → inactive transition
  // (the search finishing) may do that.
  const failedRef = useRef(failed);
  failedRef.current = failed;

  useEffect(() => {
    if (active) {
      wasActiveRef.current = true;
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      setVisible(true);
      setOpacity(1);
      setSnapping(false);
      setWidth(0);
      if (
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        // Static HALF fill while running — clearly unfinished;
        // it still only reaches full when the search lands.
        setWidth(50);
        return;
      }
      startRef.current = performance.now();
      const tick = () => {
        const t = performance.now() - startRef.current;
        // Creep toward the 80% cap over minutes, not seconds:
        // quick-ish at first, then ever slower, and clamped so
        // it can never reach — or even approach — 100% while
        // the search is still running.
        setWidth(
          Math.min(RUNNING_CAP, RUNNING_CAP * (1 - Math.exp(-t / 60000))),
        );
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
    }
    if (wasActiveRef.current) {
      wasActiveRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (failedRef.current) {
        // Timed out / failed: stop where it is and fade out with
        // the failure note — never fill the bar for a search
        // that didn't finish.
        setOpacity(0);
        timersRef.current.push(
          window.setTimeout(() => {
            setVisible(false);
            setWidth(0);
            setOpacity(1);
          }, 350),
        );
      } else {
        // Completed — the ONLY place the fill reaches 100%,
        // reached only when the search itself is done: snap
        // to full, hold a beat, fade out.
        setSnapping(true);
        setWidth(100);
        timersRef.current.push(
          window.setTimeout(() => setOpacity(0), 400),
          window.setTimeout(() => {
            setVisible(false);
            setWidth(0);
            setOpacity(1);
            setSnapping(false);
          }, 850),
        );
      }
    }
  }, [active]);

  useEffect(
    () => () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  if (!visible) return null;
  return (
    <span
      role="progressbar"
      aria-label={label}
      className="pointer-events-none absolute right-0 bottom-0 left-0 block h-[3px] overflow-hidden"
      style={{
        backgroundColor: "var(--border)",
        opacity,
        transition: "opacity 300ms ease",
      }}
    >
      <span
        className="block h-full"
        style={{
          width: `${width}%`,
          backgroundColor: "var(--accent)",
          transition: snapping ? "width 250ms ease-out" : undefined,
        }}
      />
    </span>
  );
}
