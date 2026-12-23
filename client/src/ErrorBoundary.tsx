// Error boundary (Audit fix sweep, 2026-12-23 — check 56).
//
// Wraps the whole app: a render crash anywhere below it is
// reported to the app's error log (kind "error_boundary") and
// the user gets a plain recovery screen with a reload button
// instead of a blank page. The boundary is deliberately at the
// root only — a crash is a crash; finer-grained recovery would
// hide exactly the failures the log exists to show.

import { Component, type ReactNode } from "react";
import { reportClientError } from "./errorReporting";

interface ErrorBoundaryState {
  failed: boolean;
  message: string | null;
}

export class ErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { failed: false, message: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      failed: true,
      message: error instanceof Error ? error.message : String(error),
    };
  }

  override componentDidCatch(error: Error): void {
    reportClientError(
      "error_boundary",
      error instanceof Error ? error.message : String(error),
      error instanceof Error ? (error.stack ?? null) : null,
    );
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        className="flex min-h-screen items-center justify-center p-6"
        role="alert"
      >
        <div className="max-w-sm text-center">
          <p className="text-lg font-extrabold">Something went wrong</p>
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            The app hit an error and stopped this screen from loading. The
            error has been recorded in the app's error log (Diagnostics →
            App status &amp; error log).
          </p>
          {this.state.message ? (
            <p className="mt-2 break-words text-xs" style={{ color: "var(--dim)" }}>
              {this.state.message}
            </p>
          ) : null}
          <button
            type="button"
            className="mt-4 rounded-full px-5 py-2 text-sm font-bold"
            style={{
              backgroundColor: "var(--accent, #2563eb)",
              color: "var(--on-accent, #fff)",
            }}
            onClick={() => window.location.reload()}
          >
            Reload the app
          </button>
        </div>
      </div>
    );
  }
}
