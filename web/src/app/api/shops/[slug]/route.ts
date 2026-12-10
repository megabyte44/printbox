import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { withMetrics } from "@/lib/server/metrics";
import { fail, json } from "@/lib/server/http";
import { STUDENT_STORAGE_MESSAGE } from "@/lib/storage/errors";
import { effectiveStatus, job, pricesOf, shop, shopOnlineSql } from "@/lib/server/shops";

type Ctx = { params: Promise<{ slug: string }> };

async function handle(_req: Request, { params }: Ctx) {
  const { slug } = await params;
  const db = await getDb();
  // Shop + queue length in one statement.
  const [row] = await db
    .select({
      shop,
      online: shopOnlineSql(),
      n: sql<number>`(select count(*)::int from ${job} where "job"."shop_id" = "shop"."id" and "job"."status" in ('uploaded', 'printing'))`,
    })
    .from(shop)
    .where(eq(shop.slug, slug))
    .limit(1);
  if (!row) return fail("not_found", "Shop not found");
  const s = row.shop;
  return json({
    name: s.name,
    status: effectiveStatus(s),
    online: row.online === true,
    queueLength: row.n ?? 0,
    prices: pricesOf(s),
    ...(s.storageStatus !== "ok" && { message: STUDENT_STORAGE_MESSAGE }),
  });
}

export const GET = withMetrics("shops.get", handle);
