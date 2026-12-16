// Unit tests (Audit Fix #34): BIT requisitions.
//
// Covers the requisition flow end to end at the action layer:
// lines built from a needs check, the approver-separation guards
// on send, totals reconciliation between what the check flagged
// and what the requisition carries, delivery check-off applying
// received stock and closing the requisition, not-received lines
// resurfacing for the next build, and the saved-form behaviour of
// approveBitRequisitionForm (the form is saved on the requisition,
// served back byte-stable, and an edit re-sends the same number
// with replaced lines). All against throwaway in-memory data.

import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { Actions } from "./actions";
import {
  createTestContext,
  itemRow,
  makeBusiness,
  type TestContext,
} from "./testHarness";

/** A requisition business with three tracked items. The
    requisition flag is flipped directly on the fixture row (the
    live TFS business carries it from its own setup path). */
async function hallFixture(): Promise<
  TestContext & { businessId: number; byName: Map<string, number> }
> {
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
  await db
    .update(schema.bitBusiness)
    .set({ usesRequisition: 1 })
    .where(eq(schema.bitBusiness.id, businessId));
  const state = await Actions.getBitState.handler(ctx, { businessId });
  const byName = new Map(state.items.map((i) => [i.name, i.id]));
  return { ctx, db, businessId, byName };
}

/** Runs the needs check and builds requisition lines from its
    needed items — the same build the app's review pop-up makes. */
