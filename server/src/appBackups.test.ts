// Unit tests (Audit Fix #34): whole-app backup / restore.
//
// Covers the backup round-trip (create → download → mutate →
// restore returns the data to the backup's state, with a safety
// backup taken first), restore from an uploaded file, and the
// malformed-input refusals: every damaged or foreign payload is
// rejected with its specific message and the live data is proven
// unchanged afterwards. The refusal sequence also pins the
// shared restore/delete rate-limit bucket (Audit Fix #10): five
// attempts are recorded, the sixth gets the exact rate-limit
// rejection. All against throwaway in-memory data.

import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { Actions } from "./actions";
import { createTestContext, makeBusiness, type TestContext } from "./testHarness";

const RATE_LIMIT_ERROR = "Too many attempts — wait a moment and try again.";

async function seededShop(): Promise<TestContext & { businessId: number }> {
  const { ctx, db } = await createTestContext();
  const businessId = await makeBusiness(ctx, {
    businessType: "Ice Cream Shop",
    name: "Backup Scoops",
    categories: ["Tubs"],
    items: [
      { name: "Vanilla Tub", category: "Tubs", onHand: 10, unit: "tubs", par: 4 },
      { name: "Choc Tub", category: "Tubs", onHand: 3, unit: "tubs", par: 5 },
      { name: "Mint Tub", category: "Tubs", onHand: 7, unit: "tubs", par: 2 },
    ],
  });
  return { ctx, db, businessId };
}

interface BackupPayload {
  format: string;
  version: number;
  tables: Record<string, Record<string, unknown>[]>;
}

function payloadTotals(payload: BackupPayload): number {
  return Object.values(payload.tables).reduce((s, rows) => s + rows.length, 0);
}

describe("backup round-trip", () => {
  test("create → download → mutate → restore returns every count to the backup's state", async () => {
    const { ctx, businessId } = await seededShop();
    const created = await Actions.createAppBackup.handler(ctx, {
      label: "Unit test backup",
    });
    expect(created.backup.bitBusinesses).toBe(1);
    expect(created.backup.bitItems).toBe(3);
    expect(created.backup.tableCount).toBeGreaterThan(10);
    expect(created.backup.totalRows).toBeGreaterThan(0);
    const list = await Actions.getAppBackups.handler(ctx, {});
    expect(list.backups.length).toBe(1);
    expect(list.backups[0]?.id).toBe(created.backup.id);
    // The downloaded file is the stored backup document.
    const download = await Actions.downloadAppBackup.handler(ctx, {
      id: created.backup.id,
    });
    expect(download.ok).toBe(true);
    const payload = JSON.parse(download.json ?? "") as BackupPayload;
    expect(payload.format).toBe("hitbit-backup");
    expect(payload.version).toBe(1);
    expect(payload.tables["bit_items"]?.length).toBe(3);
    expect(payload.tables["bit_business"]?.length).toBe(1);
    expect(created.backup.totalRows).toBe(payloadTotals(payload));
    // Mutate the live data: a new item and a changed count.
    const stateBefore = await Actions.getBitState.handler(ctx, { businessId });
    const vanillaId = stateBefore.items.find((i) => i.name === "Vanilla Tub")!.id;
    await Actions.addBitItem.handler(ctx, {
      businessId,
      name: "Extra Tub",
      category: "Tubs",
      zone: "Tubs",
      onHand: 1,
      unit: "tubs",
      par: 1,
      packSize: 1,
      supplier: null,
      sku: null,
    });
    await Actions.setBitItemCount.handler(ctx, { itemId: vanillaId, onHand: 99 });
    let state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.length).toBe(4);
    // Restore: validated first, safety backup taken, counts verified.
    const restored = await Actions.restoreAppBackup.handler(ctx, {
      id: created.backup.id,
    });
    expect(restored.ok).toBe(true);
    expect(restored.error).toBeNull();
    expect(restored.safetyBackupId).not.toBeNull();
    expect(restored.safetyBackupId).not.toBe(created.backup.id);
    expect(restored.tablesRestored).toBe(Object.keys(payload.tables).length);
    expect(restored.rowsRestored).toBe(payloadTotals(payload));
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.length).toBe(3);
    expect(state.items.find((i) => i.name === "Vanilla Tub")?.onHand).toBe(10);
    expect(state.items.find((i) => i.name === "Extra Tub")).toBeUndefined();
    // The safety backup is in the list, labelled as one.
    const after = await Actions.getAppBackups.handler(ctx, {});
    const safety = after.backups.find((b) => b.id === restored.safetyBackupId);
    expect(safety?.kind).toBe("safety");
  });

  test("restore from the downloaded file round-trips the same way", async () => {
    const { ctx, businessId } = await seededShop();
    const created = await Actions.createAppBackup.handler(ctx, {});
    const download = await Actions.downloadAppBackup.handler(ctx, {
      id: created.backup.id,
    });
    const stateBefore = await Actions.getBitState.handler(ctx, { businessId });
    const chocId = stateBefore.items.find((i) => i.name === "Choc Tub")!.id;
    await Actions.setBitItemCount.handler(ctx, { itemId: chocId, onHand: 42 });
    const restored = await Actions.restoreAppBackupFromFile.handler(ctx, {
      json: download.json ?? "",
    });
    expect(restored.ok).toBe(true);
    const state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.name === "Choc Tub")?.onHand).toBe(3);
  });
});

