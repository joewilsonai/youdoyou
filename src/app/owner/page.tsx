import { OwnerFeedback } from "@/components/OwnerFeedback";
import { io } from "next/cache";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getOwnerMetrics } from "@/lib/rate-limit";
import { OwnerControls } from "./OwnerControls";

export const metadata = { title: "YouDoYou", robots: { index: false, follow: false } };

const centralDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric",
});
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 2,
});
const usd = (micros: number) => dollars.format(micros / 1_000_000);

export default function OwnerPage() {
  return (
    <Suspense fallback={<p role="status" className="p-8 text-center text-ink-2">Checking access…</p>}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  await io();
  const metrics = await getOwnerMetrics();
  if (!metrics) notFound();

  const { people, waiting, runs, spentMicros, budgetMicros, enabled, members } = metrics;
  return (
    <main className="mx-auto w-full max-w-4xl px-4 pt-5 pb-14 sm:px-8">
      <Link href="/" prefetch={false}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-2 hover:text-ink-1">
        <ArrowLeft size={16} aria-hidden="true" /> YouDoYou
      </Link>
      <h1 className="mt-4 mb-5 font-display text-3xl font-bold sm:text-4xl">Preview dashboard</h1>
      <OwnerControls initialEnabled={enabled} />
      <section aria-label="Preview usage" className="my-6 rounded-2xl border border-hairline-strong bg-surface-panel p-5 sm:p-7">
        <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {[
            ["People", people + " / 50"],
            ["Waitlist", waiting],
            ["Hosted runs today", runs],
            ["Reserved today", usd(spentMicros)],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-sm text-ink-2">{label}</dt>
              <dd className="mt-1 font-display text-xl font-bold tabular-nums sm:text-2xl">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 flex flex-wrap justify-between gap-2 text-sm">
          <span className="font-semibold">Daily budget</span>
          <span className="tabular-nums text-ink-2">
            {`${usd(Math.max(0, budgetMicros - spentMicros))} of ${usd(budgetMicros)} remaining`}
          </span>
        </div>
        {budgetMicros > 0 ? (
          <progress aria-label="Daily budget reserved in US dollars" max={budgetMicros / 1_000_000}
            value={Math.min(spentMicros, budgetMicros) / 1_000_000}
            className="mt-2 block h-2.5 w-full overflow-hidden rounded-full accent-blue-500" />
        ) : (
          <p className="mt-2 text-sm font-semibold">
            Hosted runs are off until a daily budget is set. The AI access switch still controls personal keys.
          </p>
        )}
        <p className="mt-4 max-w-prose text-sm leading-relaxed text-ink-2">
          Each hosted run reserves its maximum cost before it starts. The final bill can be lower.
          Runs and reservations reset at midnight Central time.
        </p>
      </section>
      <section aria-labelledby="accounts">
        <h2 id="accounts" className="mb-1 font-display text-xl font-bold">Admitted accounts</h2>
        {members.length === 0 ? (
          <p className="mt-4 text-sm text-ink-2">No one has joined yet.</p>
        ) : (
          <table className="w-full text-right text-sm tabular-nums">
            <caption className="pb-3 text-left text-sm text-ink-2">Today’s hosted activity by account ID</caption>
            <thead className="text-sm text-ink-2">
              <tr>
                <th scope="col" className="py-3 text-left">Account</th>
                <th scope="col" className="hidden text-left sm:table-cell">Admitted</th>
                <th scope="col">Runs</th>
                <th scope="col">Reserved</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => {
                const joined = centralDate.format(new Date(member.admittedAt));
                return (
                  <tr key={member.id} className="border-t border-hairline">
                    <th scope="row" className="py-3 text-left font-medium">
                      <span className="font-mono">{member.id.slice(0, 8)}</span>
                      <span className="mt-1 block text-sm text-ink-2 sm:hidden">{joined}</span>
                    </th>
                    <td className="hidden text-left text-ink-2 sm:table-cell">{joined}</td>
                    <td>{member.runs}</td>
                    <td>{usd(member.spentMicros)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <OwnerFeedback />
    </main>
  );
}
