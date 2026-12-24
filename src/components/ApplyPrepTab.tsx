"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Lock,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Unlock,
  Users,
  Zap,
} from "lucide-react";
import { exportCareerOpsKitZip } from "@/lib/career-ops-export";
import { buildResumeFilename } from "@/lib/cv-renderer";
import {
  getDisplayDomain,
  needsDirectApplyLookup,
  type DirectApplySearchResult,
} from "@/lib/direct-apply-utils";
import { WARMTH_META } from "@/lib/workspace-utils";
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
  isFindingDirectAuto?: boolean;
  extensionConnected?: boolean;
  applyPacketSyncedId?: string | null;
  onUpdateWorkspace: (next: ApplicationWorkspace) => void;
  onFindDirectLink: (
    ws: ApplicationWorkspace
  ) => Promise<DirectApplySearchResult | null>;
  onSyncApplyPacket?: (ws: ApplicationWorkspace) => void;
  onOpenExtensionModal?: () => void;
  onGoTracker: () => void;
}

const CHECKLIST_ITEMS: Array<{ key: keyof SubmitChecklist; label: string }> = [
  {
    key: "reviewedScorecard",
    label: "Reviewed A-G fit score, gaps, and red flags",
  },
  {
    key: "verifiedZeroFabrications",
    label: "Verified 0 fabricated skills or metrics in diff view",
  },
  {
    key: "checkedAtsLint",
    label: "Checked single-column ATS resume & PDF export",
  },
  {
    key: "reviewedCoverNote",
    label: "Reviewed cover note & answers in my own voice",
  },
  {
    key: "readyToPressSubmitMyself",
    label: "I will open the posting and press Submit myself",
  },
];

