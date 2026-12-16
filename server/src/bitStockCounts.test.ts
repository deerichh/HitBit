// Unit tests (Audit Fix #34): BIT stock & counting logic.
//
// Covers count application through finishBitRound (write-back,
// variances, snapshots, below-par), the needs-based check a
// requisition business runs instead of counting (no pars, no
// on-hand movement, no snapshots), direct count edits and their
// stock-event folding + Undo, waste deduction and its Undo, and
// production batch yield add + Undo. Every test runs against a
// fresh in-memory database from testHarness — never the live app
// data.

import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { Actions } from "./actions";
import { createTestContext, itemRow, makeBusiness } from "./testHarness";

async function scoopShop() {
  const { ctx, db } = await createTestContext();
  const businessId = await makeBusiness(ctx, {
    businessType: "Ice Cream Shop",
    name: "Count House Scoops",
    categories: ["Tubs", "Cones"],
    freezers: ["Cabinet", "Room"],
    items: [
      { name: "Vanilla Tub", category: "Tubs", onHand: 10, unit: "tubs", par: 4 },
      { name: "Choc Tub", category: "Tubs", onHand: 3, unit: "tubs", par: 5 },
      { name: "Waffle Cones", category: "Cones", onHand: 100, unit: "cones", par: 50 },
    ],
  });
  const state = await Actions.getBitState.handler(ctx, { businessId });
  const byName = new Map(state.items.map((i) => [i.name, i.id]));
  return { ctx, db, businessId, byName };
}

describe("setup seeding", () => {
  test("stores exactly the picked categories and dedupes item names, last wins", async () => {
    const { ctx } = await createTestContext();
    const businessId = await makeBusiness(ctx, {
      businessType: "Ice Cream Shop",
      name: "Picked Set Scoops",
      categories: ["Tubs"],
      items: [
        { name: "Vanilla Tub", category: "Tubs", onHand: 1, unit: "tubs", par: 4 },
        { name: "Vanilla Tub", category: "Tubs", onHand: 9, unit: "tubs", par: 4 },
        { name: "Off Menu", category: "Not Picked", onHand: 5, unit: "tubs", par: 1 },
      ],
    });
    const state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.length).toBe(1);
    expect(state.items[0]?.name).toBe("Vanilla Tub");
    expect(state.items[0]?.onHand).toBe(9);
  });
});

describe("finishBitRound — count application", () => {
  test("counts write back, variances and snapshots agree, below-par is computed after the count", async () => {
    const { ctx, db, businessId, byName } = await scoopShop();
    const res = await Actions.finishBitRound.handler(ctx, {
      businessId,
      counterName: "Tester",
      zoneFilter: null,
      counts: [
        { itemId: byName.get("Vanilla Tub")!, counted: 7 },
        { itemId: byName.get("Choc Tub")!, counted: 3 },
        { itemId: byName.get("Waffle Cones")!, counted: 40 },
      ],
      freezerTemps: [
        { freezer: "Cabinet", tempC: -10 },
        { freezer: "Room", tempC: -21 },
      ],
    });
    expect(res.counted).toBe(3);
    expect(res.total).toBe(3);
    // Only the items whose count moved are variances, in count order.
    expect(res.variances).toEqual([
      { item: "Vanilla Tub", book: 10, counted: 7 },
      { item: "Waffle Cones", book: 100, counted: 40 },
    ]);
    // Below par is judged on the NEW counts: Choc (3 ≤ 5) and
    // Cones (40 ≤ 50) are in; Vanilla (7 > 4) is not.
    expect(res.belowPar.map((b) => b.name).sort()).toEqual([
      "Choc Tub",
      "Waffle Cones",
    ]);
    // Freezer alert threshold: warmer than −18°C alerts.
    expect(res.freezerReadings).toEqual([
      { freezer: "Cabinet", tempC: -10, alert: true },
      { freezer: "Room", tempC: -21, alert: false },
    ]);
    // On-hand counts in the database are the counted values.
    expect((await itemRow(db, byName.get("Vanilla Tub")!))?.onHand).toBe(7);
    expect((await itemRow(db, byName.get("Choc Tub")!))?.onHand).toBe(3);
    expect((await itemRow(db, byName.get("Waffle Cones")!))?.onHand).toBe(40);
    // One snapshot per counted item, capturing book → counted and
    // the par at the time — the Trends history the round promises.
    const snaps = await db
      .select()
      .from(schema.bitItemSnapshots)
      .where(eq(schema.bitItemSnapshots.roundId, res.roundId));
    expect(snaps.length).toBe(3);
    const snapByName = new Map(snaps.map((s) => [s.itemName, s]));
    expect(snapByName.get("Vanilla Tub")).toMatchObject({ bookCount: 10, counted: 7, par: 4 });
    expect(snapByName.get("Choc Tub")).toMatchObject({ bookCount: 3, counted: 3, par: 5 });
    expect(snapByName.get("Waffle Cones")).toMatchObject({ bookCount: 100, counted: 40, par: 50 });
    // The counted-items response carries the same snapshot ids.
    for (const ci of res.countedItems) {
      const snap = snapByName.get(ci.name);
      expect(snap).toBeDefined();
      expect(ci.snapshotId).toBe(snap?.id ?? -1);
    }
    // The finished round is on the business's check history.
    const state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.rounds[0]?.id).toBe(res.roundId);
    expect(state.rounds[0]?.counted).toBe(3);
    expect(state.rounds[0]?.variances.length).toBe(2);
  });
});

