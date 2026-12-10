export const CHUNK_SIZE = 8 * 1024 * 1024; // multiple of 256 KiB
export const RELAY_CHUNK_SIZE = 4 * 1024 * 1024; // via our own API (Vercel body limit 4.5 MB); also a multiple of 256 KiB
const MAX_TRIES = 8;

interface PutResult {
  status: number;
  range: string | null;
  text: string;
}

class UploadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function put(url: string, body: Blob | null, contentRange: string, onProgress?: (loaded: number) => void, signal?: AbortSignal): Promise<PutResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Range", contentRange);
    if (onProgress) xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => resolve({ status: xhr.status, range: xhr.getResponseHeader("Range"), text: xhr.responseText });
    xhr.onerror = () => resolve({ status: 0, range: null, text: "" });
    xhr.ontimeout = () => resolve({ status: 0, range: null, text: "" });
    xhr.onabort = () => reject(new UploadError("Upload cancelled", -1));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

/** `Range: bytes=0-N` -> next offset N+1; absent -> 0. */
export function nextOffset(range: string | null): number {
  const m = range ? /bytes=0-(\d+)/.exec(range) : null;
  return m ? Number(m[1]) + 1 : 0;
}

/** Once a browser has had to fall back to the relay, later files in this tab go straight to it. */
let relayPreferred = false;
export const resetRelayPreference = () => {
  relayPreferred = false;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function idFrom(text: string): string {
  try {
    const id = (JSON.parse(text) as { id?: unknown }).id;
    if (typeof id === "string" && id) return id;
  } catch {
    /* fall through */
  }
  throw new UploadError("Upload finished but the server returned no file id", 200);
}

/**
 * Resumable chunked upload (Google Drive protocol). Returns the storage file id.
 * On network errors / 5xx: backs off 1,2,4,8,16 s (max 8 tries), asks the server for its offset, and resumes.
 */
export async function uploadResumable(
  directUrl: string,
  file: File,
  opts: {
    onProgress?: (loaded: number) => void;
    signal?: AbortSignal;
    resume?: boolean;
    onConnection?: (ok: boolean) => void;
    /** Same-origin relay endpoint and the server's UPLOAD_MODE. auto = direct first, relay if Drive is unreachable from this browser. */
    relayUrl?: string;
    mode?: "auto" | "direct" | "relay";
  } = {},
): Promise<string> {
  const total = file.size;
  const mode = opts.relayUrl ? (opts.mode ?? "auto") : "direct";
  let usingRelay = mode === "relay" || (mode === "auto" && relayPreferred);
  let url = usingRelay ? opts.relayUrl! : directUrl;
  let offset = 0;
  let tries = 0;
  let needQuery = opts.resume === true || usingRelay;
  let heardFromDrive = false;

  for (;;) {
    let r: PutResult;
    if (needQuery) {
      r = await put(url, null, `bytes */${total}`, undefined, opts.signal);
    } else {
      const end = Math.min(offset + (usingRelay ? RELAY_CHUNK_SIZE : CHUNK_SIZE), total);
      r = await put(
        url,
        file.slice(offset, end),
        `bytes ${offset}-${end - 1}/${total}`,
        (loaded) => opts.onProgress?.(offset + loaded),
        opts.signal,
      );
    }

    if (!usingRelay && r.status !== 0) heardFromDrive = true;
    // Auto-detection: the very first request to Drive failed at the network level (typically CORS or a blocked host) while
    // our own API is reachable (answers an offset query) -> continue through the relay, from whatever offset Drive has.
    if (r.status === 0 && !usingRelay && mode === "auto" && !heardFromDrive && offset === 0 && opts.relayUrl) {
      const probe = await put(opts.relayUrl, null, `bytes */${total}`, undefined, opts.signal);
      if (probe.status === 308 || probe.status === 200 || probe.status === 201) {
        usingRelay = true;
        relayPreferred = true;
        url = opts.relayUrl;
        tries = 0;
        if (probe.status !== 308) {
          opts.onProgress?.(total);
          return idFrom(probe.text);
        }
        offset = nextOffset(probe.range);
        needQuery = false;
        opts.onConnection?.(true);
        continue;
      }
    }

    if (r.status !== 0 && r.status < 500) opts.onConnection?.(true);
    if (r.status === 200 || r.status === 201) {
      opts.onProgress?.(total);
      return idFrom(r.text);
    }
    if (r.status === 308) {
      offset = nextOffset(r.range);
      needQuery = false;
      tries = 0;
      opts.onProgress?.(offset);
      continue;
    }
    if (r.status === 0 || r.status >= 500) {
      if (++tries >= MAX_TRIES) throw new UploadError("Network problem: upload could not be resumed", r.status);
      opts.onConnection?.(false);
      await sleep(Math.min(2 ** (tries - 1), 16) * 1000);
      needQuery = true;
      continue;
    }
    let message = `Upload failed (${r.status})`;
    try {
      message = (JSON.parse(r.text) as { message?: string }).message ?? message;
    } catch {
      /* keep default */
    }
    throw new UploadError(message, r.status);
  }
}
