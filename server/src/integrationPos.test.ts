// Integration tests (Audit Fix #35): BIT POS, across components.
//
// #34 proved the sale-application path in isolation. These tests
// prove the pieces work TOGETHER through the real action layer:
// a custom-POS connection issues the intake token → a webhook
// sale arrives with that token → the shared sale path applies it
// → stock levels, the POS log and the remembered mappings all
// change consistently → an unmatched line waits in the log, is
// matched by hand, and the NEXT webhook sale with the same POS
// reference applies on its own. A second business on a named
// connection proves the daily-pull side of the same subsystem:
// the pull records a sync run and the business state surfaces it
// as the last sync — while the webhook business records no pull
// runs at all. All against throwaway in-memory data; no provider
// network call is made (the pull target is the one provider that
// deterministically records a 'skipped' run).

import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { Actions } from "./actions";
import { createTestContext, makeBusiness, type TestContext } from "./testHarness";

async function webhookHouse(): Promise<
  TestContext & { businessId: number; byName: Map<string, number>; token: string }
> {
  const { ctx, db } = await createTestContext();
  const businessId = await makeBusiness(ctx, {
    businessType: "Restaurant",
    name: "Webhook Till House",
    categories: ["Dry Goods"],
    items: [
      { name: "Coffee Beans", category: "Dry Goods", onHand: 20, unit: "bags", par: 5, sku: "SKU-1" },
      { name: "Milk", category: "Dry Goods", onHand: 10, unit: "jugs", par: 2 },
      { name: "Sugar", category: "Dry Goods", onHand: 8, unit: "bags", par: 1, sku: "SKU-3" },
    ],
  });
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
  const token = state.business?.pos?.intakeToken ?? "";
  expect(token.length).toBeGreaterThan(8);
  const byName = new Map(state.items.map((i) => [i.name, i.id]));
  return { ctx, db, businessId, byName, token };
}

async function onHand(ctx: TestContext["ctx"], businessId: number, name: string) {
  const state = await Actions.getBitState.handler(ctx, { businessId });
  return state.items.find((i) => i.name === name)?.onHand;
}

describe("webhook intake → sale application → stock + log", () => {
  test("a token-gated webhook sale moves stock and the log together; the unmatched line waits, is matched by hand, and its mapping carries the next webhook sale", async () => {
    const { ctx, db, businessId, byName, token } = await webhookHouse();

    // One webhook delivery: two matched lines (one by name, one
    // by SKU, oversold to the floor) and one line nothing knows.
    const sale = await Actions.applyBitPosWebhookSale.handler(ctx, {
      token,
      transaction_id: "wh-1",
      lines: [
        { sku: null, name: "Coffee Beans", qty: 3 },
        { sku: "SKU-3", name: null, qty: 99 },
        { sku: "EXT-9", name: "Mystery Syrup", qty: 2 },
      ],
    });
    expect(sale).toEqual({
      ok: true,
      duplicate: false,
      applied: 2,
      unmatched: 1,
      error: null,
    });
    // Stock moved exactly with the applied lines.
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(17);
    expect(await onHand(ctx, businessId, "Sugar")).toBe(0);
    expect(await onHand(ctx, businessId, "Milk")).toBe(10);
    // The log tells the same story: two applied transactions and
    // the unmatched line waiting with its POS reference.
    let log = await Actions.listBitPosLog.handler(ctx, { businessId });
    expect(log.transactions.length).toBe(2);
    expect(log.unmatched.length).toBe(1);
    expect(log.unmatched[0]?.posRef).toBe("EXT-9");
    expect(log.unmatched[0]?.quantity).toBe(2);
    expect(log.unmatched[0]?.source).toBe("MyTill");

    // The same delivery re-sent by the POS (same transaction id)
    // is a duplicate across the whole path: nothing re-applies.
    const resent = await Actions.applyBitPosWebhookSale.handler(ctx, {
      token,
      transaction_id: "wh-1",
      lines: [
        { sku: null, name: "Coffee Beans", qty: 3 },
        { sku: "SKU-3", name: null, qty: 99 },
        { sku: "EXT-9", name: "Mystery Syrup", qty: 2 },
      ],
    });
    expect(resent.duplicate).toBe(true);
    expect(resent.applied).toBe(0);
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(17);
    log = await Actions.listBitPosLog.handler(ctx, { businessId });
    expect(log.transactions.length).toBe(2);
    expect(log.unmatched.length).toBe(1);

    // The manager matches the waiting line to Milk by hand: the
    // sale lands on stock and the log entry becomes a transaction.
    const matched = await Actions.matchBitPosUnmatched.handler(ctx, {
      id: log.unmatched[0]!.id,
      itemId: byName.get("Milk")!,
    });
    expect(matched).toEqual({ ok: true, error: null });
    expect(await onHand(ctx, businessId, "Milk")).toBe(8);
    log = await Actions.listBitPosLog.handler(ctx, { businessId });
    expect(log.unmatched.length).toBe(0);
    expect(log.transactions.length).toBe(3);

    // The mapping is remembered across the boundary: the next
    // webhook sale carrying only that POS reference applies on
    // its own, no hand-matching.
    const next = await Actions.applyBitPosWebhookSale.handler(ctx, {
      token,
      transaction_id: "wh-2",
      lines: [{ sku: "EXT-9", name: null, qty: 1 }],
    });
    expect(next).toEqual({
      ok: true,
      duplicate: false,
      applied: 1,
      unmatched: 0,
      error: null,
    });
    expect(await onHand(ctx, businessId, "Milk")).toBe(7);

    // A wrong token crosses nothing: no stock, no log entries.
    const wrong = await Actions.applyBitPosWebhookSale.handler(ctx, {
      token: "not-the-token",
      transaction_id: "wh-3",
      lines: [{ sku: null, name: "Coffee Beans", qty: 5 }],
    });
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toBe("Invalid intake token.");
    expect(await onHand(ctx, businessId, "Coffee Beans")).toBe(17);
    log = await Actions.listBitPosLog.handler(ctx, { businessId });
    expect(log.transactions.length).toBe(4);

    // Webhook intake never fabricates daily-pull sync runs.
    const runs = await db
      .select()
      .from(schema.bitPosSyncRuns)
      .where(eq(schema.bitPosSyncRuns.businessId, businessId));
    expect(runs.length).toBe(0);
  });
});