async function buildLinesFromNeeds(
  ctx: TestContext["ctx"],
  businessId: number,
  byName: Map<string, number>,
) {
  const round = await Actions.finishBitRound.handler(ctx, {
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
  const state = await Actions.getBitState.handler(ctx, { businessId });
  const skuById = new Map(state.items.map((i) => [i.id, i.sku]));
  const catById = new Map(state.items.map((i) => [i.id, i.category]));
  return round.neededItems.map((n) => ({
    itemId: n.itemId as number | null,
    name: n.name,
    materialNo: skuById.get(n.itemId) ?? null,
    qty: n.qty,
    unit: n.unit,
    category: catById.get(n.itemId) ?? "Other",
    resubmittedFromLineId: null as number | null,
  }));
}

async function setHeader(
  ctx: TestContext["ctx"],
  businessId: number,
  approverName: string | null,
) {
  return await Actions.updateBitRequisitionProfile.handler(ctx, {
    businessId,
    division: "East Command",
    dutyOfficerName: "D. Officer",
    approverName,
  });
}

/** The Req. No. the code should mint today: station number from
    the business name + Toronto date, in the form's format. */
function expectedReqNo(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `226-${get("year").slice(-2)}-${get("month")}-${get("day")}`;
}

describe("sendBitRequisition — guards", () => {
  test("no approver recorded: refused; approver equal to the D.O.: refused at the profile step", async () => {
    const { ctx, businessId, byName } = await hallFixture();
    const lines = await buildLinesFromNeeds(ctx, businessId, byName);
    const noApprover = await Actions.sendBitRequisition.handler(ctx, {
      businessId,
      lines,
    });
    expect(noApprover.ok).toBe(false);
    expect(noApprover.error).toContain("An approver is required before sending");
    // The same name cannot be both preparer and approver.
    const same = await setHeader(ctx, businessId, "D. Officer");
    expect(same.ok).toBe(false);
    expect(same.error).toContain("must be different from the D.O.");
    // Nothing was recorded by either refusal.
    const state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.requisition).toBeNull();
  });

  test("a non-requisition business is refused outright", async () => {
    const { ctx } = await createTestContext();
    const businessId = await makeBusiness(ctx, {
      businessType: "Ice Cream Shop",
      name: "No Requisitions Scoops",
      categories: ["Tubs"],
      items: [
        { name: "Vanilla Tub", category: "Tubs", onHand: 10, unit: "tubs", par: 4 },
      ],
    });
    const state = await Actions.getBitState.handler(ctx, { businessId });
    const res = await Actions.sendBitRequisition.handler(ctx, {
      businessId,
      lines: [
        {
          itemId: state.items[0]!.id,
          name: "Vanilla Tub",
          materialNo: null,
          qty: 2,
          unit: "tubs",
          category: "Tubs",
          resubmittedFromLineId: null,
        },
      ],
    });
    expect(res.ok).toBe(false);
    expect(res.error).toBe("This business does not use requisitions.");
  });
});

describe("sendBitRequisition — totals reconciliation", () => {
  test("the sent requisition carries exactly the flagged needs, and sending spends the order-list amounts", async () => {
    const { ctx, db, businessId, byName } = await hallFixture();
    const lines = await buildLinesFromNeeds(ctx, businessId, byName);
    await setHeader(ctx, businessId, "C. Chief");
    const sent = await Actions.sendBitRequisition.handler(ctx, {
      businessId,
      lines,
    });
    expect(sent.ok).toBe(true);
    expect(sent.reqNo).toBe(expectedReqNo());
    const state = await Actions.getBitState.handler(ctx, { businessId });
    const req = state.requisition;
    expect(req).not.toBeNull();
    expect(req?.status).toBe("outstanding");
    expect(req?.preparedBy).toBe("D. Officer");
    expect(req?.approvedBy).toBe("C. Chief");
    // Totals reconcile: the lines are exactly the needs the check
    // flagged (12 + 3 = 15), nothing added, nothing dropped.
    const orderedTotal = (req?.lines ?? []).reduce((s, l) => s + l.qtyOrdered, 0);
    expect(orderedTotal).toBe(15);
    expect(
      (req?.lines ?? []).map((l) => ({ name: l.name, qtyOrdered: l.qtyOrdered, materialNo: l.materialNo })),
    ).toEqual([
      { name: "Bandages", qtyOrdered: 12, materialNo: "1001" },
      { name: "Soap", qtyOrdered: 3, materialNo: "1003" },
    ]);
    // The order-list amounts the requisition carried are spent.
    expect((await itemRow(db, byName.get("Bandages")!))?.neededQty).toBe(0);
    expect((await itemRow(db, byName.get("Soap")!))?.neededQty).toBe(0);
    // A second send while one is outstanding is refused.
    const again = await Actions.sendBitRequisition.handler(ctx, {
      businessId,
      lines,
    });
    expect(again.ok).toBe(false);
    expect(again.error).toContain("already outstanding");
  });
});

describe("checkOffBitRequisitionLine — delivery check-off", () => {
  test("received stock lands on the item, a partial receive is honoured, and the last check-off closes the requisition", async () => {
    const { ctx, db, businessId, byName } = await hallFixture();
    const lines = await buildLinesFromNeeds(ctx, businessId, byName);
    await setHeader(ctx, businessId, "C. Chief");
    await Actions.sendBitRequisition.handler(ctx, { businessId, lines });
    let state = await Actions.getBitState.handler(ctx, { businessId });
    const lineByName = new Map(
      (state.requisition?.lines ?? []).map((l) => [l.name, l.id]),
    );
    // Bandages: received in full by default (ordered 12).
    const bandages = await Actions.checkOffBitRequisitionLine.handler(ctx, {
      lineId: lineByName.get("Bandages")!,
      outcome: "received",
      qtyReceived: null,
    });
    expect(bandages).toEqual({ ok: true, closed: false, error: null });
    expect((await itemRow(db, byName.get("Bandages")!))?.onHand).toBe(32);
    // Soap: not received — the requisition closes with it
    // outstanding, and the line resurfaces for the next build.
    const soap = await Actions.checkOffBitRequisitionLine.handler(ctx, {
      lineId: lineByName.get("Soap")!,
      outcome: "not_received",
      qtyReceived: null,
    });
    expect(soap).toEqual({ ok: true, closed: true, error: null });
    expect((await itemRow(db, byName.get("Soap")!))?.onHand).toBe(9);
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.requisition).toBeNull();
    expect(state.requisitionHistory.length).toBe(1);
    expect(state.requisitionHistory[0]?.status).toBe("closed");
    expect(state.resubmittedLines.map((l) => l.name)).toEqual(["Soap"]);
    expect(state.resubmittedLines[0]?.qtyOrdered).toBe(3);
    // Checking off a line on the closed requisition is refused.
    const stale = await Actions.checkOffBitRequisitionLine.handler(ctx, {
      lineId: lineByName.get("Soap")!,
      outcome: "received",
      qtyReceived: 3,
    });
    expect(stale.ok).toBe(false);
  });

  test("a partial receive adds only the received quantity", async () => {
    const { ctx, db, businessId, byName } = await hallFixture();
    const lines = await buildLinesFromNeeds(ctx, businessId, byName);
    await setHeader(ctx, businessId, "C. Chief");
    await Actions.sendBitRequisition.handler(ctx, { businessId, lines });
    const state = await Actions.getBitState.handler(ctx, { businessId });
    const bandagesLine = (state.requisition?.lines ?? []).find(
      (l) => l.name === "Bandages",
    )!;
    const res = await Actions.checkOffBitRequisitionLine.handler(ctx, {
      lineId: bandagesLine.id,
      outcome: "received",
      qtyReceived: 5,
    });
    expect(res.ok).toBe(true);
    expect((await itemRow(db, byName.get("Bandages")!))?.onHand).toBe(25);
    const after = await Actions.getBitState.handler(ctx, { businessId });
    const line = (after.requisition?.lines ?? []).find(
      (l) => l.name === "Bandages",
    );
    expect(line?.status).toBe("received");
    expect(line?.qtyReceived).toBe(5);
    expect(line?.qtyOrdered).toBe(12);
  });
});

