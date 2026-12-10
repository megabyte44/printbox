export interface ApiError {
  error: string;
  message: string;
}

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.json !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => null)) as (T & Partial<ApiError>) | null;
  if (!res.ok) {
    const e = new Error(data?.message ?? `Request failed (${res.status})`) as Error & { code?: string };
    e.code = data?.error;
    throw e;
  }
  return data as T;
}
