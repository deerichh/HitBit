import { useSyncExternalStore } from "react";

/**
 * A pending "open the Shopping List on this section" request
 * raised from outside the Shopping List tab (HIT Dashboard →
 * Out of stock / Running low rows, Derek, 2026-11-28: tapping
 * either row takes the user to the Shopping List tab, landing
 * on that section — Out of Stock / Low Stock). The Shopping
 * List tab only mounts while it is the open tab, and its
 * sections start collapsed, so the request is a one-shot
 * value: the Dashboard raises it and jumps to the Shopping
 * List tab, and the tab consumes it once its list data is
 * in — switching to By section, expanding the target
 * section, and scrolling it into view.
 */
export type ShoppingSectionTarget = "out" | "low";

let requested: ShoppingSectionTarget | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function requestShoppingSection(
  target: ShoppingSectionTarget,
): void {
  if (requested !== target) {
    requested = target;
    emit();
  }
}

export function clearShoppingSectionRequest(): void {
  if (requested !== null) {
    requested = null;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): ShoppingSectionTarget | null {
  return requested;
}

export function useShoppingSectionRequest(): ShoppingSectionTarget | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** The DOM id the Shopping List gives the target section's
    wrapper, so the Dashboard jump can scroll straight to it. */
export function shoppingSectionDomId(
  target: ShoppingSectionTarget,
): string {
  return target === "out"
    ? "shopping-section-out"
    : "shopping-section-low";
}
