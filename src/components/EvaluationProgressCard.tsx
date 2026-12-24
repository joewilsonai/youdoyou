"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Circle, Loader2, ShieldCheck } from "lucide-react";

export type EvalProgressMode = "evaluate" | "delta_rescore" | "resume_only";

export interface EvaluationProgressCardProps {
  active: boolean;
  mode: EvalProgressMode;
  jobLabel?: string;
}

interface ProgressStep {
  label: string;
  delayMs: number;
}

interface ModeConfig {
  kicker: string;
  title: string;
  steps: ProgressStep[];
}

const MODE_CONFIGS: Record<EvalProgressMode, ModeConfig> = {
  evaluate: {
    kicker: "Honest A–H Engine",
    title: "Evaluating Fit & Crafting Honest Diff",
    steps: [
      { label: "Checking knockouts & posting legitimacy", delayMs: 0 },
      { label: "Verifying Master Resume & Canvas proof", delayMs: 3500 },
      { label: "Scoring 6 fit axes & honest skill gaps", delayMs: 9000 },
      {
        label: "Crafting zero-fabrication tailored resume diff",
        delayMs: 16000,
      },
    ],
  },
  delta_rescore: {
    kicker: "Fast Delta Rescore",
    title: "Running Fast Delta Rescore",
    steps: [
      {
        label: "Comparing updated Master Resume & Canvas notes",
        delayMs: 0,
      },
      { label: "Re-scoring affected gaps & fit verdict", delayMs: 3500 },
      {
        label: "Refreshing tailored bullets (zero fabrication)",
        delayMs: 9000,
      },
    ],
  },
  resume_only: {
    kicker: "Zero-Fabrication Rewrite",
    title: "Rewriting Tailored Resume",
    steps: [
      { label: "Reading latest Master Resume & Canvas proof", delayMs: 0 },
      {
        label: "Rewriting tailored bullets & running ATS lint",
        delayMs: 3500,
      },
    ],
  },
};

function EvaluationProgressCardContent({
  mode,
  jobLabel,
}: {
  mode: EvalProgressMode;
  jobLabel?: string;
}) {
  const config = MODE_CONFIGS[mode];
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const stepTimers: ReturnType<typeof setTimeout>[] = [];

    config.steps.forEach((step, index) => {
      if (index === 0 || step.delayMs <= 0) return;
      const timer = setTimeout(() => {
        setActiveStepIndex(index);
      }, step.delayMs);
      stepTimers.push(timer);
    });

    const elapsedInterval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => {
      stepTimers.forEach((timer) => clearTimeout(timer));
      clearInterval(elapsedInterval);
    };
  }, [config]);

  const progressPercent = Math.min(
    94,
    Math.round(((activeStepIndex + 0.65) / config.steps.length) * 100)
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={config.title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
    >
      <div
        role="status"
        aria-live="polite"
        className="modal-enter relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-700/75 bg-slate-950/92 text-slate-100 shadow-[0_28px_72px_-16px_rgba(2,6,23,0.78)] ring-1 ring-white/10 backdrop-blur-xl"
      >
        {/* Subtle top hairline accent */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-gradient-to-r from-blue-500/80 via-cyan-400/90 to-teal-400/80"
        />

        <div className="p-6">
          {/* Header: living status orb + kicker + elapsed timer */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="nebula-dot inline-block h-2.5 w-2.5 shrink-0 rounded-full"
              />
              <span className="text-[11px] font-semibold tracking-[0.12em] text-cyan-300/90 uppercase">
                {config.kicker}
              </span>
            </div>
            <span className="rounded-full border border-slate-800 bg-slate-900/90 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-300 tabular-nums">
              {elapsedSeconds}s
            </span>
          </div>

          {/* Title & optional job label */}
          <div className="mt-3">
            <h2 className="font-display text-[17px] leading-snug font-semibold tracking-tight text-white">
              {config.title}
            </h2>
            {jobLabel && (
              <p className="mt-1 truncate text-xs font-medium text-slate-400">
                {jobLabel}
              </p>
            )}
          </div>

          {/* Calm progress track */}
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
            <div
              className="subtle-bar-shimmer h-full rounded-full bg-gradient-to-r from-blue-500 via-cyan-400 to-teal-400 transition-all duration-700 ease-out"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* Stepped checklist */}
          <ol className="mt-5 space-y-2">
            {config.steps.map((step, index) => {
              const isCompleted = index < activeStepIndex;
              const isCurrent = index === activeStepIndex;

              return (
                <li
                  key={step.label}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors duration-300 ${
                    isCurrent
                      ? "border-cyan-400/30 bg-white/[0.045] text-white"
                      : isCompleted
                      ? "border-teal-500/15 bg-teal-500/[0.04] text-slate-300"
                      : "border-transparent bg-transparent text-slate-500"
                  }`}
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {isCompleted ? (
                      <CheckCircle2 className="h-4 w-4 text-teal-400" />
                    ) : isCurrent ? (
                      <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 text-slate-600" />
                    )}
                  </span>
                  <span
                    className={`flex-1 text-xs leading-snug ${
                      isCurrent
                        ? "font-medium text-white"
                        : isCompleted
                        ? "font-normal text-slate-300"
                        : "font-normal text-slate-500"
                    }`}
                  >
                    {step.label}
                  </span>
                  {isCompleted && (
                    <span className="text-[10px] font-medium text-teal-400/90">
                      Done
                    </span>
                  )}
                </li>
              );
            })}
          </ol>

          {/* Quiet integrity reassurance */}
          <div className="mt-5 flex items-center gap-2 border-t border-slate-800/80 pt-3.5 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-teal-400/85" />
            <span>
              Strictly grounded in your Master Resume &amp; YouDoYouCanvas — zero
              fabrication.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function EvaluationProgressCard({
  active,
  mode,
  jobLabel,
}: EvaluationProgressCardProps) {
  if (!active) return null;

  return (
    <EvaluationProgressCardContent
      key={mode}
      mode={mode}
      jobLabel={jobLabel}
    />
  );
}
