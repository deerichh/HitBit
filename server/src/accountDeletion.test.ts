// Integration tests (Audit check 45, gate N7): account deletion.
//
// The deletion proof lives HERE, on the #34/#35 harness — never
// against live data. Each test seeds a populated throwaway
// database across HIT, BIT, employees, help, diagnostics,
// backups and settings (through the real actions where they
// exist, direct rows only for tables no seeding action covers),
// runs the real deleteAccount handler, and asserts:
//  - every user-data table in the database reads zero rows
//    (a full sqlite_master sweep, not a spot check — the same
//    enumeration the action itself uses, so a table either
//    side forgets fails the test);
//  - the one excluded table, rate_limit_events, keeps its rows
//    (hashed throttle bookkeeping, no user content — and the
//    bucket that throttles deletion itself);
//  - stored photos are deleted from blob storage;
//  - the first-run reads return the fresh-install state
//    (getHouseholdSetup null, getAccountSettings Primary
//    defaults, empty lists, no backups) and a fresh setup can
//    be completed again, its first business landing on id 1
//    like a fresh install's;
//  - the safety rails hold: a wrong confirmation text deletes
//    nothing, a Connected copy is refused, and the shared
//    backup-restore-delete bucket (5/hour) rate-limits the
//    action like the other destructive backup actions.

import { describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import type { Ctx } from "@hatch/space-sdk";
import * as schema from "./schema";
import { Actions } from "./actions";
import { createTestContext, makeBusiness, type TestContext } from "./testHarness";

const RATE_LIMIT_ERROR = "Too many attempts — wait a moment and try again.";

/** The harness ctx with a graceful agent stub, like the
    first-run suite: addHitItem's automatic price check spawns a
    task, and a failed spawn is an answer the action handles. */
async function deletionContext(): Promise<TestContext> {
  const base = await createTestContext();
  const ctx = {
    ...base.ctx,
    agent: {
      spawnTask: async () => ({
        ok: false,
        error: "agent tasks are not available in integration tests",
      }),
      status: async () => {
        throw new Error("ctx.agent.status is not available in integration tests");
      },
    },
  } as unknown as Ctx;
  return { ctx, db: base.db };
}

const ANSWERS = {
  householdSize: "3",
  stores: ["FreshCo"],
  allergies: [],
  proteins: ["Chicken Breast"],
  staples: ["Rice"],
  meals: ["Taco Night"],
  reminders: "",
  sharing: "",
};

/** Every table in the database except the deletion's one
    documented exclusion and SQLite/Drizzle internals. */
async function userDataTables(db: TestContext["db"]): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    sql`SELECT name FROM sqlite_master WHERE type = 'table'
      AND name NOT LIKE 'sqlite_%' AND substr(name, 1, 2) != '__'
      AND name != 'rate_limit_events' ORDER BY name`,
  );
  return rows.map((r) => r.name);
}

async function rowCount(
  db: TestContext["db"],
  table: string,
): Promise<number> {
  const counted = await db.get<{ c: number }>(
    sql`SELECT COUNT(*) AS c FROM ${sql.identifier(table)}`,
  );
  return counted?.c ?? -1;
}

/** Seeds one populated account across every domain the brief
    names, and returns the business id it created. */
