import { envVar } from "../envVar";
import { decrypt } from "../crypto";
import { publicBaseUrl } from "../env";
import { DriveError, backoffMs, classifyDriveError, classifyTokenError, retryAfterMs, type DriveErrorKind } from "./errors";
import type { FileRef, RelayResult, ShopStorageCtx, StorageDriver } from "./types";

const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SESSION_PREFIX = "https://www.googleapis.com/upload/drive/";

/** Tunables; tests replace `sleep` so backoff doesn't slow them down. */
export const gdriveTuning = {
  timeoutMs: 10_000,
  relayTimeoutMs: 55_000,
  maxRetries: 3,
  sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
};

const tokenCache = new Map<string, { enc: string; token: string; exp: number }>();
/** shopId -> `${folderId}` verified usable until timestamp; avoids a folder GET on every upload. */
const folderOk = new Map<string, { folder: string; until: number }>();
const FOLDER_RECHECK_MS = 5 * 60_000;

export function clearGdriveCaches(shopId?: string): void {
  if (shopId) {
    tokenCache.delete(shopId);
    folderOk.delete(shopId);
  } else {
    tokenCache.clear();
    folderOk.clear();
  }
}

/** fetch with a hard timeout and retry/backoff on 429, 5xx and network errors. Returns the last response; throws DriveError("transient") on persistent network failure. */
async function gfetch(url: string, init: RequestInit, opts: { retries?: number; timeoutMs?: number } = {}): Promise<Response> {
  const retries = opts.retries ?? gdriveTuning.maxRetries;
  const timeoutMs = opts.timeoutMs ?? gdriveTuning.timeoutMs;
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      if (attempt >= retries) throw new DriveError("transient", "Google did not respond (network error or timeout)");
    }
    if (res) {
      if (res.status !== 429 && res.status < 500) return res;
      if (attempt >= retries) return res;
    }
    const wait = Math.max(backoffMs(attempt), retryAfterMs(res?.headers.get("retry-after") ?? null) ?? 0);
    await gdriveTuning.sleep(wait);
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Throw the right DriveError for a failed Drive API response. */
async function throwDrive(res: Response, what: string): Promise<never> {
  const body = await readJson(res);
  throw new DriveError(classifyDriveError(res.status, body), `${what} failed (${res.status})`, res.status);
}

function requireToken(shop: ShopStorageCtx): { refresh: string; enc: string } {
  if (!shop.googleRefreshTokenEnc) throw new DriveError("disconnected", "Google Drive is not connected");
  return { refresh: decrypt(shop.googleRefreshTokenEnc), enc: shop.googleRefreshTokenEnc };
}

function requireFolder(shop: ShopStorageCtx): string {
  if (!shop.driveFolderId) throw new DriveError("folder_missing", "No Drive folder yet");
  return shop.driveFolderId;
}

/** Mint (and cache per shop) an access token from the shop's refresh token. `invalid_grant` => DriveError("disconnected"). */
export async function accessToken(shop: ShopStorageCtx, opts: { fresh?: boolean; retries?: number } = {}): Promise<string> {
  const { refresh, enc } = requireToken(shop);
  const hit = tokenCache.get(shop.id);
  if (!opts.fresh && hit && hit.enc === enc && hit.exp > Date.now() + 60_000) return hit.token;
  const res = await gfetch(
    TOKEN_URL,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: envVar("GOOGLE_CLIENT_ID") ?? "",
        client_secret: envVar("GOOGLE_CLIENT_SECRET") ?? "",
        refresh_token: refresh,
        grant_type: "refresh_token",
      }),
    },
    { retries: opts.retries },
  );
  if (!res.ok) {
    const body = await readJson(res);
    throw new DriveError(classifyTokenError(res.status, body), `token refresh failed (${res.status})`, res.status);
  }
  const j = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache.set(shop.id, { enc, token: j.access_token, exp: Date.now() + j.expires_in * 1000 });
  return j.access_token;
}

