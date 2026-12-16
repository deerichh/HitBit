// Unit tests (Audit Fix #34, for the Fix #10 helper): the
// database-backed rate limiter behind the abuse-prone actions.
//
// Pins the helper's contract through the actions that use it:
// window counting (the limit-th attempt passes, the next is
// rejected), per-bucket scoping (one token's strikes never touch
// another token's bucket), rejected attempts recording NO event,
// window expiry (events older than the window stop counting and
// are pruned), the raw secret never appearing in a stored scope
// key, and the exact rejection message every throttled action
// returns. All against throwaway in-memory data.

import { describe, expect, test } from "bun:test";
import * as schema from "./schema";
import { Actions } from "./actions";
import { createTestContext } from "./testHarness";

const RATE_LIMIT_ERROR = "Too many attempts — wait a moment and try again.";
const INVALID_TOKEN_ERROR = "Invalid intake token.";

async function webhookAttempt(
  ctx: Parameters<typeof Actions.applyBitPosWebhookSale.handler>[0],
  token: string,
) {
  return await Actions.applyBitPosWebhookSale.handler(ctx, {
    token,
    transaction_id: null,
    lines: [{ sku: null, name: "Anything", qty: 1 }],
  });
}

describe("POS webhook — failed-token bucket", () => {
  test("15 wrong-token attempts are answered, the 16th is rate-limited, and another token keeps its own bucket", async () => {
    const { ctx, db } = await createTestContext();
    for (let i = 0; i < 15; i++) {
      const res = await webhookAttempt(ctx, "bogus-alpha");
      expect(res.error).toBe(INVALID_TOKEN_ERROR);
    }
    const sixteenth = await webhookAttempt(ctx, "bogus-alpha");
    expect(sixteenth.ok).toBe(false);
    expect(sixteenth.error).toBe(RATE_LIMIT_ERROR);
    expect(sixteenth.applied).toBe(0);
    // Per-bucket scoping: a different presented token is judged
    // on its own record, not alpha's.
    const other = await webhookAttempt(ctx, "bogus-beta");
    expect(other.error).toBe(INVALID_TOKEN_ERROR);
    // What the table holds proves the counting: the all-attempts
    // bucket recorded every attempt (16 alpha + 1 beta), the
    // failed-token bucket recorded only the answered failures
    // (15 alpha + 1 beta) — the rate-limited attempt added none.
    const events = await db.select().from(schema.rateLimitEvents);
    const byScope = new Map<string, number>();
    for (const e of events) {
      byScope.set(e.scopeKey, (byScope.get(e.scopeKey) ?? 0) + 1);
    }
    const failedCounts = [...byScope.entries()]
      .filter(([k]) => k.startsWith("pos-webhook:failed:"))
      .map(([, v]) => v)
      .sort((a, b) => a - b);
    expect(failedCounts).toEqual([1, 15]);
    const allCounts = [...byScope.entries()]
      .filter(([k]) => k.startsWith("pos-webhook:all:"))
      .map(([, v]) => v)
      .sort((a, b) => a - b);
    expect(allCounts).toEqual([1, 16]);
    // The raw token is never stored — scope keys carry only its hash.
    for (const key of byScope.keys()) {
      expect(key).not.toContain("bogus");
    }
  });
});

describe("invite-code join — fixed bucket", () => {
  test("10 bad codes are answered, the 11th is rate-limited", async () => {
    const { ctx, db } = await createTestContext();
    for (let i = 0; i < 10; i++) {
      const res = await Actions.joinBitByInviteCode.handler(ctx, {
        code: "NOPE-123",
      });
      expect(res.ok).toBe(false);
      expect(res.error).toContain("doesn't match a waiting invite");
    }
    const eleventh = await Actions.joinBitByInviteCode.handler(ctx, {
      code: "NOPE-123",
    });
    expect(eleventh.ok).toBe(false);
    expect(eleventh.error).toBe(RATE_LIMIT_ERROR);
    const events = await db.select().from(schema.rateLimitEvents);
    expect(events.length).toBe(10);
    expect(events.every((e) => e.scopeKey === "bit-join")).toBe(true);
  });

  test("events older than the window stop counting and are pruned on the next check", async () => {
    const { ctx, db } = await createTestContext();
    // Ten strikes from 20 minutes ago — outside the join
    // bucket's 15-minute window.
    const stale = Date.now() - 20 * 60 * 1000;
    for (let i = 0; i < 10; i++) {
      await db.insert(schema.rateLimitEvents).values({
        scopeKey: "bit-join",
        createdAt: stale,
      });
    }
    // The next attempt is judged on the window, not the stale
    // rows: it gets the ordinary refusal, not the rate limit.
    const res = await Actions.joinBitByInviteCode.handler(ctx, {
      code: "NOPE-123",
    });
    expect(res.error).toContain("doesn't match a waiting invite");
    // And the stale rows were pruned — only this attempt's fresh
    // event remains in the bucket.
    const events = await db.select().from(schema.rateLimitEvents);
    expect(events.length).toBe(1);
    expect(events[0]?.scopeKey).toBe("bit-join");
    expect(events[0]!.createdAt).toBeGreaterThan(stale);
  });
});
