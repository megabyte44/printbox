import { Icon, cx } from "@/components/ui/primitives";

const STEPS = [
  { key: "uploaded", label: "Queued", hint: "Waiting for its turn" },
  { key: "printing", label: "Printing", hint: "The shop is printing your pages" },
  { key: "ready", label: "Ready to collect", hint: "Show your token at the counter" },
] as const;

export function Timeline({ status, position }: { status: string; position?: number }) {
  const found = STEPS.findIndex((s) => s.key === status);
  const idx = found === -1 ? 0 : found;
  return (
    <ol aria-label="Progress" className="relative">
      {STEPS.map((s, i) => {
        const state = i < idx ? "done" : i === idx ? "current" : "todo";
        const last = i === STEPS.length - 1;
        const complete = state === "current" && last; // "Ready" is the final state: show as achieved
        return (
          <li key={s.key} aria-current={state === "current" ? "step" : undefined} className="relative flex gap-4 pb-6 last:pb-0">
            {!last && <span aria-hidden className={cx("absolute left-[15px] top-8 h-[calc(100%-2rem)] w-0.5 rounded", state === "done" ? "bg-success" : "bg-line")} />}
            <span
              aria-hidden
              className={cx(
                "relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                state === "done" || complete ? "bg-success-solid text-on-success" : state === "current" ? "bg-accent text-accent-ink" : "border-2 border-line bg-surface text-ink-3",
              )}
            >
              {state === "current" && !complete && <span className="pb-dot absolute inset-0 rounded-full text-accent" />}
              {state === "done" || complete ? <Icon.check size={16} /> : i + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cx("text-base leading-6", state === "current" ? "font-semibold text-ink" : state === "done" ? "font-medium text-ink" : "text-ink-2")}>
                {s.label}
                <span className="sr-only">{state === "current" ? " (current step)" : state === "done" ? " (done)" : ""}</span>
              </p>
              {state === "current" && (
                <p className="tnum text-sm text-ink-2">
                  {s.key === "uploaded" && position ? (position === 1 ? "You're next" : `You're #${position} in line`) : s.hint}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
