/**
 * The offline counting prompts (Derek's requirement,
 * 2026-11-27): plain language at each moment of the outbox's
 * life — a count saved on the device says so, the number of
 * counts waiting to sync is always visible while any are
 * waiting, a sync that lands is confirmed, and a count the
 * server refused is named instead of silently dropped.
 *
 * Mounted once at the app root, over every screen. It renders
 * nothing when there is nothing to say.
 */

import { useEffect, useState } from "react";
import {
  dismissFailedOutbox,
  flushOutbox,
  useOutbox,
} from "./offlineOutbox";

export function OfflineSyncBar() {
  const { entries, failed, flushing, lastSynced } = useOutbox();
  const [online, setOnline] = useState<boolean>(
    () => typeof navigator === "undefined" || navigator.onLine !== false,
  );
  const [, setTick] = useState(0);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // The sync confirmation lingers briefly, then clears itself.
  useEffect(() => {
    if (!lastSynced) return;
    const t = window.setTimeout(() => setTick((n) => n + 1), 9_000);
    return () => window.clearTimeout(t);
  }, [lastSynced]);

  const waiting = entries.length;
  const showSynced =
    waiting === 0 &&
    failed.length === 0 &&
    lastSynced != null &&
    Date.now() - lastSynced.at < 9_000;

  if (waiting === 0 && failed.length === 0 && !showSynced) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-2xl px-3"
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 10px)" }}
    >
      <div className="flex flex-col gap-2">
        {failed.length > 0 && (
          <div
            role="alert"
            className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius)] border px-4 py-2.5 shadow-lg"
            style={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--red, #c0392b)",
              color: "var(--text)",
            }}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">
                {failed.length === 1
                  ? "1 count couldn't be synced"
                  : `${failed.length} counts couldn't be synced`}
              </p>
              <p className="truncate text-sm text-[var(--dim)]">
                {failed[0]?.entry.label} — {failed[0]?.error}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dismissFailedOutbox()}
              className="hit48 flex shrink-0 items-center rounded-full px-3 text-sm font-bold"
              style={{
                backgroundColor: "var(--surface-alt)",
                color: "var(--text)",
                border: "1px solid var(--border)",
              }}
            >
              Dismiss
            </button>
          </div>
        )}
        {waiting > 0 && (
          <div
            role="status"
            className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2.5 shadow-lg"
            style={{
              backgroundColor: "var(--surface)",
              color: "var(--text)",
            }}
          >
            <span aria-hidden="true" className="text-lg">
              📱
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">
                {waiting === 1
                  ? "1 count waiting to sync"
                  : `${waiting} counts waiting to sync`}
              </p>
              <p className="text-sm text-[var(--dim)]">
                {flushing
                  ? "Syncing now…"
                  : online
                    ? "Saved on this device — syncing shortly."
                    : "Saved on this device — will sync when you're back online."}
              </p>
            </div>
            {online && !flushing && (
              <button
                type="button"
                onClick={() => void flushOutbox()}
                className="hit48 flex shrink-0 items-center rounded-full px-3 text-sm font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                Sync now
              </button>
            )}
          </div>
        )}
        {showSynced && lastSynced && (
          <div
            role="status"
            className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2.5 shadow-lg"
            style={{
              backgroundColor: "var(--surface)",
              color: "var(--text)",
            }}
          >
            <span aria-hidden="true" className="text-lg">
              ✓
            </span>
            <p className="text-sm font-bold">
              All caught up —{" "}
              {lastSynced.count === 1
                ? "1 count synced"
                : `${lastSynced.count} counts synced`}
              .
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
