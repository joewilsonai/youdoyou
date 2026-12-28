import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

const title = "Terms of use | YouDoYou";
const description =
  "Who can use the YouDoYou preview, how daily AI limits work and what to check before applying.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description },
};

export default function TermsPage() {
  return (
    <LegalPage
      page="terms"
      introduction="YouDoYou helps you compare jobs and draft application materials. You decide where to apply and submit each application yourself."
    >
      <section>
        <h2>Who can join</h2>
        <p>
          Registration is currently closed. The owner can sign in by email code.
          If a public preview opens, the first 50 accounts to sign in,
          excluding the site owner, get access. Later accounts join a waiting
          list. The public preview would exclude voice calls and the browser extension.
        </p>
      </section>
      <section>
        <h2>Hosted AI</h2>
        <p>
          Members get up to <strong>3 hosted AI runs</strong> a day by default, or up to 6 if enabled.
          They’re free. The site owner can use up to 30. Editing and checking a résumé or turning notes
          into new lines can take several runs. Scoring a job, checking
          messages, summarizing a project link or looking up an application
          link can each use a run. All free runs, including the owner’s, count toward a{" "}
          <strong>shared daily budget</strong>. We reserve one run and $0.18 of
          that budget before each request. Runs count even if a request
          fails. A completed AI request can return unused funds to the daily
          budget when we confirm its cost. We keep the full reservation for
          application link lookups and unconfirmed charges. Free runs stop
          when there’s too little left for the next one.
        </p>
      </section>
      <section>
        <h2>Your own API key</h2>
        <p>
          You can use your own API key for up to <strong>30 runs</strong> per
          account per day, even after you’ve used your hosted allowance. You’re
          responsible for any charges from your provider. Failed requests
          also count. If the owner pauses AI, both options pause.
        </p>
      </section>
      <section>
        <h2>Other daily limits</h2>
        <p>
          Each account can make up to 12 job searches a day. Résumé uploads
          and job posting links share a limit of 60 requests a day. These limits,
          AI run counts and the shared budget reset at midnight U.S. Central time.
        </p>
      </section>
      <section>
        <h2>What you share</h2>
        <p>
          Only upload material you have permission to use. Keep your sign-in
          and API key private. Don’t bypass usage limits, access someone else’s
          account or use the service to send spam.
        </p>
      </section>
      <section>
        <h2>Before you apply</h2>
        <p>
          AI can get facts wrong. Check names, dates, qualifications and numbers
          against your own records. Confirm the job and application link with the
          employer. You’re responsible for what you submit. A fit score can’t
          guarantee an interview or a job.
        </p>
      </section>
    </LegalPage>
  );
}
