// Test harness for the unit suites (Audit Fix #34).
//
// Builds a throwaway, fully-migrated database in memory and a
// Ctx whose db accessor returns it, so tests can call the real
// action handlers from actions.ts against isolated fixture data.
// Nothing here touches the app's live database: every test file
// creates its own in-memory client, applies the same drizzle
// migrations the app ships, and discards it at process exit.
//
// Determinism: fixtures are fixed literals. The only clock the
// code under test reads is the wall clock (req numbers, rate
// limits); tests assert shapes and relationships computed from
// that same clock rather than hard-coded timestamps.

import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { join } from "node:path";
import type { Ctx } from "@hatch/space-sdk";
import * as schema from "./schema";
import { Actions } from "./actions";

export type TestDb = LibSQLDatabase<typeof schema>;

export interface TestContext {
  ctx: Ctx;
  db: TestDb;
}

/** A fresh, empty, fully-migrated database plus the Ctx that
    serves it. Each call is independent — tests never share a
    database unless they deliberately pass one ctx around. */
export async function createTestContext(): Promise<TestContext> {
  const client = createClient({ url: ":memory:" });
  const db = drizzle(client, { schema });
  await migrate(db, {
    migrationsFolder: join(import.meta.dir, "../../drizzle"),
  });
  const blobStore = new Map<string, Uint8Array>();
  const ctx = {
    slug: "hitbit-unit-tests",
    invocationId: "unit-test",
    spaceDir: import.meta.dir,
    db: () => db,
    blobs: {
      put: async (key: string, data: Uint8Array) => {
        blobStore.set(key, data);
      },
      get: async (key: string) => blobStore.get(key) ?? null,
      getUrl: async (key: string) => `test-blob://${key}`,
      head: async (key: string) =>
        blobStore.has(key)
          ? { contentType: "application/octet-stream", size: blobStore.get(key)?.length ?? 0 }
          : null,
      delete: async (key: string) => {
        blobStore.delete(key);
      },
    },
    viewer: undefined,
    agent: {
      spawnTask: async () => {
        throw new Error("ctx.agent.spawnTask is not available in unit tests");
      },
      status: async () => {
        throw new Error("ctx.agent.status is not available in unit tests");
      },
    },
    inference: {
      complete: async () => {
        throw new Error("ctx.inference is not available in unit tests");
      },
    },
    tool: {},
    emit: () => {},
    invalidateQueries: () => {},
    executePrivileged: async () => {
      throw new Error("privileged contracts are not available in unit tests");
    },
  } as unknown as Ctx;
  return { ctx, db };
}

// ---- Shared BIT fixtures -------------------------------------------

export interface FixtureItem {
  name: string;
  category: string;
  onHand: number;
  unit: string;
  par: number;
  packSize?: number;
  supplier?: string | null;
  sku?: string | null;
  onList?: boolean;
}

/** Creates one business through the real setup action (the same
    path the wizard finishes through) and returns its id. */
export async function makeBusiness(
  ctx: Ctx,
  args: {
    businessType: string;
    name: string;
    categories: string[];
    freezers?: string[];
    items: FixtureItem[];
  },
): Promise<number> {
  const res = await Actions.completeBitSetup.handler(ctx, {
    businessType: args.businessType,
    customType: null,
    name: args.name,
    teamSize: null,
    shiftRotation: null,
    categories: args.categories,
    freezers: args.freezers ?? [],
    colors: {},
    items: args.items.map((it) => ({
      name: it.name,
      category: it.category,
      zone: it.category,
      onHand: it.onHand,
      unit: it.unit,
      par: it.par,
      packSize: it.packSize ?? 1,
      supplier: it.supplier ?? null,
      sku: it.sku ?? null,
      tags: [],
      onList: it.onList ?? true,
    })),
  });
  return res.businessId;
}

/** Reads one item row straight from the test database. */
export async function itemRow(db: TestDb, itemId: number) {
  const rows = await db
    .select()
    .from(schema.bitItems)
    .where(eq(schema.bitItems.id, itemId));
  return rows[0];
}
