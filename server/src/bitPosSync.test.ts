// Unit tests (Audit Fix #34): BIT POS sync.
//
// Covers the sale-application path every POS channel funnels
// through (mapping → SKU → exact-name matching, decrement floored
// at zero, below-par flagging, duplicate-transaction refusal),
// unmatched-line handling (recorded, then matched by hand with
// the mapping remembered for the next sale), transaction Undo,
// the token-gated webhook intake, and sync-run recording (a
// no-connection pull records nothing; the one provider that can
// never be pulled records a deterministic 'skipped' run with
// zeroed tallies). All against throwaway in-memory data; no
// provider network call is made by any test here.

import { describe, expect, test } from "bun:test";
import { Actions } from "./actions";
import { createTestContext, makeBusiness, type TestContext } from "./testHarness";

async function posHouse(): Promise<
  TestContext & { businessId: number; byName: Map<string, number> }
> {
  const { ctx, db } = await createTestContext();
  const businessId = await makeBusiness(ctx, {
    businessType: "Restaurant",
    name: "POS House",
    categories: ["Dry Goods"],
    items: [
      { name: "Coffee Beans", category: "Dry Goods", onHand: 20, unit: "bags", par: 5, sku: "SKU-1" },
      { name: "Milk", category: "Dry Goods", onHand: 10, unit: "jugs", par: 2 },
      { name: "Sugar", category: "Dry Goods", onHand: 8, unit: "bags", par: 1, sku: "SKU-3" },
    ],
  });
  const state = await Actions.getBitState.handler(ctx, { businessId });
  const byName = new Map(state.items.map((i) => [i.name, i.id]));
  return { ctx, db, businessId, byName };
}

async function onHand(ctx: TestContext["ctx"], businessId: number, name: string) {
  const state = await Actions.getBitState.handler(ctx, { businessId });
  return state.items.find((i) => i.name === name)?.onHand;
}

describe("applyBitPosSale — matching and tallies", () => {
  test("lines match by SKU then exact name, counts floor at zero, below-par is flagged, unmatched lines are only recorded", async () => {
    const { ctx, businessId } = await posHouse();
    const res = await Actions.applyBitPosSale.handler(ctx, {
      businessId,
      source: "TestPOS",
      externalId: "tx-1",
      lines: [
        { sku: "SKU-1", name: null, qty: 3 }, // Coffee by SKU: 20 → 17
        { sku: null, name: "milk", qty: 4 }, // Milk by name, case-insensitive: 10 → 6
        { sku: "SKU-3", name: null, qty: 99 }, // Sugar oversold: 8 → 0, below par
        { sku: "NOPE", name: "Mystery Item", qty: 2 }, // unmatched
      ],
    });
    expect(res).toEqual({
      ok: true,
      duplicate: false,
      applied: 3,
      unmatched: 1,
      error: null,
    });
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(17);
    expect(await onHand(ctx, businessId, "Milk")).toBe(6);
    expect(await onHand(ctx, businessId, "Sugar")).toBe(0);
    const log = await Actions.listBitPosLog.handler(ctx, { businessId });
    expect(log.transactions.length).toBe(3);
    expect(log.unmatched.length).toBe(1);
    expect(log.unmatched[0]?.posRef).toBe("NOPE");
    const sugarTx = log.transactions.find((t) => t.itemName === "Sugar");
    expect(sugarTx?.belowPar).toBe(true);
    const coffeeTx = log.transactions.find((t) => t.itemName === "Coffee Beans");
    expect(coffeeTx?.belowPar).toBe(false);
  });

  test("the same external transaction id is a duplicate and applies nothing twice", async () => {
    const { ctx, businessId } = await posHouse();
    const sale = {
      businessId,
      source: "TestPOS",
      externalId: "tx-dup",
      lines: [{ sku: "SKU-1", name: null, qty: 3 }],
    };
    const first = await Actions.applyBitPosSale.handler(ctx, sale);
    expect(first.duplicate).toBe(false);
    const second = await Actions.applyBitPosSale.handler(ctx, sale);
    expect(second).toEqual({
      ok: true,
      duplicate: true,
      applied: 0,
      unmatched: 0,
      error: null,
    });
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(17);
  });
});

