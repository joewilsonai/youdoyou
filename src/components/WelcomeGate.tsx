"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  CircleHelp,
  Users,
  Sparkles,
} from "lucide-react";
import { PREVIEW_DEMOS, type PreviewDemoId } from "@/lib/preview-demos";
import { GlassStudioControl } from "./GlassStudioControl";

export interface WelcomeGateProps {
  onSignInGoogle: () => void;
  onExploreDemo?: () => void;
  onPreviewDemo?: (id: PreviewDemoId) => void;
  signingIn: boolean;
  authError?: string | null;
}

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

export function WelcomeGate({
  onSignInGoogle,
  onPreviewDemo,
  signingIn,
  authError,
}: WelcomeGateProps) {
  const [view, setView] = useState<(typeof PREVIEW_VIEWS)[number]>("Job fit");
  const [demoId, setDemoId] = useState<PreviewDemoId>("clinic");
  const sample = PREVIEW_DEMOS[demoId];
  const { job, evaluation, tailored } = sample.workspaces[0];
  const role = sample.master.experience[0];
  const score = evaluation.overallScore;

  return (
    <div className="relative flex min-h-dvh flex-col text-ink-1">
      <header className="relative z-30 mx-auto w-full max-w-[90rem] px-4 pt-4 sm:px-6 sm:pt-6">
        <div className="ydy-glass-bar flex items-center gap-2.5 rounded-full px-3.5 py-2 sm:px-4 sm:py-2.5">
          <div className="ydy-app-icon flex size-8 items-center justify-center rounded-[10px] font-display text-sm font-extrabold text-white sm:size-9">
            YDY
          </div>
          <span className="flex-1 font-display font-bold">YouDoYou</span>
          <span className="text-sm font-medium text-ink-2">Preview</span>
          <GlassStudioControl compact />
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[90rem] flex-1 items-center gap-8 px-4 py-9 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:py-14">
        <div className="min-w-0 lg:col-span-5">
          <h1 className="text-balance font-display text-4xl font-bold leading-[1.06] sm:text-5xl lg:text-[52px]">
            Is this job worth applying for?
          </h1>
          <p className="mt-4 max-w-[48ch] text-base leading-relaxed text-ink-2">
            Compare a job posting with your résumé. See where your experience
            fits, spot gaps, and tailor a draft you can review before you apply.
          </p>

          {authError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-xl border border-tone-stop-border bg-tone-stop-bg px-3.5 py-2.5 text-sm text-tone-stop-ink"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 wrap-anywhere">{authError}</span>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={signingIn}
              onClick={onSignInGoogle}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full bg-orange-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg hover:opacity-90 disabled:opacity-60 sm:w-auto"
            >
              <svg
                className="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              {signingIn ? "Connecting to Google..." : "Sign in with Google"}
            </button>
            <a
              href="#sample-preview"
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-hairline-strong bg-surface-well px-4 text-sm font-semibold hover:bg-surface-hover sm:w-auto"
            >
              See a sample
              <ArrowDown className="size-4 lg:-rotate-90" />
            </a>
          </div>

          <div className="mt-5 space-y-2.5 border-t border-hairline pt-5 text-sm leading-relaxed text-ink-2">
            <p>Guests can explore samples. Sign in with Google to analyze your own résumé and jobs.</p>
            <p className="flex items-start gap-2">
              <Users className="mt-0.5 size-4 shrink-0 text-tone-info-ink" />
              The preview has room for 50 accounts. After that, you can join the waiting list.
            </p>
            <p className="flex items-start gap-2">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-tone-info-ink" />
              Up to 3 AI runs per account per day. AI may be paused.
            </p>
          </div>
        </div>

        <section
          id="sample-preview"
          tabIndex={-1}
          aria-label="Sample preview"
          className="min-w-0 scroll-mt-4 rounded-[22px] border border-hairline-strong bg-surface-panel shadow-2xl lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-[22px] border-b border-hairline bg-surface-well px-4 py-3 sm:px-6">
            <label htmlFor="sample-job" className="text-sm font-semibold">
              Sample job
            </label>
            <select
              id="sample-job"
              value={demoId}
              onChange={(e) => setDemoId(e.target.value as PreviewDemoId)}
              className="min-h-11 max-w-full rounded-xl border border-hairline-strong bg-surface-input px-2 text-base font-medium sm:px-3"
            >
              {Object.entries(PREVIEW_DEMOS).map(([id, { label }]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </div>
          <div className="p-4 sm:p-6">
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
            <div aria-live="polite" className="mt-5 space-y-4 text-sm leading-relaxed text-ink-2 sm:min-h-48">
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
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:px-6">
            <p className="text-sm leading-relaxed text-ink-2">
              Fictional example. Scores are estimates.
            </p>
            {onPreviewDemo && (
              <button
                type="button"
                onClick={() => onPreviewDemo(demoId)}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-tone-info-border bg-tone-info-bg px-4 text-sm font-semibold text-tone-info-ink hover:bg-tone-info-bg-hover"
              >
                Open sample studio
                <ArrowRight className="size-4" />
              </button>
            )}
          </div>
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-hairline px-4 py-4 text-center text-sm text-ink-2 sm:px-6">
        <a className="py-2 underline underline-offset-4 hover:text-ink-1" href="/privacy">Privacy</a>
        <a className="py-2 underline underline-offset-4 hover:text-ink-1" href="/terms">Terms</a>
        <span>
          Based on{" "}
          <a href="https://github.com/career-ops-hq/career-ops" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-ink-1">career-ops</a>
          {" "}and{" "}
          <a href="https://github.com/joewilsonai/d2h2" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-ink-1">Dumped2Hire</a>
        </span>
      </footer>
    </div>
  );
}
