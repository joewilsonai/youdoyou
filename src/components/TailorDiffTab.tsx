"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Loader2,
  Mic,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { runAtsLint } from "@/lib/ats-lint";
import { buildResumeFilename, renderAtsCvHtml } from "@/lib/cv-renderer";
import type {
  ApplicationWorkspace,
  CvTemplateId,
  FlaggedTermLocation,
  MasterResume,
  TailoredResumeResult,
  WorkspaceRefreshScope,
} from "@/lib/types";

export interface LiveEditMasterSyncPayload {
  section: "summary" | "competency" | "bullet" | "all";
  text?: string;
  company?: string;
  role?: string;
  expId?: string;
  tailored: TailoredResumeResult;
}

interface TailorDiffTabProps {
  master: MasterResume;
  workspace: ApplicationWorkspace;
  template: CvTemplateId;
  liveBoardNotes?: string[];
  isMasterStale?: boolean;
  isRefreshing?: boolean;
  onChangeTemplate: (t: CvTemplateId) => void;
  onGoApply: () => void;
  onReviewWithLiz?: () => void;
  onRefreshWorkspace?: (
    scope: WorkspaceRefreshScope,
    userNote?: string
  ) => Promise<void>;
  onUpdateTailored?: (nextTailored: TailoredResumeResult) => void;
  onApproveTermToMaster?: (term: string) => void;
  onSaveLiveEditToMaster?: (payload: LiveEditMasterSyncPayload) => void;
}

