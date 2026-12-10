/** localStorage helpers that never throw (private windows, blocked storage, SSR). */
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

const NAME_KEY = "printbox.name";
export const getSavedName = () => read(NAME_KEY) ?? "";
export const saveName = (n: string) => write(NAME_KEY, n);

export interface RecentOrder {
  statusKey: string;
  token: string;
  shopName: string;
  at: number;
}
const ORDERS_KEY = "printbox.orders";
const MAX_ORDERS = 8;
const DAY = 24 * 3600 * 1000;

export function getRecentOrders(): RecentOrder[] {
  try {
    const raw = JSON.parse(read(ORDERS_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((o): o is RecentOrder => !!o && typeof o.statusKey === "string" && typeof o.token === "string" && typeof o.at === "number")
      .filter((o) => Date.now() - o.at < 2 * DAY);
  } catch {
    return [];
  }
}

export function rememberOrder(o: Omit<RecentOrder, "at">) {
  const rest = getRecentOrders().filter((x) => x.statusKey !== o.statusKey);
  write(ORDERS_KEY, JSON.stringify([{ ...o, at: Date.now() }, ...rest].slice(0, MAX_ORDERS)));
}
