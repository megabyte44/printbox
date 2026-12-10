import type { z } from "zod";

export type ErrorCode =
  | "not_found" | "shop_closed" | "shop_paused" | "invalid_input" | "too_large"
  | "blocked" | "expired" | "unauthorized" | "conflict" | "rate_limited";

const STATUS: Record<ErrorCode, number> = {
  not_found: 404, shop_closed: 409, shop_paused: 409, invalid_input: 400, too_large: 413,
  blocked: 403, expired: 410, unauthorized: 401, conflict: 409, rate_limited: 429,
};

export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  const h = new Headers({ "cache-control": "no-store" });
  new Headers(headers).forEach((v, k) => k !== "set-cookie" && h.set(k, v));
  for (const c of new Headers(headers).getSetCookie()) h.append("set-cookie", c);
  return Response.json(body, { status, headers: h });
}

export function fail(code: ErrorCode, message: string, headers?: HeadersInit): Response {
  return json({ error: code, message }, STATUS[code], headers);
}

/** Parse the JSON body with a zod schema; returns the data or a ready 400 response. */
export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S> | Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail("invalid_input", "Request body must be valid JSON");
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    return fail("invalid_input", `${i.path.join(".") || "body"}: ${i.message}`);
  }
  return r.data;
}

export const isResponse = (x: unknown): x is Response => x instanceof Response;

export function parseCookie(req: Request, name: string): string | null {
  const h = req.headers.get("cookie");
  if (!h) return null;
  for (const part of h.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
