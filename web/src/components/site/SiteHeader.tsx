import { cookies } from "next/headers";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { btnClass } from "@/components/ui/primitives";
import { SESSION_COOKIE } from "@/lib/server/session";

/** Cheap signed-in hint: cookie presence only, no DB. The dashboard itself validates the session. */
export async function hasSessionCookie(): Promise<boolean> {
  return (await cookies()).has(SESSION_COOKIE);
}

/** Public-site top bar: logo on the left, Sign in + primary CTA on the right. */
export async function SiteHeader({ current }: { current?: "signin" | "signup" }) {
  const signedIn = await hasSessionCookie();
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
        <Link href="/" aria-label="Printbox home" className="rounded-lg">
          <Logo size={30} />
        </Link>
        <nav aria-label="Account" className="flex items-center gap-1 sm:gap-2">
          {signedIn ? (
            <Link href="/dashboard" className={btnClass("primary", "!min-h-11 px-4 text-[15px]")}>Dashboard</Link>
          ) : (
            <>
          {current !== "signin" && (
            <Link href="/signin" className="press inline-flex min-h-11 items-center rounded-btn px-3 text-[15px] font-semibold text-ink-2 hover:bg-surface-2">
              Sign in
            </Link>
          )}
          {current !== "signup" && (
            <Link href="/signup" className={btnClass("primary", "!min-h-11 px-4 text-[15px]")}>
              <span className="sm:hidden">Get started</span>
              <span className="hidden sm:inline">Get started — it&apos;s free</span>
            </Link>
          )}
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
