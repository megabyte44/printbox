import type { Metadata } from "next";
import Link from "next/link";
import { Logo, LogoMark } from "@/components/Logo";
import { CreatorCredit } from "@/components/site/CreatorCredit";
import { SiteHeader, hasSessionCookie } from "@/components/site/SiteHeader";
import { Icon, Pill, btnClass } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: { absolute: "Printbox: Scan. Send. Collect." },
  description: "Printbox gives your print shop a QR code. Students send PDFs from their phone, you print them in one click. Free to start.",
};

const svg = (d: React.ReactNode) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);

const shopSteps = [
  { t: "Sign up with Google", d: "One tap, no forms. Printbox makes a private folder in your Google Drive for student files.", i: svg(<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" />) },
  { t: "Install the app & enter your code", d: "Download Printbox for Windows on the computer next to your printer and type the code from your dashboard.", i: svg(<path d="M4 5h16v11H4zM9 20h6M12 16v4" />) },
  { t: "Stick the QR on your counter", d: "Print the ready-made A4 poster with your shop's QR and prices. You're live.", i: svg(<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16" />) },
];

const studentSteps = [
  { t: "Scan", d: "Scan the QR poster at the shop with your camera." },
  { t: "Send", d: "Pick your PDFs, choose pages, copies and colour. The price shows before you send." },
  { t: "Collect", d: "Get a token like A-17, watch the queue, and pick up when it says Ready." },
];

const privacy = [
  { t: "Files stay in the shop's Drive", d: "Uploads go from the student's phone straight into a Printbox folder in the owner's own Google Drive." },
  { t: "Printbox only sees what it creates", d: "We ask for Google's narrowest Drive permission (drive.file). Your other files stay private." },
  { t: "Deleted automatically", d: "Each file is deleted when its order is collected, cancelled or after 24 hours." },
  { t: "No student accounts", d: "Students never sign up. Their name is only remembered on their own phone." },
];

const faqs = [
  ["Does it cost anything?", "Printbox is free to start. You only need a Google account and a Windows computer connected to your printer."],
  ["How do students pay?", "At the counter when they collect, the way you already do. Printbox just shows the total so there are no surprises."],
  ["What file types work?", "PDFs, up to 50 MB each. Students with a Word or photo file save or export it as a PDF first."],
  ["What if my computer is off?", "The shop shows as closed to students, so nobody sends files you can't print. It opens again when the app is running."],
];

export default async function Home() {
  const signedIn = await hasSessionCookie();
  const ctaHref = signedIn ? "/dashboard" : "/signup";
  return (
    <div>
      <SiteHeader />

      <main>
        <section className="mx-auto grid max-w-5xl items-center gap-10 px-4 pb-16 pt-12 sm:pt-16 lg:grid-cols-[1.15fr_1fr] lg:pb-24">
          <div className="text-center lg:text-left">
            <p className="inline-flex rounded-full bg-accent-2 px-4 py-1.5 text-sm font-semibold text-accent">For print shops and copy centres</p>
            <h1 className="mt-5 text-[40px] font-bold leading-[1.08] tracking-tight sm:text-[56px]">
              Scan. Send. <span className="text-accent">Collect.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-lg text-ink-2 lg:mx-0">
              Give your shop a QR code. Students send their PDFs from their phone, you print in one click, and the queue sorts itself out.
            </p>
            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
              <Link href={ctaHref} data-testid="hero-cta" className={btnClass("primary", "w-full text-[17px] sm:w-auto")}>{signedIn ? "Open your dashboard" : <>Get started — it&apos;s free</>} <span aria-hidden>→</span></Link>
              <a href="#how" className={btnClass("secondary", "w-full sm:w-auto")}>See how it works</a>
            </div>
            {!signedIn && <p className="mt-4 text-sm text-ink-2">Already have a shop? <Link href="/signin" className="font-semibold text-accent underline-offset-4 hover:underline">Sign in</Link></p>}
          </div>

          <div className="mx-auto w-full max-w-[300px]" aria-hidden>
            <div className="rounded-[36px] border border-line bg-surface p-3 shadow-raised">
              <div className="rounded-[26px] bg-bg p-4">
                <div className="flex items-center gap-2"><LogoMark size={22} /><span className="text-sm font-semibold">Ravi Xerox</span></div>
                <div className="mt-3"><Pill tone="success" dot pulse>Open</Pill></div>
                <div className="mt-4 rounded-card border border-line bg-surface p-4 text-center">
                  <p className="text-xs font-medium text-ink-2">Your token</p>
                  <p className="tnum mt-1 text-[44px] font-bold leading-none tracking-tight text-accent">A-17</p>
                </div>
                <div className="mt-3 flex items-center gap-2 rounded-btn bg-success-bg px-3 py-3 text-success-text">
                  <Icon.check size={16} /><span className="text-sm font-semibold">Ready to collect</span>
                </div>
                <div className="mt-3 flex items-center justify-between rounded-btn bg-surface px-3 py-3 text-sm">
                  <span className="text-ink-2">24 pages · 2 copies</span><span className="tnum font-bold">₹72</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="how" aria-labelledby="how-h" className="mx-auto max-w-5xl scroll-mt-20 px-4 pb-20">
          <p className="text-center text-sm font-semibold uppercase tracking-wider text-accent">For shop owners</p>
          <h2 id="how-h" className="mt-2 text-center text-[28px] font-bold tracking-tight sm:text-[34px]">Live in about five minutes</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {shopSteps.map((s, n) => (
              <li key={s.t} className="rounded-card border border-line bg-surface p-6 shadow-card">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-btn bg-accent-2 text-accent">{s.i}</span>
                  <span className="tnum text-sm font-semibold text-ink-2">Step {n + 1}</span>
                </div>
                <h3 className="mt-4 text-[20px] font-bold leading-snug">{s.t}</h3>
                <p className="mt-1 text-ink-2">{s.d}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 text-center">
            <Link href={ctaHref} data-testid="steps-cta" className={btnClass("primary", "w-full sm:w-auto")}>{signedIn ? "Open your dashboard" : "Create your shop"} <span aria-hidden>→</span></Link>
          </div>
        </section>

        <section aria-labelledby="students-h" className="mx-auto max-w-5xl px-4 pb-20">
          <div className="rounded-card border border-line bg-surface p-6 shadow-card sm:p-10">
            <p className="text-sm font-semibold uppercase tracking-wider text-accent">For students</p>
            <h2 id="students-h" className="mt-2 text-[28px] font-bold tracking-tight sm:text-[34px]">No app. No login. No pen drive.</h2>
            <p className="mt-2 max-w-2xl text-ink-2">If your print shop uses Printbox, you&apos;ll see a QR poster at the counter. That&apos;s all you need.</p>
            <ol className="mt-6 grid gap-4 sm:grid-cols-3">
              {studentSteps.map((s, n) => (
                <li key={s.t} className="rounded-btn bg-surface-2 p-5">
                  <span className="tnum flex h-8 w-8 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-ink">{n + 1}</span>
                  <h3 className="mt-3 text-[18px] font-bold">{s.t}</h3>
                  <p className="mt-1 text-[15px] text-ink-2">{s.d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="privacy-h" className="mx-auto max-w-5xl px-4 pb-20">
          <h2 id="privacy-h" className="text-center text-[28px] font-bold tracking-tight sm:text-[34px]">Private by design</h2>
          <p className="mx-auto mt-2 max-w-xl text-center text-ink-2">Student documents are personal. Printbox is built so we never hold on to them.</p>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2">
            {privacy.map((p) => (
              <li key={p.t} className="flex gap-4 rounded-card border border-line bg-surface p-5 shadow-card">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success-bg text-success-text"><Icon.check size={18} /></span>
                <div>
                  <h3 className="font-bold">{p.t}</h3>
                  <p className="mt-1 text-[15px] text-ink-2">{p.d}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="faq-h" className="mx-auto max-w-2xl px-4 pb-20">
          <h2 id="faq-h" className="text-center text-[28px] font-bold tracking-tight">Questions</h2>
          <div className="mt-6 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
            {faqs.map(([q, a]) => (
              <details key={q} className="group px-5">
                <summary className="press flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-base font-semibold [&::-webkit-details-marker]:hidden">
                  {q}
                  <span className="shrink-0 text-ink-2 transition-transform duration-200 group-open:rotate-180"><Icon.chevron /></span>
                </summary>
                <p className="pb-4 text-ink-2">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section aria-labelledby="cta-h" className="mx-auto max-w-5xl px-4 pb-20">
          <div className="rounded-card bg-accent p-8 text-center text-accent-ink shadow-raised sm:p-12">
            <span className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-card"><LogoMark size={40} /></span>
            <h2 id="cta-h" className="mx-auto max-w-xl text-[28px] font-bold leading-tight tracking-tight sm:text-[34px]">Take the queue off your counter.</h2>
            <p className="mx-auto mt-2 max-w-md opacity-90">Sign up with Google, install the app, print your poster. It takes about five minutes.</p>
            <Link href={ctaHref} data-testid="final-cta" className="press mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-btn bg-white px-6 text-base font-semibold text-[#4f46e5] shadow-card hover:brightness-95">
              {signedIn ? "Open your dashboard" : <>Get started — it&apos;s free</>} <span aria-hidden>→</span>
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-4 py-8 text-sm text-ink-2 sm:flex-row">
          <Logo size={22} />
          <nav aria-label="Footer" className="flex items-center gap-5 font-semibold">
            {signedIn ? (
              <Link href="/dashboard" className="hover:text-ink">Dashboard</Link>
            ) : (
              <>
                <Link href="/signin" className="hover:text-ink">Sign in</Link>
                <Link href="/signup" className="hover:text-ink">Get started</Link>
              </>
            )}
            <Link href="/privacy" className="hover:text-ink">Privacy</Link>
            <Link href="/terms" className="hover:text-ink">Terms</Link>
          </nav>
          <p>Scan. Send. Collect.</p>
        </div>
        <CreatorCredit />
      </footer>
    </div>
  );
}
