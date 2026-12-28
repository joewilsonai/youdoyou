import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

const title = "Privacy notice | YouDoYou";
const description =
  "How YouDoYou handles your résumé, what AI providers receive and how to delete your account.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      page="privacy"
      introduction="AI providers can see your work history and contact details when you use AI. Remove anything you don’t want to share before uploading."
    >
      <section>
        <h2>Your account</h2>
        <p>
          Supabase handles sign-in by email code or Google and uses cookies to keep you signed
          in. Your account includes an ID and email address. If you sign in with Google,
          it may also include your name and profile photo. We use account status, run counts and reserved costs
          to manage the waiting list and daily limits. The site owner can see shortened account IDs, admission dates, hosted run counts and amounts reserved.
        </p>
      </section>
      <section>
        <h2>What gets saved</h2>
        <p>
          Our server extracts text from uploads in memory. Supabase saves your
          résumé text, notes, jobs, application history and AI drafts across
          devices when you’re signed in. The demo uses browser storage.
          Use sample data on shared devices and sign out when you finish.
        </p>
      </section>
      <section id="chrome-extension">
        <h2>Optional Chrome extension</h2>
        <p>
          Once you connect an eligible account, the extension reads visible
          LinkedIn jobs and watches for saves. Saving a job can send its link,
          description, location, pay range and visible hiring contacts to that
          account. Chrome keeps a local queue until sync finishes and remembers
          which jobs you saved. You can export the queue yourself.
        </p>
        <p>
          On LinkedIn messages and notifications, the extension can preview
          the open conversation or job alerts. Choosing to capture them keeps
          a local copy and shares it with your connected Studio. Only capture
          messages you have permission to share.
        </p>
        <p>
          When you share an approved résumé, Chrome holds that application,
          contact details, location, work history and saved answers in
          extension session memory. Those answers can include salary
          expectations or work eligibility if you choose to share them. Preview reads fields on the active application to show what
          could change. Studio can remember the job link, last page and answers
          you choose to save in this browser. Filling sends the fields you
          select to the employer’s page. A site may save them or upload an
          attachment immediately. You control consent, signatures and submission.
        </p>
        <p>
          Sign out of Studio while the extension is connected to clear its
          local job and message data and shared résumé. This also removes
          unsynced items. Switching sites clears the extension’s copies.
          Removing the extension leaves your Studio account, downloads and
          anything already shared with an employer in place.
        </p>
      </section>
      <section>
        <h2>AI requests</h2>
        <p>
          Hosted runs send relevant text through OpenRouter to a model provider.
          Depending on the task, that can include your full résumé, notes, job
          descriptions, linked pages or messages you import. If you supply an
          API key, your browser stores it and sends it to our server to call
          your chosen provider. Each provider sets its own rules for keeping
          and using requests.
        </p>
        <p>
          When you choose AI review for your reason for applying, the provider
          receives your sentence, job title and employer. You choose which words
          to add to the letter. Saved letters and selected company excerpts
          stay with the job in your account.
        </p>
      </section>
      <section>
        <h2>Résumé feedback and errors</h2>
        <p>
          If you rate a résumé, we save your answer with your account, the saved
          job, the draft version and the date. If a page fails, the app tries to
          send an error code automatically. We use your account to limit reports
          and count errors by day and code. These reports leave out your résumé
          and the page address. The owner sees totals for the last 30 days.
        </p>
      </section>
      <section>
        <h2>Other services</h2>
        <p>
          Vercel hosts YouDoYou and receives web requests, including your IP
          address. Job sites can receive search terms or skills. When you import
          a posting, company page or project link, our server requests that page from its
          host. Use public links without private access codes.
        </p>
      </section>
      <section>
        <h2>Export or delete</h2>
        <p>
          In your account settings, choose <strong>Download my data</strong> to
          save a copy of your résumé, notes and jobs. Choose <strong>Clear saved work</strong>{" "}
          to erase those records and the ratings attached to them. You keep
          your account, preview access and daily limits.
        </p>
        <p>
          To leave YouDoYou, choose <strong>Delete account</strong> and then{" "}
          <strong>Delete permanently</strong>. This removes your account and
          saved work and signs you out. Both deletion options are permanent.
          Site totals for errors and AI use remain. Your Google account,
          downloaded files and copies held by other providers are unaffected.
        </p>
      </section>
    </LegalPage>
  );
}