async function seedPopulatedAccount(t: TestContext): Promise<number> {
  const { ctx, db } = t;
  // HIT: questionnaire profile + seeded starters + one app add.
  await Actions.completeHouseholdSetup.handler(ctx, { answers: ANSWERS });
  await Actions.addHitItem.handler(ctx, {
    category: "Pantry",
    item: "Olive Oil",
    stock: 3,
    store: "FreshCo",
    formalName: null,
    sku: null,
  });
  // Account settings row (the app clock changed from default).
  await Actions.setTimeZone.handler(ctx, { timeZone: "America/Vancouver" });
  // BIT: a business with items, through the real setup action.
  const businessId = await makeBusiness(ctx, {
    businessType: "Ice Cream Shop",
    name: "Deletion Test Scoops",
    categories: ["Tubs"],
    items: [
      { name: "Vanilla Tub", category: "Tubs", onHand: 10, unit: "tubs", par: 4 },
      { name: "Choc Tub", category: "Tubs", onHand: 3, unit: "tubs", par: 5 },
    ],
  });
  await db.insert(schema.bitWasteLog).values({
    businessId,
    itemName: "Vanilla Tub",
    quantity: 1,
  });
  await db.insert(schema.bitSuppliers).values({
    businessId,
    name: "Test Dairy Co",
  });
  // Employee + connection/message surface (direct rows: the
  // seeding actions for a full employee graph are the invite
  // flow, covered by integrationEmployee; here the rows only
  // need to EXIST so the purge must remove them).
  const [emp] = await db
    .insert(schema.bitEmployees)
    .values({ businessId, name: "Casey Counter", connectionStatus: "connected", personToken: "tok-test" })
    .returning({ id: schema.bitEmployees.id });
  await db.insert(schema.bitEmployeeMessages).values({
    businessId,
    conversationId: 1,
    senderEmployeeId: emp?.id ?? 1,
    senderName: "Casey Counter",
    body: "Can someone cover Friday?",
  });
  // Help conversation + message, diagnostics, alerts.
  const [conv] = await db
    .insert(schema.bitHelpConversations)
    .values({ businessId, actor: "primary" })
    .returning({ id: schema.bitHelpConversations.id });
  await db.insert(schema.bitHelpMessages).values({
    conversationId: conv?.id ?? 1,
    businessId,
    role: "user",
    text: "How do I count tubs?",
  });
  await db.insert(schema.bitDiagnosticEvents).values({
    businessId,
    kind: "test_event",
    message: "Seeded diagnostic event",
  });
  await db.insert(schema.bitHealthRuns).values({ businessId, passCount: 3 });
  await db.insert(schema.alerts).values({
    kind: "info",
    title: "Seeded alert",
    body: "An alert that deletion must remove.",
  });
  // A receipt scan with a real stored photo behind it.
  await ctx.blobs.put("receipt-scans/test-1.jpg", new Uint8Array([1, 2, 3]), {
    contentType: "image/jpeg",
  });
  await db.insert(schema.receiptScans).values({
    imageBlobKey: "receipt-scans/test-1.jpg",
    imageMimeType: "image/jpeg",
    status: "pending",
  });
  // The offline idempotency ledger holds user-content responses.
  await db.insert(schema.clientOps).values({
    opId: "op-deletion-test",
    action: "applyStockUpdate",
    responseJson: JSON.stringify({ ok: true, stock: 3 }),
  });
  // A stored whole-app backup — itself a full copy of the data.
  await Actions.createAppBackup.handler(ctx, { label: "Pre-deletion backup" });
  // Throttle bookkeeping that must SURVIVE (the excluded table):
  // a row in an unrelated scope, present before deletion runs.
  await db.insert(schema.rateLimitEvents).values({
    scopeKey: "unrelated-scope",
    createdAt: Date.now(),
  });
  return businessId;
}

