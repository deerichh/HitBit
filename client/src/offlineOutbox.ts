/**
 * Offline counting outbox (Derek's offline counting build,
 * agreed 2026-11-27).
 *
 * The moment a count is tapped, its action is recorded HERE —
 * on the device, in localStorage — before (or whenever) it
 * reaches the server. Entries replay to the server in the exact
 * order they were made, carrying the clientOpId minted when the
 * count was first attempted, so a replay can never apply a count
 * twice (the server stores each op's response under its id —
 * see withClientOp in server/src/actions.ts) and the audit
 * history, actor stamps and Undo coverage are the server's own,
 * exactly as if the count had been made online.
 *
 * What lives here is ONLY count actions in flight: HIT stock
 * updates (stepper runs, direct number edits, voice updates,
 * barcode bumps, stocktakes) and BIT counts (Inventory steppers
 * and finished Inventory Checks). Nothing else is queued, and
 * the server database remains the only record once an entry
 * syncs — the outbox is a delivery queue, never a second
 * inventory.
 */

import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type OutboxEntry = {
  /** Also the clientOpId sent to the server with the action. */
  id: string;
  queuedAt: number;
  /** Replay attempts that failed WHILE the device believed it
   * was online. A send that keeps dying despite a connection
   * is set aside after several tries (see flushOutbox) so one
   * bad entry can never wedge every count behind it; attempts
   * made while plainly offline don't count. */
  attempts?: number;
  /** Plain-language name of the action, for the sync prompts
   * and the Settings Undo ("Last action: …"). */
  label: string;
} & (
  | {
      kind: "hitStock";
      /** "update" replays through applyStockUpdate (stepper
       * runs, direct edits, voice updates); "adjust" replays
       * through adjustStock (the barcode stock-bump's ±1). */
      via: "update" | "adjust";
      item: string;
      delta: number;
      viaVoice: boolean;
    }
  | {
      kind: "hitStocktake";
      counts: { item: string; counted: number }[];
    }
  | {
      kind: "bitCount";
      businessId: number;
      itemId: number;
      onHand: number;
      viaVoice: boolean;
    }
  | {
      kind: "bitCheck";
      businessId: number;
      counterName: string;
      zoneFilter: string | null;
      itemIds: number[] | null;
      counts: { itemId: number; counted: number; viaVoice?: boolean }[];
      needs:
        | { itemId: number; qty: number; viaVoice?: boolean }[]
        | null;
      freezerTemps: { freezer: string; tempC: number | null }[];
    }
);

export type FailedOutboxEntry = {
  entry: OutboxEntry;
  error: string;
  failedAt: number;
};

export type OutboxState = {
  entries: OutboxEntry[];
  failed: FailedOutboxEntry[];
  flushing: boolean;
  /** Set when a flush finishes having synced at least one
   * entry: the sync confirmation prompt reads it. */
  lastSynced: { count: number; at: number } | null;
};

const STORAGE_KEY = "hitbit-offline-outbox-v1";

function loadPersisted(): { entries: OutboxEntry[]; failed: FailedOutboxEntry[] } {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { entries: [], failed: [] };
    const parsed = JSON.parse(raw) as {
      entries?: OutboxEntry[];
      failed?: FailedOutboxEntry[];
    };
    return {
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      failed: Array.isArray(parsed.failed) ? parsed.failed : [],
    };
  } catch {
    return { entries: [], failed: [] };
  }
}

const persisted = loadPersisted();
let state: OutboxState = {
  entries: persisted.entries,
  failed: persisted.failed,
  flushing: false,
  lastSynced: null,
};

const listeners = new Set<() => void>();

function emit() {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ entries: state.entries, failed: state.failed }),
    );
  } catch {
    // Storage unavailable (private mode, quota): the queue
    // still works for this session, it just can't persist.
  }
  for (const fn of listeners) fn();
}

