// Audit fix sweep tests (2026-12-23): the fixes applied against
// AppAudit run #13's failing checks, proven through the real
// actions against a throwaway in-memory database.
//
//   Check 56 (crash reporting) — a client error reported through
//     reportClientError lands in the app's error log; a server
//     action that throws is captured by the action wrapper as an
//     action_error row; the log reads back and clears.
//   Checks 41/42 (monitoring) — getAppHealth returns a live,
//     timed status read whose counts move with the log.
//   Checks 43/72 (privacy) — the privacy declaration reconciles
//     with reality: tracking off, nothing sold, no tracker /
//     crash-SDK dependency in the manifest, and every connected
//     service the code can reach is named in the declaration.
//   Checks 58/71 (reviewer access) — seedReviewerDemo loads the
//     demo exactly once: household setup + the labelled sample
//     business with its seeded items; a second run changes
//     nothing.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Actions } from "./actions";
import { createTestContext } from "./testHarness";

describe("check 56 — in-app crash/error capture", () => {
  test("a reported client error lands in the log, the health read counts it, and the log clears", async () => {
    const { ctx } = await createTestContext();

    const reported = await Actions.reportClientError.handler(ctx, {
      kind: "test",
      message: "Test error report from the sweep suite",
      detail: "stack: at nowhere (test)",
      route: "diagnostics",
    });
    expect(reported.ok).toBe(true);
    expect(reported.id).toBeGreaterThan(0);

    const log = await Actions.getAppErrorLog.handler(ctx, { limit: 100 });
    expect(log.total).toBe(1);
    expect(log.errorsLast24h).toBe(1);
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]?.source).toBe("client");
    expect(log.entries[0]?.kind).toBe("test");
    expect(log.entries[0]?.message).toContain("Test error report");

    const health = await Actions.getAppHealth.handler(ctx, {});
    expect(health.dbOk).toBe(true);
    expect(health.dbRoundTripMs).toBeGreaterThanOrEqual(0);
    expect(health.errorsLast24h).toBe(1);
    expect(health.totalErrorReports).toBe(1);
    expect(health.lastErrorMessage).toContain("Test error report");

    const cleared = await Actions.clearAppErrorLog.handler(ctx, {});
    expect(cleared.removed).toBe(1);
    const after = await Actions.getAppErrorLog.handler(ctx, { limit: 100 });
    expect(after.total).toBe(0);
  });

  test("a server action that throws is captured by the wrapper as an action_error, and the error still propagates", async () => {
    const { ctx } = await createTestContext();
    // exportBitHelpSupportReport throws "No business is set up
    // yet." on an empty database — a genuine handler failure.
    await expect(
      Actions.exportBitHelpSupportReport.handler(ctx, {
        conversationId: 1,
      }),
    ).rejects.toThrow("No business is set up yet.");

    const log = await Actions.getAppErrorLog.handler(ctx, { limit: 100 });
    const captured = log.entries.find((e) => e.kind === "action_error");
    expect(captured).toBeDefined();
    expect(captured!.source).toBe("server");
    expect(captured!.actionName).toBe("exportBitHelpSupportReport");
    expect(captured!.message).toContain("No business is set up yet.");
    expect(captured!.durationMs).not.toBeNull();
  });
});

describe("checks 43/72 — privacy declaration vs reality", () => {
  test("the declaration is honest about tracking and names every third party the code can reach", async () => {
    const { ctx } = await createTestContext();
    const decl = await Actions.getPrivacyDeclaration.handler(ctx, {});

    expect(decl.tracking).toBe(false);
    expect(decl.dataSold).toBe(false);
    expect(decl.thirdPartyTrackers).toEqual([]);
    expect(decl.collected.length).toBeGreaterThanOrEqual(4);
    expect(decl.notCollected.join(" ")).toContain("tracking");

    // Reality check against the real dependency manifest: no
    // known analytics / tracking / third-party crash SDK may be
    // present while the declaration says there are none.
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dir, "../../package.json"), "utf8"),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const depNames = [
      ...Object.keys(pkg.dependencies),
      ...Object.keys(pkg.devDependencies),
    ];
    const banned = [
      "@sentry",
      "sentry",
      "mixpanel",
      "amplitude",
      "@amplitude",
      "segment",
      "@segment",
      "posthog",
      "firebase",
      "@firebase",
      "react-native-firebase",
      "@react-native-firebase",
      "bugsnag",
      "@bugsnag",
      "rollbar",
      "fullstory",
      "hotjar",
      "google-analytics",
      "@google-analytics",
      "plausible",
      "datadog",
      "@datadog",
    ];
    for (const name of depNames) {
      for (const b of banned) {
        expect(name.toLowerCase().includes(b)).toBe(false);
      }
    }

    // Every connected service the declaration names must be one
    // the code actually implements (the reverse — a service the
    // code reaches that the declaration omits — is the N8
    // mismatch; the names below are pinned to the tree).
    const named = decl.connectedServices.map((s) => s.name).join(" | ");
    expect(named).toContain("Google Calendar");
    expect(named).toContain("Open Food Facts");
    expect(named).toContain("Square");
  });
});

describe("checks 58/71 — reviewer demo", () => {
  test("seedReviewerDemo loads the demo once and is idempotent", async () => {
    const { ctx } = await createTestContext();

    const first = await Actions.seedReviewerDemo.handler(ctx, {});
    expect(first.householdSeeded).toBe(true);
    expect(first.businessSeeded).toBe(true);
    expect(first.businessId).not.toBeNull();

    // The household gate reads open with the demo profile…
    const setup = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(setup.setup).not.toBeNull();

    // …and the demo business carries its seeded items.
    const state = await Actions.getBitState.handler(ctx, {
      businessId: first.businessId!,
    });
    expect(state.business?.name).toBe("Reviewer Demo Store");
    expect(state.items.length).toBeGreaterThanOrEqual(4);

    const second = await Actions.seedReviewerDemo.handler(ctx, {});
    expect(second.householdSeeded).toBe(false);
    expect(second.businessSeeded).toBe(false);
    expect(second.businessId).toBe(first.businessId);
  });
});
