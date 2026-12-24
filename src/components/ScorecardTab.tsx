"use client";

import React, { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  XCircle,
} from "lucide-react";
import {
  getDisplayDomain,
  needsDirectApplyLookup,
  type DirectApplySearchResult,
} from "@/lib/direct-apply-utils";
import { WARMTH_META } from "@/lib/workspace-utils";
import type {
  ApplicationWorkspace,
  WorkspaceRefreshScope,
} from "@/lib/types";

interface ScorecardTabProps {
  workspace: ApplicationWorkspace;
  isMasterStale?: boolean;
  isRefreshing?: boolean;
  onGoTailor: () => void;
  onGoApply?: () => void;
  onMarkSkipped: () => void;
  onFindDirectLink?: (
    ws: ApplicationWorkspace
  ) => Promise<DirectApplySearchResult | null>;
  onRefreshWorkspace?: (
    scope: WorkspaceRefreshScope,
    userNote?: string
  ) => Promise<void>;
  onAddProofAndRescore?: (gapLabel: string, proofText: string) => Promise<void>;
}

function RadialScoreGauge({
  score,
  isSkip,
  isStrong,
}: {
  score: number;
  isSkip: boolean;
  isStrong: boolean;
}) {
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0.06, Math.min(1, score / 5));
  const dashOffset = circumference * (1 - pct);

  const strokeColor = isSkip
    ? "#F43F5E"
    : isStrong
    ? "#2DD4BF"
    : "#60A5FA";

  const glowColor = isSkip
    ? "rgba(244,63,94,0.45)"
    : isStrong
    ? "rgba(45,212,191,0.45)"
    : "rgba(96,165,250,0.45)";

  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
      <svg
        className="h-24 w-24 -rotate-90"
        viewBox="0 0 92 92"
        style={{ filter: `drop-shadow(0 0 12px ${glowColor})` }}
      >
        <circle
          cx="46"
          cy="46"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="6.5"
        />
        <circle
          cx="46"
          cy="46"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
        <span className="font-display text-2xl font-extrabold leading-none text-white">
          {score.toFixed(1)}
        </span>
        <span className="mt-0.5 text-[10px] font-semibold text-slate-400">
          of 5.0
        </span>
      </div>
    </div>
  );
}

