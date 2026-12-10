import { Shell } from "@/components/ui/Shell";
import { StateCard } from "@/components/ui/StateCard";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <Shell>
      <StateCard title="We can't find that page" action={{ href: "/", label: "Go to Printbox" }}>
        <p>The link may be mistyped or old. If you were trying to print, scan the QR code at the shop again.</p>
      </StateCard>
    </Shell>
  );
}
