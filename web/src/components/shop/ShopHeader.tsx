import { Icon, Pill, Skeleton, cx } from "@/components/ui/primitives";
import { waitLabel } from "@/lib/client/format";
import { formatRupees, type Prices } from "@/lib/price";
import type { ShopInfo } from "./types";

export function ShopHeader({ shop }: { shop: ShopInfo }) {
  const open = shop.status === "open";
  const online = shop.online;
  return (
    <section className="rounded-card border border-line bg-surface p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <h1 className="min-w-0 text-[22px] font-bold leading-tight tracking-tight [overflow-wrap:anywhere]">{shop.name}</h1>
        {open ? (
          <Pill tone="success" dot pulse>Open</Pill>
        ) : shop.status === "paused" ? (
          <Pill tone="warning" dot>Paused</Pill>
        ) : (
          <Pill tone="neutral" dot>Closed</Pill>
        )}
      </div>
      <p className="tnum mt-1 text-[15px] text-ink-2" aria-live="polite">
        {open ? (online ? waitLabel(shop.queueLength) : "Taking orders") : shop.status === "paused" ? "Not taking new orders for a moment" : "Not taking orders right now"}
        {open && online && shop.queueLength > 0 && <span className="text-ink-3"> (approx.)</span>}
      </p>
      {open && !online && (
        <p className="mt-1 text-sm text-ink-2">The shop&apos;s computer is offline — send now, it prints when they&apos;re back.</p>
      )}
      <PriceList prices={shop.prices} defaultOpen={!open} />
    </section>
  );
}

function PriceList({ prices, defaultOpen }: { prices: Prices; defaultOpen: boolean }) {
  const rows: [string, number, number][] = [
    ["Black & white", prices.bwSingleP, prices.bwDoubleP],
    ["Colour", prices.colorSingleP, prices.colorDoubleP],
  ];
  return (
    <details className="group mt-4 border-t border-line pt-3" open={defaultOpen}>
      <summary className="press flex min-h-11 cursor-pointer list-none items-center justify-between rounded-lg text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
        Price list
        <span className="text-ink-2 transition-transform duration-200 group-open:rotate-180"><Icon.chevron /></span>
      </summary>
      <table className="tnum mt-1 w-full text-[15px]">
        <caption className="sr-only">Price per page</caption>
        <thead>
          <tr className="text-left text-sm text-ink-2">
            <th scope="col" className="py-1 font-medium">Per page</th>
            <th scope="col" className="py-1 text-right font-medium">One side</th>
            <th scope="col" className="py-1 text-right font-medium">Both sides</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, one, both]) => (
            <tr key={label} className="border-t border-line">
              <th scope="row" className="py-2 text-left font-medium">{label}</th>
              <td className="py-2 text-right">{formatRupees(one)}</td>
              <td className={cx("py-2 text-right")}>{formatRupees(both)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export function ShopHeaderSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading shop">
      <div className="rounded-card border border-line bg-surface p-5 shadow-card">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="mt-3 h-4 w-1/3" />
        <Skeleton className="mt-6 h-11 w-full" />
      </div>
      <Skeleton className="h-36 w-full rounded-card" />
      <Skeleton className="h-52 w-full rounded-card" />
    </div>
  );
}
