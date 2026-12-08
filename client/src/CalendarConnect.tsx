import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

/**
 * The Connect page (HIT Settings → Connect, Derek, 2026-11-27):
 * ONE place holding every connection the HIT side offers — the
 * Cloud connection (the BIT side's per-business manifest backup
 * connection, opened from here exactly as the old "Connect
 * Cloud" entry opened it), the Google Calendar connection (the
 * Meal Planner's clash check: the calendar is read for plans
 * that would negate a meal plan), and the Gmail connection.
 *
 * Calendar and Gmail connect through the user's own Google
 * account via Muse's connectors: pressing Connect starts a
 * background check that reads the connector's real status and
 * saves it back, so what this page shows is the honest state —
 * connected with the account's name, not connected with
 * Google's own connect link to tap, or the error Google
 * returned (Derek's Gmail was refused with access denied; the
 * page says so plainly rather than pretending). Statuses poll
 * while a check is running so the page settles on its own.
 *
 * This file also carries CalendarRefreshItem (Derek,
 * 2026-11-28): the calendar Refresh as an inline item in the
 * HIT Settings drawer's own Refresh category, beside the
 * sales Refresh, so the sync can be re-run from Settings
 * without opening the Meal Planner. It calls the same
 * requestCalendarSync as the planner strip's Refresh and this
 * page's "Check again", and reads the same calendarState.
 */

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h3 className="text-base font-bold text-[var(--text)]">{title}</h3>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </section>
  );
}

const primaryBtn =
  "rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-text)] disabled:opacity-50";
const plainBtn =
  "rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--text)] disabled:opacity-50";

function statusLine(ok: boolean, text: string) {
  return (
    <p className="flex items-center gap-2 text-sm text-[var(--text)]">
      <span
        aria-hidden="true"
        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: ok ? "var(--ok-text)" : "var(--dim)" }}
      />
      <span>{text}</span>
    </p>
  );
}

