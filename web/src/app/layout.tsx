import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { publicBaseUrl } from "@/lib/env";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

const description = "Scan. Send. Collect. Send your PDFs to your print shop from your phone and walk in when they're ready.";

export const metadata: Metadata = {
  metadataBase: new URL(publicBaseUrl()),
  title: { default: "Printbox: Scan. Send. Collect.", template: "%s · Printbox" },
  description,
  applicationName: "Printbox",
  manifest: "/manifest.webmanifest",
  openGraph: { title: "Printbox", description, siteName: "Printbox", type: "website" },
  twitter: { card: "summary_large_image", title: "Printbox", description },
  appleWebApp: { capable: true, title: "Printbox", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F7F9" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0F17" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
