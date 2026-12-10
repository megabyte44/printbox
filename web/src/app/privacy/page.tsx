import type { Metadata } from "next";
import { Contact, LegalPage } from "@/components/site/LegalPage";
import { supportEmail } from "@/lib/env";

export const metadata: Metadata = { title: "Privacy Policy", description: "What Printbox stores, where your files go, and how they are deleted." };
export const revalidate = 3600; // static; SUPPORT_EMAIL is re-read at most hourly

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="December 2026">
      <p>Printbox lets students send PDFs to a print shop. This page explains, in plain words, what we keep and why.</p>

      <h2>For students</h2>
      <ul>
        <li><strong>Your files</strong> are sent to the print shop&apos;s own Google Drive. Printbox does not keep a copy on its servers. (If your network blocks Google, the file passes through our server in small pieces to reach the shop&apos;s Drive and is not stored here.)</li>
        <li><strong>Your order details</strong>: the name you type, your note, file names, page counts and print options, so the shop can print your order.</li>
        <li><strong>A cookie</strong> (<code>pq_client</code>) that lets the shop block abuse, and a locally stored list of your recent orders in your own browser. No advertising or tracking cookies.</li>
        <li><strong>A scrambled (hashed) form of your IP address</strong>, used only to limit how many orders can be sent per hour. We never store the IP itself.</li>
      </ul>
      <p>Your files are deleted from the shop&apos;s Drive when the shop marks your order done, and automatically 24 hours after you submit it at the latest. Unfinished uploads are removed within an hour.</p>

      <h2>For shop owners</h2>
      <ul>
        <li><strong>Your Google account</strong>: the ID, email address and name Google gives us when you sign in, used to identify your shop.</li>
        <li><strong>Google Drive access</strong>: Printbox asks for the <code>drive.file</code> permission only. It can see and manage <em>only the files and folder Printbox itself creates</em>, never the rest of your Drive. We store an encrypted token that lets Printbox keep working until you disconnect it.</li>
        <li><strong>Shop settings</strong>: shop name, prices, and the computers you connected.</li>
      </ul>
      <p>You can revoke Printbox at any time at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>. To delete your shop and its data, contact us (below).</p>

      <h2>Google user data</h2>
      <p>Printbox&apos;s use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. We use Google data only to run the shop&apos;s print queue. We do not sell it, use it for advertising, or let people read it except as needed to operate the service or comply with law.</p>

      <h2>Sharing</h2>
      <p>We do not sell personal data. Printbox runs on third-party hosting and database providers (Vercel and Supabase) that process data on our behalf.</p>

      <h2>Contact</h2>
      <Contact email={supportEmail()} />
    </LegalPage>
  );
}