describe("malformed restores — refused, nothing changes", () => {
  test("each damaged or foreign payload is refused with its own message, and the shared restore bucket then rate-limits", async () => {
    const { ctx, db, businessId } = await seededShop();
    // Attempt 1: not JSON at all.
    const notJson = await Actions.restoreAppBackupFromFile.handler(ctx, {
      json: "this is not a backup",
    });
    expect(notJson.ok).toBe(false);
    expect(notJson.error).toContain("isn't valid backup data");
    // Attempt 2: JSON, but not a HitBit backup.
    const foreign = await Actions.restoreAppBackupFromFile.handler(ctx, {
      json: JSON.stringify({ hello: "world" }),
    });
    expect(foreign.ok).toBe(false);
    expect(foreign.error).toContain("isn't a HitBit backup");
    // Attempt 3: right marker, a table this app doesn't have.
    const unknownTable = await Actions.restoreAppBackupFromFile.handler(ctx, {
      json: JSON.stringify({
        format: "hitbit-backup",
        version: 1,
        createdAt: "2026-12-16T00:00:00.000Z",
        tables: { nope_table: [] },
      }),
    });
    expect(unknownTable.ok).toBe(false);
    expect(unknownTable.error).toContain("doesn't have");
    expect(unknownTable.error).toContain("nope_table");
    // Attempt 4: a cell value a backup can't carry (nested object).
    const damaged = await Actions.restoreAppBackupFromFile.handler(ctx, {
      json: JSON.stringify({
        format: "hitbit-backup",
        version: 1,
        createdAt: "2026-12-16T00:00:00.000Z",
        tables: { bit_items: [{ id: 1, name: { nested: true } }] },
      }),
    });
    expect(damaged.ok).toBe(false);
    expect(damaged.error).toContain("can't be restored");
    // Attempt 5: a stored-backup id that doesn't exist.
    const missing = await Actions.restoreAppBackup.handler(ctx, { id: 99999 });
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain("isn't in the list anymore");
    // The live data survived every refusal untouched.
    const state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.length).toBe(3);
    expect(state.items.find((i) => i.name === "Vanilla Tub")?.onHand).toBe(10);
    // No safety backup was taken by any refused restore.
    const backups = await Actions.getAppBackups.handler(ctx, {});
    expect(backups.backups.length).toBe(0);
    // The bucket recorded exactly the five attempts — a sixth
    // restore call in the window gets the rate-limit rejection.
    const events = await db
      .select()
      .from(schema.rateLimitEvents)
      .where(eq(schema.rateLimitEvents.scopeKey, "backup-restore-delete"));
    expect(events.length).toBe(5);
    const sixth = await Actions.restoreAppBackup.handler(ctx, { id: 99999 });
    expect(sixth.ok).toBe(false);
    expect(sixth.error).toBe(RATE_LIMIT_ERROR);
  });
});
