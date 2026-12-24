"use client";

import React, { useState } from "react";
import {
  Archive,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  Unlock,
} from "lucide-react";
import { exportCareerOpsKitZip } from "@/lib/career-ops-export";
import {
  getDisplayDomain,
  needsDirectApplyLookup,
  type DirectApplySearchResult,
} from "@/lib/direct-apply-utils";
import type {
  ApplicationWorkspace,
  CvTemplateId,
  MasterResume,
  SubmitChecklist,
} from "@/lib/types";
import { JobRelationshipJournal } from "./JobRelationshipJournal";

interface ApplyPrepTabProps {
  master: MasterResume;
  workspace: ApplicationWorkspace;
  template: CvTemplateId;
  onUpdateWorkspace: (next: ApplicationWorkspace) => void;
  onFindDirectLink: (
    ws: ApplicationWorkspace
  ) => Promise<DirectApplySearchResult | null>;
  onGoTracker: () => void;
}

export function ApplyPrepTab({
  master,
  workspace,
  template,
  onUpdateWorkspace,
  onFindDirectLink,
  onGoTracker,
}: ApplyPrepTabProps) {
  const { job, evaluation, checklist } = workspace;
  const [overrideGate, setOverrideGate] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadingKit, setDownloadingKit] = useState(false);
  const [findingDirect, setFindingDirect] = useState(false);
  const [directResult, setDirectResult] =
    useState<DirectApplySearchResult | null>(null);

  const isGated = !evaluation.applyThresholdMet && !overrideGate;
  const sourceNeedsDirectLookup = needsDirectApplyLookup(job.url);
  const effectiveDirectUrl =
    job.directApplyUrl || (!sourceNeedsDirectLookup ? job.url || "" : "");
  const effectiveDirectDomain = getDisplayDomain(effectiveDirectUrl);

  const handleFindDirect = async () => {
    setFindingDirect(true);
    try {
      const res = await onFindDirectLink(workspace);
      if (res) setDirectResult(res);
    } finally {
      setFindingDirect(false);
    }
  };

  const copyText = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const toggleCheck = (key: keyof SubmitChecklist) => {
    onUpdateWorkspace({
      ...workspace,
      checklist: {
        ...checklist,
        [key]: !checklist[key],
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDownloadKit = async () => {
    setDownloadingKit(true);
    try {
      const blob = await exportCareerOpsKitZip(master, workspace, template);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const slug = `${job.company}-${job.title}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 50);
      a.href = url;
      a.download = `${slug}-career-ops-kit.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingKit(false);
    }
  };

  const allChecked = Object.values(checklist).every(Boolean);

  return (
    <div className="space-y-6">
      {/* Gate notice when below apply threshold */}
      {isGated && (
        <section className="rounded-xl border border-rose-300 bg-rose-50 p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#BE123C]" />
              <div>
                <h3 className="font-display text-base font-bold text-rose-950">
                  Block H Application Drafting Locked (Score {evaluation.overallScore.toFixed(1)} / 5.0)
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-rose-900">
                  YouDoYou intentionally gates cover notes and application answers below 3.3/5 so you stop burning evenings on low-odds or red-flag postings. Good AI filters out bad fits instead of spamming them.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateWorkspace({
                    ...workspace,
                    trackerStatus: "skipped",
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#BE123C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800"
              >
                <Archive className="h-3.5 w-3.5" />
                Archive as Skipped
              </button>
              <button
                type="button"
                onClick={() => setOverrideGate(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-900 hover:bg-rose-100"
              >
                <Unlock className="h-3.5 w-3.5" />
                Unlock Anyway
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Main grid: Left = Block H + STAR Prep | Right = You Press Submit Gate & CLI Kit */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          {!isGated && (
            <>
              {/* Cover Note */}
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      Block H · Grounded Cover Note
                    </h3>
                    <p className="text-xs text-slate-500">
                      Short, human, zero-cliche note referencing real work from your Master Resume. Edit freely before copying.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyText("cover", evaluation.blockH_application.coverNote)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copiedId === "cover" ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>

                <textarea
                  rows={7}
                  value={evaluation.blockH_application.coverNote}
                  onChange={(e) =>
                    onUpdateWorkspace({
                      ...workspace,
                      evaluation: {
                        ...evaluation,
                        blockH_application: {
                          ...evaluation.blockH_application,
                          coverNote: e.target.value,
                        },
                      },
                    })
                  }
                  className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-sm leading-relaxed text-slate-800 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                />

                {/* Outreach DM */}
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Hiring Manager Outreach Note
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          "dm",
                          evaluation.blockH_application.outreachMessage
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                    >
                      {copiedId === "dm" ? "Copied" : "Copy DM"}
                    </button>
                  </div>
                  <p className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                    {evaluation.blockH_application.outreachMessage}
                  </p>
                </div>
              </section>

              {/* Application Q&A */}
              {evaluation.blockH_application.applicationQuestions.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Application Question Drafts
                  </h3>
                  <div className="mt-3 space-y-3">
                    {evaluation.blockH_application.applicationQuestions.map(
                      (qa, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {qa.question}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText(`qa-${idx}`, qa.answer)}
                              className="shrink-0 font-semibold text-[#1D4ED8] hover:underline"
                            >
                              {copiedId === `qa-${idx}` ? "Copied" : "Copy"}
                            </button>
                          </div>
                          <p className="mt-1.5 leading-relaxed text-slate-700">
                            {qa.answer}
                          </p>
                        </div>
                      )
                    )}
                  </div>
                </section>
              )}
            </>
          )}

          {/* Phase 2: Block F Interview Prep & STAR Bank */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[#1D4ED8]" />
              <h3 className="font-display text-base font-bold text-slate-900">
                Block F · Interview Prep & Grounded STAR Bank
              </h3>
            </div>

            {evaluation.blockF_interview.starStories.length > 0 && (
              <div className="mt-4 space-y-4">
                {evaluation.blockF_interview.starStories.map((star, idx) => (
                  <article
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs"
                  >
                    <div className="font-bold text-slate-900">
                      Q: {star.question}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      Source: {star.sourceRole}
                    </div>
                    <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                      <div className="rounded-lg bg-white p-2.5">
                        <dt className="font-bold text-slate-500">Situation</dt>
                        <dd className="mt-0.5 text-slate-800">{star.situation}</dd>
                      </div>
                      <div className="rounded-lg bg-white p-2.5">
                        <dt className="font-bold text-slate-500">Task</dt>
                        <dd className="mt-0.5 text-slate-800">{star.task}</dd>
                      </div>
                      <div className="rounded-lg bg-white p-2.5">
                        <dt className="font-bold text-slate-500">Action</dt>
                        <dd className="mt-0.5 text-slate-800">{star.action}</dd>
                      </div>
                      <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2.5">
                        <dt className="font-bold text-[#0F766E]">Result</dt>
                        <dd className="mt-0.5 font-medium text-teal-950">
                          {star.result}
                        </dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            )}

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
                <div className="font-bold text-slate-900">
                  Sharp Questions to Ask Them
                </div>
                <ul className="mt-2 space-y-1.5 leading-relaxed text-slate-700">
                  {evaluation.blockF_interview.redFlagQuestionsToAsk.map(
                    (q, i) => (
                      <li key={i}>- {q}</li>
                    )
                  )}
                </ul>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-amber-950">
                  <ShieldAlert className="h-3.5 w-3.5 text-[#B45309]" />
                  Likely Interview Pushback
                </div>
                <ul className="mt-2 space-y-1.5 leading-relaxed text-amber-950/90">
                  {evaluation.blockF_interview.likelyPushback.map((p, i) => (
                    <li key={i}>- {p}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </div>

        {/* Right: Signature "You Press Submit" Gate + career-ops Kit Export */}
        <div className="space-y-5 lg:col-span-5">
          <section className="rounded-xl border-2 border-slate-900 bg-white p-5 shadow-xs">
            <h3 className="font-display text-lg font-bold text-slate-900">
              You Press Submit
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              YouDoYou will <strong>never</strong> auto-apply or blast applications behind your back. Verify every line, open the employer&apos;s posting directly, and submit on your own terms.
            </p>

            <div className="mt-4 space-y-2.5 text-xs">
              {[
                {
                  key: "reviewedScorecard" as const,
                  label: "Reviewed A-G fit score, gaps, and red flags",
                },
                {
                  key: "verifiedZeroFabrications" as const,
                  label: "Verified 0 fabricated skills or metrics in diff view",
                },
                {
                  key: "checkedAtsLint" as const,
                  label: "Checked single-column ATS resume & PDF export",
                },
                {
                  key: "reviewedCoverNote" as const,
                  label: "Reviewed cover note & answers in my own voice",
                },
                {
                  key: "readyToPressSubmitMyself" as const,
                  label: "I will open the posting and press Submit myself",
                },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 transition hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={checklist[item.key]}
                    onChange={() => toggleCheck(item.key)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  />
                  <span
                    className={
                      checklist[item.key]
                        ? "font-medium text-slate-900"
                        : "text-slate-700"
                    }
                  >
                    {item.label}
                  </span>
                </label>
              ))}
            </div>

            <div className="mt-5 space-y-2.5">
              {/* Direct Company Apply Link Finder / Verified Direct Link */}
              {effectiveDirectUrl ? (
                <div className="space-y-2">
                  <a
                    href={effectiveDirectUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-800"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Apply Directly on {effectiveDirectDomain || "Company Site"}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>

                  {job.directApplyUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-[11px] text-teal-900">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E]" />
                        Direct link found ({job.directApplySource || effectiveDirectDomain})
                      </span>
                      <button
                        type="button"
                        disabled={findingDirect}
                        onClick={() => void handleFindDirect()}
                        className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${findingDirect ? "animate-spin" : ""}`}
                        />
                        Re-search
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
                  <div className="flex items-start gap-2 text-xs text-blue-950">
                    <Search className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" />
                    <div>
                      <div className="font-bold">
                        No direct company apply link yet
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-blue-900/80">
                        Skip the crowded LinkedIn / Quick Apply pile. YouDoYou can search {job.company}&apos;s website and ATS boards for the direct application page.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={findingDirect}
                    onClick={() => void handleFindDirect()}
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:opacity-60"
                  >
                    {findingDirect ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Searching {job.company} &amp; ATS Boards...
                      </>
                    ) : (
                      <>
                        <Search className="h-3.5 w-3.5" />
                        Find Direct Company Apply Link
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Search result details, alternate direct links, and Google fallback */}
              {directResult && (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/90 p-3 text-[11px] text-slate-700">
                  <p className="leading-relaxed text-slate-800">
                    {directResult.note}
                  </p>
                  {directResult.candidates.length > 1 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="font-bold text-slate-500">
                        Other matches found:
                      </div>
                      {directResult.candidates.slice(0, 4).map((cand) => {
                        const isSelected = job.directApplyUrl === cand.url;
                        return (
                          <div
                            key={cand.url}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          >
                            <a
                              href={cand.url}
                              target="_blank"
                              rel="noreferrer"
                              className="min-w-0 flex-1 truncate font-semibold text-[#1D4ED8] hover:underline"
                              title={cand.url}
                            >
                              {cand.domain} · {cand.title}
                            </a>
                            {!isSelected && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateWorkspace({
                                    ...workspace,
                                    job: {
                                      ...job,
                                      directApplyUrl: cand.url,
                                      directApplySource: cand.domain,
                                      directApplyCheckedAt:
                                        new Date().toISOString(),
                                    },
                                    updatedAt: new Date().toISOString(),
                                  })
                                }
                                className="shrink-0 rounded border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                Use link
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <a
                    href={directResult.googleFallbackUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] hover:underline"
                  >
                    Open Google Search for &ldquo;{job.title}&rdquo; at {job.company}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}

              {/* Subtle link back to original LinkedIn / aggregator posting when applicable */}
              {job.url && sourceNeedsDirectLookup && (
                <a
                  href={job.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                >
                  Open Original {getDisplayDomain(job.url) || "Source"} Posting
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}

              <button
                type="button"
                onClick={() => {
                  onUpdateWorkspace({
                    ...workspace,
                    trackerStatus: "applied",
                    updatedAt: new Date().toISOString(),
                  });
                  onGoTracker();
                }}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition ${
                  allChecked
                    ? "bg-[#0F766E] text-white hover:bg-teal-800"
                    : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {workspace.trackerStatus === "applied"
                  ? "Marked Applied · View in Tracker"
                  : "I Pressed Submit · Mark Applied"}
              </button>
            </div>
          </section>

          {/* Export career-ops CLI compatible kit */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#1D4ED8]" />
              <h3 className="font-display text-sm font-bold text-slate-900">
                Export career-ops CLI Application Kit (.zip)
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Bundle{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                cv.md
              </code>
              ,{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                profile.yml
              </code>
              , the full A-H Markdown report, ATS-safe HTML resume, cover note, STAR interview prep, and tracker row—100% compatible with the upstream MIT-licensed{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                career-ops
              </code>{" "}
              repo.
            </p>
            <button
              type="button"
              disabled={downloadingKit}
              onClick={handleDownloadKit}
              className="mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
            >
              <Package className="h-3.5 w-3.5" />
              {downloadingKit
                ? "Packaging Kit..."
                : "Download career-ops Kit (.zip)"}
            </button>
          </section>
        </div>
      </div>

      {/* Relationship, Warm Intro & Communication Journal (always available even when gated) */}
      <JobRelationshipJournal
        workspace={workspace}
        onUpdateWorkspace={onUpdateWorkspace}
      />
    </div>
  );
}
