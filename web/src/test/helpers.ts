export const BASE = "http://localhost:3000";
export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function pdf(size: number): Buffer {
  const out = Buffer.alloc(size, 0x20);
  Buffer.from("%PDF-1.4\n% test file\n").copy(out);
  return out;
}

export async function call(
  handler: (r: Request, c: never) => Promise<Response>,
  method: string,
  url: string,
  opts: { body?: unknown; headers?: Record<string, string>; params?: Record<string, string>; raw?: Buffer } = {},
) {
  const init: RequestInit = { method, headers: { ...(opts.headers ?? {}) } };
  if (opts.raw) init.body = new Uint8Array(opts.raw);
  else if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    (init.headers as Record<string, string>)["content-type"] = "application/json";
  }
  const res = await handler(new Request(`${BASE}${url.startsWith("/") ? url : "/" + url}`, init), { params: Promise.resolve(opts.params ?? {}) } as never);
  const text = await res.text();
  let body: Json = {};
  try {
    body = JSON.parse(text);
  } catch {
    /* empty / non-json */
  }
  return { res, status: res.status, body, text };
}
