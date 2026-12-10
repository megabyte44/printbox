import { envVar } from "@/lib/envVar";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

async function open(): Promise<DB> {
  const url = envVar("DATABASE_URL");
  // Production never migrates on a request: `npm run db:migrate` runs at deploy time (DIRECT_URL).
  const migrate = process.env.NODE_ENV !== "production";
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { attachDatabasePool } = await import("@vercel/functions");
    // Supabase's transaction pooler (port 6543) does not support prepared statements (node-postgres only
    // prepares when a query has a `name`, which we never set), and serverless functions each hold their
    // own pool, so keep it tiny. Short timeouts + keepAlive: a Fluid-compute instance that is suspended
    // leaves dead sockets behind; fail fast (pg discards a client that errors) instead of hanging.
    const max = Math.max(1, Number(envVar("DB_POOL_MAX")) || 3);
    const pool = new Pool({
      connectionString: url,
      max,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 5_000,
      query_timeout: 10_000,
      statement_timeout: 10_000,
      keepAlive: true,
    });
    // An idle client erroring (e.g. the pooler closed the socket) must never crash the process.
    pool.on("error", (err) => console.error("[db] idle pool client error:", err.message));
    attachDatabasePool(pool);
    const db = drizzle(pool, { schema });
    if (migrate) await (await import("drizzle-orm/node-postgres/migrator")).migrate(db, { migrationsFolder });
    return db as unknown as DB;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const dir = process.env.NODE_ENV === "test" ? undefined : process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  if (dir) (await import("node:fs")).mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  if (migrate || process.env.NODE_ENV === "test") {
    await (await import("drizzle-orm/pglite/migrator")).migrate(db, { migrationsFolder });
  }
  return db as unknown as DB;
}

const g = globalThis as unknown as { __pqDb?: Promise<DB> };

/** Lazily opens (and in dev/test migrates) the database once per process. A failed open is not cached. */
export function getDb(): Promise<DB> {
  if (!g.__pqDb) {
    const p = open();
    p.catch(() => {
      if (g.__pqDb === p) g.__pqDb = undefined;
    });
    g.__pqDb = p;
  }
  return g.__pqDb;
}

/** Test helper: drop the cached connection so the next getDb() builds a fresh in-memory DB. */
export function resetDbForTests(): void {
  g.__pqDb = undefined;
}

export { schema };
