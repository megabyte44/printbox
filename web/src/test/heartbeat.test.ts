import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import * as schema from "@/lib/db/schema";
import type { DB } from "@/lib/db";
import { touchLastSeen } from "@/lib/server/heartbeat";

async function fresh() {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return { client, db: db as unknown as DB };
}

describe("db safeguards", () => {
  it("migration 0005 applies cleanly on PGlite (no-op without a postgres role)", async () => {
    const { client } = await fresh();
    const r = await client.query<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations");
    expect(r.rows[0].n).toBeGreaterThanOrEqual(6);
    await client.close();
  });

  it("touchLastSeen updates shop and device rows, and is a no-op for unknown ids", async () => {
    const { client, db } = await fresh();
    const [s] = await db.insert(schema.shop).values({ name: "S", slug: "s" }).returning();
    const [d] = await db.insert(schema.device).values({ shopId: s.id, name: "d", apiKeyHash: "h" }).returning();
    const t = new Date("2026-01-01T00:00:00Z");
    await touchLastSeen(db, "shop", s.id, t);
    await touchLastSeen(db, "device", d.id, t);
    await touchLastSeen(db, "shop", "00000000-0000-0000-0000-000000000000", t);
    expect((await db.select().from(schema.shop).where(eq(schema.shop.id, s.id)))[0].lastSeenAt?.toISOString()).toBe(t.toISOString());
    expect((await db.select().from(schema.device).where(eq(schema.device.id, d.id)))[0].lastSeenAt?.toISOString()).toBe(t.toISOString());
    // PGlite is single-session, so a real cross-session lock cannot be simulated; SKIP LOCKED itself is
    // exercised (it parses and runs) and a lock held by this same transaction is still re-lockable.
    await db.transaction(async (tx) => {
      await tx.update(schema.shop).set({ name: "S2" }).where(eq(schema.shop.id, s.id));
      await touchLastSeen(tx as unknown as DB, "shop", s.id, new Date());
    });
    await client.close();
  });
});
