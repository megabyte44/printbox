"use client";

import { useState } from "react";
import { Icon, Spinner, cx } from "@/components/ui/primitives";
import { fileSize, friendlyRangeError, plural } from "@/lib/client/format";
import { parsePageRange } from "@/lib/pageRange";
import type { Item } from "./types";

export function FileCard({ item, locked, onChange, onRemove }: { item: Item; locked: boolean; onChange: (p: Partial<Item>) => void; onRemove: () => void }) {
  const [choose, setChoose] = useState(false);
  const range = item.pages && !item.error ? parsePageRange(item.pageRange, item.pages) : null;
  const selected = range?.ok ? range.selected : 0;
  const pct = Math.min(100, Math.round((item.progress / Math.max(1, item.file.size)) * 100));
  const sending = locked && !item.error;

  return (
    <li className="pb-enter rounded-card border border-line bg-surface p-3 shadow-card sm:p-4">
      <div className="flex gap-3">
        <Thumb item={item} sending={sending} pct={pct} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold" title={item.file.name}>{item.file.name}</p>
          <p className="tnum text-sm text-ink-2">
            {fileSize(item.file.size)}
            {item.pages !== null && ` · ${plural(item.pages, "page")}`}
            {item.pages === null && !item.error && " · reading…"}
          </p>
          {item.done && <p className="mt-0.5 text-sm font-medium text-success-text">Sent</p>}
          {!item.done && item.progress > 0 && (
            <div
              role="progressbar"
              aria-label={`Upload progress for ${item.file.name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2"
            >
              <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        <button
          type="button"
          className="press -mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-40"
          disabled={locked}
          onClick={onRemove}
          aria-label={`Remove ${item.file.name}`}
        >
          <Icon.x size={18} />
        </button>
      </div>

      {item.error && (
        <p role="alert" className="mt-3 rounded-btn bg-danger-bg px-3 py-2 text-[15px] font-medium text-danger-text">{item.error}</p>
      )}

      {!item.error && item.pages !== null && (
        <div className="mt-3 border-t border-line pt-3">
          <div role="radiogroup" aria-label={`Pages of ${item.file.name}`} className="flex gap-2">
            {[
              [false, "All pages"],
              [true, "Choose pages"],
            ].map(([v, label]) => (
              <button
                key={String(label)}
                type="button"
                role="radio"
                aria-checked={choose === v}
                disabled={locked}
                onClick={() => {
                  setChoose(v as boolean);
                  if (!v) onChange({ pageRange: "" });
                }}
                className={cx(
                  "press min-h-11 rounded-full border px-4 text-[15px] font-medium disabled:opacity-60",
                  choose === v ? "border-accent bg-accent-2 text-accent" : "border-line bg-surface text-ink-2 hover:border-accent",
                )}
              >
                {label as string}
              </button>
            ))}
          </div>
          {choose && (
            <div className="pb-enter mt-3">
              <label htmlFor={`r-${item.id}`} className="text-sm font-medium">Pages to print</label>
              <input
                id={`r-${item.id}`}
                inputMode="text"
                autoComplete="off"
                placeholder="e.g. 1-3, 5"
                value={item.pageRange}
                disabled={locked}
                aria-invalid={range ? !range.ok : false}
                aria-describedby={`rh-${item.id}`}
                onChange={(e) => onChange({ pageRange: e.target.value })}
                className={cx(
                  "tnum mt-1 block min-h-11 w-full rounded-input border bg-surface-2 px-3 text-base placeholder:text-ink-3",
                  range && !range.ok ? "border-danger" : "border-line",
                )}
              />
            </div>
          )}
          <p
            id={`rh-${item.id}`}
            role={range && !range.ok ? "alert" : undefined}
            className={cx("tnum mt-2 text-sm", range && !range.ok ? "font-medium text-danger-text" : "text-ink-2")}
          >
            {range && !range.ok
              ? friendlyRangeError(range.error, item.pages)
              : selected === item.pages
                ? `${plural(selected, "page")} will print`
                : `${selected} of ${plural(item.pages, "page")} will print`}
          </p>
        </div>
      )}
    </li>
  );
}

function Thumb({ item, sending, pct }: { item: Item; sending: boolean; pct: number }) {
  return (
    <div className="relative flex h-[84px] w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-2 text-ink-3">
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.thumb} alt="" className="h-full w-full object-cover object-top" />
      ) : item.pages === null && !item.error ? (
        <Spinner size={20} />
      ) : (
        <Icon.file size={24} />
      )}
      {sending && !item.done && item.progress > 0 && (
        <div className="absolute inset-0 flex items-center justify-center bg-surface/70 backdrop-blur-[1px]">
          <svg width="38" height="38" viewBox="0 0 38 38" aria-hidden className="-rotate-90">
            <circle cx="19" cy="19" r="15" fill="none" stroke="var(--border)" strokeWidth="4" />
            <circle cx="19" cy="19" r="15" fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" strokeDasharray={94.2} strokeDashoffset={94.2 * (1 - pct / 100)} style={{ transition: "stroke-dashoffset 200ms" }} />
          </svg>
        </div>
      )}
      {item.done && (
        <div className="pb-pop absolute inset-0 flex items-center justify-center bg-success-bg/85 text-success-text"><Icon.check size={28} /></div>
      )}
    </div>
  );
}
