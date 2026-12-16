// Integration tests (Audit Fix #35): first-run state, across
// components.
//
// The questionnaire gate the app reads is getHouseholdSetup:
// null means "not set up — show the questionnaire", a saved
// profile means the gate is open. These tests prove the flip
// through the real actions — a fresh database reads dormant,
// completing the questionnaire flips the gate with the answers
// intact, the seeded starters land on the HIT List, the Sale
// Search Area written by the questionnaire is the same row the
// Settings entry reads, and re-completing dedupes instead of
// duplicating. The second test proves the HIT add-item flow
// Derek asked to keep barcode-optional: an item added with NO
// barcode/SKU completes and lands on the list with sku null,
// while an item added WITH one carries it — specificity is an
// opportunity, never a requirement.
//
// The harness's agent stub throws on spawnTask; addHitItem's
// automatic price check goes through it, so this file's ctx
// overrides spawnTask with a graceful "not started" — the same
// answer a failed spawn gives in production, which the action
// already handles by marking the check failed and keeping the
// item. Nothing else about the ctx changes.

import { describe, expect, test } from "bun:test";
import type { Ctx } from "@hatch/space-sdk";
import * as schema from "./schema";
import { Actions } from "./actions";
import { createTestContext, type TestContext } from "./testHarness";

async function firstRunContext(): Promise<TestContext> {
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

describe("the questionnaire gate", () => {
  test("dormant on a fresh database; completing setup flips the gate, seeds the list, and writes the shared sale-search row", async () => {
    const { ctx } = await firstRunContext();

    // Dormant: no setup on record, and the sale-search area the
    // questionnaire's first step writes is unset too.
    const dormant = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(dormant.setup).toBeNull();
    const areaBefore = await Actions.getSaleSearchSettings.handler(ctx, {});
    expect(areaBefore.homeAddress).toBeNull();
    expect(areaBefore.radiusKm).toBeNull();

    const done = await Actions.completeHouseholdSetup.handler(ctx, {
      answers: ANSWERS,
      saleSearchArea: { homeAddress: "12 Main St, Newmarket", radiusKm: 25 },
    });
    expect(done.ok).toBe(true);
    expect(done.addedItems.sort()).toEqual(["Chicken Breast", "Rice"]);
    expect(done.addedMeals).toEqual(["Taco Night"]);

    // The gate now reads open, with the answers exactly as given
    // and a completion stamp.
    const open = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(open.setup).not.toBeNull();
    expect(open.setup?.answers).toEqual(ANSWERS);
    expect(open.setup?.completedAt).not.toBeNull();

    // The questionnaire's Sale Search Area is the SAME row the
    // HIT Settings entry reads — one source of truth.
    const areaAfter = await Actions.getSaleSearchSettings.handler(ctx, {});
    expect(areaAfter.homeAddress).toBe("12 Main St, Newmarket");
    expect(areaAfter.radiusKm).toBe(25);

    // The seeded starters are on the HIT List at stock 0.
    const list = await Actions.getHitList.handler(ctx, {});
    const chicken = list.items.find((i) => i.item === "Chicken Breast");
    const rice = list.items.find((i) => i.item === "Rice");
    expect(chicken?.stock).toBe(0);
    expect(rice?.stock).toBe(0);

    // Completing again with the same answers adds nothing twice
    // and the gate stays open.
    const again = await Actions.completeHouseholdSetup.handler(ctx, {
      answers: ANSWERS,
    });
    expect(again.addedItems).toEqual([]);
    expect(again.addedMeals).toEqual([]);
    const still = await Actions.getHouseholdSetup.handler(ctx, {});
    expect(still.setup?.answers).toEqual(ANSWERS);
    const listAfter = await Actions.getHitList.handler(ctx, {});
    expect(listAfter.totalItems).toBe(list.totalItems);
  });
});

describe("HIT add-item — barcode optional, never required", () => {
  test("an item with no barcode completes and lands with sku null; an item with one carries it; a duplicate is refused", async () => {
    const { ctx, db } = await firstRunContext();

    const noBarcode = await Actions.addHitItem.handler(ctx, {
      category: "Pantry",
      item: "Olive Oil",
      stock: 3,
      store: "FreshCo",
      formalName: null,
      sku: null,
    });
    expect(noBarcode.ok).toBe(true);
    expect(noBarcode.error).toBeNull();
    // The price check simply reports not started in this
    // environment — the ADD still completed.
    expect(noBarcode.priceCheckStarted).toBe(false);

    const withBarcode = await Actions.addHitItem.handler(ctx, {
      category: "Pantry",
      item: "Maple Syrup",
      stock: 1,
      store: "FreshCo",
      formalName: "Pure Maple Syrup 500ml",
      sku: "062345678901",
    });
    expect(withBarcode.ok).toBe(true);

    const list = await Actions.getHitList.handler(ctx, {});
    const oil = list.items.find((i) => i.item === "Olive Oil");
    expect(oil?.stock).toBe(3);
    expect(oil?.sku).toBeNull();
    expect(oil?.formalName).toBeNull();
    const syrup = list.items.find((i) => i.item === "Maple Syrup");
    expect(syrup?.stock).toBe(1);
    expect(syrup?.sku).toBe("062345678901");
    expect(syrup?.formalName).toBe("Pure Maple Syrup 500ml");

    // The stored rows agree: sku is genuinely NULL for the
    // no-barcode add, not an empty string or a placeholder.
    const rows = await db.select().from(schema.hitAddedItems);
    expect(rows.find((r) => r.item === "Olive Oil")?.sku).toBeNull();
    expect(rows.find((r) => r.item === "Maple Syrup")?.sku).toBe(
      "062345678901",
    );

    // Adding the same name again (any case) is refused and the
    // list is unchanged.
    const dup = await Actions.addHitItem.handler(ctx, {
      category: "Pantry",
      item: "olive oil",
      stock: 1,
      store: "FreshCo",
      formalName: null,
      sku: null,
    });
    expect(dup.ok).toBe(false);
    expect(dup.error).toContain("already on the HIT List");
    const after = await Actions.getHitList.handler(ctx, {});
    expect(after.totalItems).toBe(list.totalItems);
  });
});