describe("daily pull → sync-run record → business state", () => {
  test("the pull records the run and state surfaces it as the last sync; the webhook-only business records nothing", async () => {
    const { ctx, db } = await createTestContext();
    const pullId = await makeBusiness(ctx, {
      businessType: "Restaurant",
      name: "Pull House",
      categories: ["Dry Goods"],
      items: [
        { name: "Rice", category: "Dry Goods", onHand: 12, unit: "bags", par: 2 },
      ],
    });
    const hookId = await makeBusiness(ctx, {
      businessType: "Restaurant",
      name: "Hook Only House",
      categories: ["Dry Goods"],
      items: [
        { name: "Tea", category: "Dry Goods", onHand: 9, unit: "boxes", par: 2 },
      ],
    });
    // The webhook business gets its custom connection; the pull
    // business gets the named provider that can never be pulled,
    // so its run is recorded deterministically with no network.
    await Actions.saveBitPosConnection.handler(ctx, {
      businessId: hookId,
      provider: "MyTill",
      kind: "custom",
      shareMethod: "Webhook",
      endpointUrl: null,
      apiKey: "till-secret",
      locationId: null,
      notes: null,
      details: null,
    });
    await Actions.saveBitPosConnection.handler(ctx, {
      businessId: pullId,
      provider: "Lightspeed Retail (R-Series)",
      kind: "named",
      shareMethod: null,
      endpointUrl: null,
      apiKey: null,
      locationId: null,
      notes: null,
      details: null,
    });

    const pulled = await Actions.pullBitPosDaily.handler(ctx, {
      businessId: pullId,
    });
    expect(pulled.ran).toBe(true);
    expect(pulled.run?.status).toBe("skipped");
    expect(pulled.run?.provider).toBe("Lightspeed Retail (R-Series)");
    // The run is a real row in the sync-run table, tallies zeroed.
    const runRows = await db
      .select()
      .from(schema.bitPosSyncRuns)
      .where(eq(schema.bitPosSyncRuns.businessId, pullId));
    expect(runRows.length).toBe(1);
    expect(runRows[0]?.id).toBe(pulled.run?.id);
    expect(runRows[0]?.status).toBe("skipped");
    // …and the business state the panel reads surfaces that same
    // run as its last sync.
    const pullState = await Actions.getBitState.handler(ctx, {
      businessId: pullId,
    });
    expect(pullState.business?.pos?.lastSync?.id).toBe(pulled.run?.id);
    expect(pullState.business?.pos?.lastSync?.status).toBe("skipped");

    // The custom/webhook business is not a pull target: asking
    // for its daily pull records nothing and reports no run.
    const hookPull = await Actions.pullBitPosDaily.handler(ctx, {
      businessId: hookId,
    });
    expect(hookPull.ran).toBe(false);
    expect(hookPull.run).toBeNull();
    const hookRuns = await db
      .select()
      .from(schema.bitPosSyncRuns)
      .where(eq(schema.bitPosSyncRuns.businessId, hookId));
    expect(hookRuns.length).toBe(0);
    const hookState = await Actions.getBitState.handler(ctx, {
      businessId: hookId,
    });
    expect(hookState.business?.pos?.lastSync ?? null).toBeNull();
  });
});
