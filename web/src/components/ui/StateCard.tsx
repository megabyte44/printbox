import Link from "next/link";
import { btnClass } from "./primitives";

/** Calm full-width empty/error state used by 404, expired and not-found screens. */
export function StateCard({ title, children, action, tone = "neutral" }: { title: string; children: React.ReactNode; action?: { href: string; label: string }; tone?: "neutral" | "danger" }) {
  return (
    <section role="alert" className="pb-enter mt-6 rounded-card border border-line bg-surface px-6 py-12 text-center shadow-card">
      <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${tone === "danger" ? "bg-danger-bg text-danger-text" : "bg-accent-2 text-accent"}`}>
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9.5 13.5l5 5M14.5 13.5l-5 5" />
        </svg>
      </div>
      <h1 className="mt-5 text-[22px] font-bold tracking-tight">{title}</h1>
      <div className="mx-auto mt-2 max-w-sm text-ink-2">{children}</div>
      {action && <Link href={action.href} className={btnClass("primary", "mt-6")}>{action.label}</Link>}
    </section>
  );
}