describe("deleteAccount — the full purge", () => {
  test("a populated account is purged to the genuine first-run state", async () => {
    const t = await deletionContext();
    const { ctx, db } = t;
    const businessId = await seedPopulatedAccount(t);
    expect(businessId).toBe(1);

    // The summary the Delete account screen shows names the
    // real data, and the account is populated everywhere.
    const summary = await Actions.getDeleteAccountSummary.handler(ctx, {});
    expect(summary.role).toBe("primary");
    expect(summary.hitItems).toBe(3); // Chicken Breast + Rice + Olive Oil
    expect(summary.meals).toBe(1);
    expect(summary.bitBusinesses).toBe(1);
    expect(summary.bitItems).toBe(2);
    expect(summary.backups).toBe(1);
    expect(summary.receiptScans).toBe(1);
    const tables = await userDataTables(db);
    expect(tables.length).toBeGreaterThan(80);
    expect(tables).toContain("app_backups");
    let populated = 0;
    for (const name of tables) {
      if ((await rowCount(db, name)) > 0) populated += 1;
    }
    expect(populated).toBeGreaterThan(15);

    // A wrong confirmation text deletes nothing at all.
    const wrong = await Actions.deleteAccount.handler(ctx, {
      confirmation: "delete",
    });
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toContain("Type DELETE");
    const stillThere = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(stillThere.setup).not.toBeNull();

    // The real deletion.
    const done = await Actions.deleteAccount.handler(ctx, {
      confirmation: "DELETE",
    });
    expect(done.ok).toBe(true);
    expect(done.error).toBeNull();
    expect(done.tablesPurged).toBe(tables.length);
    expect(done.rowsDeleted).toBeGreaterThan(20);

    // Absence check: EVERY user-data table reads zero rows.
    for (const name of tables) {
      expect(await rowCount(db, name)).toBe(0);
    }
    // The excluded throttle table kept its rows: the unrelated
    // seeded scope and the deletion attempts' own bucket alike.
    const throttle = await db.select().from(schema.rateLimitEvents);
    expect(throttle.length).toBeGreaterThan(0);
    expect(throttle.some((r) => r.scopeKey === "unrelated-scope")).toBe(true);
    // The stored photo is gone from blob storage.
    expect(await ctx.blobs.head("receipt-scans/test-1.jpg")).toBeNull();

    // First-run reads: exactly the fresh-install state.
    const setup = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(setup.setup).toBeNull();
    const settings = await Actions.getAccountSettings.handler(ctx, {});
    expect(settings.role).toBe("primary");
    expect(settings.timeZone).toBe("America/Toronto");
    const hit = await Actions.getHitList.handler(ctx, {});
    expect(hit.totalItems).toBe(0);
    const backups = await Actions.getAppBackups.handler(ctx, {});
    expect(backups.backups).toEqual([]);
    const afterSummary = await Actions.getDeleteAccountSummary.handler(ctx, {});
    expect(afterSummary.hitItems).toBe(0);
    expect(afterSummary.bitBusinesses).toBe(0);

    // And the fresh install WORKS: setup completes again, and
    // the first new business lands on id 1 — the autoincrement
    // sequences were reset with the rows.
    const redo = await Actions.completeHouseholdSetup.handler(ctx, {
      answers: ANSWERS,
    });
    expect(redo.ok).toBe(true);
    const newBusinessId = await makeBusiness(ctx, {
      businessType: "Ice Cream Shop",
      name: "Fresh Start Scoops",
      categories: ["Tubs"],
      items: [
        { name: "Vanilla Tub", category: "Tubs", onHand: 5, unit: "tubs", par: 2 },
      ],
    });
    expect(newBusinessId).toBe(1);
  });
});

describe("deleteAccount — safety rails", () => {
  test("a Connected copy is refused and nothing is deleted", async () => {
    const t = await deletionContext();
    const { ctx } = t;
    await Actions.completeHouseholdSetup.handler(ctx, { answers: ANSWERS });
    await Actions.setActingRole.handler(ctx, { role: "connected" });
    const summary = await Actions.getDeleteAccountSummary.handler(ctx, {});
    expect(summary.role).toBe("connected");
    const res = await Actions.deleteAccount.handler(ctx, {
      confirmation: "DELETE",
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain("Only the Primary user");
    const setup = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(setup.setup).not.toBeNull();
    const hit = await Actions.getHitList.handler(ctx, {});
    expect(hit.totalItems).toBe(2);
  });

  test("the shared 5/hour destructive-action bucket rate-limits deletion", async () => {
    const t = await deletionContext();
    const { ctx } = t;
    await Actions.completeHouseholdSetup.handler(ctx, { answers: ANSWERS });
    // Five answered attempts fill the bucket (each is refused
    // for its confirmation text, but each still counts — the
    // limiter runs first, exactly as for restore/delete-backup).
    for (let i = 0; i < 5; i++) {
      const res = await Actions.deleteAccount.handler(ctx, {
        confirmation: "nope",
      });
      expect(res.ok).toBe(false);
      expect(res.error).toContain("Type DELETE");
    }
    // The sixth attempt — even a correct one — is throttled,
    // and the account is untouched.
    const sixth = await Actions.deleteAccount.handler(ctx, {
      confirmation: "DELETE",
    });
    expect(sixth.ok).toBe(false);
    expect(sixth.error).toBe(RATE_LIMIT_ERROR);
    const setup = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(setup.setup).not.toBeNull();
  });
});
