/**
 * One structured JSON log line per request for the hot routes: route name, status, total ms, db ok/fail.
 * `dbOk` is false when the handler threw (the error is rethrown so Next still returns a 500).
 */
export function withMetrics<A extends unknown[]>(route: string, handler: (req: Request, ...rest: A) => Promise<Response>) {
  return async (req: Request, ...rest: A): Promise<Response> => {
    const t0 = Date.now();
    const line = (status: number, dbOk: boolean) => console.log(JSON.stringify({ evt: "req", route, status, ms: Date.now() - t0, dbOk }));
    try {
      const res = await handler(req, ...rest);
      line(res.status, true);
      return res;
    } catch (e) {
      line(500, false);
      throw e;
    }
  };
}
