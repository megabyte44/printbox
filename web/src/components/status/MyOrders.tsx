"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getRecentOrders, type RecentOrder } from "@/lib/client/local";

export function MyOrders({ currentKey }: { currentKey: string }) {
  const [orders, setOrders] = useState<RecentOrder[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setOrders(getRecentOrders().filter((o) => o.statusKey !== currentKey)), 0);
    return () => clearTimeout(t);
  }, [currentKey]);
  if (orders.length === 0) return null;
  return (
    <section aria-labelledby="mine-h">
      <h2 id="mine-h" className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-ink-2">My orders on this phone</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
        {orders.map((o) => (
          <li key={o.statusKey}>
            <Link href={`/status/${o.statusKey}`} className="press flex min-h-14 items-center justify-between gap-3 px-4 py-2 hover:bg-surface-2">
              <span className="tnum text-lg font-bold">{o.token}</span>
              <span className="min-w-0 flex-1 truncate text-[15px] text-ink-2">{o.shopName}</span>
              <span className="shrink-0 text-sm text-ink-2">{new Date(o.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
