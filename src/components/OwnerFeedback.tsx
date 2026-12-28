import { getOwnerMetrics } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isReportCode, reportLabels } from "@/lib/feedback";

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

async function readTotals() {
  try {
    const { data, error } = await createSupabaseAdminClient().rpc("ydy_feedback_stats");
    if (error || !isCount(data?.useful) || !isCount(data?.notUseful) ||
        !data.reports || typeof data.reports !== "object" || Array.isArray(data.reports)) return null;

    const reports = [];
    for (const [code, count] of Object.entries(data.reports)) {
      if (!isReportCode(code) || !isCount(count)) return null;
      reports.push({ code, label: reportLabels[code], count });
    }
    reports.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
    return { useful: data.useful, notUseful: data.notUseful, reports };
  } catch {
    return null;
  }
}

export async function OwnerFeedback() {
  if (!(await getOwnerMetrics())) return null;
  const totals = await readTotals();
  if (!totals) {
    return <p role="status" className="my-6 text-sm text-ink-2">Feedback totals are temporarily unavailable.</p>;
  }
  const { useful, notUseful, reports } = totals;
  const ratings = useful + notUseful;
  const errors = reports.reduce((sum, report) => sum + report.count, 0);

  return (
    <section aria-labelledby="feedback-title" className="my-6 border-y border-hairline py-6">
      <h2 id="feedback-title" className="font-display text-xl font-bold">Resume feedback</h2>
      <p className="mt-1 text-sm text-ink-2">Last 30 days, including today in Central time</p>
      <div className="mt-5 grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Was this useful?</h3>
          {ratings === 0 ? (
            <p className="mt-2 text-sm text-ink-2">No ratings yet.</p>
          ) : (
            <>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums">{Math.round(100 * useful / ratings)}% yes</p>
              <p className="mt-1 text-sm tabular-nums text-ink-2">{useful} yes · {notUseful} no</p>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">One answer per saved resume version. Changes replace the previous answer.</p>
            </>
          )}
        </div>
        <div>
          <h3 className="text-sm font-semibold">Error reports ({errors})</h3>
          {errors === 0 ? (
            <p className="mt-2 text-sm text-ink-2">No errors reported.</p>
          ) : (
            <dl className="mt-2 divide-y divide-hairline text-sm">
              {reports.map(({ code, label, count }) => (
                <div key={code} className="flex items-baseline justify-between gap-3 py-2">
                  <dt>{label}<code className="mt-1 block text-sm text-ink-2">{code}</code></dt>
                  <dd className="font-semibold tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </section>
  );
}
