import { getDb } from "@/lib/db";
import { devShop, newDevShop } from "@/lib/server/accounts";
import { devLoginEnabled } from "@/lib/server/google";
import { fail, json } from "@/lib/server/http";
import { sameOrigin, sessionCookie } from "@/lib/server/session";

/** Local development / test only (see devLoginEnabled). `{ "fresh": true }` makes a brand-new test shop instead of reusing the shared one. */
export async function POST(req: Request) {
  if (!devLoginEnabled()) return fail("not_found", "Not found");
  if (!sameOrigin(req)) return fail("unauthorized", "Cross-site request blocked");
  const body = (await req.json().catch(() => null)) as { fresh?: unknown } | null;
  const db = await getDb();
  const shop = body?.fresh === true ? await newDevShop(db) : await devShop(db);
  return json({ ok: true, next: shop.setupComplete ? "/dashboard" : "/dashboard/setup" }, 200, { "set-cookie": sessionCookie(shop.id) });
}