export function TailorDiffTab({
  master,
  workspace,
  template,
  liveBoardNotes = [],
  isMasterStale = false,
  isRefreshing = false,
  onChangeTemplate,
  onGoApply,
  onReviewWithLiz,
  onRefreshWorkspace,
  onUpdateTailored,
  onApproveTermToMaster,
  onSaveLiveEditToMaster,
}: TailorDiffTabProps) {
  const [showLintDetails, setShowLintDetails] = useState(false);
  const [showRewriteBar, setShowRewriteBar] = useState(false);
  const [steeringNote, setSteeringNote] = useState("");
  const [activeScope, setActiveScope] = useState<WorkspaceRefreshScope | null>(
    null
  );
  const [paneMode, setPaneMode] = useState<"preview" | "edit">("preview");
  const [focusedSection, setFocusedSection] = useState<string | null>(null);
  const [newSkillText, setNewSkillText] = useState("");
  const [hasUnsyncedEdits, setHasUnsyncedEdits] = useState(false);
  const [savedBulletKeys, setSavedBulletKeys] = useState<Record<string, boolean>>({});

  const tailored = workspace.tailored;

  const resumeFilename = useMemo(
    () =>
      buildResumeFilename(master.fullName, {
        title: workspace.job.title,
        company: workspace.job.company,
      }),
    [master.fullName, workspace.job.title, workspace.job.company]
  );

  // Spotless HTML without any visual highlights — used for ATS lint, Print/PDF, and HTML download
  const exportHtml = useMemo(
    () =>
      renderAtsCvHtml(master, tailored, template, {
        title: workspace.job.title,
        company: workspace.job.company,
      }),
    [master, tailored, workspace.job.title, workspace.job.company, template]
  );

  const lint = useMemo(
    () => runAtsLint(master, tailored, exportHtml, liveBoardNotes),
    [master, tailored, exportHtml, liveBoardNotes]
  );

  const flaggedItems = useMemo(() => lint.flaggedItems || [], [lint.flaggedItems]);
  const flaggedTermStrings = useMemo(
    () => flaggedItems.map((f) => f.term),
    [flaggedItems]
  );
  const flaggedLowerSet = useMemo(
    () => new Set(flaggedTermStrings.map((t) => t.toLowerCase())),
    [flaggedTermStrings]
  );

  // On-screen preview highlights any flagged terms in bright amber so you spot them instantly
  const previewHtml = useMemo(
    () =>
      flaggedTermStrings.length > 0
        ? renderAtsCvHtml(
            master,
            tailored,
            template,
            {
              title: workspace.job.title,
              company: workspace.job.company,
            },
            { highlightTerms: flaggedTermStrings }
          )
        : exportHtml,
    [
      master,
      tailored,
      template,
      workspace.job.title,
      workspace.job.company,
      flaggedTermStrings,
      exportHtml,
    ]
  );

  const commitTailored = (
    next: TailoredResumeResult,
    markUnsynced = true
  ) => {
    if (!onUpdateTailored) return;
    const totalBullets = next.experience.reduce(
      (acc, e) => acc + e.bullets.length,
      0
    );
    onUpdateTailored({
      ...next,
      integrityAudit: {
        ...next.integrityAudit,
        verifiedBulletCount: totalBullets,
      },
    });
    if (markUnsynced) setHasUnsyncedEdits(true);
  };

  const jumpToEditLocation = (loc?: FlaggedTermLocation) => {
    setPaneMode("edit");
    if (!loc) return;
    const targetId =
      loc.section === "experience" && loc.expId
        ? `edit-exp-${loc.expId}`
        : loc.section === "project" && loc.projId
        ? `edit-proj-${loc.projId}`
        : `edit-${loc.section}`;
    setFocusedSection(targetId);
    setTimeout(() => {
      document
        .getElementById(targetId)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
    setTimeout(() => {
      setFocusedSection((cur) => (cur === targetId ? null : cur));
    }, 3000);
  };

  const handleRemoveFlaggedTerm = (term: string, locations: FlaggedTermLocation[]) => {
    const lower = term.toLowerCase();
    const nextCompetencies = tailored.coreCompetencies.filter(
      (c) => c.toLowerCase().trim() !== lower
    );
    const nextUnverified = (
      tailored.integrityAudit.unverifiedTermsFlagged || []
    ).filter((t) => t.toLowerCase().trim() !== lower);

    commitTailored(
      {
        ...tailored,
        coreCompetencies: nextCompetencies,
        integrityAudit: {
          ...tailored.integrityAudit,
          unverifiedTermsFlagged: nextUnverified,
          fabricatedSkillsCount: 0,
        },
      },
      false
    );

    // If the term also appears in prose (summary/headline/bullets), open the live editor right on it
    const nonCompLoc = locations.find((l) => l.section !== "competency");
    if (nonCompLoc) {
      jumpToEditLocation(nonCompLoc);
    }
  };

  const handleAddSkill = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newSkillText.trim();
    if (!clean) return;
    if (
      !tailored.coreCompetencies.some(
        (c) => c.toLowerCase() === clean.toLowerCase()
      )
    ) {
      commitTailored({
        ...tailored,
        coreCompetencies: [...tailored.coreCompetencies, clean],
      });
    }
    setNewSkillText("");
  };

  const handleUpdateBullet = (expId: string, bulletIdx: number, value: string) => {
    commitTailored({
      ...tailored,
      experience: tailored.experience.map((exp) =>
        exp.id === expId
          ? {
              ...exp,
              bullets: exp.bullets.map((b, i) => (i === bulletIdx ? value : b)),
            }
          : exp
      ),
    });
  };

  const handleMoveBullet = (expId: string, bulletIdx: number, dir: -1 | 1) => {
    const targetIdx = bulletIdx + dir;
    commitTailored({
      ...tailored,
      experience: tailored.experience.map((exp) => {
        if (exp.id !== expId) return exp;
        if (targetIdx < 0 || targetIdx >= exp.bullets.length) return exp;
        const copy = [...exp.bullets];
        const [moved] = copy.splice(bulletIdx, 1);
        copy.splice(targetIdx, 0, moved);
        return { ...exp, bullets: copy };
      }),
    });
  };

  const handleDeleteBullet = (expId: string, bulletIdx: number) => {
    commitTailored({
      ...tailored,
      experience: tailored.experience.map((exp) =>
        exp.id === expId
          ? { ...exp, bullets: exp.bullets.filter((_, i) => i !== bulletIdx) }
          : exp
      ),
    });
  };

  const handleAddBullet = (expId: string) => {
    commitTailored({
      ...tailored,
      experience: tailored.experience.map((exp) =>
        exp.id === expId ? { ...exp, bullets: [...exp.bullets, ""] } : exp
      ),
    });
  };

  const isBulletInMaster = (company: string, role: string, bullet: string): boolean => {
    const clean = bullet.trim().toLowerCase();
    if (!clean) return true;
    return master.experience.some(
      (e) =>
        (e.company.toLowerCase() === company.toLowerCase() ||
          e.role.toLowerCase() === role.toLowerCase()) &&
        e.bullets.some((b) => b.trim().toLowerCase() === clean)
    );
  };

  const triggerRefresh = async (scope: WorkspaceRefreshScope) => {
    if (!onRefreshWorkspace || isRefreshing) return;
    setActiveScope(scope);
    try {
      await onRefreshWorkspace(scope, steeringNote.trim() || undefined);
      setSteeringNote("");
      setShowRewriteBar(false);
      setHasUnsyncedEdits(false);
    } finally {
      setActiveScope(null);
    }
  };

  const handlePrintPdf = () => {
    const win = window.open("", "_blank", "width=920,height=1100");
    if (win) {
      win.document.open();
      win.document.write(exportHtml);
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
      frameDoc.write(exportHtml);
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
    const blob = new Blob([exportHtml], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${resumeFilename}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const textHasFlaggedTerm = (text: string): boolean => {
    const lower = text.toLowerCase();
    return flaggedTermStrings.some((term) => lower.includes(term.toLowerCase()));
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

      {/* Zero-Fabrication Flagged Terms Inspector (pinpoints exact locations + 1-click Verify/Remove/Edit Live) */}
      {flaggedItems.length > 0 && (
        <section
          id="flagged-terms-bar"
          className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 shadow-2xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <div className="font-bold">
                  Zero-Fabrication Audit flagged {flaggedItems.length} term
                  {flaggedItems.length === 1 ? "" : "s"} not found verbatim in your Master Resume
                </div>
                <p className="mt-0.5 text-amber-900/85">
                  Highlighted in amber inside the preview below. If it&apos;s real, click{" "}
                  <strong>True → Save to Master</strong> (zero AI rerun needed); otherwise remove or edit live.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {flaggedItems.map((item) => (
              <div
                key={item.term}
                className="flex flex-col gap-2.5 rounded-lg border border-amber-200 bg-white p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-xs font-bold text-amber-900">
                      {item.term}
                    </span>
                    <span className="text-[11px] text-slate-500">Found in:</span>
                    {item.locations.length > 0 ? (
                      item.locations.map((loc, idx) => (
                        <button
                          key={`${loc.label}-${idx}`}
                          type="button"
                          onClick={() => jumpToEditLocation(loc)}
                          className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-100"
                          title={`Jump to ${loc.label} in Live Editor`}
                        >
                          {loc.label}
                        </button>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        Core Competencies
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {onApproveTermToMaster && (
                    <button
                      type="button"
                      onClick={() => onApproveTermToMaster(item.term)}
                      className="inline-flex items-center gap-1 rounded-md bg-[#0F766E] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800"
                      title="Keep on this resume and permanently add to your Master Resume & YouDoYouCanvas"
                    >
                      <Check className="h-3.5 w-3.5" />
                      True → Save to Master
                    </button>
                  )}
                  {onUpdateTailored && (
                    <button
                      type="button"
                      onClick={() =>
                        handleRemoveFlaggedTerm(item.term, item.locations)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#BE123C] hover:bg-rose-100"
                      title="Remove from tailored resume immediately"
                    >
                      <X className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  )}
                  {onUpdateTailored && (
                    <button
                      type="button"
                      onClick={() => jumpToEditLocation(item.locations[0])}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit Live
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Integrity & ATS Audit Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            {flaggedItems.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById("flagged-terms-bar")
                    ?.scrollIntoView({ behavior: "smooth", block: "center" })
                }
                className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                {flaggedItems.length} Term
                {flaggedItems.length === 1 ? "" : "s"} to Verify
              </button>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-bold text-[#0F766E]">
                <ShieldCheck className="h-4 w-4" />
                0 Fabricated Skills
              </div>
            )}
            <div className="text-xs text-slate-600 tabular-nums">
              <strong className="text-slate-900">
                {tailored.integrityAudit.verifiedBulletCount}
              </strong>{" "}
              verified bullets ·{" "}
              <strong className="text-slate-900">
                {tailored.integrityAudit.reframedBulletCount}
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
          <p>{tailored.integrityAudit.auditNote}</p>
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

      {/* Split Pane: Left = Side-by-Side Diff Inspector | Right = Live ATS Preview / Live Editor */}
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
            {tailored.diffs.map((diff) => (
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
            Continue to Interview Prep &amp; Submit Gate
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {/* Right: Crisp Live ATS Preview OR Direct Live Resume Editor */}
        <div className="xl:col-span-7">
          <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                {onUpdateTailored ? (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPaneMode("preview")}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                        paneMode === "preview"
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      ATS Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaneMode("edit")}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                        paneMode === "edit"
                          ? "bg-[#1D4ED8] text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Pencil className="h-3 w-3" />
                      Edit Live
                    </button>
                  </div>
                ) : (
                  <span className="font-semibold text-slate-800">
                    Live Single-Column ATS Resume Preview ({template})
                  </span>
                )}
                {flaggedItems.length > 0 && paneMode === "preview" && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                    Amber highlights = screen preview only
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {hasUnsyncedEdits && onSaveLiveEditToMaster && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveLiveEditToMaster({
                        section: "all",
                        tailored,
                      });
                      setHasUnsyncedEdits(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-teal-800"
                    title="Push your live resume edits back into your Master Resume & YouDoYouCanvas without re-running AI"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    Sync Edits → Master &amp; Canvas
                  </button>
                )}
                <span className="font-mono text-[11px] text-slate-500">
                  Ligatures: OFF · Static Sans
                </span>
              </div>
            </div>

            {paneMode === "preview" ? (
              <iframe
                title="ATS Resume Preview"
                srcDoc={previewHtml}
                className="h-[820px] w-full bg-white"
              />
            ) : (
              <div className="max-h-[820px] space-y-5 overflow-y-auto p-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/50 px-3.5 py-2.5 text-[11px] text-slate-700">
                  <span>
                    Edits here update your <strong>ATS PDF &amp; HTML immediately</strong> (no AI rerun). Click{" "}
                    <strong>Save to Master</strong> on any item or sync all edits back to your Master Resume &amp; YouDoYouCanvas for future jobs.
                  </span>
                  {onSaveLiveEditToMaster && (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveLiveEditToMaster({
                          section: "all",
                          tailored,
                        });
                        setHasUnsyncedEdits(false);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                    >
                      <BookmarkPlus className="h-3 w-3" />
                      Save All → Master &amp; Canvas
                    </button>
                  )}
                </div>

                {/* Headline */}
                <div
                  id="edit-headline"
                  className={`rounded-xl border p-3.5 transition ${
                    focusedSection === "edit-headline"
                      ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-300"
                      : textHasFlaggedTerm(tailored.headline || "")
                      ? "border-amber-300 bg-amber-50/30"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <label className="block text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                    Tailored Headline
                  </label>
                  <input
                    value={tailored.headline}
                    onChange={(e) =>
                      commitTailored({ ...tailored, headline: e.target.value })
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                {/* Professional Summary */}
                <div
                  id="edit-summary"
                  className={`rounded-xl border p-3.5 transition ${
                    focusedSection === "edit-summary"
                      ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-300"
                      : textHasFlaggedTerm(tailored.summary || "")
                      ? "border-amber-300 bg-amber-50/30"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                      Professional Summary
                    </label>
                    {onSaveLiveEditToMaster && (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveLiveEditToMaster({
                            section: "summary",
                            text: tailored.summary,
                            tailored,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F766E] hover:bg-teal-100"
                      >
                        <BookmarkPlus className="h-3 w-3" />
                        Save Summary → Canvas
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={4}
                    value={tailored.summary}
                    onChange={(e) =>
                      commitTailored({ ...tailored, summary: e.target.value })
                    }
                    className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 p-2.5 text-xs leading-relaxed text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                {/* Core Competencies */}
                <div
                  id="edit-competency"
                  className={`rounded-xl border p-3.5 transition ${
                    focusedSection === "edit-competency"
                      ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-300"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <label className="block text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                    Core Competencies ({tailored.coreCompetencies.length})
                  </label>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {tailored.coreCompetencies.map((skill, idx) => {
                      const isFlagged = flaggedLowerSet.has(
                        skill.toLowerCase().trim()
                      );
                      return (
                        <span
                          key={`${skill}-${idx}`}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                            isFlagged
                              ? "border-amber-400 bg-amber-100 text-amber-950"
                              : "border-slate-200 bg-slate-50 text-slate-800"
                          }`}
                        >
                          <span>{skill}</span>
                          {isFlagged && onApproveTermToMaster && (
                            <button
                              type="button"
                              onClick={() => onApproveTermToMaster(skill)}
                              className="rounded-full bg-[#0F766E] px-1.5 py-0.5 text-[9px] font-bold text-white hover:bg-teal-800"
                              title="Confirm true and save to Master Resume & Canvas"
                            >
                              Save to Master
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              commitTailored({
                                ...tailored,
                                coreCompetencies:
                                  tailored.coreCompetencies.filter(
                                    (_, i) => i !== idx
                                  ),
                              })
                            }
                            className="rounded-full p-0.5 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                            title="Remove skill from this tailored resume"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                  <form onSubmit={handleAddSkill} className="mt-2.5 flex gap-2">
                    <input
                      value={newSkillText}
                      onChange={(e) => setNewSkillText(e.target.value)}
                      placeholder="Add a verified skill chip..."
                      className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </form>
                </div>

                {/* Work Experience Bullets */}
                <div className="space-y-3">
                  <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                    Work Experience ({tailored.experience.length} roles)
                  </div>
                  {tailored.experience.map((exp) => (
                    <div
                      key={exp.id}
                      id={`edit-exp-${exp.id}`}
                      className={`rounded-xl border p-3.5 transition ${
                        focusedSection === `edit-exp-${exp.id}`
                          ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-300"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-slate-900">
                            {exp.role}
                          </span>{" "}
                          <span className="text-xs font-semibold text-[#1D4ED8]">
                            @ {exp.company}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {exp.dates}
                        </span>
                      </div>

                      <div className="mt-2.5 space-y-2">
                        {exp.bullets.map((bullet, bIdx) => {
                          const bulletKey = `${exp.id}:${bIdx}`;
                          const flaggedHere = textHasFlaggedTerm(bullet);
                          const alreadyInMaster = isBulletInMaster(
                            exp.company,
                            exp.role,
                            bullet
                          );
                          return (
                            <div
                              key={bulletKey}
                              className={`rounded-lg border p-2 ${
                                flaggedHere
                                  ? "border-amber-300 bg-amber-50/40"
                                  : "border-slate-100 bg-slate-50/60"
                              }`}
                            >
                              <textarea
                                rows={2}
                                value={bullet}
                                onChange={(e) =>
                                  handleUpdateBullet(
                                    exp.id,
                                    bIdx,
                                    e.target.value
                                  )
                                }
                                placeholder="Write a concrete, verifiable action-impact bullet..."
                                className="w-full resize-y rounded-md border border-slate-200 bg-white p-2 text-xs leading-relaxed text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                              />
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={bIdx === 0}
                                    onClick={() =>
                                      handleMoveBullet(exp.id, bIdx, -1)
                                    }
                                    className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-800 disabled:opacity-30"
                                    title="Move bullet up"
                                  >
                                    <ArrowUp className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={bIdx === exp.bullets.length - 1}
                                    onClick={() =>
                                      handleMoveBullet(exp.id, bIdx, 1)
                                    }
                                    className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-800 disabled:opacity-30"
                                    title="Move bullet down"
                                  >
                                    <ArrowDown className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDeleteBullet(exp.id, bIdx)
                                    }
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    title="Delete bullet"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>

                                {onSaveLiveEditToMaster &&
                                  bullet.trim() &&
                                  !alreadyInMaster && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onSaveLiveEditToMaster({
                                          section: "bullet",
                                          text: bullet.trim(),
                                          company: exp.company,
                                          role: exp.role,
                                          expId: exp.id,
                                          tailored,
                                        });
                                        setSavedBulletKeys((prev) => ({
                                          ...prev,
                                          [bulletKey]: true,
                                        }));
                                      }}
                                      className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F766E] hover:bg-teal-100"
                                      title="Add this bullet to your Master Resume & YouDoYouCanvas for future roles"
                                    >
                                      {savedBulletKeys[bulletKey] ? (
                                        <>
                                          <Check className="h-3 w-3" />
                                          Saved to Master
                                        </>
                                      ) : (
                                        <>
                                          <BookmarkPlus className="h-3 w-3" />
                                          Save Bullet → Master
                                        </>
                                      )}
                                    </button>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAddBullet(exp.id)}
                        className="mt-2 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        <Plus className="h-3 w-3" />
                        Add Bullet
                      </button>
                    </div>
                  ))}
                </div>

                {/* Projects */}
                {tailored.projects && tailored.projects.length > 0 && (
                  <div className="space-y-3">
                    <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                      Projects ({tailored.projects.length})
                    </div>
                    {tailored.projects.map((proj) => (
                      <div
                        key={proj.id}
                        id={`edit-proj-${proj.id}`}
                        className={`rounded-xl border p-3.5 transition ${
                          focusedSection === `edit-proj-${proj.id}`
                            ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-300"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="text-xs font-bold text-slate-900">
                          {proj.name}
                        </div>
                        <textarea
                          rows={2}
                          value={proj.summary}
                          onChange={(e) =>
                            commitTailored({
                              ...tailored,
                              projects: tailored.projects.map((p) =>
                                p.id === proj.id
                                  ? { ...p, summary: e.target.value }
                                  : p
                              ),
                            })
                          }
                          className="mt-1.5 w-full resize-y rounded-md border border-slate-200 p-2 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                        />
                        <input
                          value={proj.tech.join(", ")}
                          onChange={(e) =>
                            commitTailored({
                              ...tailored,
                              projects: tailored.projects.map((p) =>
                                p.id === proj.id
                                  ? {
                                      ...p,
                                      tech: e.target.value
                                        .split(",")
                                        .map((t) => t.trim())
                                        .filter(Boolean),
                                    }
                                  : p
                              ),
                            })
                          }
                          placeholder="Tech stack (comma-separated)"
                          className="mt-1.5 w-full rounded-md border border-slate-200 px-2.5 py-1 text-[11px] text-slate-700 focus:border-[#1D4ED8] focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