describe("approveBitRequisitionForm — the saved form", () => {
  test("the approved form is saved on the requisition, served back as a real PDF, and an edit re-sends the same number with replaced lines", async () => {
    const { ctx, businessId, byName } = await hallFixture();
    const before = await Actions.getBitSavedRequisitionFormInfo.handler(ctx, {
      businessId,
    });
    expect(before.exists).toBe(false);
    const lines = await buildLinesFromNeeds(ctx, businessId, byName);
    const approved = await Actions.approveBitRequisitionForm.handler(ctx, {
      businessId,
      division: "East Command",
      dutyOfficerName: "D. Officer",
      approverName: null,
      doSignaturePng: null,
      approverSignaturePng: null,
      lines,
    });
    expect(approved.ok).toBe(true);
    expect(approved.error).toBeNull();
    expect(approved.reqNo).toBe(expectedReqNo());
    expect(approved.pageCount).toBeGreaterThanOrEqual(1);
    // The saved-form info names the same requisition and count.
    const info = await Actions.getBitSavedRequisitionFormInfo.handler(ctx, {
      businessId,
    });
    expect(info.exists).toBe(true);
    expect(info.reqNo).toBe(approved.reqNo);
    expect(info.pageCount).toBe(approved.pageCount);
    expect(info.savedAt).not.toBeNull();
    // The download serves a real PDF document.
    const download = await Actions.downloadBitSavedRequisitionForm.handler(ctx, {
      businessId,
    });
    expect(download.ok).toBe(true);
    expect(download.pageCount).toBe(approved.pageCount);
    const bytes = Buffer.from(download.pdfBase64 ?? "", "base64");
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("%PDF");
    // The requisition itself carries the saved form + fill-out.
    let state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.requisition?.hasSavedForm).toBe(true);
    expect(state.requisition?.formFillout?.division).toBe("East Command");
    expect(state.requisition?.formFillout?.doName).toBe("D. Officer");
    // Editing the outstanding requisition re-sends the SAME
    // number with the edited line set — totals reconcile to the
    // edit, not the original send.
    const reqId = state.requisition!.id;
    const edited = await Actions.approveBitRequisitionForm.handler(ctx, {
      businessId,
      division: "East Command",
      dutyOfficerName: "D. Officer",
      approverName: null,
      editingRequisitionId: reqId,
      doSignaturePng: null,
      approverSignaturePng: null,
      lines: [
        {
          itemId: byName.get("Bandages")!,
          name: "Bandages",
          materialNo: "1001",
          qty: 10,
          unit: "boxes",
          category: "Medical",
          resubmittedFromLineId: null,
        },
      ],
    });
    expect(edited.ok).toBe(true);
    expect(edited.reqNo).toBe(approved.reqNo);
    state = await Actions.getBitState.handler(ctx, { businessId });
    expect(state.requisition?.id).toBe(reqId);
    expect(state.requisition?.lines.length).toBe(1);
    expect(
      (state.requisition?.lines ?? []).reduce((s, l) => s + l.qtyOrdered, 0),
    ).toBe(10);
  });
});