/** Authorised Drive call. A 401 (stale cached token) refreshes the token once and retries. */
async function drive(shop: ShopStorageCtx, url: string, init: RequestInit = {}, opts: { retries?: number; timeoutMs?: number } = {}): Promise<Response> {
  for (let pass = 0; ; pass++) {
    const token = await accessToken(shop, { fresh: pass > 0, retries: opts.retries });
    const res = await gfetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` } }, opts);
    if (res.status === 401 && pass === 0) {
      tokenCache.delete(shop.id);
      continue;
    }
    // A 401 that survives a fresh token means Google no longer honours this grant.
    if (res.status === 401) throw new DriveError("disconnected", "Google rejected the access token", 401);
    return res;
  }
}

/** Throws folder_missing when the folder is gone or trashed. Cached for a few minutes. */
async function assertFolder(shop: ShopStorageCtx, opts: { retries?: number; force?: boolean } = {}): Promise<string> {
  const folder = requireFolder(shop);
  const hit = folderOk.get(shop.id);
  if (!opts.force && hit && hit.folder === folder && hit.until > Date.now()) return folder;
  const res = await drive(shop, `${DRIVE}/files/${encodeURIComponent(folder)}?fields=id,trashed,mimeType`, {}, { retries: opts.retries });
  if (res.status === 404) throw new DriveError("folder_missing", "Printbox folder not found", 404);
  if (!res.ok) await throwDrive(res, "folder lookup");
  const m = (await res.json()) as { trashed?: boolean };
  if (m.trashed) throw new DriveError("folder_missing", "Printbox folder is in the bin", 200);
  folderOk.set(shop.id, { folder, until: Date.now() + FOLDER_RECHECK_MS });
  return folder;
}

export const gdriveStorageDriver: StorageDriver = {
  async createUploadSession(shop, f: FileRef) {
    const folder = await assertFolder(shop);
    const res = await drive(shop, `${UPLOAD}/files?uploadType=resumable&fields=id`, {
      method: "POST",
      headers: {
        "content-type": "application/json; charset=UTF-8",
        "x-upload-content-type": "application/pdf",
        "x-upload-content-length": String(f.size),
        // Lets the browser PUT chunks to the session URI cross-origin.
        origin: publicBaseUrl(),
      },
      body: JSON.stringify({
        name: f.name,
        mimeType: "application/pdf",
        parents: [folder],
        appProperties: { fileRef: f.fileRef },
      }),
    });
    const loc = res.headers.get("location");
    if (!res.ok) {
      folderOk.delete(shop.id);
      await throwDrive(res, "upload session");
    }
    if (!loc) throw new DriveError("other", "Drive returned no upload location", res.status);
    return { uploadUrl: loc };
  },

  async verify(shop, id, f) {
    const folder = requireFolder(shop);
    const res = await drive(shop, `${DRIVE}/files/${encodeURIComponent(id)}?fields=id,size,mimeType,parents,trashed,appProperties`);
    if (res.status === 404) {
      folderOk.delete(shop.id); // make the next upload re-check (and self-heal) the folder
      return false;
    }
    if (!res.ok) await throwDrive(res, "verify");
    const m = (await res.json()) as {
      size?: string;
      mimeType?: string;
      parents?: string[];
      trashed?: boolean;
      appProperties?: Record<string, string>;
    };
    return (
      !m.trashed &&
      Number(m.size) === f.size &&
      m.mimeType === "application/pdf" &&
      (m.parents ?? []).includes(folder) &&
      m.appProperties?.fileRef === f.fileRef
    );
  },

  async delete(shop, id) {
    const res = await drive(shop, `${DRIVE}/files/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) await throwDrive(res, "delete");
  },

  async access(shop, _apiKey, id) {
    const token = await accessToken(shop);
    return { url: `${DRIVE}/files/${encodeURIComponent(id)}?alt=media`, authorization: `Bearer ${token}` };
  },

  async check(shop, opts = {}) {
    const retries = opts.quick ? 0 : undefined;
    await accessToken(shop, { fresh: true, retries }); // keeps the refresh token "in use" and detects invalid_grant
    await assertFolder(shop, { retries, force: true });
    // Quota is advisory: only a full account (usage >= limit) counts. Unlimited accounts report no limit.
    const res = await drive(shop, `${DRIVE}/about?fields=storageQuota`, {}, { retries });
    if (res.ok) {
      const q = ((await res.json()) as { storageQuota?: { limit?: string; usage?: string } }).storageQuota;
      if (q?.limit && q.usage && Number(q.usage) >= Number(q.limit)) throw new DriveError("drive_full", "Drive storage is full", 200);
    } else if (res.status !== 403 && res.status !== 404) {
      await throwDrive(res, "quota check");
    }
  },

  async createFolder(shop) {
    const res = await drive(shop, `${DRIVE}/files?fields=id`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Printbox", mimeType: "application/vnd.google-apps.folder" }),
    });
    if (!res.ok) await throwDrive(res, "folder creation");
    const id = ((await res.json()) as { id: string }).id;
    folderOk.set(shop.id, { folder: id, until: Date.now() + FOLDER_RECHECK_MS });
    return id;
  },

  async relayChunk(shop, uploadUrl, chunk): Promise<RelayResult> {
    if (!uploadUrl.startsWith(SESSION_PREFIX)) throw new DriveError("other", "Unexpected upload session URL");
    let res: Response;
    try {
      // Session URIs carry their own credentials; no Authorization header. One attempt: the browser retries chunks.
      res = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "content-range": chunk.contentRange, "content-type": "application/pdf" },
        body: new Uint8Array(chunk.body),
        signal: AbortSignal.timeout(gdriveTuning.relayTimeoutMs),
      });
    } catch {
      throw new DriveError("transient", "Google did not respond to the relayed chunk");
    }
    const text = await res.text();
    if (!res.ok && res.status !== 308) {
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        /* not json */
      }
      const kind: DriveErrorKind = classifyDriveError(res.status, body);
      if (kind === "drive_full") throw new DriveError(kind, "Drive storage is full", res.status);
    }
    return { status: res.status, range: res.headers.get("range"), text };
  },
};
