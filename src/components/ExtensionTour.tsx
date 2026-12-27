"use client";

import { useRef, useState } from "react";
import { ArrowRight, BookmarkPlus, CheckCircle2, CircleHelp, RotateCcw } from "lucide-react";
import { PREVIEW_DEMOS, type PreviewDemoId } from "@/lib/preview-demos";

const PREVIEW_VIEWS = ["Job fit", "Experience", "Résumé edit"] as const;

function ScoreRing({
  score,
  tone,
}: {
  score: number;
  tone: "pass" | "warn";
}) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(5, score));
  const dashOffset = circumference * (1 - clamped / 5);
  const strokeVar =
    tone === "pass" ? "var(--tone-pass-ink)" : "var(--tone-warn-ink)";

  return (
    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
      <svg
        className="h-16 w-16 -rotate-90"
        viewBox="0 0 64 64"
        aria-hidden="true"
      >
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="var(--hairline-strong)"
          strokeWidth="4.5"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={strokeVar}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-display text-[17px] font-bold tracking-tight text-ink-1 tabular-nums">
          {score.toFixed(1)}
        </span>
        <span className="mt-0.5 text-[9.5px] font-medium text-ink-3 tabular-nums">
          / 5.0
        </span>
      </div>
    </div>
  );
}

function FitSample({ demoId }: { demoId: PreviewDemoId }) {
  const [view, setView] = useState<(typeof PREVIEW_VIEWS)[number]>("Job fit");
  const sample = PREVIEW_DEMOS[demoId];
  const { job, evaluation, tailored } = sample.workspaces[0];
  const role = sample.master.experience[0];
  const score = evaluation.overallScore;

  return (
    <>
      <div className="flex items-center gap-4" aria-live="polite">
        <ScoreRing score={score} tone={score >= 4 ? "pass" : "warn"} />
        <div>
          <p className="text-sm font-medium text-ink-2">{job.company}</p>
          <h2 className="mt-1 font-display text-xl font-bold sm:text-2xl">{job.title}</h2>
          <p className={`text-sm font-medium ${score >= 4 ? "text-tone-pass-ink" : "text-tone-warn-ink"}`}>
            {score >= 4 ? "Strong fit" : "Worth a look"}
          </p>
        </div>
      </div>

      <div
        role="group"
        aria-label="Sample view"
        className="ydy-segmented mt-5 flex rounded-xl p-1"
      >
        {PREVIEW_VIEWS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={view === name}
            onClick={() => setView(name)}
            className={`min-h-10 flex-1 rounded-lg px-1 text-sm font-semibold sm:text-sm ${
              view === name ? "ydy-segmented-active" : "text-ink-2 hover:text-ink-1"
            }`}
          >
            {name}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="mt-4 space-y-3 text-sm leading-relaxed text-ink-2">
        {view === "Job fit" ? (
          <>
            <div>
              <h3 className="mb-1 flex items-center gap-2 font-semibold text-tone-pass-ink">
                <CheckCircle2 className="size-4" />
                What fits
              </h3>
              <p>{sample.match}</p>
            </div>
            <div>
              <h3 className="mb-1 flex items-center gap-2 font-semibold text-tone-warn-ink">
                <CircleHelp className="size-4" />
                A question to ask
              </h3>
              <p>{sample.question}</p>
            </div>
          </>
        ) : (
          <>
            <div>
              <h3 className="mb-1 font-semibold text-ink-1">{view === "Experience" ? role.role : "Original first bullet"}</h3>
              <p>{view === "Experience" ? `${role.company} · ${role.dates}` : role.bullets[0]}</p>
            </div>
            <div className="rounded-xl border border-hairline bg-surface-well p-3.5">
              <h3 className="mb-1 font-semibold text-tone-info-ink">
                {view === "Experience" ? "From the résumé" : "Suggested first bullet"}
              </h3>
              <p className="text-ink-1">{view === "Experience" ? role.bullets[0] : tailored.experience[0].bullets[0]}</p>
            </div>
          </>
        )}
      </div>
    </>
  );
}

const stages = ["Save job", "Check fit", "Fill form"] as const;
const initialFields = { fullName: true, email: true, phone: false };
const labels = { fullName: "Name", email: "Email", phone: "Phone" };
const fields = Object.keys(labels) as (keyof typeof labels)[];
type Stage = 0 | 1 | 2 | 3;

// This rehearsal only reads fictional fixtures. It has no access to the Studio account or bridge.
export function ExtensionTour({ onPreviewDemo }: { onPreviewDemo?: (id: PreviewDemoId) => void }) {
  const [demoId, setDemoId] = useState<PreviewDemoId>("clinic");
  const [stage, setStage] = useState<Stage>(0);
  const [selected, setSelected] = useState(initialFields);
  const panel = useRef<HTMLElement>(null);
  const { master, workspaces } = PREVIEW_DEMOS[demoId];
  const { job } = workspaces[0];
  const count = fields.filter(key => selected[key]).length;
  const next = ([1, 2, 3, 0] as const)[stage];

  function move(to: Stage) {
    setStage(to);
    if (to === 0) setSelected(initialFields);
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
  }

  return (
    <section ref={panel} id="sample-preview" aria-label="Extension walkthrough" tabIndex={-1}
      className="min-w-0 scroll-mt-4 rounded-[22px] border border-hairline-strong bg-surface-panel shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-[22px] border-b border-hairline bg-surface-well px-4 py-3 sm:px-6">
        <label htmlFor="sample-job" className="text-sm font-semibold">Sample job</label>
        <select id="sample-job" value={demoId}
          onChange={(e) => {
            setDemoId(e.target.value as PreviewDemoId);
            setStage(0);
            setSelected(initialFields);
          }}
          className="min-h-11 min-w-0 max-w-full rounded-xl border border-hairline-strong bg-surface-input px-2 text-base font-medium sm:px-3">
          {Object.entries(PREVIEW_DEMOS).map(([id, { label }]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </div>
      <div className="p-4 sm:p-6">
        <div role="group" aria-label="Walkthrough steps" className="mb-5 grid grid-cols-3 gap-1.5">
          {stages.map((name, index) => (
            <button key={name} type="button" aria-current={Math.min(stage, 2) === index ? "step" : undefined}
              className={`flex min-h-11 flex-wrap items-center justify-center gap-1.5 border-b-2 py-1.5 text-sm font-semibold hover:bg-surface-hover ${
                Math.min(stage, 2) === index ? "border-tone-pass-ink text-tone-pass-ink" : "border-hairline-strong text-ink-2"
              }`} onClick={() => move(index as Stage)}>
              <span aria-hidden="true" className="hidden font-mono text-xs sm:inline">0{index + 1}</span>
              {name}
            </button>
          ))}
        </div>
        <div aria-live="polite">
          {stage === 0 ? (
            <>
              <div className="rounded-xl border border-hairline-strong bg-surface-well p-4 sm:p-5">
                <p className="text-sm font-semibold text-tone-info-ink">LinkedIn · Sample posting</p>
                <h2 className="mt-2 font-display text-xl font-bold sm:text-2xl">{job.title}</h2>
                <p className="mt-1 font-medium">{job.company}</p>
                <p className="mt-1 text-sm leading-relaxed text-ink-2">{job.location} · {job.salaryRange}</p>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-ink-2">
                On LinkedIn, choose <strong className="text-ink-1">+ Save Job</strong> to queue the posting.
                When you see <strong className="text-tone-pass-ink">✓ In YouDoYou</strong>, open it in Studio to check the fit.
              </p>
            </>
          ) : stage === 1 ? (
            <>
              <FitSample demoId={demoId} />
              <p className="mt-4 text-sm text-ink-2">This score is an estimate. Review the résumé, then choose <strong>Share with side panel</strong> for this job.</p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-tone-info-ink">{job.company} · Sample application</p>
              <h2 className="mt-1 font-display text-xl font-bold">
                {stage === 2 ? "Which fields should we fill?" : "Check the form before you submit"}
              </h2>
              <div className="mt-3 divide-y divide-hairline rounded-xl border border-hairline-strong bg-surface-well px-3">
                {fields.map(key => stage === 2 ? (
                  <label key={key} className="flex min-h-12 cursor-pointer items-center gap-3 py-2 text-sm">
                    <input type="checkbox" className="size-5 shrink-0 accent-teal-500" checked={selected[key]}
                      onChange={() => setSelected({ ...selected, [key]: !selected[key] })} />
                    <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
                      <strong>{labels[key]}</strong>
                      <span className="min-w-0 wrap-anywhere text-ink-2">{master[key]}</span>
                    </span>
                  </label>
                ) : (
                  <div key={key} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 py-2 text-sm">
                    <strong>{labels[key]}</strong>
                    <span className={selected[key] ? "min-w-0 wrap-anywhere text-tone-pass-ink" : "text-ink-2"}>
                      {selected[key] ? master[key] : "Left blank"}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-sm leading-relaxed text-ink-2">
                {stage === 2
                  ? "On a supported form, choose Review this application, then Preview this page. You decide what gets filled."
                  : "Nothing was sent. On the employer’s site, check each page, attach the right documents and press Submit yourself."}
              </p>
            </>
          )}
        </div>
        <button type="button" disabled={stage === 2 && !count} onClick={() => move(next)}
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-orange-400 px-4 py-3 text-sm font-bold text-slate-950 hover:opacity-90 disabled:opacity-60">
          {stage === 0 && <BookmarkPlus size={18} aria-hidden="true" />}
          {["Save sample job", "Review sample form", `Fill selected fields (${count})`, "Start again"][stage]}
          {stage === 3 ? <RotateCcw size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-3 sm:px-6">
        <p className="text-sm text-ink-2">Fictional walkthrough. No installation needed.</p>
        {onPreviewDemo && (
          <button type="button" onClick={() => onPreviewDemo(demoId)}
            className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-tone-info-ink hover:underline">
            Open sample studio <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
