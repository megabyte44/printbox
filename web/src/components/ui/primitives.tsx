import type { ButtonHTMLAttributes } from "react";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLElement> & { as?: never }) {
  return (
    <section {...p} className={cx("rounded-card border border-line bg-surface p-4 shadow-card sm:p-5", className)}>
      {children}
    </section>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" };
const variants = {
  primary: "bg-accent text-accent-ink hover:brightness-110 shadow-[0_1px_2px_rgba(15,23,42,.2)]",
  secondary: "bg-surface-2 text-ink hover:brightness-95 border border-line",
  ghost: "text-ink-2 hover:bg-surface-2",
  danger: "text-danger-text hover:bg-danger-bg",
};
export const btnClass = (v: keyof typeof variants = "primary", extra = "") =>
  cx(
    "press inline-flex min-h-12 items-center justify-center gap-2 rounded-btn px-5 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-45",
    variants[v],
    extra,
  );

export function Button({ variant = "primary", className, type = "button", ...p }: BtnProps) {
  return <button type={type} {...p} className={btnClass(variant, className)} />;
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <svg className="pb-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("pb-skeleton rounded-lg", className)} />;
}

const tones = {
  success: "bg-success-bg text-success-text",
  warning: "bg-warning-bg text-warning-text",
  danger: "bg-danger-bg text-danger-text",
  info: "bg-info-bg text-info-text",
  accent: "bg-accent-2 text-accent",
  neutral: "bg-surface-2 text-ink-2",
} as const;
export type Tone = keyof typeof tones;

export function Pill({ tone = "neutral", dot = false, pulse = false, children }: { tone?: Tone; dot?: boolean; pulse?: boolean; children: React.ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold", tones[tone])}>
      {dot && <span aria-hidden className={cx("h-2 w-2 rounded-full bg-current", pulse && "pb-dot")} />}
      {children}
    </span>
  );
}

export function Callout({ tone = "warning", children, role = "alert" }: { tone?: Tone; children: React.ReactNode; role?: "alert" | "status" }) {
  return (
    <p role={role} className={cx("rounded-btn px-4 py-3 text-[15px] font-medium", tones[tone])}>
      {children}
    </p>
  );
}

export const Icon = {
  check: (p: { size?: number }) => (
    <svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
  ),
  plus: (p: { size?: number }) => (
    <svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
  ),
  minus: (p: { size?: number }) => (
    <svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M5 12h14" /></svg>
  ),
  x: (p: { size?: number }) => (
    <svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
  ),
  chevron: (p: { size?: number }) => (
    <svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
  ),
  upload: (p: { size?: number }) => (
    <svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg>
  ),
  file: (p: { size?: number }) => (
    <svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" /></svg>
  ),
};
