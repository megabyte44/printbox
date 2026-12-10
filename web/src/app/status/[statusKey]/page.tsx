import type { Metadata } from "next";
import StatusView from "@/components/StatusView";

export const metadata: Metadata = {
  title: "Your print order",
  description: "Live status of your Printbox order.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Printbox", statusBarStyle: "default" },
};

export default async function StatusPage({ params }: { params: Promise<{ statusKey: string }> }) {
  const { statusKey } = await params;
  return <StatusView statusKey={statusKey} />;
}
