import { useSyncExternalStore } from "react";

/**
 * A pending "start the HIT List stocktake" request raised from
 * outside the HIT List tab (HIT Settings → Refresh → Count
 * stock, Derek, 2026-11-28: the stocktake counts as a
 * refresh-type action, so it lives with the other refreshes).
 * The stocktake itself is HIT List tab state, and that tab
 * only mounts while it is the open tab, so the request is a
 * one-shot flag: the Settings item raises it and jumps to the
 * HIT List tab, and the tab consumes it once its list data is
 * in — starting the stocktake exactly as its own Count stock
 * button does.
 */
let requested = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function requestStocktakeStart(): void {
  if (!requested) {
    requested = true;
    emit();
  }
}

export function clearStocktakeRequest(): void {
  if (requested) {
    requested = false;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): boolean {
  return requested;
}

export function useStocktakeRequested(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
