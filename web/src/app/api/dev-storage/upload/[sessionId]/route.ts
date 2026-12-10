import { storageDriver } from "@/lib/env";
import { fail } from "@/lib/server/http";
import { handleLocalUpload } from "@/lib/storage/local";

type Ctx = { params: Promise<{ sessionId: string }> };

/** Emulates Google Drive's resumable upload endpoint (dev/test only). */
export async function PUT(req: Request, { params }: Ctx) {
  if (storageDriver() !== "local") return fail("not_found", "Not found");
  const { sessionId } = await params;
  return handleLocalUpload(sessionId, req.headers.get("content-range"), async () => Buffer.from(await req.arrayBuffer()));
}
