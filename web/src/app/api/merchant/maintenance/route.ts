import { isResponse, json } from "@/lib/server/http";
import { runMaintenance } from "@/lib/server/maintenance";
import { withMetrics } from "@/lib/server/metrics";
import { requireMerchant } from "@/lib/server/shops";

export const maxDuration = 60;

/** The merchant app triggers housekeeping for its own shop (expiry, purge, delete retries, storage check). Idempotent. */
async function handle(req: Request) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  return json(await runMaintenance(auth.db, { shopId: auth.shop.id }));
}

export const POST = withMetrics("merchant.maintenance", handle);