function CalendarSection() {
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["calendarState"],
    queryFn: () => api.getCalendarState({}),
    refetchInterval: (q) =>
      q.state.data?.status === "syncing" ? 3000 : false,
  });
  const sync = useMutation({
    mutationFn: async () => await api.requestCalendarSync({}),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ["calendarState"] }),
  });
  const disconnect = useMutation({
    mutationFn: async () => await api.disconnectCalendar({}),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ["calendarState"] }),
  });
  const d = state.data;
  return (
    <Section title="Google Calendar">
      <p className="text-sm text-[var(--dim)]">
        Lets the Meal Planner check your calendar for plans that
        would negate a meal plan — a trip away, eating out, or
        something covering a meal&apos;s usual time — and flag the
        day before you count on cooking.
      </p>
      {state.isPending && (
        <p className="text-sm text-[var(--dim)]">Checking the connection…</p>
      )}
      {d?.status === "connected" && (
        <>
          {statusLine(
            true,
            d.accountLabel
              ? `Connected — ${d.accountLabel}`
              : "Connected",
          )}
          {d.lastSyncedAt && (
            <p className="text-sm text-[var(--dim)]">
              Last checked{" "}
              {new Date(d.lastSyncedAt).toLocaleString("en-CA", {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
              {" · "}
              {d.events.length}{" "}
              {d.events.length === 1 ? "event" : "events"} in the
              coming weeks.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={plainBtn}
              disabled={sync.isPending}
              onClick={() => sync.mutate()}
            >
              {sync.isPending ? "Checking…" : "Check again"}
            </button>
            <button
              type="button"
              className={plainBtn}
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate()}
            >
              Disconnect
            </button>
          </div>
        </>
      )}
      {d?.status === "syncing" && (
        <p className="text-sm text-[var(--dim)]" role="status">
          Checking your calendar now — this takes a few seconds…
        </p>
      )}
      {d && (d.status === "not_connected" || d.status === "never") && (
        <>
          {statusLine(false, "Not connected")}
          {d.connectUrl ? (
            <>
              <p className="text-sm text-[var(--dim)]">
                Tap below to connect your Google Calendar, then
                come back and check again.
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={d.connectUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`${primaryBtn} inline-block text-center`}
                >
                  Connect Google Calendar
                </a>
                <button
                  type="button"
                  className={plainBtn}
                  disabled={sync.isPending}
                  onClick={() => sync.mutate()}
                >
                  I&apos;ve connected — check again
                </button>
              </div>
            </>
          ) : (
            <div>
              <button
                type="button"
                className={primaryBtn}
                disabled={sync.isPending}
                onClick={() => sync.mutate()}
              >
                {sync.isPending ? "Starting…" : "Connect Calendar"}
              </button>
            </div>
          )}
        </>
      )}
      {d?.status === "error" && (
        <>
          {statusLine(false, "Couldn't be checked")}
          {d.note && (
            <p className="text-sm" style={{ color: "var(--red)" }} role="alert">
              {d.note}
            </p>
          )}
          <div>
            <button
              type="button"
              className={primaryBtn}
              disabled={sync.isPending}
              onClick={() => sync.mutate()}
            >
              Try again
            </button>
          </div>
        </>
      )}
    </Section>
  );
}

/**
 * The calendar refresh as a Settings options item (Derek,
 * 2026-11-28): a drawer row in HIT Settings → Refresh, beside
 * the sales Refresh, in the same bordered-box shape as the
 * Item Pars and Sale Search items. It shows when the calendar
 * was last checked and carries the Refresh button itself;
 * while the calendar isn't connected it offers a jump to the
 * Connect page instead (the connection is managed there,
 * under Data & Backup).
 */
export function CalendarRefreshItem({
  onGoConnect,
}: {
  /** Opens the Connect page (HIT Settings → Data & Backup →
      Connect), where the Google Calendar connection lives —
      offered here while the calendar isn't connected yet. */
  onGoConnect: () => void;
}) {
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["calendarState"],
    queryFn: () => api.getCalendarState({}),
    refetchInterval: (q) =>
      q.state.data?.status === "syncing" ? 3000 : false,
  });
  const sync = useMutation({
    mutationFn: async () => await api.requestCalendarSync({}),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ["calendarState"] }),
  });
  const d = state.data;
  const checking = sync.isPending || d?.status === "syncing";
  return (
    <div>
      <div className="flex w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5">
        <span className="text-base font-semibold text-[var(--text)]">
          Calendar refresh
        </span>
        {d?.status === "connected" || d?.status === "error" ? (
          <button
            type="button"
            disabled={checking}
            onClick={() => sync.mutate()}
            className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-semibold text-[var(--text)] disabled:opacity-50"
          >
            {checking
              ? "Checking…"
              : d.status === "error"
                ? "Try again"
                : "Refresh"}
          </button>
        ) : d &&
          (d.status === "not_connected" || d.status === "never") ? (
          <button
            type="button"
            onClick={onGoConnect}
            className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-semibold text-[var(--text)]"
          >
            Connect
          </button>
        ) : null}
      </div>
      <p
        className="px-1 pt-1.5 text-sm text-[var(--dim)]"
        role={d?.status === "syncing" ? "status" : undefined}
      >
        {state.isPending
          ? "Checking the calendar connection…"
          : d?.status === "connected"
            ? d.lastSyncedAt
              ? `Last checked ${new Date(d.lastSyncedAt).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${d.events.length} ${d.events.length === 1 ? "event" : "events"} in the coming weeks.`
              : "Connected — not checked yet."
            : d?.status === "syncing"
              ? "Checking your calendar now…"
              : d?.status === "error"
                ? (d.note ?? "Your calendar couldn't be checked.")
                : "Not connected — the Meal Planner isn't checking your calendar yet."}
      </p>
    </div>
  );
}