function setState(next: OutboxState) {
  state = next;
  emit();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function getSnapshot(): OutboxState {
  return state;
}

/** The outbox state, live: entries waiting to sync, entries the
 * server refused, whether a sync is running, and the last
 * completed sync for the confirmation prompt. */
export function useOutbox(): OutboxState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** A fresh op id for one count action: minted before the first
 * send attempt and kept as the outbox entry's id, so every
 * replay of that action carries the same id. */
export function mintOpId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `op-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }
}

type DistributiveOmit<T, K extends keyof never> = T extends unknown
  ? Omit<T, K>
  : never;

/** Records a count action on the device, right now. The entry
 * is durable (localStorage) before this returns, so closing the
 * app or losing the connection can't lose the count. */
export function enqueueOutbox(
  entry: DistributiveOmit<OutboxEntry, "id" | "queuedAt" | "attempts"> & {
    id?: string;
  },
): OutboxEntry {
  const full = {
    ...entry,
    id: entry.id ?? mintOpId(),
    queuedAt: Date.now(),
  } as OutboxEntry;
  setState({ ...state, entries: [...state.entries, full] });
  // If we're actually online (the send failed for a transient
  // reason), a replay attempt is worthwhile right away.
  void flushOutbox();
  return full;
}

/** How many count actions are currently waiting to sync.
 * Commit paths read this directly (outside React) to keep the
 * replay order strict: while anything is waiting, a new count
 * queues behind it instead of jumping the line. */
export function outboxPendingCount(): number {
  return state.entries.length;
}

/** Removes and returns the NEWEST waiting entry — the device
 * side of Undo for a count that hasn't synced yet. The count
 * simply never reaches the server; the displayed numbers fold
 * back because every surface renders server + outbox. */
export function popLastOutboxEntry(): OutboxEntry | null {
  const entries = state.entries;
  if (entries.length === 0) return null;
  const last = entries[entries.length - 1] ?? null;
  if (last) {
    setState({ ...state, entries: entries.slice(0, -1) });
  }
  return last;
}

/**
 * Empties the outbox completely — waiting and failed entries
 * alike (Account deletion, Audit check 45): once the account is
 * deleted server-side, a queued count must never replay and
 * resurrect deleted data, so a successful deletion clears the
 * on-device queue as part of returning to the first-run state.
 * The deletion action itself is never enqueued here — the
 * outbox carries count actions only, by design.
 */
export function clearOutbox(): void {
  if (state.entries.length === 0 && state.failed.length === 0) return;
  setState({ ...state, entries: [], failed: [] });
}

/** Drops the refused entries the user has seen and dismissed. */
export function dismissFailedOutbox(): void {
  if (state.failed.length === 0) return;
  setState({ ...state, failed: [] });
}

/** What one entry's replay returned as a refusal, or null when
 * it applied. A refusal means the server heard the action and
 * said no (the item is gone, the count would go below zero) —
 * replaying it forever would wedge the queue, so it is set
 * aside for the user to see instead. */
function refusalOf(entry: OutboxEntry, res: unknown): string | null {
  if (entry.kind === "hitStock" || entry.kind === "hitStocktake") {
    const r = res as { ok?: boolean; error?: string | null };
    if (r && r.ok === false) return r.error ?? "The server couldn't apply that count.";
  }
  return null;
}

async function replayEntry(entry: OutboxEntry): Promise<unknown> {
  switch (entry.kind) {
    case "hitStock":
      return entry.via === "adjust"
        ? await api.adjustStock({
            item: entry.item,
            delta: entry.delta,
            clientOpId: entry.id,
          })
        : await api.applyStockUpdate({
            item: entry.item,
            delta: entry.delta,
            viaVoice: entry.viaVoice,
            clientOpId: entry.id,
          });
    case "hitStocktake":
      return await api.recordStocktake({
        counts: entry.counts,
        clientOpId: entry.id,
      });
    case "bitCount":
      return await api.setBitItemCount({
        itemId: entry.itemId,
        onHand: entry.onHand,
        viaVoice: entry.viaVoice,
        clientOpId: entry.id,
      });
    case "bitCheck":
      return await api.finishBitRound({
        businessId: entry.businessId,
        counterName: entry.counterName,
        zoneFilter: entry.zoneFilter,
        itemIds: entry.itemIds,
        counts: entry.counts,
        needs: entry.needs,
        freezerTemps: entry.freezerTemps,
        clientOpId: entry.id,
      });
  }
}

let flushInFlight: Promise<void> | null = null;

/**
 * Replays the waiting entries to the server, oldest first. A
 * network failure stops the run (the rest stay queued for the
 * next reconnect); a server refusal moves that one entry to the
 * failed list and the run continues past it. Registered sync
 * handlers (the React engine below) refresh the app's data when
 * anything landed.
 */
export function flushOutbox(): Promise<void> {
  if (flushInFlight) return flushInFlight;
  if (state.entries.length === 0) return Promise.resolve();
  flushInFlight = (async () => {
    setState({ ...state, flushing: true });
    let synced = 0;
    try {
      for (;;) {
        const entry = state.entries[0];
        if (!entry) break;
        let res: unknown;
        try {
          res = await replayEntry(entry);
        } catch {
          // Still no connection (or the send died mid-flight —
          // the op id makes the next replay safe). Stop here;
          // the remaining entries keep their order — UNLESS the
          // device believes it IS online and this entry has
          // already failed several such replays: then the entry
          // itself is the problem, so set it aside (named in
          // the failed list, never silently dropped) and let
          // the counts behind it through.
          if (typeof navigator !== "undefined" && navigator.onLine !== false) {
            const attempts = (entry.attempts ?? 0) + 1;
            if (attempts >= 5) {
              setState({
                ...state,
                entries: state.entries.filter((e) => e.id !== entry.id),
                failed: [
                  ...state.failed,
                  {
                    entry,
                    error:
                      "It couldn't be sent even with a connection — the server never accepted it.",
                    failedAt: Date.now(),
                  },
                ],
              });
              continue;
            }
            setState({
              ...state,
              entries: state.entries.map((e) =>
                e.id === entry.id ? { ...e, attempts } : e,
              ),
            });
          }
          break;
        }
        const refusal = refusalOf(entry, res);
        if (refusal != null) {
          setState({
            ...state,
            entries: state.entries.filter((e) => e.id !== entry.id),
            failed: [
              ...state.failed,
              { entry, error: refusal, failedAt: Date.now() },
            ],
          });
          continue;
        }
        synced += 1;
        setState({
          ...state,
          entries: state.entries.filter((e) => e.id !== entry.id),
        });
      }
    } finally {
      flushInFlight = null;
      setState({
        ...state,
        flushing: false,
        lastSynced:
          synced > 0 ? { count: synced, at: Date.now() } : state.lastSynced,
      });
      if (synced > 0) notifySynced();
    }
  })();
  return flushInFlight;
}

// ---- Sync side-effects -------------------------------------------------

let syncHandler: (() => void) | null = null;

function notifySynced() {
  if (syncHandler) syncHandler();
}

/**
 * The outbox engine, mounted once at the app root: replays on
 * launch, on the browser's "back online" event, whenever the
 * app comes back to the front, and on a slow timer while
 * anything is still waiting — and refreshes the app's queries
 * whenever a replay lands, so the screens converge on the
 * server's record.
 */
export function useOutboxEngine(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    syncHandler = () => {
      void queryClient.invalidateQueries();
    };
    void flushOutbox();
    const onOnline = () => void flushOutbox();
    const onVisible = () => {
      if (document.visibilityState === "visible") void flushOutbox();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => {
      if (state.entries.length > 0) void flushOutbox();
    }, 60_000);
    return () => {
      syncHandler = null;
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [queryClient]);
}

// ---- Optimistic folds (what the screens add over the server) ----------

/** HIT: folds the waiting entries into per-item adjustments —
 * `base` is an absolute count a stocktake set (null when no
 * stocktake is waiting), `delta` the net of the stock updates
 * queued after it. Displayed stock for an item is
 * (base ?? server stock) + delta. */
export function hitOutboxFold(
  entries: OutboxEntry[],
): Map<string, { base: number | null; delta: number }> {
  const map = new Map<string, { base: number | null; delta: number }>();
  const slot = (item: string) => {
    const key = item.trim().toLowerCase();
    let s = map.get(key);
    if (!s) {
      s = { base: null, delta: 0 };
      map.set(key, s);
    }
    return s;
  };
  for (const e of entries) {
    if (e.kind === "hitStock") {
      slot(e.item).delta += e.delta;
    } else if (e.kind === "hitStocktake") {
      for (const c of e.counts) {
        const s = slot(c.item);
        s.base = c.counted;
        s.delta = 0;
      }
    }
  }
  return map;
}

/** BIT: the count each item will have once the waiting entries
 * land — the newest waiting set (Inventory stepper) or finished
 * check count per item wins. Items with nothing waiting are
 * absent from the map and show their server count. */
export function bitOutboxCounts(entries: OutboxEntry[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const e of entries) {
    if (e.kind === "bitCount") {
      map.set(e.itemId, e.onHand);
    } else if (e.kind === "bitCheck") {
      for (const c of e.counts) map.set(c.itemId, c.counted);
    }
  }
  return map;
}