function CopyPillButton({
  copied,
  onClick,
  label = "Copy",
}: {
  copied: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold transition ${
        copied
          ? "border-teal-300 bg-teal-50 text-[#0F766E]"
          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
      }`}
    >
      {copied ? (
        <>Copied ✓</>
      ) : (
        <>
          <Copy className="h-3 w-3 text-slate-500" />
          {label}
        </>
      )}
    </button>
  );
}

export function ApplyPrepTab({
  master,
  workspace,
  template,
  isFindingDirectAuto = false,
  extensionConnected = false,
  applyPacketSyncedId = null,
  onUpdateWorkspace,
  onFindDirectLink,
  onSyncApplyPacket,
  onOpenExtensionModal,
  onGoTracker,
}: ApplyPrepTabProps) {
  const { job, evaluation, checklist } = workspace;
  const [overrideGate, setOverrideGate] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadingKit, setDownloadingKit] = useState(false);
  const [findingDirect, setFindingDirect] = useState(false);
  const [directResult, setDirectResult] =
    useState<DirectApplySearchResult | null>(null);
  const [expandedStars, setExpandedStars] = useState<Record<number, boolean>>({
    0: true,
  });

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const isGated = !evaluation.applyThresholdMet && !overrideGate;
  const isSearchingDirect = findingDirect || isFindingDirectAuto;
  const sourceNeedsDirectLookup = needsDirectApplyLookup(job.url);
  const effectiveDirectUrl =
    job.directApplyUrl || (!sourceNeedsDirectLookup ? job.url || "" : "");
  const effectiveDirectDomain = getDisplayDomain(effectiveDirectUrl);
  const resumeFilename = buildResumeFilename(master.fullName, {
    title: job.title,
    company: job.company,
  });
  const resumePdfFilename = `${resumeFilename}.pdf`;
  const isPacketSynced = applyPacketSyncedId === workspace.id;

  const warmth = workspace.relationship?.warmth || "cold";
  const warmthMeta = WARMTH_META[warmth];
  const hasWarmPath = warmth !== "cold";

  const checkedCount = CHECKLIST_ITEMS.filter(
    (item) => checklist[item.key]
  ).length;
  const totalChecklist = CHECKLIST_ITEMS.length;
  const allChecked = checkedCount === totalChecklist;

  const starStories = evaluation.blockF_interview.starStories;
  const allStarsExpanded =
    starStories.length > 0 &&
    starStories.every((_, idx) => Boolean(expandedStars[idx]));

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
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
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

  const toggleStar = (idx: number) => {
    setExpandedStars((prev) => ({
      ...prev,
      [idx]: !prev[idx],
    }));
  };

  const toggleAllStars = () => {
    const nextState: Record<number, boolean> = {};
    starStories.forEach((_, idx) => {
      nextState[idx] = !allStarsExpanded;
    });
    setExpandedStars(nextState);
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

  return (
    <div className="space-y-6">
      {/* Gate notice when below apply threshold */}
      {isGated && (
        <section className="rounded-2xl border border-rose-300 bg-rose-50/95 p-5 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-white text-[#BE123C]">
                <Lock className="h-4 w-4" />
              </span>
              <div>
                <h3 className="font-display text-sm font-bold text-rose-950 sm:text-base">
                  Block H Application Drafting Locked (Score{" "}
                  {evaluation.overallScore.toFixed(1)} / 5.0)
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-rose-900">
                  YouDoYou intentionally gates cover notes and application
                  answers below 3.3/5 so you stop burning evenings on low-odds
                  or red-flag postings. Good AI filters out bad fits instead of
                  spamming them.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateWorkspace({
                    ...workspace,
                    trackerStatus: "skipped",
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#BE123C] px-3.5 text-xs font-semibold text-white hover:bg-rose-800"
              >
                <Archive className="h-3.5 w-3.5" />
                Archive as Skipped
              </button>
              <button
                type="button"
                onClick={() => setOverrideGate(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
              >
                <Unlock className="h-3.5 w-3.5" />
                Unlock Anyway
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 2-Column Action Studio: Left = Apply, Route & Send | Right = Interview Prep, Comms & Timeline */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Apply, Route & Send */}
        <div className="min-w-0 space-y-6 lg:col-span-6">
          {/* 1. Direct Apply & Manual Submit Gate ("You Press Submit") */}
          <section className="overflow-hidden rounded-2xl border border-slate-900/90 bg-white shadow-[0_16px_38px_-20px_rgba(15,23,42,0.34)]">
            {/* Architectural obsidian header strip */}
            <div className="relative bg-[radial-gradient(ellipse_at_top_left,rgba(29,78,216,0.34)_0%,#090F21_58%,#050814_100%)] px-5 py-4 text-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/35 bg-blue-500/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-blue-100 uppercase">
                    <ShieldCheck className="h-3 w-3 text-cyan-300" />
                    You Press Submit
                  </span>
                  <h3 className="font-display text-sm font-bold text-white">
                    Direct Apply &amp; Manual Gate
                  </h3>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                    allChecked
                      ? "border-teal-400/45 bg-teal-500/20 text-teal-200"
                      : "border-white/15 bg-white/10 text-slate-200"
                  }`}
                >
                  {allChecked && <Check className="h-3 w-3 text-teal-300" />}
                  {checkedCount}/{totalChecklist} verified
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                YouDoYou will <strong className="text-white">never</strong>{" "}
                auto-apply or blast applications behind your back. Verify every
                line, open the employer&apos;s direct posting, and press Submit
                yourself.
              </p>

              {/* Subtle checklist completion bar */}
              <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    allChecked
                      ? "bg-teal-400"
                      : "bg-gradient-to-r from-blue-400 to-cyan-300"
                  }`}
                  style={{
                    width: `${(checkedCount / totalChecklist) * 100}%`,
                  }}
                />
              </div>
            </div>

            <div className="space-y-4 p-5">
              {/* Subtle teal warm-path routing tip right above Direct Apply */}
              {hasWarmPath && (
                <div className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/80 px-3.5 py-2.5 text-xs text-teal-950">
                  <Users className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0F766E]">
                      Warm path active ({warmthMeta.shortLabel}) — message your
                      contact before cold-applying.
                    </p>
                    {workspace.relationship?.routingNote?.trim() && (
                      <p className="mt-0.5 text-[11px] text-teal-900/80">
                        Note: {workspace.relationship.routingNote}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Primary Action: Verified Direct Company Apply link or 1-click Finder */}
              <div className="space-y-2">
                {effectiveDirectUrl ? (
                  <>
                    <a
                      href={effectiveDirectUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => onSyncApplyPacket?.(workspace)}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-800"
                    >
                      <Globe className="h-4 w-4" />
                      Apply Directly on {effectiveDirectDomain || "Company Site"}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>

                    {job.directApplyUrl && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-[11px] text-teal-900">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E]" />
                          Direct link found (
                          {job.directApplySource || effectiveDirectDomain})
                        </span>
                        <button
                          type="button"
                          disabled={isSearchingDirect}
                          onClick={() => void handleFindDirect()}
                          className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${
                              isSearchingDirect ? "animate-spin" : ""
                            }`}
                          />
                          Re-search
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-xl border border-blue-200/90 bg-blue-50/60 p-3.5">
                    <div className="flex items-start gap-2.5 text-xs text-blue-950">
                      {isSearchingDirect ? (
                        <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#1D4ED8]" />
                      ) : (
                        <Search className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" />
                      )}
                      <div>
                        <div className="font-bold">
                          {isSearchingDirect
                            ? `Searching ${job.company} & ATS Boards...`
                            : "No direct company apply link yet"}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-blue-900/80">
                          Skip the crowded LinkedIn / Quick Apply pile. YouDoYou
                          can search {job.company}&apos;s website and ATS boards
                          for the direct application page.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isSearchingDirect}
                      onClick={() => void handleFindDirect()}
                      className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:opacity-60"
                    >
                      {isSearchingDirect ? (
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
                                onClick={() => onSyncApplyPacket?.(workspace)}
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
                                  className="shrink-0 rounded-md border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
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
                      Open Google Search for &ldquo;{job.title}&rdquo; at{" "}
                      {job.company}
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
                    onClick={() => onSyncApplyPacket?.(workspace)}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                  >
                    Open Original {getDisplayDomain(job.url) || "Source"}{" "}
                    Posting
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {/* ATS Autofill Sidekick Strip (fills verified fields only — never submits) */}
              <div className="space-y-2.5 rounded-xl border border-slate-200/90 bg-slate-50/80 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-blue-200/80 bg-blue-50 text-[#1D4ED8]">
                      <Zap className="h-3 w-3" />
                    </span>
                    <span className="text-[11px] font-bold tracking-tight text-slate-900">
                      ATS Autofill Sidekick
                    </span>
                  </div>

                  {extensionConnected &&
                    onSyncApplyPacket &&
                    (isPacketSynced ? (
                      <button
                        type="button"
                        onClick={() => onSyncApplyPacket(workspace)}
                        title="Apply Packet loaded in Chrome Sidekick — click to refresh"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100/80"
                      >
                        ✓ Loaded in Chrome Sidekick
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSyncApplyPacket(workspace)}
                        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
                      >
                        <Zap className="h-3 w-3 text-cyan-300" />
                        Send Apply Packet to Sidekick
                      </button>
                    ))}
                </div>

                <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span
                      className="truncate font-mono text-[11px] font-medium text-slate-800"
                      title={resumePdfFilename}
                    >
                      {resumePdfFilename}
                    </span>
                  </div>
                  <CopyPillButton
                    copied={copiedId === "resume-filename"}
                    onClick={() =>
                      void copyText("resume-filename", resumePdfFilename)
                    }
                  />
                </div>

                {extensionConnected && onSyncApplyPacket ? (
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Pre-fills contact info, links, cover note &amp; Q&amp;A on
                    Greenhouse, Lever, Ashby, Workday &amp; more. Never clicks
                    Submit.
                  </p>
                ) : !extensionConnected && onOpenExtensionModal ? (
                  <button
                    type="button"
                    onClick={onOpenExtensionModal}
                    className="group flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1.5 text-left text-[11px] transition hover:border-blue-300 hover:bg-blue-50/40"
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#1D4ED8] group-hover:underline">
                      <Sparkles className="h-3 w-3 shrink-0" />
                      Install Chrome Sidekick v2.0
                    </span>
                    <span className="text-[10.5px] text-slate-500">
                      1-click verified field fill on ATS forms — never
                      auto-submits
                    </span>
                  </button>
                ) : (
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Copy your verified PDF filename for quick ATS file upload —
                    YouDoYou never auto-submits.
                  </p>
                )}
              </div>

              {/* Compact 5-item verification checklist */}
              <div className="space-y-1.5 border-t border-slate-100 pt-3.5 text-xs">
                {CHECKLIST_ITEMS.map((item) => {
                  const checked = checklist[item.key];
                  return (
                    <label
                      key={item.key}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 transition ${
                        checked
                          ? "border-teal-200/80 bg-teal-50/45 text-slate-900"
                          : "border-slate-200/80 bg-slate-50/60 text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCheck(item.key)}
                        className="h-4 w-4 shrink-0 rounded border-slate-300 text-[#0F766E] focus:ring-2 focus:ring-teal-500/20"
                      />
                      <span
                        className={
                          checked
                            ? "font-medium text-slate-900"
                            : "text-slate-700"
                        }
                      >
                        {item.label}
                      </span>
                    </label>
                  );
                })}
              </div>

              {/* Manual Submit Confirmation CTA */}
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
                className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition ${
                  allChecked || workspace.trackerStatus === "applied"
                    ? "bg-[#0F766E] text-white shadow-xs hover:bg-teal-800"
                    : "border border-slate-300 bg-white text-slate-900 hover:border-slate-400 hover:bg-slate-50"
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {workspace.trackerStatus === "applied"
                  ? "Marked Applied · View in Tracker"
                  : "I Pressed Submit · Mark Applied"}
              </button>
            </div>
          </section>

          {/* 2. Warm Intro & Inside Contacts */}
          <JobRelationshipJournal
            workspace={workspace}
            onUpdateWorkspace={onUpdateWorkspace}
            sections="relationship"
          />

          {/* 3. Copy-Ready Cover Note, Outreach DM & Application Q&A */}
          {!isGated && (
            <>
              <section className="studio-card rounded-2xl p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-[#1D4ED8]">
                      <FileText className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <h3 className="font-display text-sm font-bold text-slate-900">
                        Block H · Grounded Cover Note
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Short, human, zero-cliche note referencing real work
                        from your Master Resume. Edit freely before copying.
                      </p>
                    </div>
                  </div>
                  <CopyPillButton
                    copied={copiedId === "cover"}
                    onClick={() =>
                      void copyText(
                        "cover",
                        evaluation.blockH_application.coverNote
                      )
                    }
                  />
                </div>

                <textarea
                  rows={6}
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
                  className="mt-3.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-800 transition focus:border-[#1D4ED8] focus:bg-white focus:ring-2 focus:ring-blue-500/15 focus:outline-none sm:text-[13px]"
                />

                {/* Hiring Manager Outreach DM */}
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      Hiring Manager Outreach DM
                    </span>
                    <CopyPillButton
                      copied={copiedId === "dm"}
                      onClick={() =>
                        void copyText(
                          "dm",
                          evaluation.blockH_application.outreachMessage
                        )
                      }
                    />
                  </div>
                  <p className="mt-2 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs leading-relaxed text-slate-700">
                    {evaluation.blockH_application.outreachMessage}
                  </p>
                </div>
              </section>

              {/* Application Q&A Drafts */}
              {evaluation.blockH_application.applicationQuestions.length >
                0 && (
                <section className="studio-card rounded-2xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Application Question Drafts
                    </h3>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600 tabular-nums">
                      {
                        evaluation.blockH_application.applicationQuestions
                          .length
                      }
                    </span>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {evaluation.blockH_application.applicationQuestions.map(
                      (qa, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200/80 bg-slate-50/75 p-3.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <span className="leading-snug font-semibold text-slate-900">
                              {qa.question}
                            </span>
                            <CopyPillButton
                              copied={copiedId === `qa-${idx}`}
                              onClick={() =>
                                void copyText(`qa-${idx}`, qa.answer)
                              }
                            />
                          </div>
                          <p className="mt-2 leading-relaxed text-slate-700">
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
        </div>

        {/* RIGHT COLUMN: Interview Prep, Comms Journal & Timeline */}
        <div className="min-w-0 space-y-6 lg:col-span-6">
          {/* 1. Block F Interview Prep & Grounded STAR Bank */}
          <section className="studio-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-[#1D4ED8]">
                  <MessageSquare className="h-3.5 w-3.5" />
                </span>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Block F · Interview Prep &amp; Grounded STAR Bank
                </h3>
                {starStories.length > 0 && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600 tabular-nums">
                    {starStories.length}
                  </span>
                )}
              </div>
              {starStories.length > 1 && (
                <button
                  type="button"
                  onClick={toggleAllStars}
                  className="text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                >
                  {allStarsExpanded ? "Collapse all" : "Expand all"}
                </button>
              )}
            </div>

            {starStories.length > 0 && (
              <div className="mt-4 space-y-2.5">
                {starStories.map((star, idx) => {
                  const isOpen = Boolean(expandedStars[idx]);
                  return (
                    <article
                      key={idx}
                      className={`overflow-hidden rounded-xl border transition ${
                        isOpen
                          ? "border-slate-300/90 bg-slate-50/75"
                          : "border-slate-200/80 bg-slate-50/45 hover:border-slate-300 hover:bg-slate-50/80"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleStar(idx)}
                        aria-expanded={isOpen}
                        className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1D4ED8]">
                              STAR {idx + 1}
                            </span>
                            <span className="truncate font-mono text-[10px] text-slate-500">
                              Source: {star.sourceRole}
                            </span>
                          </div>
                          <div className="mt-1 text-xs leading-snug font-bold text-slate-900">
                            Q: {star.question}
                          </div>
                          {!isOpen && star.result && (
                            <p className="mt-1 line-clamp-1 text-[11px] text-[#0F766E]">
                              Result: {star.result}
                            </p>
                          )}
                        </div>
                        <span className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500">
                          {isOpen ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="border-t border-slate-200/70 px-4 pt-3 pb-4 text-xs">
                          <dl className="grid gap-2 sm:grid-cols-2">
                            <div className="rounded-lg border border-slate-200/70 bg-white p-2.5">
                              <dt className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                                Situation
                              </dt>
                              <dd className="mt-1 leading-relaxed text-slate-800">
                                {star.situation}
                              </dd>
                            </div>
                            <div className="rounded-lg border border-slate-200/70 bg-white p-2.5">
                              <dt className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                                Task
                              </dt>
                              <dd className="mt-1 leading-relaxed text-slate-800">
                                {star.task}
                              </dd>
                            </div>
                            <div className="rounded-lg border border-slate-200/70 bg-white p-2.5">
                              <dt className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                                Action
                              </dt>
                              <dd className="mt-1 leading-relaxed text-slate-800">
                                {star.action}
                              </dd>
                            </div>
                            <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-2.5">
                              <dt className="text-[10px] font-bold tracking-wider text-[#0F766E] uppercase">
                                Result
                              </dt>
                              <dd className="mt-1 leading-relaxed font-medium text-teal-950">
                                {star.result}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* Sharp Questions & Likely Pushback 2-card row */}
            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-3.5 text-xs">
                <div className="font-bold text-slate-900">
                  Sharp Questions to Ask Them
                </div>
                <ul className="mt-2 space-y-1.5 leading-relaxed text-slate-700">
                  {evaluation.blockF_interview.redFlagQuestionsToAsk.map(
                    (q, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1D4ED8]" />
                        <span>{q}</span>
                      </li>
                    )
                  )}
                </ul>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-amber-950">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                  Likely Interview Pushback
                </div>
                <ul className="mt-2 space-y-1.5 leading-relaxed text-amber-950/90">
                  {evaluation.blockF_interview.likelyPushback.map((p, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B45309]" />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* 2. Communication Journal & Automatic Step Timeline */}
          <JobRelationshipJournal
            workspace={workspace}
            onUpdateWorkspace={onUpdateWorkspace}
            sections="journal_and_timeline"
          />

          {/* 3. Compact Export career-ops CLI Application Kit (.zip) Utility Footer */}
          <section className="studio-card rounded-2xl p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#1D4ED8]">
                  <Package className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-xs font-bold text-slate-900 sm:text-sm">
                    Export career-ops CLI Kit (.zip)
                  </h3>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                    Bundles{" "}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">
                      cv.md
                    </code>
                    ,{" "}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">
                      profile.yml
                    </code>
                    , A-H report, ATS HTML resume, cover note &amp; STAR prep—compatible
                    with the upstream MIT-licensed{" "}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">
                      career-ops
                    </code>{" "}
                    CLI.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={downloadingKit}
                onClick={handleDownloadKit}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 transition hover:border-slate-400 hover:bg-slate-100 disabled:opacity-60"
              >
                {downloadingKit ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {downloadingKit ? "Packaging..." : "Download .zip"}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

