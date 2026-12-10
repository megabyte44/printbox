import Link from "next/link";
import { CreatorCredit } from "./CreatorCredit";

/** Small footer with the legal links Google's OAuth verification expects on every public page. */
export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <nav aria-label="Legal" className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-6 gap-y-2 px-4 py-6 text-sm font-semibold text-ink-2">
        <Link href="/privacy" className="hover:text-ink">Privacy Policy</Link>
        <Link href="/terms" className="hover:text-ink">Terms of Service</Link>
      </nav>
      <CreatorCredit />
    </footer>
  );
}
