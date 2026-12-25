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
  const [savedSummary, setSavedSummary] = useState(false);
  const [showAllDiffs, setShowAllDiffs] = useState(false);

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
    const bulletKey = `${expId}:${bulletIdx}`;
    setSavedBulletKeys((prev) => {
      if (!prev[bulletKey]) return prev;
      const next = { ...prev };
      delete next[bulletKey];
      return next;
    });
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

  const hasCollapsedDiffs = tailored.diffs.length > 5;
  const visibleDiffs =
    hasCollapsedDiffs && !showAllDiffs
      ? tailored.diffs.slice(0, 4)
      : tailored.diffs;

  const renderUnsyncedBar = (paddingClass: string) =>
    hasUnsyncedEdits && onSaveLiveEditToMaster ? (
      <div
        role="status"
        className="sticky top-0 z-10 border-b border-tone-pass-border bg-surface-elevated"
      >
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 bg-tone-pass-bg ${paddingClass} py-2.5 text-xs`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-tone-pass-solid"
              aria-hidden="true"
            />
            <p className="min-w-0 leading-snug text-ink-2">
              <strong className="font-semibold text-tone-pass-ink">
                Unsynced live edits
              </strong>
              {" — already live in your PDF. Save back to Master Resume & Canvas for future jobs?"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onSaveLiveEditToMaster({
                  section: "all",
                  tailored,
                });
                setHasUnsyncedEdits(false);
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-[10px] bg-tone-pass-solid px-2.5 text-[11px] font-semibold text-white transition-colors hover:brightness-110"
              title="Push your live resume edits back into your Master Resume & YouDoYouCanvas without re-running AI"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Sync Edits → Master &amp; Canvas
            </button>
            <button
              type="button"
              onClick={() => setHasUnsyncedEdits(false)}
              className="inline-flex h-7 items-center rounded-[10px] px-2 text-[11px] font-medium text-tone-pass-ink transition-colors hover:bg-tone-pass-bg-hover"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <div className="space-y-5">
      {/* Stale Master Resume / Canvas Banner */}
      {isMasterStale && onRefreshWorkspace && (
        <section className="flex flex-col gap-3 rounded-[18px] border border-tone-warn-border bg-tone-warn-bg p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5 text-xs">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-tone-warn-ink" />
            <div className="min-w-0">
              <div className="font-semibold text-tone-warn-ink">
                Your Master Resume or YouDoYouCanvas changed since this resume was tailored
              </div>
              <p className="mt-0.5 text-ink-2">
                Pull your new verified wins into this resume without re-running the full A–H evaluation.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void triggerRefresh("resume_only")}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-tone-warn-border bg-surface-well px-3 text-xs font-semibold text-tone-warn-ink transition-colors hover:bg-tone-warn-bg-hover disabled:opacity-60"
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
              className="ydy-tint-btn inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold disabled:opacity-60"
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
          className="rounded-[18px] border border-tone-warn-border bg-tone-warn-bg p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2.5 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-tone-warn-ink" />
              <div className="min-w-0">
                <div className="font-semibold text-tone-warn-ink tabular-nums">
                  Zero-Fabrication Audit flagged {flaggedItems.length} term
                  {flaggedItems.length === 1 ? "" : "s"} not found verbatim in your Master Resume
                </div>
                <p className="mt-0.5 text-ink-2">
                  Highlighted in amber inside the preview below. If it&apos;s real, click{" "}
                  <strong className="font-semibold text-ink-1">
                    True → Save to Master
                  </strong>{" "}
                  (zero AI rerun needed); otherwise remove or edit live.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {flaggedItems.map((item) => (
              <div
                key={item.term}
                className="flex flex-col gap-2.5 rounded-xl border border-tone-warn-border bg-surface-panel p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-tone-warn-border bg-tone-warn-bg px-2 py-0.5 font-mono text-xs font-semibold text-tone-warn-ink">
                      {item.term}
                    </span>
                    <span className="text-[11px] text-ink-3">Found in:</span>
                    {item.locations.length > 0 ? (
                      item.locations.map((loc, idx) => (
                        <button
                          key={`${loc.label}-${idx}`}
                          type="button"
                          onClick={() => jumpToEditLocation(loc)}
                          className="rounded-full border border-tone-info-border bg-tone-info-bg px-2.5 py-0.5 text-[11px] font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover"
                          title={`Jump to ${loc.label} in Live Editor`}
                        >
                          {loc.label}
                        </button>
                      ))
                    ) : (
                      <span className="text-[11px] text-ink-3">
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
                      className="inline-flex items-center gap-1 rounded-[10px] bg-tone-pass-solid px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:brightness-110"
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
                      className="inline-flex items-center gap-1 rounded-[10px] border border-tone-stop-border bg-tone-stop-bg px-2.5 py-1.5 text-[11px] font-semibold text-tone-stop-ink transition-colors hover:bg-tone-stop-bg-hover"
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
                      className="inline-flex items-center gap-1 rounded-[10px] border border-hairline bg-surface-well px-2.5 py-1.5 text-[11px] font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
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

      {/* Streamlined 2-Row Executive Audit & Export Toolbar */}
      <section className="studio-card rounded-[18px] p-4 sm:px-5 sm:py-4">
        {/* Row 1: Audit & Integrity (Left) | Export & Coach Actions (Right) */}
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          {/* Left: Audit & Integrity */}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {flaggedItems.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById("flagged-terms-bar")
                    ?.scrollIntoView({ behavior: "smooth", block: "center" })
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-tone-warn-border bg-tone-warn-bg px-3 text-xs font-semibold text-tone-warn-ink tabular-nums transition-colors hover:bg-tone-warn-bg-hover"
              >
                <AlertTriangle className="h-3.5 w-3.5 text-tone-warn-ink" />
                {flaggedItems.length} Term
                {flaggedItems.length === 1 ? "" : "s"} to Verify
              </button>
            ) : (
              <div
                className="inline-flex h-9 max-w-full min-w-0 items-center gap-2 overflow-hidden rounded-[10px] border border-tone-pass-border bg-tone-pass-bg px-2.5 text-xs text-tone-pass-ink"
                title={`Verified zero-fabrication resume — saves as ${resumeFilename}.pdf`}
              >
                <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-tone-pass-ink">
                  <ShieldCheck className="h-3.5 w-3.5 text-tone-pass-ink" />
                  Verified &amp; Ready
                </span>
                <span
                  className="h-3.5 w-px shrink-0 bg-tone-pass-border"
                  aria-hidden="true"
                />
                <span className="inline-flex min-w-0 flex-1 max-w-[155px] items-center rounded-md border border-tone-pass-border bg-surface-well px-1.5 py-0.5 font-mono text-[11px] font-medium text-tone-pass-ink sm:max-w-[270px]">
                  <span className="truncate">{resumeFilename}</span>
                  <span className="shrink-0">.pdf</span>
                </span>
              </div>
            )}

            <button
              type="button"
              aria-expanded={showLintDetails}
              onClick={() => setShowLintDetails((v) => !v)}
              title={`ATS Lint score: ${lint.score}% — click to inspect all ${lint.total} rules`}
              className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-semibold tabular-nums transition-colors ${
                showLintDetails
                  ? "border-hairline-strong bg-surface-elevated text-ink-1"
                  : "border-hairline bg-surface-well text-ink-2 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
              }`}
            >
              <span>
                ATS Lint {lint.passed}/{lint.total}
              </span>
              {showLintDetails ? (
                <ChevronUp className="h-3.5 w-3.5 text-ink-3" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-ink-3" />
              )}
            </button>

            {onRefreshWorkspace && (
              <button
                type="button"
                aria-expanded={showRewriteBar}
                onClick={() => setShowRewriteBar((v) => !v)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-semibold transition-colors ${
                  showRewriteBar
                    ? "border-tone-info-border bg-tone-info-bg text-tone-info-ink"
                    : "border-hairline bg-surface-well text-ink-2 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
                }`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    showRewriteBar ? "text-tone-info-ink" : "text-ink-3"
                  }`}
                />
                Rewrite
              </button>
            )}
          </div>

          {/* Right: Export & Coach Actions (unified h-9 controls) */}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div
              className="ydy-segmented inline-flex h-9 items-center gap-0.5 rounded-xl p-1 text-xs"
              role="group"
              aria-label="Resume template"
            >
              {(["modern", "executive", "compact"] as CvTemplateId[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onChangeTemplate(t)}
                  className={`inline-flex h-full items-center rounded-[8px] px-2.5 text-xs font-semibold capitalize transition-colors ${
                    template === t
                      ? "ydy-segmented-active"
                      : "text-ink-2 hover:text-ink-1"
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
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-tone-info-border bg-tone-info-bg px-3.5 text-xs font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover"
              >
                <Mic className="h-3.5 w-3.5 text-tone-info-ink" />
                Review + JD with Liz
              </button>
            )}

            <button
              type="button"
              onClick={handlePrintPdf}
              title={`Saves as ${resumeFilename}.pdf`}
              className="ydy-tint-btn inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-xs font-semibold"
            >
              <Printer className="h-3.5 w-3.5" />
              Save ATS PDF
            </button>

            <button
              type="button"
              onClick={handleDownloadHtml}
              title={`Downloads ${resumeFilename}.html`}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-2.5 text-xs font-semibold text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
            >
              <Download className="h-3.5 w-3.5" />
              HTML
            </button>
          </div>
        </div>

        {/* Row 2: Quiet Metadata Strip */}
        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-hairline pt-2.5 text-xs text-ink-3">
          <span className="shrink-0 text-ink-2 tabular-nums">
            <strong className="font-semibold text-ink-1">
              {tailored.integrityAudit.verifiedBulletCount}
            </strong>{" "}
            verified bullets
            <span className="mx-1.5 text-ink-3" aria-hidden="true">
              ·
            </span>
            <strong className="font-semibold text-ink-1">
              {tailored.integrityAudit.reframedBulletCount}
            </strong>{" "}
            honest edits
          </span>
          {tailored.integrityAudit.auditNote && (
            <>
              <span
                className="hidden text-ink-3 sm:inline"
                aria-hidden="true"
              >
                ·
              </span>
              <p className="min-w-0 leading-snug text-ink-3">
                {tailored.integrityAudit.auditNote}
              </p>
            </>
          )}
        </div>

        {/* Fast Incremental Rewrite / Delta Rescore drawer */}
        {showRewriteBar && onRefreshWorkspace && (
          <div className="mt-3.5 rounded-xl border border-tone-info-border bg-tone-info-bg p-3.5">
            <div className="text-xs font-semibold text-ink-1">
              Incremental Refresh (No Full Re-Run)
            </div>
            <p className="mt-0.5 text-[11px] text-ink-2">
              Weaves your latest Master Resume &amp; YouDoYouCanvas edits into this role. Optionally add a quick instruction below.
            </p>
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
              <input
                value={steeringNote}
                onChange={(e) => setSteeringNote(e.target.value)}
                placeholder="Optional note (e.g., 'Lead with my new RAG architecture & Python production metrics')"
                className="h-9 min-w-0 flex-1 rounded-[10px] border border-hairline bg-surface-input px-3 text-xs text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
              />
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void triggerRefresh("resume_only")}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover disabled:opacity-60"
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
                className="ydy-tint-btn inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold disabled:opacity-60"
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

        {/* Collapsible 8-Rule ATS Lint Details */}
        {showLintDetails && (
          <div className="mt-3.5 border-t border-hairline pt-3.5">
            <div className="mb-2.5 flex items-center justify-between text-[11px] font-semibold text-ink-3">
              <span>8-Rule ATS Hygiene Checks</span>
              <span className="tabular-nums text-ink-2">
                {lint.passed}/{lint.total} passed ({lint.score}%)
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {lint.findings.map((f) => (
                <div
                  key={f.id}
                  className={`flex min-w-0 items-start gap-2 rounded-xl border p-2.5 text-xs ${
                    f.status === "pass"
                      ? "border-hairline bg-surface-well"
                      : "border-tone-warn-border bg-tone-warn-bg"
                  }`}
                >
                  {f.status === "pass" ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tone-pass-ink" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tone-warn-ink" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-ink-1">{f.rule}</div>
                    <div className="text-ink-2">{f.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Split Pane: Left = Side-by-Side Diff Inspector | Right = Live ATS Preview / Live Editor */}
      <div className="grid gap-6 xl:grid-cols-12">
        <div className="min-w-0 space-y-3.5 xl:col-span-5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold tracking-tight text-ink-1">
                Side-by-Side Honest Diff
              </h3>
              <p className="mt-0.5 text-xs text-ink-2">
                Inspect every edit and verify its source in your Master Resume.
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-hairline bg-surface-well px-2.5 py-0.5 text-[11px] font-semibold text-ink-2 tabular-nums">
              {tailored.diffs.length}{" "}
              {tailored.diffs.length === 1 ? "edit" : "edits"}
            </span>
          </div>

          <div className="space-y-2.5">
            {visibleDiffs.map((diff) => (
              <article
                key={diff.id}
                className="studio-card overflow-hidden rounded-[18px] transition-colors hover:border-hairline-strong"
              >
                <div className="flex items-center justify-between gap-2 border-b border-hairline bg-surface-well px-3.5 py-2">
                  <span className="min-w-0 truncate text-xs font-semibold text-ink-1">
                    {diff.section}
                    <span className="mx-1.5 text-ink-3" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-medium text-ink-2">
                      {diff.role}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold capitalize ${
                      diff.kind === "reframed"
                        ? "border-tone-info-border bg-tone-info-bg text-tone-info-ink"
                        : diff.kind === "reordered"
                        ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                        : diff.kind === "trimmed"
                        ? "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink"
                        : "border-hairline bg-surface-elevated text-ink-2"
                    }`}
                  >
                    {diff.kind}
                  </span>
                </div>

                <div className="p-3">
                  <div className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
                    <div className="border-l-[3px] border-l-tone-stop-border bg-tone-stop-bg px-3 py-2">
                      <div className="mb-0.5 flex items-center gap-1 font-mono text-[10px] font-semibold tracking-wider text-tone-stop-ink uppercase">
                        <span aria-hidden="true">&minus;</span>
                        <span>Before · Master Resume</span>
                      </div>
                      <p className="text-xs leading-[1.45] text-ink-2">
                        {diff.before}
                      </p>
                    </div>
                    <div className="border-l-[3px] border-l-tone-pass-border bg-tone-pass-bg px-3 py-2">
                      <div className="mb-0.5 flex items-center gap-1 font-mono text-[10px] font-semibold tracking-wider text-tone-pass-ink uppercase">
                        <span aria-hidden="true">+</span>
                        <span>After · Tailored</span>
                      </div>
                      <p className="text-xs leading-[1.45] font-medium text-ink-1">
                        {diff.after}
                      </p>
                    </div>
                  </div>

                  <p className="mt-2 text-[11.5px] leading-relaxed text-ink-2">
                    <strong className="font-semibold text-ink-1">
                      Why:
                    </strong>{" "}
                    {diff.reason}
                  </p>
                  <div className="mt-1 font-mono text-[10.5px] leading-snug text-ink-2">
                    <span className="text-ink-3">Source:</span>{" "}
                    {diff.verifiedSource}
                  </div>
                </div>
              </article>
            ))}

            {hasCollapsedDiffs && (
              <button
                type="button"
                onClick={() => setShowAllDiffs((v) => !v)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3.5 py-2 text-xs font-semibold text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
              >
                {showAllDiffs ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5 text-ink-3" />
                    Show fewer edits
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5 text-ink-3" />
                    Show all {tailored.diffs.length} edits
                    <span className="font-normal text-ink-3 tabular-nums">
                      (+{tailored.diffs.length - 4} more)
                    </span>
                  </>
                )}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onGoApply}
            className="ydy-tint-btn inline-flex w-full items-center justify-center gap-2 rounded-[10px] px-4 py-3 text-sm font-semibold"
          >
            Continue to Interview Prep &amp; Submit Gate
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {/* Right: Crisp Live ATS Preview OR Direct Live Resume Editor */}
        <div className="min-w-0 xl:col-span-7">
          <div className="studio-card overflow-hidden rounded-[18px]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-well px-4 py-2.5 text-xs text-ink-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {onUpdateTailored ? (
                  <div
                    className="ydy-segmented inline-flex items-center gap-0.5 rounded-xl p-1 text-[11px]"
                    role="tablist"
                    aria-label="Resume view mode"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={paneMode === "preview"}
                      onClick={() => setPaneMode("preview")}
                      className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 font-semibold transition-colors ${
                        paneMode === "preview"
                          ? "ydy-segmented-active"
                          : "text-ink-2 hover:text-ink-1"
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      ATS Preview
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={paneMode === "edit"}
                      onClick={() => setPaneMode("edit")}
                      className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 font-semibold transition-colors ${
                        paneMode === "edit"
                          ? "ydy-segmented-active"
                          : "text-ink-2 hover:text-ink-1"
                      }`}
                    >
                      <Pencil className="h-3 w-3" />
                      Edit Live
                    </button>
                  </div>
                ) : (
                  <span className="font-semibold text-ink-1">
                    Live Single-Column ATS Resume Preview ({template})
                  </span>
                )}
                {flaggedItems.length > 0 && paneMode === "preview" && (
                  <span className="rounded-full border border-tone-warn-border bg-tone-warn-bg px-2.5 py-0.5 text-[10.5px] font-semibold text-tone-warn-ink">
                    Amber highlights = preview only
                  </span>
                )}
              </div>

              <span className="font-mono text-[11px] text-ink-3">
                Single-column · Static sans
              </span>
            </div>

            {paneMode === "preview" ? (
              <>
                {renderUnsyncedBar("px-4")}
                <iframe
                  title="ATS Resume Preview"
                  srcDoc={previewHtml}
                  className="ydy-paper-preview block h-[820px] w-full"
                />
              </>
            ) : (
              <div className="max-h-[820px] overflow-y-auto bg-surface-panel text-xs">
                {renderUnsyncedBar("px-5")}

                <div className="space-y-4 p-5">
                  {/* Headline */}
                  <div
                    id="edit-headline"
                    className={`rounded-xl border p-3.5 transition-colors ${
                      focusedSection === "edit-headline"
                        ? "border-tone-warn-border bg-tone-warn-bg ring-2 ring-tone-warn-border"
                        : textHasFlaggedTerm(tailored.headline || "")
                        ? "border-tone-warn-border bg-tone-warn-bg"
                        : "border-hairline bg-surface-well"
                    }`}
                  >
                    <label className="block text-[11px] font-bold tracking-wide text-ink-3 uppercase">
                      Tailored Headline
                    </label>
                    <input
                      value={tailored.headline}
                      onChange={(e) =>
                        commitTailored({ ...tailored, headline: e.target.value })
                      }
                      className="mt-1.5 w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-2 text-sm font-semibold text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                    />
                  </div>

                  {/* Professional Summary */}
                  <div
                    id="edit-summary"
                    className={`rounded-xl border p-3.5 transition-colors ${
                      focusedSection === "edit-summary"
                        ? "border-tone-warn-border bg-tone-warn-bg ring-2 ring-tone-warn-border"
                        : textHasFlaggedTerm(tailored.summary || "")
                        ? "border-tone-warn-border bg-tone-warn-bg"
                        : "border-hairline bg-surface-well"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold tracking-wide text-ink-3 uppercase">
                        Professional Summary
                      </label>
                      {onSaveLiveEditToMaster && (
                        <button
                          type="button"
                          onClick={() => {
                            onSaveLiveEditToMaster({
                              section: "summary",
                              text: tailored.summary,
                              tailored,
                            });
                            setSavedSummary(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-[10px] border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-[10px] font-semibold text-tone-pass-ink transition-colors hover:bg-tone-pass-bg-hover"
                        >
                          {savedSummary ? (
                            <>
                              <Check className="h-3 w-3" />
                              Saved to Canvas
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3 w-3" />
                              Save Summary → Canvas
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={4}
                      value={tailored.summary}
                      onChange={(e) => {
                        setSavedSummary(false);
                        commitTailored({ ...tailored, summary: e.target.value });
                      }}
                      className="mt-1.5 w-full resize-y rounded-[10px] border border-hairline bg-surface-input p-2.5 text-xs leading-relaxed text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                    />
                  </div>

                {/* Core Competencies */}
                <div
                  id="edit-competency"
                  className={`rounded-xl border p-3.5 transition-colors ${
                    focusedSection === "edit-competency"
                      ? "border-tone-warn-border bg-tone-warn-bg ring-2 ring-tone-warn-border"
                      : "border-hairline bg-surface-well"
                  }`}
                >
                  <label className="block text-[11px] font-bold tracking-wide text-ink-3 uppercase tabular-nums">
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
                              ? "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink"
                              : "border-hairline bg-surface-elevated text-ink-1"
                          }`}
                        >
                          <span>{skill}</span>
                          {isFlagged && onApproveTermToMaster && (
                            <button
                              type="button"
                              onClick={() => onApproveTermToMaster(skill)}
                              className="rounded-full bg-tone-pass-solid px-1.5 py-0.5 text-[9px] font-bold text-white transition-colors hover:brightness-110"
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
                            className="rounded-full p-0.5 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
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
                      className="min-w-0 flex-1 rounded-[10px] border border-hairline bg-surface-input px-2.5 py-1.5 text-xs text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                    />
                    <button
                      type="submit"
                      className="ydy-tint-btn inline-flex items-center gap-1 rounded-[10px] px-3 py-1.5 text-xs font-semibold"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </form>
                </div>

                {/* Work Experience Bullets */}
                <div className="space-y-3">
                  <div className="text-[11px] font-bold tracking-wide text-ink-3 uppercase tabular-nums">
                    Work Experience ({tailored.experience.length} roles)
                  </div>
                  {tailored.experience.map((exp) => (
                    <div
                      key={exp.id}
                      id={`edit-exp-${exp.id}`}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        focusedSection === `edit-exp-${exp.id}`
                          ? "border-tone-warn-border bg-tone-warn-bg ring-2 ring-tone-warn-border"
                          : "border-hairline bg-surface-well"
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-ink-1">
                            {exp.role}
                          </span>{" "}
                          <span className="text-xs font-semibold text-tone-info-ink">
                            @ {exp.company}
                          </span>
                        </div>
                        <span className="text-[11px] text-ink-3 tabular-nums">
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
                              className={`rounded-xl border p-2 ${
                                flaggedHere
                                  ? "border-tone-warn-border bg-tone-warn-bg"
                                  : "border-hairline bg-surface-panel"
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
                                className="w-full resize-y rounded-[10px] border border-hairline bg-surface-input p-2 text-xs leading-relaxed text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                              />
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={bIdx === 0}
                                    onClick={() =>
                                      handleMoveBullet(exp.id, bIdx, -1)
                                    }
                                    className="rounded-md p-1 text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-1 disabled:opacity-30"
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
                                    className="rounded-md p-1 text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-1 disabled:opacity-30"
                                    title="Move bullet down"
                                  >
                                    <ArrowDown className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDeleteBullet(exp.id, bIdx)
                                    }
                                    className="rounded-md p-1 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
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
                                      className="inline-flex items-center gap-1 rounded-[10px] border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-[10px] font-semibold text-tone-pass-ink transition-colors hover:bg-tone-pass-bg-hover"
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
                        className="mt-2 inline-flex items-center gap-1 rounded-[10px] border border-hairline bg-surface-elevated px-2.5 py-1 text-[11px] font-semibold text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
                    <div className="text-[11px] font-bold tracking-wide text-ink-3 uppercase tabular-nums">
                      Projects ({tailored.projects.length})
                    </div>
                    {tailored.projects.map((proj) => (
                      <div
                        key={proj.id}
                        id={`edit-proj-${proj.id}`}
                        className={`rounded-xl border p-3.5 transition-colors ${
                          focusedSection === `edit-proj-${proj.id}`
                            ? "border-tone-warn-border bg-tone-warn-bg ring-2 ring-tone-warn-border"
                            : "border-hairline bg-surface-well"
                        }`}
                      >
                        <div className="text-xs font-bold text-ink-1">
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
                          className="mt-1.5 w-full resize-y rounded-[10px] border border-hairline bg-surface-input p-2 text-xs text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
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
                          className="mt-1.5 w-full rounded-[10px] border border-hairline bg-surface-input px-2.5 py-1.5 text-[11px] text-ink-2 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                        />
                      </div>
                    ))}
                  </div>
                )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
