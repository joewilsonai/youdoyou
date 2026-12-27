import { PreviewBoundary } from "@/components/PreviewAccess";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import styles from "@/components/LegalPage.module.css";

const title = "Chrome extension guide | YouDoYou";
const description = "See how the optional Chrome extension saves LinkedIn jobs and helps you review application fields before you submit.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description },
  twitter: { title, description },
};

export default function ExtensionGuide() {
  return (
    <PreviewBoundary>
    <div className={styles.document} id="top">
      <a href="#content" className={styles.skip}>Skip to guide</a>
      <nav aria-label="YouDoYou">
        <Link href="/" prefetch={false}>
          <ArrowLeft size={17} aria-hidden="true" /> Back to YouDoYou
        </Link>
        <Link href="/privacy" prefetch={false}>
          Privacy <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </nav>
      <main id="content" tabIndex={-1}>
        <header>
          <span className="font-mono">Optional · Desktop Chrome</span>
          <h1 className="font-display">The YouDoYou Chrome extension</h1>
          <p>
            Save jobs from LinkedIn and review application forms with one extension.
            You choose what to fill and submit each application yourself.
          </p>
        </header>

        <section>
          <h2>Getting started</h2>
          <div className="space-y-3">
            <p>
              <strong>The Chrome helper is on its way.</strong> You can use YouDoYou
              without it today. If you have private access, sign in to Studio in
              Chrome and open <strong>Add posting</strong>{" "}
              → <strong>Private setup and troubleshooting</strong>.
            </p>
            <p>
              <strong>Applying without the helper?</strong> Paste the job description
              into <strong>Add posting</strong>, download your reviewed résumé and
              attach it on the employer’s site.
            </p>
          </div>
        </section>

        <section>
          <h2>Save a LinkedIn job</h2>
          <div className="space-y-3">
            <p>
              Open a posting and select <strong>+ Save Job</strong>. LinkedIn’s own{" "}
              <strong>Save</strong> button can also copy the job to YouDoYou.
              On Saved Jobs, import the visible cards one page at a time.
            </p>
            <p>
              <strong>✓ Saved</strong> means queued in Chrome. <strong>✓ In YouDoYou</strong>{" "}
              means synced to your account. In <strong>Jobs → Saved LinkedIn jobs</strong>,
              check the full description before choosing <strong>Score job</strong>.
              Each score uses one AI run.
            </p>
          </div>
        </section>

        <section>
          <h2>Review an application</h2>
          <div className="space-y-3">
            <p>
              For supported <strong>Workday, Greenhouse, Lever and Ashby</strong>{" "}
              postings, review your résumé in Studio and select <strong>Share with
              side panel</strong>. Open that exact application, click the extension
              icon and choose <strong>Review this application</strong>.
            </p>
            <p>
              Select <strong>Preview this page</strong>. Check the employer, account
              and selected answers. If there’s one empty résumé field, the résumé
              you approved for this job starts selected. <strong>Uncheck it to skip
              the upload.</strong> Replacements start unchecked.
            </p>
            <p>
              When you choose <strong>Fill selected fields</strong>, the employer’s
              site may upload your selected résumé immediately.
            </p>
            <p>
              The panel flags cover letter fields for you to complete. You handle
              sign-in, disclosures, consent, signatures and submission. Move to the
              next page yourself and preview it again.
            </p>
          </div>
        </section>

        <section>
          <h2>What Chrome can read</h2>
          <div className="space-y-3">
            <p>
              The extension uses tab access to find Studio and your active page.
              It can read visible LinkedIn jobs, contacts, messages and alerts.
              Choose <strong>+ Capture DM</strong> to save an open thread under{" "}
              <strong>Tracker → Add messages → Saved messages</strong>. Matching
              sends the text to AI.
            </p>
            <p>
              The panel reads the active application when you preview it. Sharing
              gives it your reviewed Word résumé, contact details and saved work
              answers for that job. Chrome keeps this copy for the session.
            </p>
          </div>
        </section>

        <section>
          <h2>Stop sharing or clear data</h2>
          <div className="space-y-3">
            <p>
              Choose <strong>Stop sharing</strong> in Studio to revoke panel access.
              Studio remembers saved answers and application progress on this device.
              Choose <strong>Forget answer</strong> to remove an answer.
            </p>
            <p>
              Signing out clears local captures and unsynced jobs. Remove synced
              jobs in <strong>Manage saved jobs</strong>. Removing the extension
              leaves your account data intact. YouDoYou can’t erase downloads,
              LinkedIn originals or information already shared with an employer.
            </p>
          </div>
        </section>

        <section>
          <h2>Something missing?</h2>
          <p>
            If <strong>Add posting</strong> says <strong>Not yet detected</strong>,
            sign in with the same Chrome profile and refresh Studio and LinkedIn.
            After restarting Chrome, share the résumé again. Complete unsupported
            fields manually on the employer’s site.
          </p>
        </section>
      </main>
      <footer>
        <Link href="/" prefetch={false}>
          <ArrowLeft size={17} aria-hidden="true" /> Back to YouDoYou
        </Link>
        <a href="#top">Back to top <ArrowUp size={17} aria-hidden="true" /></a>
      </footer>
    </div>
    </PreviewBoundary>
  );
}
