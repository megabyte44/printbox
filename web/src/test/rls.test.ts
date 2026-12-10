import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";

describe("row level security", () => {
  it("every table in schema public has RLS enabled after migrations", async () => {
    const client = new PGlite();
    await migrate(drizzle(client), { migrationsFolder: path.join(process.cwd(), "drizzle") });
    const r = await client.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname`,
    );
    expect(r.rows.length).toBeGreaterThanOrEqual(7);
    expect(r.rows.filter((t) => !t.relrowsecurity).map((t) => t.relname)).toEqual([]);
    await client.close();
  });
});
