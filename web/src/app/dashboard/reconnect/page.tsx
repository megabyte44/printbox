import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { StorageCard } from "@/components/dashboard/StorageCard";
import { Callout, btnClass } from "@/components/ui/primitives";
import { requireShopPage } from "@/lib/server/pages";
import { storageOf } from "@/lib/server/shops";

export const metadata: Metadata = { title: "Reconnect Google Drive" };

const ERRORS: Record<string, string> = {
  wrong_account: "That's a different Google account. Please choose the same account you used to create your Printbox shop.",
  denied: "Google sign-in was cancelled. You can try again whenever you're ready.",
  expired: "That link expired. Please try again.",
  failed: "Something went wrong talking to Google. Please try again.",
  no_offline: "Google didn't give Printbox access to its own folder. Please try again and tick the Drive permission.",
  not_configured: "Google sign-in isn't set up on this server yet.",
};

const STEPS: Record<string, string[]> = {
  disconnected: [
    "Tap Reconnect Google Drive below.",
    "Choose the same Google account you used to sign up.",
    "Tick the Drive permission and continue. That's it. Your shop link, poster, prices and waiting orders stay the same.",
  ],
  drive_full: [
    "Open drive.google.com and free up some space (empty the bin too), or add storage.",
    "Come back here and tap Check again. Printbox also re-checks by itself every few minutes.",
  ],
  error: [
    "Wait a minute. Printbox keeps trying by itself and usually recovers without you.",
    "If it doesn't, tap Reconnect Google Drive below.",
  ],
};

export default async function ReconnectPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { shop } = await requireShopPage();
  const { error } = await searchParams;
  const st = storageOf(shop);
  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-16">
      <header className="flex h-16 items-center">
        <Link href="/dashboard" aria-label="Printbox dashboard" className="rounded-lg"><Logo size={30} /></Link>
      </header>
      <main className="mt-4">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight sm:text-[34px]">Google Drive connection</h1>
        {error && <div className="mt-5"><Callout tone="danger">{ERRORS[error] ?? ERRORS.failed}</Callout></div>}
        <div className="mt-6 rounded-card border border-line bg-surface p-5 shadow-card sm:p-6">
          {st.message ? (
            <>
              <h2 className="text-[18px] font-bold">What to do</h2>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-[15px] text-ink-2">
                {(STEPS[st.status] ?? STEPS.error).map((t) => <li key={t}>{t}</li>)}
              </ol>
              <div className="mt-5"><StorageCard status={st.status} message={st.message} /></div>
            </>
          ) : (
            <>
              <Callout tone="success">Google Drive is connected and working. Students can send files.</Callout>
              <p className="mt-4 text-[15px] text-ink-2">Need to switch anyway? You can reconnect with the same Google account at any time.</p>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <Link href="/dashboard" className={btnClass("primary")}>Back to dashboard</Link>
                <a href="/api/auth/google/start?mode=reconnect" className={btnClass("ghost")}>Reconnect Google Drive</a>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
