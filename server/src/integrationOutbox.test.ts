// Integration tests (Audit Fix #35): the offline outbox path,
// across components.
//
// The device records a count the moment it's tapped and replays
// the exact action — with a stable clientOpId — when the
// connection returns. These tests prove the whole path together:
// the action handler, the migration-0068 client_ops idempotency
// layer, and the data the action writes. A replayed op returns
// the stored response and applies NOTHING a second time — even
// when other ops have landed in between (a replay must not rewind
// newer state) — on both the BIT and HIT sides, and for a whole
// finished count round. The final test pins the Fix #10 boundary
// the design promises: the idempotency replay check runs before
// any rate-limit accounting, so replaying a queued write any
// number of times records zero rate-limit events and leaves a
// throttled action's full allowance intact.

import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { Actions } from "./actions";
import { createTestContext, makeBusiness } from "./testHarness";

async function scoopShop() {
  const { ctx, db } = await createTestContext();
  const businessId = await makeBusiness(ctx, {
    businessType: "Ice Cream Shop",
    name: "Outbox Scoops",
    categories: ["Tubs"],
    items: [
      { name: "Vanilla Tub", category: "Tubs", onHand: 10, unit: "tubs", par: 4 },
      { name: "Choc Tub", category: "Tubs", onHand: 3, unit: "tubs", par: 5 },
    ],
  });
  const state = await Actions.getBitState.handler(ctx, { businessId });
  const byName = new Map(state.items.map((i) => [i.name, i.id]));
  return { ctx, db, businessId, byName };
}

describe("BIT count replay — exactly once", () => {
  test("a replayed setBitItemCount returns the stored response, applies once, and never rewinds a newer count", async () => {
    const { ctx, db, businessId, byName } = await scoopShop();
    const itemId = byName.get("Vanilla Tub")!;
    const op = { itemId, onHand: 14, clientOpId: "op-bit-count-1" };

    const first = await Actions.setBitItemCount.handler(ctx, op);
    expect(first).toEqual({ ok: true });
    // The device replays the queued op three more times (the
    // first response never reached it). Every replay returns the
    // stored response…
    for (let i = 0; i < 3; i++) {
      const replay = await Actions.setBitItemCount.handler(ctx, op);
      expect(replay).toEqual(first);
    }
    // …and the count was applied exactly once: one stock event
    // of +4, one client_ops row holding the stored response.
    let state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(14);
    expect(state.stockEvents.length).toBe(1);
    expect(state.stockEvents[0]?.delta).toBe(4);
    const ops = await db
      .select()
      .from(schema.clientOps)
      .where(eq(schema.clientOps.opId, "op-bit-count-1"));
    expect(ops.length).toBe(1);
    expect(ops[0]?.action).toBe("setBitItemCount");
    expect(JSON.parse(ops[0]?.responseJson ?? "{}")).toEqual({ ok: true });

    // A genuinely new op (new id) applies normally…
    const second = await Actions.setBitItemCount.handler(ctx, {
      itemId,
      onHand: 16,
      clientOpId: "op-bit-count-2",
    });
    expect(second).toEqual({ ok: true });
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(16);
    // …and replaying the FIRST op now must not rewind the count
    // back to 14: the stored response comes back, state is
    // untouched.
    const staleReplay = await Actions.setBitItemCount.handler(ctx, op);
    expect(staleReplay).toEqual(first);
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(16);
    const allOps = await db.select().from(schema.clientOps);
    expect(allOps.length).toBe(2);
  });

  test("a replayed finishBitRound creates one round and one set of snapshots", async () => {
    const { ctx, db, businessId, byName } = await scoopShop();
    const op = {
      businessId,
      counterName: "Tester",
      zoneFilter: null,
      counts: [
        { itemId: byName.get("Vanilla Tub")!, counted: 7 },
        { itemId: byName.get("Choc Tub")!, counted: 3 },
      ],
      freezerTemps: [],
      clientOpId: "op-round-1",
    };
    const first = await Actions.finishBitRound.handler(ctx, op);
    expect(first.counted).toBe(2);
    const replay = await Actions.finishBitRound.handler(ctx, op);
    // The replay returns the stored response — same round id.
    expect(replay.roundId).toBe(first.roundId);
    expect(replay.counted).toBe(2);
    const state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.rounds.length).toBe(1);
    expect(state.rounds[0]?.id).toBe(first.roundId);
    const snaps = await db
      .select()
      .from(schema.bitItemSnapshots)
      .where(eq(schema.bitItemSnapshots.roundId, first.roundId));
    expect(snaps.length).toBe(2);
    expect(state.items.find((i) => i.name === "Vanilla Tub")?.onHand).toBe(7);
  });
});

describe("HIT stepper replay — exactly once", () => {
  test("a replayed adjustStock moves the stock once and writes one audit-trail entry", async () => {
    const { ctx, db } = await createTestContext();
    // Seed one HIT item through the questionnaire's own seeding
    // (stock 0), then count it up offline-style.
    await Actions.completeHouseholdSetup.handler(ctx, {
      answers: {
        householdSize: "2",
        stores: ["FreshCo"],
        allergies: [],
        proteins: [],
        staples: ["Rice"],
        meals: [],
        reminders: "",
        sharing: "",
      },
    });
    const op = { item: "Rice", delta: 1, clientOpId: "op-hit-step-1" };
    const first = await Actions.adjustStock.handler(ctx, op);
    expect(first).toEqual({ ok: true, error: null, stock: 1 });
    for (let i = 0; i < 3; i++) {
      const replay = await Actions.adjustStock.handler(ctx, op);
      expect(replay).toEqual(first);
    }
    const list = await Actions.getHitList.handler(ctx, {});
    expect(list.items.find((i) => i.item === "Rice")?.stock).toBe(1);
    // Exactly one audit-trail entry for the four deliveries.
    const adjs = await db
      .select()
      .from(schema.stockAdjustments)
      .where(eq(schema.stockAdjustments.item, "Rice"));
    expect(adjs.length).toBe(1);
    expect(adjs[0]?.delta).toBe(1);
  });
});

describe("replays and the Fix #10 rate limiter", () => {
  test("replaying a queued write records no rate-limit events and leaves a throttled action's allowance untouched", async () => {
    const { ctx, db, businessId, byName } = await scoopShop();
    const itemId = byName.get("Vanilla Tub")!;
    const op = { itemId, onHand: 12, clientOpId: "op-rl-1" };
    await Actions.setBitItemCount.handler(ctx, op);
    // Fifteen replays — more than the join bucket's whole
    // allowance of 10 — must not consume any of it: the replay
    // check answers before any rate-limit accounting exists on
    // this path.
    for (let i = 0; i < 15; i++) {
      await Actions.setBitItemCount.handler(ctx, op);
    }
    let events = await db.select().from(schema.rateLimitEvents);
    expect(events.length).toBe(0);
    // The throttled join action still judges a first bad code on
    // its merits — the ordinary refusal, not the rate limit…
    const bad = await Actions.joinBitByInviteCode.handler(ctx, {
      code: "NOPE-123",
    });
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain("doesn't match a waiting invite");
    // …and the limiter counted exactly that one real attempt.
    events = await db.select().from(schema.rateLimitEvents);
    expect(events.length).toBe(1);
    expect(events[0]?.scopeKey).toBe("bit-join");
    // The replayed count itself still applied exactly once.
    const state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.items.find((i) => i.id === itemId)?.onHand).toBe(12);
    expect(state.stockEvents.length).toBe(1);
  });
});
