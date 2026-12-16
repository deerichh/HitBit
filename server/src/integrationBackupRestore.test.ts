// Integration tests (Audit Fix #35): whole-app backup → restore
// across domains.
//
// #34 proved the round-trip inside BIT alone. This test proves
// it across the whole app at once: a household (questionnaire
// profile + seeded HIT items) and a BIT business are snapshotted
// by one backup; every domain is then mutated through the real
// actions; the restore brings ALL of it back to the backup's
// state — and the safety backup taken first provably holds the
// mutated state it rescued from, not the restored one. All
// against a throwaway in-memory database.

import { describe, expect, test } from "bun:test";
import { Actions } from "./actions";
import { createTestContext, makeBusiness } from "./testHarness";

const ANSWERS_A = {
  householdSize: "4",
  stores: ["FreshCo"],
  allergies: ["Peanuts"],
  proteins: ["Chicken Breast"],
  staples: ["Rice"],
  meals: ["Taco Night"],
  reminders: "Weekly",
  sharing: "",
};
const ANSWERS_B = {
  householdSize: "2",
  stores: ["No Frills"],
  allergies: [],
  proteins: ["Tofu"],
  staples: ["Pasta"],
  meals: [],
  reminders: "",
  sharing: "",
};

interface BackupPayload {
  format: string;
  version: number;
  tables: Record<string, Record<string, unknown>[]>;
}

describe("backup → mutate everywhere → restore", () => {
  test("the restore returns HIT, BIT and the setup profile to the backup's state, and the safety backup holds the mutated state", async () => {
    const { ctx } = await createTestContext();
    // Seed two domains: the household (profile + starter items)
    // and a BIT business.
    await Actions.completeHouseholdSetup.handler(ctx, { answers: ANSWERS_A });
    const businessId = await makeBusiness(ctx, {
      businessType: "Ice Cream Shop",
      name: "Roundtrip Scoops",
      categories: ["Tubs"],
      items: [
        { name: "Vanilla Tub", category: "Tubs", onHand: 10, unit: "tubs", par: 4 },
        { name: "Choc Tub", category: "Tubs", onHand: 3, unit: "tubs", par: 5 },
      ],
    });

    // The state the backup must preserve, read through the same
    // actions the app reads.
    const hitBefore = await Actions.getHitList.handler(ctx, {});
    const bitBefore = await Actions.getBitState.handler(ctx, { businessId });
    const setupBefore = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(setupBefore.setup?.answers).toEqual(ANSWERS_A);
    expect(hitBefore.totalItems).toBe(2); // Chicken Breast + Rice

    const created = await Actions.createAppBackup.handler(ctx, {
      label: "Integration snapshot",
    });
    expect(created.backup.bitBusinesses).toBe(1);
    expect(created.backup.bitItems).toBe(2);

    // Mutate every domain through the real actions.
    const riceUp = await Actions.adjustStock.handler(ctx, {
      item: "Rice",
      delta: 1,
    });
    expect(riceUp).toEqual({ ok: true, error: null, stock: 1 });
    const vanillaId = bitBefore.items.find((i) => i.name === "Vanilla Tub")!.id;
    await Actions.setBitItemCount.handler(ctx, {
      itemId: vanillaId,
      onHand: 99,
    });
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
    await Actions.completeHouseholdSetup.handler(ctx, { answers: ANSWERS_B });
    // Prove the mutations really landed before restoring.
    const hitMutated = await Actions.getHitList.handler(ctx, {});
    expect(hitMutated.items.find((i) => i.item === "Rice")?.stock).toBe(1);
    expect(
      hitMutated.items.some((i) => i.item === "Tofu"),
    ).toBe(true);
    const bitMutated = await Actions.getBitState.handler(ctx, { businessId });
    expect(bitMutated.items.length).toBe(3);
    expect(
      bitMutated.items.find((i) => i.name === "Vanilla Tub")?.onHand,
    ).toBe(99);
    const setupMutated = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(setupMutated.setup?.answers.householdSize).toBe("2");

    // Restore the snapshot.
    const restored = await Actions.restoreAppBackup.handler(ctx, {
      id: created.backup.id,
    });
    expect(restored.ok).toBe(true);
    expect(restored.error).toBeNull();
    expect(restored.safetyBackupId).not.toBeNull();
    expect(restored.safetyBackupId).not.toBe(created.backup.id);

    // Every domain reads back exactly as at backup time.
    const hitAfter = await Actions.getHitList.handler(ctx, {});
    expect(hitAfter.totalItems).toBe(hitBefore.totalItems);
    expect(
      hitAfter.items
        .map((i) => ({ item: i.item, stock: i.stock }))
        .sort((a, b) => a.item.localeCompare(b.item)),
    ).toEqual(
      hitBefore.items
        .map((i) => ({ item: i.item, stock: i.stock }))
        .sort((a, b) => a.item.localeCompare(b.item)),
    );
    const bitAfter = await Actions.getBitState.handler(ctx, { businessId });
    expect(
      bitAfter.items
        .map((i) => ({ name: i.name, onHand: i.onHand }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ).toEqual(
      bitBefore.items
        .map((i) => ({ name: i.name, onHand: i.onHand }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    );
    const setupAfter = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(setupAfter.setup?.answers).toEqual(ANSWERS_A);

    // The safety backup is listed as one, and its payload holds
    // the MUTATED state (Vanilla at 99, the Tofu seed present) —
    // it captured the app as it was the moment before restore.
    const list = await Actions.getAppBackups.handler(ctx, {});
    const safety = list.backups.find((b) => b.id === restored.safetyBackupId);
    expect(safety?.kind).toBe("safety");
    const safetyDownload = await Actions.downloadAppBackup.handler(ctx, {
      id: restored.safetyBackupId!,
    });
    expect(safetyDownload.ok).toBe(true);
    const payload = JSON.parse(safetyDownload.json ?? "") as BackupPayload;
    expect(payload.format).toBe("hitbit-backup");
    const vanillaRow = (payload.tables["bit_items"] ?? []).find(
      (r) => r["name"] === "Vanilla Tub",
    );
    expect(vanillaRow?.["on_hand"]).toBe(99);
    expect(
      (payload.tables["hit_added_items"] ?? []).some(
        (r) => r["item"] === "Tofu",
      ),
    ).toBe(true);
    // …while the original backup's payload still holds the
    // un-mutated state.
    const origDownload = await Actions.downloadAppBackup.handler(ctx, {
      id: created.backup.id,
    });
    const origPayload = JSON.parse(origDownload.json ?? "") as BackupPayload;
    const origVanilla = (origPayload.tables["bit_items"] ?? []).find(
      (r) => r["name"] === "Vanilla Tub",
    );
    expect(origVanilla?.["on_hand"]).toBe(10);
  });
});
