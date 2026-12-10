import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { getDb } from "@/lib/db";
import { storageDriver } from "@/lib/env";
import { fail } from "@/lib/server/http";
import { authenticateKey } from "@/lib/server/shops";
import { dataPath, readMeta } from "@/lib/storage/local";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  if (storageDriver() !== "local") return fail("not_found", "Not found");
  const a = await authenticateKey(await getDb(), req.headers.get("authorization"));
  if (!a) return fail("unauthorized", "Missing or invalid API key");
  const s = a.shop;

  const { id } = await params;
  const meta = await readMeta(id);
  if (!meta || !meta.complete || meta.shopId !== s.id) return fail("not_found", "File not found");
  const body = Readable.toWeb(createReadStream(dataPath(id))) as unknown as ReadableStream;
  return new Response(body, {
    headers: { "content-type": "application/pdf", "content-length": String(meta.size), "cache-control": "no-store" },
  });
}
