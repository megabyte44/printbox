import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-2xl px-4 pb-16 pt-10">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight sm:text-[34px]">{title}</h1>
        <p className="mt-2 text-sm text-ink-2">Last updated {updated}</p>
        <div className="mt-6 space-y-4 text-[16px] leading-relaxed text-ink-2 [&_a]:font-semibold [&_a]:text-accent [&_h2]:mt-8 [&_h2]:text-[20px] [&_h2]:font-bold [&_h2]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_strong]:text-ink">
          {children}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

/** Contact line shared by both pages. SUPPORT_EMAIL is optional; without it we point at the public issue tracker. */
export function Contact({ email }: { email: string | null }) {
  return email ? (
    <p>Questions or requests? Email <a href={`mailto:${email}`}>{email}</a>.</p>
  ) : (
    <p>Questions or requests? Open an issue at <a href="https://github.com/megabyte44/printbox/issues">github.com/megabyte44/printbox/issues</a>.</p>
  );
}