function GmailSection() {
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["gmailState"],
    queryFn: () => api.getGmailState({}),
    refetchInterval: (q) =>
      q.state.data?.status === "checking" ? 3000 : false,
  });
  const connect = useMutation({
    mutationFn: async () => await api.requestGmailConnect({}),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ["gmailState"] }),
  });
  const disconnect = useMutation({
    mutationFn: async () => await api.disconnectGmail({}),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ["gmailState"] }),
  });
  const d = state.data;
  return (
    <Section title="Gmail">
      <p className="text-sm text-[var(--dim)]">
        Connects your Gmail account through Google sign-in, so
        Muse can work with your mail. The app itself doesn&apos;t
        read or store your messages — this is the connection and
        its honest status.
      </p>
      {state.isPending && (
        <p className="text-sm text-[var(--dim)]">Checking the connection…</p>
      )}
      {d?.status === "connected" && (
        <>
          {statusLine(
            true,
            d.accountLabel ? `Connected — ${d.accountLabel}` : "Connected",
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={plainBtn}
              disabled={connect.isPending}
              onClick={() => connect.mutate()}
            >
              {connect.isPending ? "Checking…" : "Check again"}
            </button>
            <button
              type="button"
              className={plainBtn}
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate()}
            >
              Disconnect
            </button>
          </div>
        </>
      )}
      {d?.status === "checking" && (
        <p className="text-sm text-[var(--dim)]" role="status">
          Checking the Gmail connection now — this takes a few
          seconds…
        </p>
      )}
      {d && (d.status === "not_connected" || d.status === "never") && (
        <>
          {statusLine(false, "Not connected")}
          {d.connectUrl ? (
            <>
              <p className="text-sm text-[var(--dim)]">
                Tap below to connect your Gmail, then come back and
                check again.
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={d.connectUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`${primaryBtn} inline-block text-center`}
                >
                  Connect Gmail
                </a>
                <button
                  type="button"
                  className={plainBtn}
                  disabled={connect.isPending}
                  onClick={() => connect.mutate()}
                >
                  I&apos;ve connected — check again
                </button>
              </div>
            </>
          ) : (
            <div>
              <button
                type="button"
                className={primaryBtn}
                disabled={connect.isPending}
                onClick={() => connect.mutate()}
              >
                {connect.isPending ? "Starting…" : "Connect Gmail"}
              </button>
            </div>
          )}
        </>
      )}
      {d?.status === "error" && (
        <>
          {statusLine(false, "Couldn't be connected")}
          {d.note && (
            <p className="text-sm" style={{ color: "var(--red)" }} role="alert">
              {d.note}
            </p>
          )}
          <p className="text-sm text-[var(--dim)]">
            That refusal comes from Google&apos;s side, not from
            anything you did wrong here — the connection will work
            as soon as Google allows it for your account.
          </p>
          <div>
            <button
              type="button"
              className={primaryBtn}
              disabled={connect.isPending}
              onClick={() => connect.mutate()}
            >
              Try again
            </button>
          </div>
        </>
      )}
    </Section>
  );
}

export function ConnectPage({
  onOpenCloud,
}: {
  /** Opens the BIT side's Connect Cloud panel — the Cloud
      connection itself lives there, per business, as it always
      has; this page is its HIT-side doorway, beside Calendar
      and Gmail. */
  onOpenCloud: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 pt-1">
      <p className="text-sm text-[var(--dim)]">
        Every connection in one place: your cloud storage, your
        Google Calendar, and your Gmail.
      </p>
      <Section title="Cloud">
        <p className="text-sm text-[var(--dim)]">
          The cloud account your BIT manifests back up to —
          Google Drive, Dropbox, OneDrive, Box, WebDAV, or S3.
          The connection itself is kept on the BIT side, per
          business.
        </p>
        <div>
          <button type="button" className={primaryBtn} onClick={onOpenCloud}>
            Open Cloud connection
          </button>
        </div>
      </Section>
      <CalendarSection />
      <GmailSection />
      {/* No Back button of its own (Derek, 2026-11-28): the
          Settings panel header's Back button above this page
          does the same job. */}
    </div>
  );
}
