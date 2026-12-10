import { storageDriver } from "@/lib/env";
import { isResponse, json } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";
import { storageOf } from "@/lib/server/shops";
import { checkShopStorage } from "@/lib/server/storageOps";

/** "Check again": re-run the storage health probe now (e.g. after freeing Drive space). */
export async function POST(req: Request) {
  const auth = await requireSession(req);
  if (isResponse(auth)) return auth;
  if (storageDriver() === "gdrive") await checkShopStorage(auth.db, auth.shop);
  return json({ ok: true, storage: storageOf(auth.shop) });
}
