import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import {
  fetchFullBitDiagnostics,
  fetchFullBitHelpSupport,
} from "./pagedFetch";
import { fmtDateTimeDMY } from "./dateFormat";
import { INFO_BUTTON_STYLE, useHoldInfo } from "./popupHooks";
import { AppHealthPanel } from "./AppHealthPanel";

/** The ⓘ button beside a section heading, carrying its
    explanation — the same popupHooks spec the rest of BIT uses
    (hold-to-show past two rows, clamped fully on screen). */
function BitInfoTextButton({
  text,
  ariaLabel,
}: {
  text: string;
  ariaLabel: string;
}) {
  const hold = useHoldInfo();
  return (
    <span
      data-hold-info-root=""
      className="relative inline-flex shrink-0 items-center align-middle"
    >
      {hold.visible && (
        <span
          ref={hold.popupRef}
          role="tooltip"
          className="info-popover pointer-events-none absolute bottom-full left-0 z-50 mb-1 w-60 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
            opacity: hold.fading ? 0 : 1,
            transition: "opacity 0.7s ease",
          }}
        >
          <span className="block">{text}</span>
        </span>
      )}
      <button
        type="button"
        aria-label={ariaLabel}
        {...hold.buttonProps}
        className="hit24 inline-flex shrink-0 items-center justify-center rounded-full leading-none"
        style={{
          width: 18,
          height: 18,
          minHeight: 18,
          padding: 0,
          fontSize: 13,
          color: "var(--dim)",
          backgroundColor: "transparent",
          ...INFO_BUTTON_STYLE,
        }}
      >
        ⓘ
      </button>
    </span>
  );
}

type DiagData = ApiResponse<typeof api, "getBitDiagnostics">;
type HealthRun = NonNullable<DiagData["latestHealthRun"]>;