export function ScorecardTab({
  workspace,
  isMasterStale = false,
  isRefreshing = false,
  onGoTailor,
  onGoApply,
  onMarkSkipped,
  onFindDirectLink,
  onRefreshWorkspace,
  onAddProofAndRescore,
}: ScorecardTabProps) {
  const { job, evaluation } = workspace;
  const [findingDirect, setFindingDirect] = useState(false);
  const [activeRefreshScope, setActiveRefreshScope] =
    useState<WorkspaceRefreshScope | null>(null);
  const [claimingGapIdx, setClaimingGapIdx] = useState<number | null>(null);
  const [gapProofText, setGapProofText] = useState("");
  const isSkip = evaluation.verdict === "skip" || evaluation.overallScore < 2.6;
  const isStrong = evaluation.verdict === "strong_apply";
  const needsDirect = needsDirectApplyLookup(job.url);
  const directDomain = getDisplayDomain(job.directApplyUrl);
  const warmthKey = workspace.relationship?.warmth || "cold";
  const warmthMeta = WARMTH_META[warmthKey];
  const contactsCount = workspace.relationship?.contacts?.length || 0;
  const scoreDelta =
    typeof workspace.previousOverallScore === "number" &&
    Math.abs(evaluation.overallScore - workspace.previousOverallScore) >= 0.05
      ? Math.round(
          (evaluation.overallScore - workspace.previousOverallScore) * 10
        ) / 10
      : null;

  const triggerRefresh = async (scope: WorkspaceRefreshScope) => {
    if (!onRefreshWorkspace || isRefreshing) return;
    setActiveRefreshScope(scope);
    try {
      await onRefreshWorkspace(scope);
    } finally {
      setActiveRefreshScope(null);
    }
  };

  const stageBg = isSkip
    ? "bg-[radial-gradient(ellipse_at_top_left,rgba(190,18,60,0.34)_0%,#090D1D_56%,#050814_100%)] border-rose-500/35"
    : isStrong
    ? "bg-[radial-gradient(ellipse_at_top_left,rgba(15,118,110,0.36)_0%,#090F21_56%,#050814_100%)] border-teal-400/35"
    : "bg-[radial-gradient(ellipse_at_top_left,rgba(29,78,216,0.34)_0%,#090F21_56%,#050814_100%)] border-blue-400/35";

  const pillBadge = isSkip
    ? "border-rose-400/40 bg-rose-500/20 text-rose-200"
    : isStrong
    ? "border-teal-400/40 bg-teal-500/20 text-teal-200"
    : "border-blue-400/40 bg-blue-500/20 text-blue-200";

  return (
    <div className="space-y-6">
      {/* Stale Master Resume / Canvas Banner */}
      {isMasterStale && onRefreshWorkspace && (
        <section className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50/95 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <div className="font-bold">
                Your Master Resume or YouDoYouCanvas changed since this job was scored
              </div>
              <p className="mt-0.5 text-amber-900/85">
                Run a fast Delta Rescore to re-check your gaps &amp; update the tailored resume without re-running the full evaluation.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void triggerRefresh("resume_only")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
            >
              {isRefreshing && activeRefreshScope === "resume_only" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Rewrite Resume Only
            </button>
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void triggerRefresh("delta_rescore")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isRefreshing && activeRefreshScope === "delta_rescore" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Delta Rescore + Rewrite
            </button>
          </div>
        </section>
      )}

      {/* Signature Sculpted Obsidian Verdict Stage (Block A) */}
      <section
        className={`relative overflow-hidden rounded-2xl border p-6 text-white shadow-[0_24px_60px_-24px_rgba(5,8,22,0.75)] ${stageBg}`}
      >
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <RadialScoreGauge
              score={evaluation.overallScore}
              isSkip={isSkip}
              isStrong={isStrong}
            />

            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${pillBadge}`}
                >
                  {isSkip
                    ? "Skip Recommended"
                    : isStrong
                    ? "Strong Apply"
                    : "Tailor & Apply"}
                </span>
                {scoreDelta !== null && workspace.previousOverallScore !== undefined && (
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                      scoreDelta > 0
                        ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                        : "border-amber-400/50 bg-amber-500/20 text-amber-200"
                    }`}
                  >
                    {workspace.previousOverallScore.toFixed(1)} →{" "}
                    {evaluation.overallScore.toFixed(1)} (
                    {scoreDelta > 0 ? `+${scoreDelta.toFixed(1)}` : scoreDelta.toFixed(1)}
                    )
                  </span>
                )}
                {onGoApply && (
                  <button
                    type="button"
                    onClick={onGoApply}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition hover:opacity-90 ${warmthMeta.darkBadgeClass}`}
                    title="Manage inside contacts, referrals, and communication log in Step 3"
                  >
                    <Users className="h-3 w-3" />
                    {warmthMeta.shortLabel}
                    {contactsCount > 0 ? ` (${contactsCount})` : ""}
                  </button>
                )}
                <span className="font-semibold text-white">{job.company}</span>
                <span className="text-slate-500">/</span>
                <span>{job.location}</span>
                <span className="text-slate-500">/</span>
                <span className="text-slate-200">{job.salaryRange}</span>
                {job.directApplyUrl ? (
                  <a
                    href={job.directApplyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-teal-400/45 bg-teal-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/30"
                    title="Direct company application link found by YouDoYou"
                  >
                    <Globe className="h-3 w-3" />
                    Apply Direct ({directDomain || "Company Site"})
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                ) : needsDirect && onFindDirectLink ? (
                  <button
                    type="button"
                    disabled={findingDirect}
                    onClick={async () => {
                      setFindingDirect(true);
                      try {
                        await onFindDirectLink(workspace);
                      } finally {
                        setFindingDirect(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-60"
                    title="Search the employer's website and ATS boards for a direct apply page"
                  >
                    {findingDirect ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Search className="h-3 w-3" />
                    )}
                    {findingDirect ? "Finding Direct Link..." : "Find Direct Apply Link"}
                  </button>
                ) : null}
                {job.url && (
                  <a
                    href={job.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-cyan-300 underline decoration-cyan-400/40 underline-offset-2 hover:text-cyan-200"
                  >
                    {needsDirect ? "Original Link" : "Posting"}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <h2 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight text-white">
                {evaluation.verdictHeadline}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {evaluation.verdictSummary}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            {onRefreshWorkspace && (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void triggerRefresh("delta_rescore")}
                title="Fast delta rescore + resume rewrite using your latest Master Resume & YouDoYouCanvas"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-60"
              >
                {isRefreshing && activeRefreshScope === "delta_rescore" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {isRefreshing && activeRefreshScope === "delta_rescore"
                  ? "Rescoring..."
                  : "Delta Rescore"}
              </button>
            )}
            {isSkip ? (
              <button
                type="button"
                onClick={onMarkSkipped}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E11D48] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(225,29,72,0.45)] hover:bg-rose-500"
              >
                <Ban className="h-4 w-4" />
                Save My Time (Mark Skipped)
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoTailor}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-slate-950 shadow-md hover:bg-slate-100"
              >
                Inspect Honest Diff & ATS PDF
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Prompt-injection caught alert (Block G highlight) */}
        {evaluation.blockG_legitimacy.promptInjectionDetected && (
          <div className="mt-5 rounded-xl border border-rose-400/40 bg-rose-950/75 p-4 text-xs text-rose-100 backdrop-blur-sm">
            <div className="flex items-center gap-2 font-bold text-rose-300">
              <AlertOctagon className="h-4 w-4 shrink-0" />
              Prompt-Injection Attempt Detected & Ignored (Block G Security Gate)
            </div>
            <p className="mt-1 text-rose-100/85">
              Job descriptions are treated strictly as untrusted data. YouDoYou caught and refused an embedded instruction inside this posting:
            </p>
            {evaluation.blockG_legitimacy.promptInjectionQuote && (
              <blockquote className="mt-2 rounded-lg border border-rose-500/30 bg-black/40 px-3 py-2 font-mono text-[11px] text-rose-200">
                {evaluation.blockG_legitimacy.promptInjectionQuote}
              </blockquote>
            )}
          </div>
        )}
      </section>

      {/* 6-Axis Fit Breakdown */}
      <section className="studio-card rounded-2xl p-5">
        <h3 className="font-display text-base font-bold text-slate-900">
          Block A · Six-Axis Fit Breakdown
        </h3>
        <div className="mt-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {evaluation.axes.map((axis) => {
            const pct = Math.min(100, Math.max(8, (axis.score / 5) * 100));
            const barColor =
              axis.score >= 4.0
                ? "bg-gradient-to-r from-[#0F766E] to-[#14B8A6]"
                : axis.score >= 3.0
                ? "bg-gradient-to-r from-[#1D4ED8] to-[#3B82F6]"
                : "bg-gradient-to-r from-[#BE123C] to-[#F43F5E]";
            return (
              <div
                key={axis.label}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 transition hover:border-slate-300 hover:bg-white"
              >
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    {axis.label}
                  </span>
                  <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {axis.score.toFixed(1)}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                  {axis.note}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Block B: Requirement-by-Requirement Verified Evidence */}
      <section className="studio-card rounded-2xl p-5">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900">
            Block B · Requirement-to-Evidence Proof Matrix
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Every green match cites an exact verified fact from your Master Resume or YouDoYouCanvas.
          </p>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4">Job Requirement</th>
                <th className="py-2.5 pr-4">Verified Evidence Citation</th>
                <th className="py-2.5">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {evaluation.blockB_matches.map((row, idx) => (
                <tr key={idx} className="align-top transition hover:bg-slate-50/80">
                  <td className="py-3.5 pr-4 whitespace-nowrap">
                    {row.status === "verified" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 font-semibold text-[#0F766E]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Verified
                      </span>
                    )}
                    {row.status === "partial" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-[#B45309]">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Partial
                      </span>
                    )}
                    {row.status === "missing" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-semibold text-[#BE123C]">
                        <XCircle className="h-3.5 w-3.5" />
                        Missing
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 pr-4 font-semibold text-slate-900">
                    {row.requirement}
                  </td>
                  <td className="py-3.5 pr-4 leading-relaxed text-slate-600">
                    {row.evidenceQuote}
                  </td>
                  <td className="py-3.5 font-mono text-[11px] text-slate-500">
                    {row.sourceRole}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Blocks C, D, E, G in clean 2x2 grid */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="studio-card rounded-2xl p-5">
          <h3 className="font-display text-base font-bold text-slate-900">
            Block C · Honest Skill Gaps & Mitigation
          </h3>
          {evaluation.blockC_gaps.length === 0 ? (
            <p className="mt-3 text-sm text-[#0F766E]">
              No material skill gaps flagged against your Master Resume.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {evaluation.blockC_gaps.map((g, i) => {
                const isClaiming = claimingGapIdx === i;
                return (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {g.gap}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            g.severity === "high"
                              ? "bg-rose-100 text-[#BE123C]"
                              : g.severity === "medium"
                              ? "bg-amber-100 text-[#B45309]"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {g.severity} gap
                        </span>
                        {onAddProofAndRescore && (
                          <button
                            type="button"
                            disabled={isRefreshing}
                            onClick={() => {
                              setClaimingGapIdx(isClaiming ? null : i);
                              setGapProofText("");
                            }}
                            className="inline-flex items-center gap-0.5 rounded-md border border-teal-300 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-[#0F766E] hover:bg-teal-100 disabled:opacity-50"
                            title="Pin real experience you forgot on your resume and immediately delta-rescore"
                          >
                            <Plus className="h-3 w-3" />
                            Actually, I have this
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-600">
                      {g.honestStrategy}
                    </p>
                    {isClaiming && onAddProofAndRescore && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!gapProofText.trim() || isRefreshing) return;
                          const proof = gapProofText.trim();
                          setClaimingGapIdx(null);
                          setGapProofText("");
                          await onAddProofAndRescore(g.gap, proof);
                        }}
                        className="mt-2.5 space-y-2 rounded-lg border border-teal-200 bg-white p-2.5"
                      >
                        <label className="block text-[11px] font-semibold text-slate-800">
                          Describe your real experience with &ldquo;{g.gap}&rdquo; (saved to YouDoYouCanvas &amp; Master Resume, then delta-rescored):
                        </label>
                        <textarea
                          rows={2}
                          required
                          value={gapProofText}
                          onChange={(e) => setGapProofText(e.target.value)}
                          placeholder="e.g., Built production RAG pipelines on Vertex AI & FastAPI serving 40K queries/day at Acme Corp (2024)."
                          className="w-full resize-none rounded-md border border-slate-200 p-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setClaimingGapIdx(null)}
                            className="rounded-md px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={isRefreshing || !gapProofText.trim()}
                            className="inline-flex items-center gap-1 rounded-md bg-[#0F766E] px-3 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            {isRefreshing ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            Save Proof &amp; Delta Rescore
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="studio-card rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-slate-900">
              Block G · Legitimacy & Red-Flag Audit
            </h3>
            {evaluation.blockG_legitimacy.trustLevel === "high" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-[#0F766E]">
                <ShieldCheck className="h-3.5 w-3.5" />
                High Trust
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-[#BE123C]">
                <ShieldAlert className="h-3.5 w-3.5" />
                {evaluation.blockG_legitimacy.trustLevel === "high_risk"
                  ? "High Risk"
                  : "Caution"}
              </span>
            )}
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
            {evaluation.blockG_legitimacy.signals.map((sig, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                <span>{sig}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="studio-card rounded-2xl p-5">
          <h3 className="font-display text-base font-bold text-slate-900">
            Block D · Level, Scope & Comp Calibration
          </h3>
          <dl className="mt-3 space-y-2.5 text-xs">
            <div>
              <dt className="font-semibold text-slate-500">Target Level</dt>
              <dd className="mt-0.5 text-slate-900">
                {evaluation.blockD_compLevel.targetLevel}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">Calibration</dt>
              <dd className="mt-0.5 text-slate-700">
                {evaluation.blockD_compLevel.candidateCalibration}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">Comp Assessment</dt>
              <dd className="mt-0.5 text-slate-700">
                {evaluation.blockD_compLevel.compAssessment}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-500">Title Signal</dt>
              <dd className="mt-0.5 text-slate-700">
                {evaluation.blockD_compLevel.titleSignal}
              </dd>
            </div>
          </dl>
        </section>

        <section className="studio-card rounded-2xl p-5">
          <h3 className="font-display text-base font-bold text-slate-900">
            Block E · Tailoring Plan & Hard Boundaries
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-slate-700">
            {evaluation.blockE_tailorPlan.summaryAngle}
          </p>
          <div className="mt-3">
            <div className="text-[11px] font-semibold text-slate-500">
              Verified keywords to foreground
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {evaluation.blockE_tailorPlan.keywordsToGround.map((k) => (
                <span
                  key={k}
                  className="rounded-md bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#1D4ED8]"
                >
                  {k}
                </span>
              ))}
            </div>
          </div>
          {evaluation.blockE_tailorPlan.doNotClaim.length > 0 && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/70 p-3">
              <div className="text-[11px] font-bold text-[#BE123C]">
                Do Not Claim (Absent from Master Resume)
              </div>
              <ul className="mt-1 space-y-1 text-xs text-rose-950">
                {evaluation.blockE_tailorPlan.doNotClaim.map((d, idx) => (
                  <li key={idx}>- {d}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
