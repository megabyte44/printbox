import { and, eq, isNull } from "drizzle-orm";
import { schema } from "@/lib/db";
import { fail, isResponse, json } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";
import { uuidSchema } from "@/lib/validation";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSession(req);
  if (isResponse(auth)) return auth;
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return fail("not_found", "Computer not found");
  const { device } = schema;
  const rows = await auth.db
    .update(device)
    .set({ revokedAt: new Date() })
    .where(and(eq(device.id, id), eq(device.shopId, auth.shop.id), isNull(device.revokedAt)))
    .returning({ id: device.id });
  if (rows.length === 0) return fail("not_found", "Computer not found");
  return json({ ok: true });
}
