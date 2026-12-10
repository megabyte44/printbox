import { AnimatedRupees } from "@/components/ui/AnimatedNumber";
import { Spinner, btnClass } from "@/components/ui/primitives";
import { plural } from "@/lib/client/format";

export interface SendState {
  message: string;
  percent: number;
  offline: boolean;
}

export function StickyBar({ pages, copies, priceP, blocker, sending, retry }: { pages: number; copies: number; priceP: number; blocker: string | null; sending: SendState | null; retry: boolean }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] shadow-raised backdrop-blur">
      <div className="mx-auto max-w-xl px-4 pt-3 pb-3">
        {sending ? (
          <div role="status" aria-live="polite">
            <div className="flex items-center gap-2 text-[15px] font-semibold">
              <Spinner />
              <span className="min-w-0 truncate">{sending.message}</span>
              <span className="tnum ml-auto text-ink-2">{sending.percent}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Sending your files" aria-valuemin={0} aria-valuemax={100} aria-valuenow={sending.percent}>
              <div className={`h-full rounded-full transition-[width] duration-200 ${sending.offline ? "bg-warning" : "bg-accent"}`} style={{ width: `${sending.percent}%` }} />
            </div>
            <p className="mt-2 text-[13px] text-ink-2">{sending.offline ? "Your connection dropped. Keep this page open; we pick up where we left off." : "Keep this page open until you get your token."}</p>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="tnum text-[18px] font-bold leading-tight">
                {plural(pages * copies, "page")} · <AnimatedRupees paise={priceP} testId="total" />
              </p>
              <p className="truncate text-[13px] text-ink-2" aria-live="polite">{blocker ?? (copies > 1 ? `${pages} ${pages === 1 ? "page" : "pages"} × ${copies} copies` : "Ready to send")}</p>
            </div>
            <button type="submit" disabled={blocker !== null} className={btnClass("primary", "shrink-0")}>
              {retry ? "Retry sending" : "Send to shop"} <span aria-hidden>→</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