describe("finishBitRound — needs-based check (requisition business, no pars)", () => {
  test("needs land as standing order amounts; on-hand, variances and snapshots stay untouched", async () => {
    const { ctx, db } = await createTestContext();
    const businessId = await makeBusiness(ctx, {
      businessType: "Other",
      name: "TFS station 226 Inventory",
      categories: ["Medical", "Supplies"],
      items: [
        { name: "Bandages", category: "Medical", onHand: 20, unit: "boxes", par: 0, sku: "1001" },
        { name: "Batteries", category: "Supplies", onHand: 5, unit: "packs", par: 0, sku: "1002" },
        { name: "Soap", category: "Supplies", onHand: 9, unit: "bottles", par: 0, sku: "1003" },
      ],
    });
    // The requisition flag itself (set on the real TFS business by
    // its own setup/migration path) — flipped directly here as
    // fixture state on the throwaway database.
    await db
      .update(schema.bitBusiness)
      .set({ usesRequisition: 1 })
      .where(eq(schema.bitBusiness.id, businessId));
    const before = await Actions.getBitState.handler(ctx, { businessId });
    const byName = new Map(before.items.map((i) => [i.name, i.id]));
    const res = await Actions.finishBitRound.handler(ctx, {
      businessId,
      counterName: "A",
      zoneFilter: null,
      counts: [],
      needs: [
        { itemId: byName.get("Bandages")!, qty: 12 },
        { itemId: byName.get("Batteries")!, qty: 0 },
        { itemId: byName.get("Soap")!, qty: 3 },
      ],
      freezerTemps: [],
    });
    // Only positive needs are flagged for the order.
    expect(res.counted).toBe(2);
    expect(res.total).toBe(3);
    expect(
      res.neededItems.map((n) => ({ name: n.name, qty: n.qty })),
    ).toEqual([
      { name: "Bandages", qty: 12 },
      { name: "Soap", qty: 3 },
    ]);
    expect(res.variances).toEqual([]);
    expect(res.countedItems).toEqual([]);
    // On-hand counts never move in a needs check.
    expect((await itemRow(db, byName.get("Bandages")!))?.onHand).toBe(20);
    expect((await itemRow(db, byName.get("Batteries")!))?.onHand).toBe(5);
    expect((await itemRow(db, byName.get("Soap")!))?.onHand).toBe(9);
    // The standing order-list amounts are exactly what was entered.
    expect((await itemRow(db, byName.get("Bandages")!))?.neededQty).toBe(12);
    expect((await itemRow(db, byName.get("Batteries")!))?.neededQty).toBe(0);
    expect((await itemRow(db, byName.get("Soap")!))?.neededQty).toBe(3);
    // A needs check writes no count snapshots.
    const snaps = await db
      .select()
      .from(schema.bitItemSnapshots)
      .where(eq(schema.bitItemSnapshots.roundId, res.roundId));
    expect(snaps.length).toBe(0);
  });
});

describe("setBitItemCount — direct edits, event folding, Undo", () => {
  test("consecutive edits at one counter fold into one event; Undo restores the pre-burst count", async () => {
    const { ctx, businessId, byName } = await scoopShop();
    const itemId = byName.get("Vanilla Tub")!;
    await Actions.setBitItemCount.handler(ctx, { itemId, onHand: 14 });
    await Actions.setBitItemCount.handler(ctx, { itemId, onHand: 15 });
    // A no-change edit records nothing.
    await Actions.setBitItemCount.handler(ctx, { itemId, onHand: 15 });
    let state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(15);
    // The two real edits folded into ONE stock event of +5.
    expect(state.stockEvents.length).toBe(1);
    expect(state.stockEvents[0]?.delta).toBe(5);
    expect(state.stockEvents[0]?.source).toBe("manual_count");
    const undo = await Actions.undoBitStockEvent.handler(ctx, {
      id: state.stockEvents[0]!.id,
    });
    expect(undo.ok).toBe(true);
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(10);
    expect(state.stockEvents[0]?.undone).toBe(true);
    // A second Undo of the same event is refused and changes nothing.
    const again = await Actions.undoBitStockEvent.handler(ctx, {
      id: state.stockEvents[0]!.id,
    });
    expect(again.ok).toBe(false);
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(10);
  });
});

