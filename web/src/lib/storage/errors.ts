/**
 * Classification of Google OAuth / Drive failures and the retry policy around them. Pure (no I/O) so it is unit-tested.
 *
 * kinds:
 *  - disconnected   refresh token is dead (invalid_grant: revoked, expired, password change, 6 months idle)
 *  - drive_full     403 storageQuotaExceeded
 *  - folder_missing the Printbox folder is gone / trashed / no longer ours (404, appNotAuthorizedToFile)
 *  - rate_limited   429 or 403 rateLimitExceeded / userRateLimitExceeded: retry with backoff
 *  - transient      5xx or network error / timeout: retry with backoff
 *  - auth           401 on an API call: the cached access token is stale; refresh once
 *  - other          anything else (bad request, forbidden for another reason)
 */
export type DriveErrorKind = "disconnected" | "drive_full" | "folder_missing" | "rate_limited" | "transient" | "auth" | "other";

export type StorageStatus = "ok" | "disconnected" | "drive_full" | "error";

export class DriveError extends Error {
  constructor(readonly kind: DriveErrorKind, message: string, readonly httpStatus = 0) {
    super(message);
    this.name = "DriveError";
  }
}

export const isDriveError = (e: unknown): e is DriveError => e instanceof DriveError;

/** Reasons Google puts in `error.errors[].reason` (Drive v3) or `error.status` / `error.details[].reason`. */
export function driveReasons(body: unknown): string[] {
  const out: string[] = [];
  const err = (body as { error?: unknown } | null)?.error;
  if (err && typeof err === "object") {
    const e = err as { errors?: { reason?: unknown }[]; status?: unknown; details?: { reason?: unknown }[] };
    for (const x of e.errors ?? []) if (typeof x.reason === "string") out.push(x.reason);
    for (const x of e.details ?? []) if (typeof x.reason === "string") out.push(x.reason);
    if (typeof e.status === "string") out.push(e.status);
  }
  return out;
}

/** Token endpoint errors look like `{ "error": "invalid_grant", "error_description": "Token has been expired or revoked." }`. */
export function classifyTokenError(status: number, body: unknown): DriveErrorKind {
  const code = (body as { error?: unknown } | null)?.error;
  if (code === "invalid_grant") return "disconnected";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "transient";
  // invalid_client / unauthorized_client mean OUR configuration is wrong, not that the merchant did something.
  return "other";
}

export function classifyDriveError(status: number, body: unknown): DriveErrorKind {
  const reasons = driveReasons(body);
  const has = (...r: string[]) => reasons.some((x) => r.includes(x));
  if (has("storageQuotaExceeded")) return "drive_full";
  if (status === 429 || has("rateLimitExceeded", "userRateLimitExceeded", "RESOURCE_EXHAUSTED")) return "rate_limited";
  if (status >= 500) return "transient";
  if (status === 401) return "auth";
  if (status === 404 || has("notFound", "appNotAuthorizedToFile")) return "folder_missing";
  return "other";
}

export const isRetryable = (k: DriveErrorKind) => k === "rate_limited" || k === "transient";

/** Exponential backoff with jitter: ~0.5 s, 1 s, 2 s ... capped at 8 s. `rand` is injectable for tests. */
export function backoffMs(attempt: number, rand: () => number = Math.random, baseMs = 500, capMs = 8000): number {
  const exp = Math.min(capMs, baseMs * 2 ** attempt);
  return Math.round(exp / 2 + rand() * (exp / 2));
}

/** Parse a `Retry-After` header (seconds or HTTP date) into ms, capped so a request never hangs on it. */
export function retryAfterMs(header: string | null, now = Date.now(), capMs = 8000): number | null {
  if (!header) return null;
  const secs = Number(header);
  const ms = Number.isFinite(secs) ? secs * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, capMs) : null;
}

/** The status a shop gets after a failure of this kind. */
export function statusForFailure(kind: DriveErrorKind): StorageStatus {
  if (kind === "disconnected") return "disconnected";
  if (kind === "drive_full") return "drive_full";
  return "error";
}

const FIX = (base: string) => `${base}/dashboard/reconnect`;

/** What the merchant sees (API + dashboard). Plain English, one fix action. */
export function storageView(status: string, base: string): { status: string; message: string | null; fixUrl: string | null } {
  switch (status) {
    case "disconnected":
      return { status, message: "Printbox lost access to your Google Drive. Reconnect to keep taking orders.", fixUrl: FIX(base) };
    case "drive_full":
      return { status, message: "Your Google Drive is full, so students can't send files. Free up space in Google Drive, then tap Fix now.", fixUrl: FIX(base) };
    case "error":
      return { status, message: "Printbox can't reach your Google Drive right now. It keeps trying by itself. If this lasts, tap Fix now.", fixUrl: FIX(base) };
    default:
      return { status: "ok", message: null, fixUrl: null };
  }
}

/** What students see when a shop is closed because of storage. Never any technical detail. */
export const STUDENT_STORAGE_MESSAGE = "This shop can't take files right now. Please ask at the counter.";
