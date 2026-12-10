import { describe, expect, it } from "vitest";
import { backoffMs, classifyDriveError, classifyTokenError, retryAfterMs, statusForFailure, storageView } from "./errors";

const driveBody = (reason: string, status?: string) => ({ error: { code: 403, message: "x", errors: [{ reason, domain: "usageLimits" }], ...(status && { status }) } });

describe("classifyTokenError", () => {
  it("invalid_grant means disconnected, whatever the status", () => {
    expect(classifyTokenError(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." })).toBe("disconnected");
    expect(classifyTokenError(401, { error: "invalid_grant" })).toBe("disconnected");
  });
  it("5xx and 429 are retryable, misconfiguration is not a merchant problem", () => {
    expect(classifyTokenError(503, null)).toBe("transient");
    expect(classifyTokenError(429, {})).toBe("rate_limited");
    expect(classifyTokenError(401, { error: "invalid_client" })).toBe("other");
  });
});

describe("classifyDriveError", () => {
  it("storageQuotaExceeded -> drive_full", () => {
    expect(classifyDriveError(403, driveBody("storageQuotaExceeded"))).toBe("drive_full");
  });
  it("rate limits (403 reasons and 429) are retryable, not a quota problem", () => {
    expect(classifyDriveError(403, driveBody("userRateLimitExceeded"))).toBe("rate_limited");
    expect(classifyDriveError(403, driveBody("rateLimitExceeded"))).toBe("rate_limited");
    expect(classifyDriveError(429, null)).toBe("rate_limited");
  });
  it("404 and appNotAuthorizedToFile -> folder_missing", () => {
    expect(classifyDriveError(404, { error: { code: 404, errors: [{ reason: "notFound" }] } })).toBe("folder_missing");
    expect(classifyDriveError(403, driveBody("appNotAuthorizedToFile"))).toBe("folder_missing");
  });
  it("5xx -> transient, 401 -> auth, anything else -> other", () => {
    expect(classifyDriveError(500, null)).toBe("transient");
    expect(classifyDriveError(503, "<html>")).toBe("transient");
    expect(classifyDriveError(401, {})).toBe("auth");
    expect(classifyDriveError(400, { error: { errors: [{ reason: "badRequest" }] } })).toBe("other");
    expect(classifyDriveError(403, driveBody("insufficientFilePermissions"))).toBe("other");
  });
  it("reads reasons from the newer details[] / status format too", () => {
    expect(classifyDriveError(403, { error: { code: 403, status: "PERMISSION_DENIED", details: [{ reason: "storageQuotaExceeded" }] } })).toBe("drive_full");
    expect(classifyDriveError(429, { error: { status: "RESOURCE_EXHAUSTED" } })).toBe("rate_limited");
  });
});

describe("status mapping and messages", () => {
  it("maps failures to storage statuses", () => {
    expect(statusForFailure("disconnected")).toBe("disconnected");
    expect(statusForFailure("drive_full")).toBe("drive_full");
    expect(statusForFailure("transient")).toBe("error");
    expect(statusForFailure("rate_limited")).toBe("error");
  });
  it("ok has no message; problems carry a message and the reconnect fixUrl", () => {
    expect(storageView("ok", "https://x.test")).toEqual({ status: "ok", message: null, fixUrl: null });
    const v = storageView("disconnected", "https://x.test");
    expect(v.message).toBe("Printbox lost access to your Google Drive. Reconnect to keep taking orders.");
    expect(v.fixUrl).toBe("https://x.test/dashboard/reconnect");
    expect(storageView("drive_full", "https://x.test").message).toMatch(/full/);
    expect(storageView("error", "https://x.test").fixUrl).toBe("https://x.test/dashboard/reconnect");
  });
});

describe("backoff", () => {
  it("grows exponentially with jitter inside [exp/2, exp] and is capped", () => {
    const lo = () => 0;
    const hi = () => 0.999999;
    expect(backoffMs(0, lo)).toBe(250);
    expect(backoffMs(0, hi)).toBeLessThanOrEqual(500);
    expect(backoffMs(1, lo)).toBe(500);
    expect(backoffMs(2, lo)).toBe(1000);
    expect(backoffMs(10, hi)).toBeLessThanOrEqual(8000);
    expect(backoffMs(10, lo)).toBe(4000);
  });
  it("Retry-After in seconds or as a date, capped", () => {
    expect(retryAfterMs("2")).toBe(2000);
    expect(retryAfterMs("120")).toBe(8000);
    expect(retryAfterMs(null)).toBeNull();
    expect(retryAfterMs("garbage")).toBeNull();
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(retryAfterMs("Thu, 01 Jan 2026 00:00:03 GMT", now)).toBe(3000);
  });
});
