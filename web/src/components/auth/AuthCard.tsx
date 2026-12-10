import Link from "next/link";
import { Callout } from "@/components/ui/primitives";
import { devLoginEnabled, googleConfigured } from "@/lib/server/google";
import { DevLoginButton } from "./DevLoginButton";

const ERRORS: Record<string, string> = {
  denied: "Google sign-in was cancelled. You can try again whenever you're ready.",
  expired: "That sign-in link expired. Please try again.",
  failed: "Something went wrong talking to Google. Please try again.",
  no_offline: "Google didn't give Printbox access to its own folder. Please try again and tick the Drive permission.",
  not_configured: "Google sign-in isn't set up on this server yet.",
};

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

const perks = [
  "Printbox only sees files it creates. It can't browse the rest of your Drive.",
  "Student PDFs go straight to a Printbox folder in your Google Drive.",
  "Files are deleted automatically once an order is collected.",
];

export function AuthCard({ mode, error }: { mode: "signup" | "signin"; error?: string }) {
  const signup = mode === "signup";
  const configured = googleConfigured();
  const dev = devLoginEnabled();
  const msg = error ? (ERRORS[error] ?? ERRORS.failed) : null;
  return (
    <main className="mx-auto w-full max-w-md px-4 pb-16 pt-10 sm:pt-16">
      <div className="pb-enter rounded-card border border-line bg-surface p-6 shadow-card sm:p-8">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight">{signup ? "Create your shop" : "Welcome back"}</h1>
        <p className="mt-2 text-ink-2">
          {signup ? "Sign up with Google to get your shop's QR poster and activation code. It takes about two minutes." : "Sign in with the Google account you used to create your shop."}
        </p>

        {msg && <div className="mt-5"><Callout tone="danger">{msg}</Callout></div>}

        <div className="mt-6 space-y-3">
          {configured || !dev ? (
            <a
              href={`/api/auth/google/start?mode=${mode}`}
              aria-disabled={!configured}
              className={`press inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-btn border border-line bg-surface px-5 text-base font-semibold text-ink shadow-card hover:bg-surface-2 ${configured ? "" : "pointer-events-none opacity-45"}`}
            >
              <GoogleG /> {signup ? "Sign up with Google" : "Sign in with Google"}
            </a>
          ) : null}
          {dev && !configured && <DevLoginButton />}
        </div>

        <div className="mt-6 rounded-btn bg-surface-2 p-4">
          <p className="text-[13px] font-semibold uppercase tracking-wider text-ink-2">About the Google permission</p>
          <ul className="mt-2 space-y-2 text-[15px] text-ink-2">
            {perks.map((t) => (
              <li key={t} className="flex gap-2">
                <svg className="mt-1 shrink-0 text-success-solid" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                {t}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="mt-6 text-center text-[15px] text-ink-2">
        {signup ? "Already have a shop? " : "New to Printbox? "}
        <Link href={signup ? "/signin" : "/signup"} className="font-semibold text-accent underline-offset-4 hover:underline">
          {signup ? "Sign in" : "Create your shop"}
        </Link>
      </p>
    </main>
  );
}
