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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-md"
    >
      <div
        role="status"
        aria-live="polite"
        className="ydy-modal-shell modal-enter relative w-full max-w-md overflow-hidden rounded-[20px] text-ink-1"
      >
        {/* Subtle top hairline accent tied to active ambient tint */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full"
          style={{
            background:
              "linear-gradient(90deg, rgba(var(--ydy-tint-rgb), 0.85) 0%, rgba(var(--ydy-tint-2-rgb), 0.9) 55%, var(--tone-pass-solid) 100%)",
          }}
        />

        <div className="p-6">
          {/* Header: living status orb + kicker + elapsed timer */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="nebula-dot inline-block h-2.5 w-2.5 shrink-0 rounded-full"
              />
              <span className="truncate text-[11px] font-semibold tracking-[0.12em] text-tone-info-ink uppercase">
                {config.kicker}
              </span>
            </div>
            <span className="shrink-0 rounded-full border border-hairline bg-surface-well px-2.5 py-0.5 font-mono text-[11px] font-medium text-ink-2 tabular-nums">
              {elapsedSeconds}s
            </span>
          </div>

          {/* Title & optional job label */}
          <div className="mt-3 min-w-0">
            <h2 className="font-display text-[17px] leading-snug font-semibold tracking-tight text-ink-1">
              {config.title}
            </h2>
            {jobLabel && (
              <p className="mt-1 truncate text-xs font-medium text-ink-2">
                {jobLabel}
              </p>
            )}
          </div>

          {/* Calm progress track */}
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
            <div
              className="subtle-bar-shimmer h-full rounded-full transition-[width] duration-700 ease-out"
              style={{
                width: `${progressPercent}%`,
                background:
                  "linear-gradient(90deg, rgb(var(--ydy-tint-rgb)) 0%, rgb(var(--ydy-tint-2-rgb)) 60%, var(--tone-pass-solid) 100%)",
              }}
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
                  className={`flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors duration-300 ${
                    isCurrent
                      ? "border-tone-info-border bg-surface-selected text-ink-1"
                      : isCompleted
                      ? "border-tone-pass-border bg-tone-pass-bg text-ink-2"
                      : "border-transparent bg-transparent text-ink-3"
                  }`}
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {isCompleted ? (
                      <CheckCircle2 className="h-4 w-4 text-tone-pass-ink" />
                    ) : isCurrent ? (
                      <Loader2 className="h-4 w-4 animate-spin text-tone-info-ink" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 text-ink-3 opacity-60" />
                    )}
                  </span>
                  <span
                    className={`min-w-0 flex-1 text-xs leading-snug ${
                      isCurrent
                        ? "font-medium text-ink-1"
                        : isCompleted
                        ? "font-normal text-ink-2"
                        : "font-normal text-ink-3"
                    }`}
                  >
                    {step.label}
                  </span>
                  {isCompleted && (
                    <span className="shrink-0 text-[10px] font-semibold text-tone-pass-ink">
                      Done
                    </span>
                  )}
                </li>
              );
            })}
          </ol>

          {/* Quiet integrity reassurance */}
          <div className="mt-5 flex items-center gap-2 border-t border-hairline pt-3.5 text-[11px] text-ink-3">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-tone-pass-ink" />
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