describe("matchBitPosUnmatched — unmatched-sales handling", () => {
  test("matching by hand applies the sale, and the remembered mapping matches the next sale on its own", async () => {
    const { ctx, businessId, byName } = await posHouse();
    await Actions.applyBitPosSale.handler(ctx, {
      businessId,
      source: "TestPOS",
      externalId: "tx-u1",
      lines: [{ sku: "EXT-9", name: null, qty: 2 }],
    });
    let log = await Actions.listBitPosLog.handler(ctx, { businessId });
    expect(log.unmatched.length).toBe(1);
    const entryId = log.unmatched[0]!.id;
    const matched = await Actions.matchBitPosUnmatched.handler(ctx, {
      id: entryId,
      itemId: byName.get("Sugar")!,
    });
    expect(matched).toEqual({ ok: true, error: null });
    expect(await onHand(ctx, businessId, "Sugar")).toBe(6);
    log = await Actions.listBitPosLog.handler(ctx, { businessId });
    expect(log.unmatched.length).toBe(0);
    expect(log.transactions.length).toBe(1);
    // The mapping is remembered: the same POS reference now
    // applies without any hand matching.
    const next = await Actions.applyBitPosSale.handler(ctx, {
      businessId,
      source: "TestPOS",
      externalId: "tx-u2",
      lines: [{ sku: "EXT-9", name: null, qty: 1 }],
    });
    expect(next.applied).toBe(1);
    expect(next.unmatched).toBe(0);
    expect(await onHand(ctx, businessId, "Sugar")).toBe(5);
    // Matching the same entry twice is refused.
    const again = await Actions.matchBitPosUnmatched.handler(ctx, {
      id: entryId,
      itemId: byName.get("Sugar")!,
    });
    expect(again.ok).toBe(false);
    expect(again.error).toBe("That entry was already matched.");
  });

  test("an unmatched line cannot be matched to another business's item", async () => {
    const { ctx, businessId } = await posHouse();
    const otherId = await makeBusiness(ctx, {
      businessType: "Restaurant",
      name: "Other Kitchen",
      categories: ["Dry Goods"],
      items: [
        { name: "Rice", category: "Dry Goods", onHand: 12, unit: "bags", par: 2 },
      ],
    });
    const otherState = await Actions.getBitState.handler(ctx, { businessId: otherId });
    await Actions.applyBitPosSale.handler(ctx, {
      businessId,
      source: "TestPOS",
      externalId: "tx-x1",
      lines: [{ sku: "EXT-1", name: null, qty: 1 }],
    });
    const log = await Actions.listBitPosLog.handler(ctx, { businessId });
    const res = await Actions.matchBitPosUnmatched.handler(ctx, {
      id: log.unmatched[0]!.id,
      itemId: otherState.items[0]!.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toBe("That item belongs to another business.");
    expect(await onHand(ctx, otherId, "Rice")).toBe(12);
  });
});

describe("undoBitPosTransaction", () => {
  test("undo restores the decremented count and a second undo is refused", async () => {
    const { ctx, businessId } = await posHouse();
    await Actions.applyBitPosSale.handler(ctx, {
      businessId,
      source: "TestPOS",
      externalId: "tx-undo",
      lines: [{ sku: "SKU-1", name: null, qty: 3 }],
    });
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(17);
    const log = await Actions.listBitPosLog.handler(ctx, { businessId });
    const txId = log.transactions[0]!.id;
    const undo = await Actions.undoBitPosTransaction.handler(ctx, { id: txId });
    expect(undo.ok).toBe(true);
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(20);
    const again = await Actions.undoBitPosTransaction.handler(ctx, { id: txId });
    expect(again.ok).toBe(false);
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(20);
  });
});

describe("applyBitPosWebhookSale — token-gated intake", () => {
  test("a wrong token applies nothing; the business's own token applies the sale", async () => {
    const { ctx, businessId } = await posHouse();
    const saved = await Actions.saveBitPosConnection.handler(ctx, {
      businessId,
      provider: "MyTill",
      kind: "custom",
      shareMethod: "Webhook",
      endpointUrl: null,
      apiKey: "till-secret",
      locationId: null,
      notes: null,
      details: null,
    });
    expect(saved.ok).toBe(true);
    const state = await Actions.getBitState.handler(ctx, { businessId });
    const token = state.business?.pos?.intakeToken;
    expect(typeof token).toBe("string");
    expect((token ?? "").length).toBeGreaterThan(8);
    const wrong = await Actions.applyBitPosWebhookSale.handler(ctx, {
      token: "not-the-token",
      transaction_id: "w-1",
      lines: [{ sku: null, name: "Coffee Beans", qty: 1 }],
    });
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toBe("Invalid intake token.");
    expect(wrong.applied).toBe(0);
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(20);
    const right = await Actions.applyBitPosWebhookSale.handler(ctx, {
      token: token!,
      transaction_id: "w-1",
      lines: [{ sku: null, name: "Coffee Beans", qty: 2 }],
    });
    expect(right.ok).toBe(true);
    expect(right.applied).toBe(1);
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(18);
  });
});

describe("pullBitPosDaily — sync-run recording", () => {
  test("no ready connection records nothing; the un-pullable provider records a skipped run with zeroed tallies", async () => {
    const { ctx, businessId } = await posHouse();
    const idle = await Actions.pullBitPosDaily.handler(ctx, { businessId });
    expect(idle.ran).toBe(false);
    expect(idle.run).toBeNull();
    const saved = await Actions.saveBitPosConnection.handler(ctx, {
      businessId,
      provider: "Lightspeed Retail (R-Series)",
      kind: "named",
      shareMethod: null,
      endpointUrl: null,
      apiKey: null,
      locationId: null,
      notes: null,
      details: null,
    });
    expect(saved.ok).toBe(true);
    const pulled = await Actions.pullBitPosDaily.handler(ctx, { businessId });
    expect(pulled.ran).toBe(true);
    expect(pulled.run?.status).toBe("skipped");
    expect(pulled.run?.provider).toBe("Lightspeed Retail (R-Series)");
    expect(pulled.run?.ordersSeen).toBe(0);
    expect(pulled.run?.linesApplied).toBe(0);
    expect(pulled.run?.linesUnmatched).toBe(0);
    expect(pulled.run?.duplicates).toBe(0);
    expect(pulled.run?.error).toContain("R-Series");
    // The recorded run is the business's last sync in state.
    const state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.business?.pos?.lastSync?.status).toBe("skipped");
    expect(state.business?.pos?.lastSync?.id).toBe(pulled.run?.id);
  });
});
