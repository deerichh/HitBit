// App status & error log panel (Audit fix sweep, 2026-12-23 —
// checks 56, 41, 42).
//
// Rendered at the top of the BIT Diagnostics tab. App-wide (not
// per-business): the live health read from getAppHealth (server
// time, timed database round-trip, error / slow-action counts,
// newest backup) and the app error log from getAppErrorLog —
// every captured client error, server action error and
// slow-action timing row, newest first.
//
// The "Send test error" button is the check-56 proof path: it
// reports a test error through the real reporting action, and
// the entry landing in the list below is the evidence the
// pipeline works end to end.
//
// Honest scope: this panel is the monitoring that lives inside
// the app. External uptime watching with off-app alerting is
// not part of it (it needs a third-party service) — the panel
// says so on its face rather than implying otherwise.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { reportClientError } from "./errorReporting";

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function AppHealthPanel() {
  const queryClient = useQueryClient();
  const [confirmClear, setConfirmClear] = useState(false);
  const [testNote, setTestNote] = useState<string | null>(null);

  const health = useQuery({
    queryKey: ["app-health"],
    queryFn: async () => await api.getAppHealth({}),
  });
  const log = useQuery({
    queryKey: ["app-error-log"],
    queryFn: async () => await api.getAppErrorLog({ limit: 100 }),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["app-health"] });
    void queryClient.invalidateQueries({ queryKey: ["app-error-log"] });
  };

  const sendTest = useMutation({
    mutationFn: async () => {
      reportClientError(
        "test",
        "Test error report from Diagnostics",
        "Sent from the App status & error log panel to prove the reporting pipeline.",
      );
      // reportClientError is fire-and-forget; give the report a
      // moment to land before refreshing the list.
      await new Promise((r) => setTimeout(r, 600));
    },
    onSuccess: () => {
      setTestNote(
        "Test error sent — it should appear at the top of the log below.",
      );
      refresh();
    },
  });

  const clearLog = useMutation({
    mutationFn: async () => await api.clearAppErrorLog({}),
    onSuccess: () => {
      setConfirmClear(false);
      refresh();
    },
  });

  const cardCls = "mt-3 rounded-3xl p-4";
  const cardStyle = { backgroundColor: "var(--surface)" } as const;
  const headingCls = "text-base font-extrabold";
  const dim = { color: "var(--dim)" } as const;
  const h = health.data;
  const entries = log.data?.entries ?? [];

  return (
    <section aria-label="App status and error log" className={cardCls} style={cardStyle}>
      <p className={headingCls}>App status &amp; error log</p>
      <p className="mt-1 text-sm" style={dim}>
        App-wide — every captured error in this copy of the app, and the
        live status read. Watching from outside the app (an external
        uptime service that pages someone) isn't set up; this panel is
        the monitoring that lives inside the app.
      </p>

      {health.isPending ? (
        <p className="mt-2 text-sm" style={dim}>
          Reading status…
        </p>
      ) : health.isError || !h ? (
        <p className="mt-2 text-sm">
          The status read failed — the server didn't answer. That failure
          is itself the status: try again in a moment.
        </p>
      ) : (
        <ul className="mt-2 text-sm leading-relaxed">
          <li>
            Server: reachable · database: {h.dbOk ? "OK" : "NOT answering"} ·
            round-trip {h.dbRoundTripMs}ms
          </li>
          <li>
            Errors: {h.errorsLast24h} in the last 24 hours ·{" "}
            {h.errorsLast7d} in the last 7 days · {h.totalErrorReports} on
            record
          </li>
          <li>Slow actions (over 2s): {h.slowLast24h} in the last 24 hours</li>
          <li>
            Newest error: {fmtTime(h.lastErrorAt)}
            {h.lastErrorMessage ? ` — ${h.lastErrorMessage}` : ""}
          </li>
          <li>
            Backups: {h.backupsCount} on record · newest{" "}
            {fmtTime(h.lastBackupAt)}
          </li>
          <li>Server time: {fmtTime(h.serverTime)}</li>
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-full px-4 py-2 text-sm font-bold"
          style={{
            backgroundColor: "var(--accent, #2563eb)",
            color: "var(--on-accent, #fff)",
          }}
          onClick={() => sendTest.mutate()}
          disabled={sendTest.isPending}
        >
          Send test error
        </button>
        {confirmClear ? (
          <>
            <button
              type="button"
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{ backgroundColor: "var(--danger, #b91c1c)", color: "#fff" }}
              onClick={() => clearLog.mutate()}
              disabled={clearLog.isPending}
            >
              Confirm clear ({log.data?.total ?? 0} entries)
            </button>
            <button
              type="button"
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{ backgroundColor: "var(--surface-2, #e5e7eb)" }}
              onClick={() => setConfirmClear(false)}
            >
              Keep the log
            </button>
          </>
        ) : (
          <button
            type="button"
            className="rounded-full px-4 py-2 text-sm font-bold"
            style={{ backgroundColor: "var(--surface-2, #e5e7eb)" }}
            onClick={() => setConfirmClear(true)}
            disabled={!log.data || log.data.total === 0}
          >
            Clear error log
          </button>
        )}
      </div>
      {testNote ? (
        <p className="mt-2 text-sm" style={dim}>
          {testNote}
        </p>
      ) : null}

      <p className="mt-4 text-sm font-bold">
        Error log{log.data ? ` (${log.data.total} on record)` : ""}
      </p>
      {log.isPending ? (
        <p className="mt-1 text-sm" style={dim}>
          Loading the log…
        </p>
      ) : log.isError ? (
        <p className="mt-1 text-sm">The error log couldn't be read.</p>
      ) : entries.length === 0 ? (
        <p className="mt-1 text-sm" style={dim}>
          No errors captured yet. A crash in the app, a failed server
          action, or a slow action will land here.
        </p>
      ) : (
        <ul className="mt-1">
          {entries.map((e) => (
            <li
              key={e.id}
              className="border-t py-2 text-sm"
              style={{ borderColor: "var(--border, #e5e7eb)" }}
            >
              <span className="font-bold">
                {e.kind === "slow_action" ? "Slow action" : "Error"}
              </span>{" "}
              · {e.source} · {e.kind}
              {e.actionName ? ` · ${e.actionName}` : ""}
              {e.durationMs != null ? ` · ${e.durationMs}ms` : ""} ·{" "}
              {fmtTime(e.createdAt)}
              <br />
              <span>{e.message}</span>
              {e.detail ? (
                <span
                  className="mt-1 block max-h-24 overflow-hidden whitespace-pre-wrap break-words text-xs"
                  style={dim}
                >
                  {e.detail}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
