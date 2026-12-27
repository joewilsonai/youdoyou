"use client";

import React, { useState } from "react";
import { ExternalLink, Loader2, Sparkles } from "lucide-react";
import type { ApplicationWorkspace } from "@/lib/types";
import { formatFitScore, TRACKER_STATUS_LABELS } from "@/lib/workspace-utils";

const MIN_POSTING_CHARS = 60;

interface ImportedJobPanelProps {
  workspace: ApplicationWorkspace;
  isEvaluating: boolean;
  onScorePosting: (rawText: string) => void;
}

/** Shown in place of the scorecard for a job that came from applications.md. */
export function ImportedJobPanel({
  workspace,
  isEvaluating,
  onScorePosting,
}: ImportedJobPanelProps) {
  const [posting, setPosting] = useState("");
  const { job } = workspace;
  const canScore = posting.trim().length >= MIN_POSTING_CHARS && !isEvaluating;

  const facts = [
    { label: "Status", value: TRACKER_STATUS_LABELS[workspace.trackerStatus] },
    { label: "Score in your file", value: formatFitScore(workspace, "None") },
    { label: "Date", value: (workspace.createdAt || "").slice(0, 10) },
    { label: "Pay", value: job.salaryRange },
    { label: "Location", value: job.location },
  ].filter((fact) => fact.value);

  return (
    <section className="studio-card min-w-0 space-y-5 rounded-[18px] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="inline-flex rounded-full border border-hairline bg-surface-well px-2.5 py-0.5 text-[11px] font-semibold text-ink-2">
            Imported from applications.md
          </span>
          <h2 className="mt-2 font-display text-lg font-bold tracking-tight text-ink-1">
            {job.title}
          </h2>
          <p className="text-sm text-ink-2">{job.company}</p>
        </div>
        {job.url && (
          <a
            href={job.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3 py-1.5 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
          >
            Posting
            <ExternalLink className="h-3.5 w-3.5 text-ink-2" />
          </a>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label} className="min-w-0">
            <dt className="text-[11px] font-medium text-ink-3">{fact.label}</dt>
            <dd className="text-sm font-semibold break-words text-ink-1 tabular-nums">
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>

      {workspace.notes && (
        <div>
          <h3 className="text-[11px] font-medium text-ink-3">Notes</h3>
          <p className="mt-0.5 text-sm break-words whitespace-pre-line text-ink-1">
            {workspace.notes}
          </p>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canScore) onScorePosting(posting.trim());
        }}
        className="border-t border-hairline pt-4"
      >
        <label
          htmlFor="imported-job-posting"
          className="text-sm font-semibold text-ink-1"
        >
          Want a scorecard and tailored resume for this one?
        </label>
        <p className="mt-0.5 text-xs text-ink-2">
          Paste the job description. Your status, dates and notes stay as they
          are.
        </p>
        <textarea
          id="imported-job-posting"
          rows={6}
          value={posting}
          onChange={(e) => setPosting(e.target.value)}
          className="mt-2 w-full resize-y rounded-[10px] border border-hairline bg-surface-input px-3.5 py-3 text-xs leading-relaxed text-ink-1 focus:border-tone-info-border focus:ring-2 focus:ring-tone-info-bg focus:outline-none"
        />
        <button
          type="submit"
          disabled={!canScore}
          className="ydy-tint-btn mt-2 inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
        >
          {isEvaluating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          Score this job
        </button>
      </form>
    </section>
  );
}