describe("logBitWaste / undoBitWaste", () => {
  test("waste deducts clamped at zero and Undo restores exactly what was deducted", async () => {
    const { ctx, businessId, byName } = await scoopShop();
    const itemId = byName.get("Choc Tub")!; // onHand 3
    const first = await Actions.logBitWaste.handler(ctx, {
      businessId,
      itemId,
      quantity: 2,
      reason: "Melted",
    });
    expect(first).toEqual({ ok: true, error: null, onHand: 1 });
    // Logging more waste than stock clamps the count at zero.
    const second = await Actions.logBitWaste.handler(ctx, {
      businessId,
      itemId,
      quantity: 10,
      reason: "Spoilage",
    });
    expect(second).toEqual({ ok: true, error: null, onHand: 0 });
    let state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.wasteLog.length).toBe(2);
    const clamped = state.wasteLog.find((w) => w.quantity === 10);
    const plain = state.wasteLog.find((w) => w.quantity === 2);
    // Undoing the clamped entry restores only the 1 actually
    // deducted, not the 10 logged.
    const undoClamped = await Actions.undoBitWaste.handler(ctx, { id: clamped!.id });
    expect(undoClamped.ok).toBe(true);
    expect(undoClamped.onHand).toBe(1);
    const undoPlain = await Actions.undoBitWaste.handler(ctx, { id: plain!.id });
    expect(undoPlain.ok).toBe(true);
    expect(undoPlain.onHand).toBe(3);
    // Double-undo is refused.
    const again = await Actions.undoBitWaste.handler(ctx, { id: plain!.id });
    expect(again.ok).toBe(false);
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(3);
    expect(state.wasteLog.every((w) => w.undone)).toBe(true);
  });

  test("a business without the waste-log profile is refused and nothing is deducted", async () => {
    const { ctx, db } = await createTestContext();
    const businessId = await makeBusiness(ctx, {
      businessType: "Retail Store",
      name: "Plain Retail",
      categories: ["Shelf"],
      items: [
        { name: "Gift Bags", category: "Shelf", onHand: 30, unit: "packs", par: 6 },
      ],
    });
    const state = await Actions.getBitState.handler(ctx, { businessId });
    const itemId = state.items[0]!.id;
    const res = await Actions.logBitWaste.handler(ctx, {
      businessId,
      itemId,
      quantity: 4,
      reason: "Breakage",
    });
    expect(res.ok).toBe(false);
    expect(res.error).toBe("This business doesn't have a waste log.");
    expect((await itemRow(db, itemId))?.onHand).toBe(30);
  });
});

describe("logBitProduction / undoBitProduction", () => {
  test("a batch's yield lands on stock and Undo takes back exactly that yield, clamped at zero", async () => {
    const { ctx, businessId, byName } = await scoopShop();
    const itemId = byName.get("Vanilla Tub")!; // onHand 10
    const logged = await Actions.logBitProduction.handler(ctx, {
      businessId,
      itemId,
      madeOn: "2026-12-10",
      yieldQty: 12,
      batchSize: "12 L",
      ingredients: null,
      notes: null,
      batchCost: null,
    });
    expect(logged).toEqual({ ok: true, error: null, onHand: 22 });
    let state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.productionLog.length).toBe(1);
    expect(state.productionLog[0]?.yieldQty).toBe(12);
    expect(state.productionLog[0]?.madeOn).toBe("2026-12-10");
    // Sell most of the batch down, then undo: only what is left
    // can come off — the count floors at zero, never negative.
    await Actions.setBitItemCount.handler(ctx, { itemId, onHand: 5 });
    const undo = await Actions.undoBitProduction.handler(ctx, {
      id: state.productionLog[0]!.id,
    });
    expect(undo.ok).toBe(true);
    expect(undo.onHand).toBe(0);
    const again = await Actions.undoBitProduction.handler(ctx, {
      id: state.productionLog[0]!.id,
    });
    expect(again.ok).toBe(false);
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(0);
  });

  test("an impossible calendar date is rejected and a non-production business is refused", async () => {
    const { ctx, businessId, byName } = await scoopShop();
    const bad = await Actions.logBitProduction.handler(ctx, {
      businessId,
      itemId: byName.get("Vanilla Tub")!,
      madeOn: "2026-02-31",
      yieldQty: 5,
      batchSize: null,
      ingredients: null,
      notes: null,
      batchCost: null,
    });
    expect(bad.ok).toBe(false);
    expect(bad.error).toBe("That isn't a real calendar date.");

    const { ctx: ctx2 } = await createTestContext();
    const retailId = await makeBusiness(ctx2, {
      businessType: "Retail Store",
      name: "Plain Retail Two",
      categories: ["Shelf"],
      items: [
        { name: "Gift Bags", category: "Shelf", onHand: 30, unit: "packs", par: 6 },
      ],
    });
    const retailState = await Actions.getBitState.handler(ctx2, { businessId: retailId });
    const refused = await Actions.logBitProduction.handler(ctx2, {
      businessId: retailId,
      itemId: retailState.items[0]!.id,
      madeOn: "2026-12-10",
      yieldQty: 5,
      batchSize: null,
      ingredients: null,
      notes: null,
      batchCost: null,
    });
    expect(refused.ok).toBe(false);
    expect(refused.error).toBe("This business doesn't have a production log.");
  });
});
