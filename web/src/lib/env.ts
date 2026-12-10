import { envVar } from "./envVar";
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILES = 10;
export const UPLOAD_TTL_MS = 30 * 60 * 1000;
export const HEARTBEAT_MS = 150_000;

export function publicBaseUrl(): string {
  return (envVar("PUBLIC_BASE_URL") ?? "http://localhost:3000").replace(/\/+$/, "");
}

export function storageDriver(): "local" | "gdrive" {
  return envVar("STORAGE_DRIVER") === "gdrive" ? "gdrive" : "local";
}

export type UploadMode = "auto" | "direct" | "relay";
/** UPLOAD_MODE: auto = browser tries Drive directly and falls back to the server relay; direct / relay force one path. */
export function uploadMode(): UploadMode {
  const m = envVar("UPLOAD_MODE");
  return m === "direct" || m === "relay" ? m : "auto";
}

/** Chunk size when uploading through our own API (Vercel request bodies are capped at 4.5 MB). */
export const RELAY_CHUNK_BYTES = 4 * 1024 * 1024;

export const RATE_LIMIT_CLIENT_PER_HOUR = 20;
export const RATE_LIMIT_IP_PER_HOUR = 60;

export const supportEmail = (): string | null => envVar("SUPPORT_EMAIL")?.trim() || null;
