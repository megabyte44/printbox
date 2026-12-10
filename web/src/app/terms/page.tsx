import type { Metadata } from "next";
import { Contact, LegalPage } from "@/components/site/LegalPage";
import { supportEmail } from "@/lib/env";

export const metadata: Metadata = { title: "Terms of Service", description: "The simple rules for using Printbox." };
export const revalidate = 3600; // static; SUPPORT_EMAIL is re-read at most hourly

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="December 2026">
      <p>By using Printbox you agree to these simple terms.</p>

      <h2>What Printbox is</h2>
      <p>Printbox is a free tool that lets students send PDFs to a print shop and lets the shop manage its queue. The print shop, not Printbox, is the one who prints, prices and collects payment for your order.</p>

      <h2>Your responsibilities</h2>
      <ul>
        <li>Only send files you have the right to print. Don&apos;t send anything illegal or harmful.</li>
        <li>Shop owners are responsible for their prices, their Google account, and the computers they connect to Printbox.</li>
        <li>Don&apos;t try to break, overload or misuse the service. Order limits exist to keep it working for everyone.</li>
      </ul>

      <h2>Files and deletion</h2>
      <p>Files live in the shop owner&apos;s Google Drive and are deleted when an order is done or within 24 hours of submitting it. Please collect your print promptly.</p>

      <h2>No guarantees</h2>
      <p>Printbox is provided &ldquo;as is&rdquo;. We try hard to keep it running but can&apos;t promise it will always be available or error-free, and we are not liable for lost orders, delays, or print quality. Always check your order with the shop.</p>

      <h2>Changes and ending</h2>
      <p>We may update these terms or stop a shop or student from using Printbox if these rules are broken. Shop owners can stop at any time by disconnecting Printbox from their Google account.</p>

      <h2>Contact</h2>
      <Contact email={supportEmail()} />
    </LegalPage>
  );
}