function downloadTextFile(text: string, filename: string): boolean {
  try {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch {
    return false;
  }
}

function levelColor(level: string): string {
  if (level === "error") return "var(--red)";
  if (level === "warn") return "var(--amber)";
  return "var(--dim)";
}

function statusChip(status: "pass" | "warn" | "fail") {
  const bg =
    status === "pass"
      ? "var(--green-soft, rgba(46,160,90,0.15))"
      : status === "warn"
        ? "var(--amber-soft, rgba(217,164,32,0.15))"
        : "var(--red-soft)";
  const fg =
    status === "pass" ? "var(--green, #2ea05a)" : status === "warn" ? "var(--amber)" : "var(--red)";
  const label = status === "pass" ? "Pass" : status === "warn" ? "Warning" : "Fail";
  return (
    <span
      className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold"
      style={{ backgroundColor: bg, color: fg }}
    >
      {label}
    </span>
  );
}

function HealthResults({ run }: { run: HealthRun }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="mt-2 flex flex-col">
      <p className="text-sm" style={{ color: "var(--dim)" }}>
        Last run {fmtDateTimeDMY(run.createdAt)} — {run.passCount} passed,{" "}
        {run.warnCount} warning{run.warnCount === 1 ? "" : "s"},{" "}
        {run.failCount} failed.
      </p>
      <ul className="mt-1 flex flex-col">
        {run.results.map((r) => (
          <li key={r.id} className="border-b py-2" style={{ borderColor: "var(--border)" }}>
            <button
              type="button"
              className="flex w-full items-center gap-2 text-left"
              aria-label={`${r.label}: ${r.summary}`}
              aria-expanded={openId === r.id}
              onClick={() => setOpenId(openId === r.id ? null : r.id)}
            >
              {statusChip(r.status)}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold">{r.label}</span>
                <span className="block text-[13px]" style={{ color: "var(--dim)" }}>
                  {r.summary}
                </span>
              </span>
              {r.issues.length > 0 && (
                <span aria-hidden className="shrink-0 font-bold" style={{ color: "var(--dim)" }}>
                  {openId === r.id ? "▾" : "›"}
                </span>
              )}
            </button>
            {openId === r.id && r.issues.length > 0 && (
              <ul className="mt-1.5 flex flex-col gap-1 pl-2">
                {r.issues.map((issue, i) => (
                  <li key={i} className="text-[13px]" style={{ color: "var(--red)" }}>
                    • {issue}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Diagnostics & data health (producer view): the activity & error
 * log, the on-demand data-health sweep, the derived activity
 * timeline, and the complete export bundle. Rendered only for the
 * Primary (producer) role — the server enforces the same rule and
 * returns no data to a Connected copy.
 */
export function BitDiagnosticsTab({
  businessId,
  businessName,
}: {
  businessId: number;
  businessName: string;
}) {
  const queryClient = useQueryClient();
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [preflightError, setPreflightError] = useState<string | null>(null);

  const diag = useQuery({
    queryKey: ["bit-diagnostics", businessId],
    queryFn: async () => await fetchFullBitDiagnostics(businessId),
  });

  const runChecks = useMutation({
    mutationFn: async () => await api.runBitHealthChecks({ businessId }),
    onSuccess: () => {
      setRunError(null);
      void queryClient.invalidateQueries({ queryKey: ["bit-diagnostics", businessId] });
    },
    onError: (e) => setRunError(e instanceof Error ? e.message : "The health check couldn't run."),
  });

  const preflight = useMutation({
    mutationFn: async () => await api.runBitPilotPreflight({ businessId }),
    onSuccess: () => {
      setPreflightError(null);
      void queryClient.invalidateQueries({ queryKey: ["bit-diagnostics", businessId] });
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
    },
    onError: (e) =>
      setPreflightError(e instanceof Error ? e.message : "The pre-flight couldn't run."),
  });

  const helpSupport = useQuery({
    queryKey: ["bit-help-support", businessId],
    queryFn: async () => await fetchFullBitHelpSupport(businessId),
  });
  const [openConvId, setOpenConvId] = useState<number | null>(null);

  const exportBundle = useMutation({
    mutationFn: async () => await api.exportBitDiagnosticsBundle({ businessId }),
    onSuccess: (res) => {
      const ok = downloadTextFile(res.bundleJson, res.filename);
      setExportNote(
        ok
          ? `Saved ${res.filename} — the full dataset for ${businessName}, readable outside the app as plain JSON.`
          : "The bundle was built but the download couldn't start on this device.",
      );
      void queryClient.invalidateQueries({ queryKey: ["bit-diagnostics", businessId] });
    },
    onError: (e) =>
      setExportNote(e instanceof Error ? e.message : "The export couldn't be built."),
  });

  const clearLog = useMutation({
    mutationFn: async () => await api.clearBitDiagnosticLog({ businessId }),
    onSuccess: () => {
      setConfirmClear(false);
      void queryClient.invalidateQueries({ queryKey: ["bit-diagnostics", businessId] });
    },
  });

  const cardCls = "mt-3 rounded-3xl p-4";
  const cardStyle = { backgroundColor: "var(--surface)" } as const;
  const headingCls = "text-base font-extrabold";
  const data = diag.data;

  return (
    <section aria-label="Diagnostics and data health" className="pb-2">
      <p className="pt-3 text-sm font-bold" style={{ color: "var(--dim)" }}>
        Producer view · {businessName}
      </p>

      {/* App status & error log (Audit fix sweep, 2026-12-23 —
          checks 56/41/42): app-wide, so it sits above the
          per-business diagnostics below. */}
      <AppHealthPanel />

      {diag.isLoading && (
        <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>
          Loading diagnostics…
        </p>
      )}
      {diag.isError && (
        <div className="mt-3">
          <p className="text-sm font-semibold" style={{ color: "var(--red)" }}>
            Diagnostics couldn't load.
          </p>
          <button
            type="button"
            className="mt-2 rounded-full px-4 py-2 text-sm font-bold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            onClick={() => void diag.refetch()}
          >
            Try again
          </button>
        </div>
      )}

      {data && !data.isProducer && (
        <div className={cardCls} style={cardStyle}>
          <h3 className={headingCls}>Producer only</h3>
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            This copy of the app is acting as a Connected account, so the
            diagnostics view stays hidden. Switch this copy to the Primary
            role in Settings → Appearance &amp; Accessibility to open it.
          </p>
        </div>
      )}

      {data && data.isProducer && (
        <>
          {/* Headline counts */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[
              { label: "Tracked items", value: String(data.counts.items), sub: `${data.counts.activeItems} on the active list` },
              { label: "Checks on record", value: String(data.counts.rounds), sub: `${data.counts.productionBatches} batches · ${data.counts.wasteEntries} waste entries` },
              { label: "Log entries", value: String(data.counts.diagnosticEvents), sub: `${data.counts.errorEvents} error${data.counts.errorEvents === 1 ? "" : "s"} recorded` },
              { label: "Requisitions", value: String(data.counts.requisitions), sub: "sent from this business" },
            ].map((t) => (
              <div
                key={t.label}
                className="rounded-3xl p-3.5"
                style={{ backgroundColor: "var(--surface)", color: "var(--text)" }}
              >
                <span className="block text-[26px] font-extrabold leading-none">{t.value}</span>
                <span className="mt-1 block text-[13px] font-bold leading-tight">{t.label}</span>
                <span className="mt-0.5 block text-[13px] leading-tight" style={{ color: "var(--dim)" }}>
                  {t.sub}
                </span>
              </div>
            ))}
          </div>

          {/* Data health */}
          <div className={cardCls} style={cardStyle}>
            <h3 className={`${headingCls} flex items-center gap-1.5`}>
              Data health
              <BitInfoTextButton
                ariaLabel="About Data health"
                text="A sweep of this business's data for the failure modes BIT is prone to: negative or impossible counts, duplicate item names, log entries pointing at items that no longer exist, count snapshots whose check is gone, requisition lines that don't reconcile, batches whose yield doesn't match what was added to stock, waste deductions that don't match their entries, active items never counted in a finished check, supplier-order problems, unmatched POS sales and failed syncs, and invalid expiry dates. Running it changes nothing — it only reports."
              />
            </h3>
            {data.latestHealthRun ? (
              <HealthResults run={data.latestHealthRun} />
            ) : (
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
                No health check has been run for this business yet.
              </p>
            )}
            {data.healthRuns.length > 1 && (
              <div className="mt-2">
                <p className="text-sm font-bold">Earlier runs</p>
                <ul className="mt-1 flex flex-col">
                  {data.healthRuns.slice(1).map((r) => (
                    <li
                      key={r.id}
                      className="flex items-center justify-between border-b py-1.5 text-[13px] last:border-b-0"
                      style={{ borderColor: "var(--border)", color: "var(--dim)" }}
                    >
                      <span>{fmtDateTimeDMY(r.createdAt)}</span>
                      <span>
                        {r.passCount} passed · {r.warnCount} warning
                        {r.warnCount === 1 ? "" : "s"} · {r.failCount} failed
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {runError && (
              <p className="mt-2 text-sm font-semibold" style={{ color: "var(--red)" }}>
                {runError}
              </p>
            )}
            <button
              type="button"
              aria-label="Run data-health checks"
              disabled={runChecks.isPending}
              onClick={() => runChecks.mutate()}
              className="mt-3 w-full rounded-3xl px-4 py-3 text-base font-semibold disabled:opacity-60"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            >
              {runChecks.isPending ? "Running checks…" : "Run data-health checks"}
            </button>
          </div>

          {/* Pilot pre-flight */}
          <div className={cardCls} style={cardStyle}>
            <h3 className={`${headingCls} flex items-center gap-1.5`}>
              Pilot pre-flight
              <BitInfoTextButton
                ariaLabel="About the pilot pre-flight"
                text="Walks the exact pilot flow — log a batch with a cost, finish a weekly count with freezer temperatures, log waste, check the order email's suppliers, run the health sweep, and confirm the diagnostics bundle's data — on a throwaway CLONE of this business, verifying each step actually saved before the clone is deleted. The live business is never written to; only a line in the activity log records the result. Run it before handing a copy to a pilot shop so any breakage shows up here, not in front of them."
              />
            </h3>
            <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
              Runs the pilot flow end to end on a cloned copy of{" "}
              {businessName} and verifies every step saved. Your real data
              isn&rsquo;t touched.
            </p>
            {preflight.data && (
              <div className="mt-2">
                <p
                  className="text-sm font-bold"
                  style={{ color: preflight.data.ok ? "var(--green, #2ea05a)" : "var(--red)" }}
                  role="status"
                >
                  {preflight.data.ok
                    ? "Pre-flight passed — every step saved and the clone was removed."
                    : "Pre-flight found a problem — see the steps below."}
                </p>
                <ul className="mt-1 flex flex-col">
                  {preflight.data.steps.map((s) => (
                    <li
                      key={s.id}
                      className="border-b py-2 last:border-b-0"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <span className="flex items-center gap-2">
                        {s.status === "skip" ? (
                          <span
                            className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: "var(--border)",
                              color: "var(--dim)",
                            }}
                          >
                            Skip
                          </span>
                        ) : (
                          statusChip(s.status)
                        )}
                        <span className="text-sm font-bold">{s.label}</span>
                      </span>
                      <span
                        className="mt-0.5 block text-[13px]"
                        style={{ color: "var(--dim)" }}
                      >
                        {s.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {preflightError && (
              <p className="mt-2 text-sm font-semibold" style={{ color: "var(--red)" }}>
                {preflightError}
              </p>
            )}
            <button
              type="button"
              aria-label="Run pilot pre-flight"
              disabled={preflight.isPending}
              onClick={() => preflight.mutate()}
              className="mt-3 w-full rounded-3xl border px-4 py-3 text-base font-semibold disabled:opacity-60"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
              }}
            >
              {preflight.isPending ? "Running pre-flight…" : "Run pilot pre-flight"}
            </button>
          </div>

          {/* Export bundle */}
          <div className={cardCls} style={cardStyle}>
            <h3 className={`${headingCls} flex items-center gap-1.5`}>
              Export diagnostics bundle
              <BitInfoTextButton
                ariaLabel="About the diagnostics bundle"
                text="One JSON file holding this business's COMPLETE dataset — every item, check, count snapshot, stock event, batch, waste entry, requisition and line, supplier, order, employee, shift, POS sale and analytics row — plus the activity & error log, every stored health run, and a fresh health sweep. The file opens with a header naming the app version, the export date, the business, and what each section holds, so it can be read outside the app with no rebuild. POS and cloud credentials are never included."
              />
            </h3>
            <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
              The full dataset for {businessName} in one JSON file — send it to
              the producer to inspect outside the app.
            </p>
            {exportNote && (
              <p className="mt-2 text-sm font-semibold" role="status">
                {exportNote}
              </p>
            )}
            <button
              type="button"
              aria-label="Download diagnostics bundle"
              disabled={exportBundle.isPending}
              onClick={() => exportBundle.mutate()}
              className="mt-3 w-full rounded-3xl border px-4 py-3 text-base font-semibold disabled:opacity-60"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
              }}
            >
              {exportBundle.isPending ? "Building bundle…" : "Download diagnostics bundle (.json)"}
            </button>
          </div>

          {/* Help & support */}
          <div className={cardCls} style={cardStyle}>
            <h3 className={`${headingCls} flex items-center gap-1.5`}>
              Help &amp; support
              <BitInfoTextButton
                ariaLabel="About Help and support"
                text="Every conversation with the in-app help bot for this business: what users asked, which curated topic answered (or that the bot honestly said it didn't know), and whether they marked it resolved. Unresolved conversations and unmatched questions are the stumble list — the ranked evidence for what to fix or document next. Help conversations and their stats also ride along in the diagnostics bundle (diagnostics.helpConversations)."
              />
            </h3>
            {helpSupport.isLoading && (
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
                Loading help conversations…
              </p>
            )}
            {helpSupport.data && (
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
                FAQ knowledge base for this business:{" "}
                {helpSupport.data.stats.faqTopicCount} curated topics across{" "}
                {helpSupport.data.stats.faqCategoryCount} categories, backing the
                answers in the Help chat.
              </p>
            )}
            {helpSupport.data && helpSupport.data.stats.conversationCount === 0 && (
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
                No help conversations yet. When someone uses the Help button,
                their questions land here.
              </p>
            )}
            {helpSupport.data && helpSupport.data.stats.conversationCount > 0 && (
              <div className="mt-2">
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  {helpSupport.data.stats.conversationCount} conversation
                  {helpSupport.data.stats.conversationCount === 1 ? "" : "s"} ·{" "}
                  {helpSupport.data.stats.unresolvedCount} unresolved ·{" "}
                  {helpSupport.data.stats.unmatchedCount} question
                  {helpSupport.data.stats.unmatchedCount === 1 ? "" : "s"} the bot
                  couldn&rsquo;t answer
                </p>
                {helpSupport.data.stats.topTopics.length > 0 && (
                  <div className="mt-2">
                    <p className="text-sm font-bold">Most asked</p>
                    <ul className="mt-1 flex flex-col">
                      {helpSupport.data.stats.topTopics.map((t) => (
                        <li
                          key={t.topicId}
                          className="flex items-center justify-between border-b py-1.5 last:border-b-0"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <span className="text-sm">{t.topicId.replace(/-/g, " ")}</span>
                          <span className="text-sm font-bold">{t.count}×</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {helpSupport.data.stats.unresolvedQuestions.length > 0 && (
                  <div className="mt-2">
                    <p className="text-sm font-bold" style={{ color: "var(--red)" }}>
                      Questions the bot couldn&rsquo;t answer
                    </p>
                    <ul className="mt-1 flex flex-col gap-1">
                      {helpSupport.data.stats.unresolvedQuestions.map((q, i) => (
                        <li key={i} className="text-sm" style={{ color: "var(--dim)" }}>
                          • {q}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <ul className="mt-2 flex flex-col">
                  {helpSupport.data.conversations.map((c) => (
                    <li
                      key={c.id}
                      className="border-b py-2 last:border-b-0"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 text-left"
                        aria-label={`Help conversation ${c.id}: ${c.resolved ? "resolved" : "unresolved"}`}
                        aria-expanded={openConvId === c.id}
                        onClick={() => setOpenConvId(openConvId === c.id ? null : c.id)}
                      >
                        <span
                          className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold"
                          style={
                            c.resolved
                              ? {
                                  backgroundColor: "var(--green-soft, rgba(46,160,90,0.15))",
                                  color: "var(--green, #2ea05a)",
                                }
                              : {
                                  backgroundColor: "var(--red-soft)",
                                  color: "var(--red)",
                                }
                          }
                        >
                          {c.resolved ? "Resolved" : "Unresolved"}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold">
                            {c.messages.find((m) => m.role === "user")?.text ??
                              "Conversation"}
                          </span>
                          <span className="block text-[12px]" style={{ color: "var(--dim)" }}>
                            {fmtDateTimeDMY(c.createdAt)} ·{" "}
                            {c.actor === "primary" ? "Primary" : "Connected account"} ·{" "}
                            {c.messages.length} message{c.messages.length === 1 ? "" : "s"}
                          </span>
                        </span>
                        <span aria-hidden className="shrink-0 font-bold" style={{ color: "var(--dim)" }}>
                          {openConvId === c.id ? "▾" : "›"}
                        </span>
                      </button>
                      {openConvId === c.id && (
                        <ul className="mt-2 flex flex-col gap-1.5 pl-2">
                          {c.messages.map((m) => (
                            <li key={m.id} className="text-[13px]">
                              <span className="font-bold">
                                {m.role === "user" ? "Asked: " : "Bot: "}
                              </span>
                              {m.text}
                              {m.role === "user" && (
                                <span style={{ color: "var(--dim)" }}>
                                  {" "}
                                  ({m.matchedTopicId
                                    ? `matched: ${m.matchedTopicId.replace(/-/g, " ")}`
                                    : "no match — unresolved"})
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Activity & error log */}
          <div className={cardCls} style={cardStyle}>
            <h3 className={`${headingCls} flex items-center gap-1.5`}>
              Activity &amp; error log
              <BitInfoTextButton
                ariaLabel="About the activity and error log"
                text="What the app recorded as it happened: checks finished, batches and waste logged, count changes, health-check runs, bundle exports, and errors — newest first, with who was acting (Primary or Connected account). Clearing empties this stored log only; the activity timeline below is rebuilt from the business's own records and is unaffected."
              />
            </h3>
            {data.events.length === 0 ? (
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
                Nothing recorded yet. Checks, batches, waste entries and count
                changes land here as they happen.
              </p>
            ) : (
              <ul className="mt-1 flex flex-col">
                {data.events.map((e) => (
                  <li
                    key={e.id}
                    className="flex gap-2.5 border-b py-2 last:border-b-0"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <span
                      aria-hidden
                      className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: levelColor(e.level) }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{e.message}</span>
                      <span className="block text-[12px]" style={{ color: "var(--dim)" }}>
                        {fmtDateTimeDMY(e.createdAt)} · {e.kind} ·{" "}
                        {e.actor === "primary" ? "Primary" : "Connected account"}
                        {e.level !== "info" ? ` · ${e.level}` : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {data.events.length > 0 &&
              (confirmClear ? (
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    aria-label="Confirm clearing the diagnostic log"
                    disabled={clearLog.isPending}
                    onClick={() => clearLog.mutate()}
                    className="flex-1 rounded-3xl px-4 py-2.5 text-sm font-bold disabled:opacity-60"
                    style={{ backgroundColor: "var(--red)", color: "#fff" }}
                  >
                    {clearLog.isPending ? "Clearing…" : "Clear the log"}
                  </button>
                  <button
                    type="button"
                    aria-label="Keep the diagnostic log"
                    onClick={() => setConfirmClear(false)}
                    className="flex-1 rounded-3xl border px-4 py-2.5 text-sm font-bold"
                    style={{ borderColor: "var(--border)", color: "var(--text)" }}
                  >
                    Keep it
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label="Clear diagnostic log"
                  onClick={() => setConfirmClear(true)}
                  className="mt-3 text-sm font-bold"
                  style={{ color: "var(--red)" }}
                >
                  Clear log
                </button>
              ))}
          </div>

          {/* Derived timeline */}
          <div className={cardCls} style={cardStyle}>
            <h3 className={`${headingCls} flex items-center gap-1.5`}>
              Activity timeline
              <BitInfoTextButton
                ariaLabel="About the activity timeline"
                text="Rebuilt on every open from the business's own records — finished checks, stock events, batches, waste, requisitions, POS syncs and manifest imports, newest first — so it covers everything that happened before the stored log existed, too."
              />
            </h3>
            {data.timeline.length === 0 ? (
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
                No activity on record for this business yet.
              </p>
            ) : (
              <ul className="mt-1 flex flex-col">
                {data.timeline.map((t, i) => (
                  <li
                    key={`${t.at}-${i}`}
                    className="flex gap-2.5 border-b py-2 last:border-b-0"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <span
                      aria-hidden
                      className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: levelColor(t.level) }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm">{t.message}</span>
                      <span className="block text-[12px]" style={{ color: "var(--dim)" }}>
                        {fmtDateTimeDMY(t.at)} · {t.kind.replace(/_/g, " ")}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="mt-3 px-1 text-[12px]" style={{ color: "var(--dim)" }}>
            {data.appVersion} · Diagnostics are visible only while this copy
            acts as the Primary (producer) role.
          </p>
        </>
      )}
    </section>
  );
}
