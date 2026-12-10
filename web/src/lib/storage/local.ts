import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { MAX_FILE_BYTES, UPLOAD_TTL_MS, publicBaseUrl } from "../env";
import { fail, json } from "../server/http";
import type { FileRef, RelayResult, ShopStorageCtx, StorageDriver } from "./types";

const ID_RE = /^[0-9a-f-]{36}$/;

export interface LocalMeta {
  shopId: string;
  fileRef: string;
  name: string;
  size: number;
  expiresAt: number;
  received: number;
  complete: boolean;
}

export function baseDir(): string {
  return process.env.LOCAL_STORAGE_DIR ?? path.join(process.cwd(), ".data", "files");
}
const metaPath = (id: string) => path.join(baseDir(), `${id}.json`);
export const dataPath = (id: string) => path.join(baseDir(), `${id}.bin`);
export const isValidId = (id: string) => ID_RE.test(id);

export async function readMeta(id: string): Promise<LocalMeta | null> {
  if (!isValidId(id)) return null;
  try {
    return JSON.parse(await fs.readFile(metaPath(id), "utf8")) as LocalMeta;
  } catch {
    return null;
  }
}

export async function writeMeta(id: string, meta: LocalMeta): Promise<void> {
  await fs.writeFile(metaPath(id), JSON.stringify(meta));
}

function progress(received: number): Response {
  const headers: Record<string, string> = { "cache-control": "no-store" };
  if (received > 0) headers.range = `bytes=0-${received - 1}`;
  return new Response(null, { status: 308, headers });
}

/** Emulates Google Drive's resumable upload endpoint. Shared by the dev-storage route and the relay. */
export async function handleLocalUpload(sessionId: string, contentRange: string | null, readBody: () => Promise<Buffer>): Promise<Response> {
  const meta = await readMeta(sessionId);
  if (!meta) return fail("not_found", "Upload session not found");
  if (Date.now() > meta.expiresAt) return fail("expired", "Upload session expired");

  const cr = /^bytes (?:\*|(\d+)-(\d+))\/(\d+)$/.exec(contentRange ?? "");
  if (!cr) return fail("invalid_input", "Invalid Content-Range");
  const total = Number(cr[3]);
  if (total !== meta.size || total > MAX_FILE_BYTES) return fail("invalid_input", "Size does not match the upload session");

  const done = () => json({ id: sessionId, name: meta.name, mimeType: "application/pdf", size: String(meta.size) }, 200);
  if (meta.complete) return done();

  if (cr[1] === undefined) {
    // Offset query: `bytes */total`
    return meta.received === total ? done() : progress(meta.received);
  }

  const start = Number(cr[1]);
  const end = Number(cr[2]);
  if (end < start || end >= total) return fail("invalid_input", "Invalid Content-Range");
  // Client is behind/ahead of the server: tell it where to resume.
  if (start !== meta.received) return progress(meta.received);

  const chunk = await readBody();
  if (chunk.length !== end - start + 1) return fail("invalid_input", "Body length does not match Content-Range");
  await fs.appendFile(dataPath(sessionId), chunk);
  meta.received += chunk.length;

  if (meta.received < total) {
    await writeMeta(sessionId, meta);
    return progress(meta.received);
  }
  const fh = await fs.open(dataPath(sessionId), "r");
  const magic = Buffer.alloc(4);
  await fh.read(magic, 0, 4, 0);
  await fh.close();
  if (magic.toString("latin1") !== "%PDF") {
    await fs.rm(dataPath(sessionId), { force: true });
    meta.received = 0;
    await writeMeta(sessionId, meta);
    return fail("invalid_input", "File is not a PDF");
  }
  meta.complete = true;
  await writeMeta(sessionId, meta);
  return done();
}

const LOCAL_SESSION = /\/api\/dev-storage\/upload\/([0-9a-f-]{36})$/;

/** Local dev driver. The session id doubles as the stored file id. */
export const localStorageDriver: StorageDriver = {
  async createUploadSession(shop: ShopStorageCtx, f: FileRef) {
    await fs.mkdir(baseDir(), { recursive: true });
    const id = randomUUID();
    await writeMeta(id, {
      shopId: shop.id,
      fileRef: f.fileRef,
      name: f.name,
      size: f.size,
      expiresAt: Date.now() + UPLOAD_TTL_MS,
      received: 0,
      complete: false,
    });
    await fs.writeFile(dataPath(id), "");
    return { uploadUrl: `${publicBaseUrl()}/api/dev-storage/upload/${id}` };
  },

  async verify(shop, id, f) {
    const meta = await readMeta(id);
    if (!meta || !meta.complete || meta.shopId !== shop.id || meta.fileRef !== f.fileRef) return false;
    try {
      const st = await fs.stat(dataPath(id));
      return st.size === f.size && meta.size === f.size;
    } catch {
      return false;
    }
  },

  async delete(_shop, id) {
    if (!isValidId(id)) return;
    await fs.rm(dataPath(id), { force: true });
    await fs.rm(metaPath(id), { force: true });
  },

  async access(_shop, apiKey, id) {
    return { url: `${publicBaseUrl()}/api/dev-storage/files/${id}`, authorization: `Bearer ${apiKey}` };
  },

  async check() {
    /* nothing to verify locally */
  },

  async createFolder() {
    return "local";
  },

  async relayChunk(_shop, uploadUrl, chunk): Promise<RelayResult> {
    const m = LOCAL_SESSION.exec(uploadUrl);
    if (!m) return { status: 400, range: null, text: JSON.stringify({ error: "invalid_input", message: "Bad session" }) };
    const res = await handleLocalUpload(m[1], chunk.contentRange, async () => chunk.body);
    return { status: res.status, range: res.headers.get("range"), text: await res.text() };
  },
};
