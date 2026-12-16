// Integration tests (Audit Fix #35): the BIT employee connection
// flow, across components.
//
// One continuous story through the real action layer, the way it
// happens across two copies of the app sharing one database:
// the manager invites an employee → the employee redeems the
// code and THIS copy's identity and acting role link to their
// profile → the employee saves their own dated availability book
// (and is refused anyone else's) → the manager-side Connections
// summary reads the book back → the two locations link as sisters
// → a coverage request crosses to the sister location, is offered
// to the employee, and the employee's confirmation writes the
// shift-confirmation record BOTH managers' summaries read. All
// against a throwaway in-memory database.

import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { Actions } from "./actions";
import { createTestContext, makeBusiness } from "./testHarness";

const WEEK = "2026-12-14";
const AVAIL_DAYS = [
  { am: true, mid: true, eve: false },
  { am: true, mid: false, eve: false },
  { am: false, mid: true, eve: true },
  { am: false, mid: false, eve: false },
  { am: true, mid: true, eve: true },
  { am: false, mid: true, eve: false },
  { am: false, mid: false, eve: false },
];

describe("invite → join → availability → sister coverage confirmation", () => {
  test("the whole flow holds together end to end", async () => {
    const { ctx, db } = await createTestContext();
    const mainId = await makeBusiness(ctx, {
      businessType: "Ice Cream Shop",
      name: "Ed's Main Counter",
      categories: ["Tubs"],
      items: [
        { name: "Vanilla Tub", category: "Tubs", onHand: 10, unit: "tubs", par: 4 },
      ],
    });
    const sisterId = await makeBusiness(ctx, {
      businessType: "Ice Cream Shop",
      name: "Ed's Sister Counter",
      categories: ["Tubs"],
      items: [
        { name: "Choc Tub", category: "Tubs", onHand: 6, unit: "tubs", par: 4 },
      ],
    });

    // Before anything: this copy is the Primary, linked to no one.
    let me = await Actions.getBitEmployeeMe.handler(ctx, {});
    expect(me.role).toBe("primary");
    expect(me.linked).toBeNull();

    // 1) The sister location's manager invites Sam.
    const invite = await Actions.inviteBitEmployee.handler(ctx, {
      businessId: sisterId,
      name: "Sam Scooper",
      contact: "sam@example.com",
    });
    expect(invite.ok).toBe(true);
    expect(invite.id).not.toBeNull();
    expect(invite.inviteCode).not.toBeNull();
    const samId = invite.id!;
    // A second profile at the same location (for the own-book
    // refusal check below).
    const invite2 = await Actions.inviteBitEmployee.handler(ctx, {
      businessId: sisterId,
      name: "Pat Helper",
      contact: "pat@example.com",
    });
    expect(invite2.ok).toBe(true);

    // 2) The locations link as sisters: main asks with the
    // sister's link code, the sister approves.
    const sisterConn = await Actions.getBitConnections.handler(ctx, {
      businessId: sisterId,
      firstWeekStart: WEEK,
    });
    expect(sisterConn.linkCode).not.toBeNull();
    const linkReq = await Actions.requestBitLocationLink.handler(ctx, {
      businessId: mainId,
      code: sisterConn.linkCode!,
    });
    expect(linkReq).toEqual({
      ok: true,
      otherBusinessName: "Ed's Sister Counter",
      error: null,
    });
    let mainConn = await Actions.getBitConnections.handler(ctx, {
      businessId: mainId,
      firstWeekStart: WEEK,
    });
    expect(mainConn.links).toEqual([
      {
        id: expect.any(Number),
        otherBusinessId: sisterId,
        otherBusinessName: "Ed's Sister Counter",
        direction: "outgoing",
        status: "requested",
      },
    ]);
    const linkId = mainConn.links[0]!.id;
    const approved = await Actions.resolveBitLocationLink.handler(ctx, {
      businessId: sisterId,
      linkId,
      decision: "approve",
    });
    expect(approved).toEqual({ ok: true, error: null });

    // Coverage can't be offered before there's a request: main
    // asks the sister for a Counter shift, the sister offers Sam.
    const covReq = await Actions.createBitCoverageRequest.handler(ctx, {
      businessId: mainId,
      toBusinessId: sisterId,
      date: "2026-12-20",
      startTime: "12:00",
      endTime: "18:00",
      role: "Counter",
    });
    expect(covReq.ok).toBe(true);
    const coverageId = covReq.id!;
    const offered = await Actions.offerBitCoverage.handler(ctx, {
      businessId: sisterId,
      coverageId,
      employeeId: samId,
    });
    expect(offered).toEqual({ ok: true, error: null });

    // 3) Sam redeems the invite code on this copy: identity and
    // role link to Sam's profile at the sister location.
    const joined = await Actions.joinBitByInviteCode.handler(ctx, {
      code: invite.inviteCode!,
    });
    expect(joined).toEqual({
      ok: true,
      businessName: "Ed's Sister Counter",
      employeeName: "Sam Scooper",
      error: null,
    });
    me = await Actions.getBitEmployeeMe.handler(ctx, {});
    expect(me.role).toBe("connected");
    expect(me.linked).toEqual({
      businessId: sisterId,
      businessName: "Ed's Sister Counter",
      employeeId: samId,
      employeeName: "Sam Scooper",
    });
    expect(
      me.locations.some(
        (l) => l.employeeId === samId && l.status === "connected",
      ),
    ).toBe(true);
    // The spent code no longer matches a waiting invite.
    const rejoined = await Actions.joinBitByInviteCode.handler(ctx, {
      code: invite.inviteCode!,
    });
    expect(rejoined.ok).toBe(false);
    expect(rejoined.error).toContain("doesn't match a waiting invite");

    // 4) Sam saves their own availability book — allowed — and is
    // refused Pat's.
    const ownSave = await Actions.saveBitAvailabilityBook.handler(ctx, {
      businessId: sisterId,
      employeeId: samId,
      weeks: [{ weekStart: WEEK, days: AVAIL_DAYS }],
    });
    expect(ownSave).toEqual({ ok: true, error: null });
    const otherSave = await Actions.saveBitAvailabilityBook.handler(ctx, {
      businessId: sisterId,
      employeeId: invite2.id!,
      weeks: [{ weekStart: WEEK, days: AVAIL_DAYS }],
    });
    expect(otherSave.ok).toBe(false);
    expect(otherSave.error).toBe("You can only save your own availability.");

    // The book reads back exactly as saved; the unset week after
    // it reads 'not set yet' (null), not time off.
    const book = await Actions.getBitAvailabilityBook.handler(ctx, {
      businessId: sisterId,
      employeeId: samId,
      firstWeekStart: WEEK,
    });
    expect(book.weeks.length).toBe(8);
    expect(book.weeks[0]?.weekStart).toBe(WEEK);
    expect(book.weeks[0]?.days).toEqual(AVAIL_DAYS);
    expect(book.weeks[1]?.days).toBeNull();

    // 5) The manager-side Connections summary reads the same
    // book: one week set for Sam inside the window, none for Pat.
    const summary = await Actions.getBitConnections.handler(ctx, {
      businessId: sisterId,
      firstWeekStart: WEEK,
    });
    expect(summary.availability).toEqual([
      { employeeId: samId, weeksSet: 1, furthestWeekStart: WEEK },
    ]);
    // …and shows the link as linked, from the sister's side.
    expect(summary.links).toEqual([
      {
        id: linkId,
        otherBusinessId: mainId,
        otherBusinessName: "Ed's Main Counter",
        direction: "incoming",
        status: "linked",
      },
    ]);

    // 6) Sam confirms the offered coverage shift. The
    // confirmation IS the acceptance — no manager approval.
    const confirmed = await Actions.respondBitCoverage.handler(ctx, {
      coverageId,
      decision: "accept",
    });
    expect(confirmed.ok).toBe(true);
    expect(confirmed.error).toBeNull();
    expect(confirmed.confirmedAt).not.toBeNull();
    const confirmedAt = confirmed.confirmedAt ?? "";

    // The confirmation record is on file, exactly as confirmed.
    const confRows = await db.select().from(schema.bitShiftConfirmations);
    expect(confRows.length).toBe(1);
    expect(confRows[0]).toMatchObject({
      businessId: sisterId,
      coverageId,
      employeeId: samId,
      employeeName: "Sam Scooper",
      locationBusinessId: mainId,
      locationBusinessName: "Ed's Main Counter",
      date: "2026-12-20",
      startTime: "12:00",
      endTime: "18:00",
      role: "Counter",
    });
    expect(confRows[0]?.confirmedAt.toISOString()).toBe(confirmedAt);

    // Both managers' summaries read the same covered request and
    // the sister's summary carries the confirmation log entry.
    const sisterAfter = await Actions.getBitConnections.handler(ctx, {
      businessId: sisterId,
      firstWeekStart: WEEK,
    });
    const covIn = sisterAfter.coverage.find((c) => c.id === coverageId);
    expect(covIn?.direction).toBe("incoming");
    expect(covIn?.status).toBe("covered");
    expect(covIn?.offeredEmployeeId).toBe(samId);
    expect(covIn?.confirmedAt).toBe(confirmedAt);
    expect(sisterAfter.confirmations.length).toBe(1);
    expect(sisterAfter.confirmations[0]).toMatchObject({
      coverageId,
      employeeId: samId,
      employeeName: "Sam Scooper",
      locationBusinessName: "Ed's Main Counter",
      date: "2026-12-20",
      startTime: "12:00",
      endTime: "18:00",
      role: "Counter",
      confirmedAt,
    });
    const mainAfter = await Actions.getBitConnections.handler(ctx, {
      businessId: mainId,
      firstWeekStart: WEEK,
    });
    const covOut = mainAfter.coverage.find((c) => c.id === coverageId);
    expect(covOut?.direction).toBe("outgoing");
    expect(covOut?.status).toBe("covered");
    expect(covOut?.confirmedAt).toBe(confirmedAt);

    // A second answer to the settled offer is refused and logs
    // nothing new.
    const again = await Actions.respondBitCoverage.handler(ctx, {
      coverageId,
      decision: "accept",
    });
    expect(again.ok).toBe(false);
    const confRowsAfter = await db
      .select()
      .from(schema.bitShiftConfirmations)
      .where(eq(schema.bitShiftConfirmations.coverageId, coverageId));
    expect(confRowsAfter.length).toBe(1);
  });
});
