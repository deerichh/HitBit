// Client error reporting (Audit fix sweep, 2026-12-23 — check 56).
//
// The client half of the app's own crash reporting: uncaught
// errors and unhandled promise rejections are sent to the
// reportClientError server action, which stores them in the app's
// error log (app_error_reports) — the log the Diagnostics "App
// status & error log" panel reads. The React error boundary
// (ErrorBoundary.tsx) reports through the same function. No
// third-party crash service is involved.
//
// Reporting is fire-and-forget and defensive: it never throws,
// never retries, and caps itself (per-minute and per-session
// limits) so a looping error can't flood the log or the network.

import { api } from "./api";

export type ClientErrorKind =
  | "error_boundary"
  | "window_error"
  | "unhandled_rejection"
  | "test"
  | "manual";

const PER_MINUTE_CAP = 10;
const SESSION_CAP = 50;
let sentThisMinute = 0;
let minuteStamp = Date.now();
let sentThisSession = 0;

export function reportClientError(
  kind: ClientErrorKind,
  message: string,
  detail?: string | null,
): void {
  try {
    const now = Date.now();
    if (now - minuteStamp > 60_000) {
      minuteStamp = now;
      sentThisMinute = 0;
    }
    if (sentThisMinute >= PER_MINUTE_CAP || sentThisSession >= SESSION_CAP) {
      return;
    }
    sentThisMinute += 1;
    sentThisSession += 1;
    let route: string | null = null;
    try {
      route = window.location.hash || window.location.pathname;
    } catch {
      route = null;
    }
    void api
      .reportClientError({
        kind,
        message: message.slice(0, 1000),
        detail: detail ? detail.slice(0, 4000) : null,
        route,
      })
      .catch(() => {
        // Reporting must never surface its own failure.
      });
  } catch {
    // Reporting never breaks the app.
  }
}

let installed = false;

/** Install the window-level error listeners. Idempotent. */
export function installErrorReporting(): void {
  if (installed) return;
  installed = true;
  window.addEventListener("error", (event) => {
    const err = event.error;
    reportClientError(
      "window_error",
      err instanceof Error ? err.message : event.message || "Unknown error",
      err instanceof Error ? (err.stack ?? null) : null,
    );
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason: unknown = event.reason;
    reportClientError(
      "unhandled_rejection",
      reason instanceof Error
        ? reason.message
        : typeof reason === "string"
          ? reason
          : "Unhandled promise rejection",
      reason instanceof Error ? (reason.stack ?? null) : null,
    );
  });
}
