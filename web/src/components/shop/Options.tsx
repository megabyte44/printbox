"use client";

import { useId } from "react";
import { Icon, cx } from "@/components/ui/primitives";

export function Stepper({ value, min, max, disabled, onChange }: { value: number; min: number; max: number; disabled: boolean; onChange: (n: number) => void }) {
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.floor(n) || min));
  const btn = "press flex h-12 w-12 items-center justify-center rounded-btn border border-line bg-surface-2 text-ink hover:border-accent disabled:opacity-40";
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor="copies" className="text-base font-semibold">Copies</label>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} aria-label="One less copy" disabled={disabled || value <= min} onClick={() => onChange(clamp(value - 1))}>
          <Icon.minus />
        </button>
        <input
          id="copies"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, ""))))}
          onFocus={(e) => e.target.select()}
          className="tnum h-12 w-14 rounded-btn border border-transparent bg-transparent text-center text-xl font-bold"
        />
        <button type="button" className={btn} aria-label="One more copy" disabled={disabled || value >= max} onClick={() => onChange(clamp(value + 1))}>
          <Icon.plus />
        </button>
      </div>
    </div>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: string;
  price: string;
}

export function Segmented<T extends string>({ legend, value, options, disabled, onChange }: { legend: string; value: T; options: SegOption<T>[]; disabled: boolean; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-2 text-sm font-medium text-ink-2">{legend}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-btn bg-surface-2 p-1">
        {options.map((o) => (
          <label
            key={o.value}
            className={cx(
              "press relative flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-[10px] px-2 py-1.5 text-center has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-accent",
              value === o.value ? "border border-line bg-surface text-ink shadow-card" : "text-ink-2 hover:text-ink",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            <span className="text-[15px] font-semibold leading-tight">{o.label}</span>
            <span className={cx("tnum text-[13px]", value === o.value ? "text-accent" : "text-ink-2")}>{o.price}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
