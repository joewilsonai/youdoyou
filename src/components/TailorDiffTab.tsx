"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Mic,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { runAtsLint } from "@/lib/ats-lint";
import { buildResumeFilename, renderAtsCvHtml } from "@/lib/cv-renderer";
import type {
  ApplicationWorkspace,
  CvTemplateId,
  MasterResume,
  WorkspaceRefreshScope,
} from "@/lib/types";

interface TailorDiffTabProps {
  master: MasterResume;
  workspace: ApplicationWorkspace;
  template: CvTemplateId;
  isMasterStale?: boolean;
  isRefreshing?: boolean;
  onChangeTemplate: (t: CvTemplateId) => void;
  onGoApply: () => void;
  onReviewWithLiz?: () => void;
  onRefreshWorkspace?: (
    scope: WorkspaceRefreshScope,
    userNote?: string
  ) => Promise<void>;
}

export function TailorDiffTab({
  master,
  workspace,
  template,
  isMasterStale = false,
  isRefreshing = false,
  onChangeTemplate,
  onGoApply,
  onReviewWithLiz,
  onRefreshWorkspace,
}: TailorDiffTabProps) {
  const [showLintDetails, setShowLintDetails] = useState(false);
  const [showRewriteBar, setShowRewriteBar] = useState(false);
  const [steeringNote, setSteeringNote] = useState("");
  const [activeScope, setActiveScope] = useState<WorkspaceRefreshScope | null>(
    null
  );

  const resumeFilename = useMemo(
    () =>
      buildResumeFilename(master.fullName, {
        title: workspace.job.title,
        company: workspace.job.company,
      }),
    [master.fullName, workspace.job.title, workspace.job.company]
  );

  const renderedHtml = useMemo(
    () =>
      renderAtsCvHtml(master, workspace.tailored, template, {
        title: workspace.job.title,
        company: workspace.job.company,
      }),
    [master, workspace.tailored, workspace.job.title, workspace.job.company, template]
  );

  const lint = useMemo(
    () => runAtsLint(master, workspace.tailored, renderedHtml),
    [master, workspace.tailored, renderedHtml]
  );

  const triggerRefresh = async (scope: WorkspaceRefreshScope) => {
    if (!onRefreshWorkspace || isRefreshing) return;
    setActiveScope(scope);
    try {
      await onRefreshWorkspace(scope, steeringNote.trim() || undefined);
      setSteeringNote("");
      setShowRewriteBar(false);
    } finally {
      setActiveScope(null);
    }
  };

  const handlePrintPdf = () => {
    const win = window.open("", "_blank", "width=920,height=1100");
    if (win) {
      win.document.open();
      win.document.write(renderedHtml);
      win.document.close();
      win.document.title = resumeFilename;
      win.focus();
      setTimeout(() => {
        win.print();
      }, 300);
      return;
    }

    // Fallback if browser blocks popups: print via hidden iframe and temporarily set parent document.title so Save as PDF gets the right filename.
    const prevTitle = document.title;
    document.title = resumeFilename;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const frameDoc = iframe.contentDocument;
    const frameWin = iframe.contentWindow;
    if (frameDoc && frameWin) {
      frameDoc.open();
      frameDoc.write(renderedHtml);
      frameDoc.close();
      frameDoc.title = resumeFilename;
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        document.title = prevTitle;
        iframe.remove();
      };
      frameWin.addEventListener("afterprint", cleanup, { once: true });
      setTimeout(() => {
        frameWin.focus();
        frameWin.print();
        setTimeout(cleanup, 60_000);
      }, 300);
    } else {
      document.title = prevTitle;
      iframe.remove();
    }
  };

  const handleDownloadHtml = () => {
    const blob = new Blob([renderedHtml], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${resumeFilename}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Stale Master Resume / Canvas Banner */}
      {isMasterStale && onRefreshWorkspace && (
        <section className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50/90 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <div className="font-bold">
                Your Master Resume or YouDoYouCanvas changed since this resume was tailored
              </div>
              <p className="mt-0.5 text-amber-900/85">
                Pull your new verified wins into this resume without re-running the full A–H evaluation.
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
              {isRefreshing && activeScope === "resume_only" ? (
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
              {isRefreshing && activeScope === "delta_rescore" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Delta Rescore + Rewrite
            </button>
          </div>
        </section>
      )}

      {/* Integrity & ATS Audit Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-bold text-[#0F766E]">
              <ShieldCheck className="h-4 w-4" />
              {workspace.tailored.integrityAudit.fabricatedSkillsCount} Fabricated
              Skills
            </div>
            <div className="text-xs text-slate-600 tabular-nums">
              <strong className="text-slate-900">
                {workspace.tailored.integrityAudit.verifiedBulletCount}
              </strong>{" "}
              verified bullets ·{" "}
              <strong className="text-slate-900">
                {workspace.tailored.integrityAudit.reframedBulletCount}
              </strong>{" "}
              honest edits
            </div>
            <button
              type="button"
              onClick={() => setShowLintDetails((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 tabular-nums"
            >
              ATS Lint: {lint.passed}/{lint.total} passed ({lint.score}%)
              {showLintDetails ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            {onRefreshWorkspace && (
              <button
                type="button"
                onClick={() => setShowRewriteBar((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#1D4ED8]" />
                Refresh / Rewrite
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {(["modern", "executive", "compact"] as CvTemplateId[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onChangeTemplate(t)}
                  className={`rounded-md px-2.5 py-1 font-semibold capitalize transition ${
                    template === t
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {onReviewWithLiz && (
              <button
                type="button"
                onClick={onReviewWithLiz}
                title={`Open Real-Talk Liz with this tailored resume and the ${workspace.job.company} Job Description already loaded`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-300 bg-[#0A1022] px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-slate-900"
              >
                <Mic className="h-3.5 w-3.5 text-cyan-300" />
                Review + JD with Liz
              </button>
            )}

            <button
              type="button"
              onClick={handlePrintPdf}
              title={`Saves as ${resumeFilename}.pdf`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save ATS PDF
            </button>

            <button
              type="button"
              onClick={handleDownloadHtml}
              title={`Downloads ${resumeFilename}.html`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              HTML
            </button>
          </div>
        </div>

        {/* Fast Incremental Rewrite / Delta Rescore drawer */}
        {showRewriteBar && onRefreshWorkspace && (
          <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
            <div className="text-xs font-bold text-slate-900">
              Incremental Refresh (No Full Re-Run)
            </div>
            <p className="mt-0.5 text-[11px] text-slate-600">
              Weaves your latest Master Resume &amp; YouDoYouCanvas edits into this role. Optionally add a quick instruction below.
            </p>
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
              <input
                value={steeringNote}
                onChange={(e) => setSteeringNote(e.target.value)}
                placeholder="Optional note (e.g., 'Lead with my new RAG architecture & Python production metrics')"
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
              />
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void triggerRefresh("resume_only")}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                {isRefreshing && activeScope === "resume_only" ? (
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
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {isRefreshing && activeScope === "delta_rescore" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Delta Rescore + Rewrite
              </button>
            </div>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <p>{workspace.tailored.integrityAudit.auditNote}</p>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
            Saves as: {resumeFilename}.pdf
          </span>
        </div>

        {showLintDetails && (
          <div className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-2">
            {lint.findings.map((f) => (
              <div
                key={f.id}
                className="flex items-start gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs"
              >
                {f.status === "pass" ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                )}
                <div>
                  <div className="font-semibold text-slate-900">{f.rule}</div>
                  <div className="text-slate-600">{f.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Split Pane: Left = Side-by-Side Diff Inspector | Right = Live ATS Resume Preview */}
      <div className="grid gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Side-by-Side Honest Diff
              </h3>
              <p className="text-xs text-slate-500">
                Inspect every single edit and verify its source in your Master Resume.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {workspace.tailored.diffs.map((diff) => (
              <article
                key={diff.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">
                    {diff.section} · {diff.role}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                      diff.kind === "reframed"
                        ? "bg-blue-50 text-[#1D4ED8]"
                        : diff.kind === "reordered"
                        ? "bg-teal-50 text-[#0F766E]"
                        : diff.kind === "trimmed"
                        ? "bg-amber-50 text-[#B45309]"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {diff.kind}
                  </span>
                </div>

                <div className="mt-3 space-y-2 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-slate-600">
                    <div className="mb-1 font-mono text-[10px] font-semibold text-slate-400">
                      BEFORE (Master Resume)
                    </div>
                    {diff.before}
                  </div>
                  <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2.5 text-slate-900">
                    <div className="mb-1 font-mono text-[10px] font-semibold text-[#0F766E]">
                      AFTER (Tailored)
                    </div>
                    {diff.after}
                  </div>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                  <strong className="text-slate-800">Why:</strong> {diff.reason}
                </p>
                <div className="mt-1.5 font-mono text-[11px] text-slate-500">
                  Source: {diff.verifiedSource}
                </div>
              </article>
            ))}
          </div>

          <button
            type="button"
            onClick={onGoApply}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            Continue to Interview Prep & Submit Gate
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {/* Right: Crisp Live ATS Preview Sheet */}
        <div className="xl:col-span-7">
          <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">
                Live Single-Column ATS Resume Preview ({template})
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                Ligatures: OFF · Fonts: Static Sans
              </span>
            </div>
            <iframe
              title="ATS Resume Preview"
              srcDoc={renderedHtml}
              className="h-[820px] w-full bg-white"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
