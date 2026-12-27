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
          Supabase handles Google sign-in and uses cookies to keep you signed
          in. Your account includes an ID, email, name and any profile photo
          Google provides. We use account status, run counts and reserved costs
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
