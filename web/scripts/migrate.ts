import path from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

// Inlined (not imported from src/) so this script stays a plain standalone entry point.
function envVar(name: string): string | undefined {
  return process.env["PB_" + name] || process.env[name] || undefined;
}

async function main(): Promise<void> {
  // Vercel preview builds must never touch the production database.
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production" && !process.env.FORCE_MIGRATE) {
    console.log(`skipping migrations on VERCEL_ENV=${process.env.VERCEL_ENV} (set FORCE_MIGRATE=1 to override)`);
    process.exit(0);
  }
  // Migrations use the DIRECT (or session-pooler, port 5432) connection: the transaction pooler (6543) can't run DDL reliably.
  const url = envVar("DIRECT_URL") || envVar("DATABASE_URL");
  if (!url) {
    console.error("DIRECT_URL (or DATABASE_URL) is required to run migrations");
    process.exit(1);
  }
  const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 30 });
  try {
    await migrate(drizzle(sql), { migrationsFolder: path.join(process.cwd(), "drizzle") });
    console.log("migrations applied");
  } catch (e) {
    console.error("migration failed:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}

void main();
