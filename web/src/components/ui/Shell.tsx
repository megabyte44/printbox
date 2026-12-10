import Link from "next/link";
import { Logo } from "@/components/Logo";

/** Centred, narrow page frame with a small brand header, used by the student pages. */
export function Shell({ children, wide = false, header = true }: { children: React.ReactNode; wide?: boolean; header?: boolean }) {
  return (
    <div className={`mx-auto w-full px-4 ${wide ? "max-w-5xl" : "max-w-xl"}`}>
      {header && (
        <header className="flex h-14 items-center">
          <Link href="/" aria-label="Printbox home" className="rounded-lg">
            <Logo size={26} />
          </Link>
        </header>
      )}
      {children}
    </div>
  );
}
