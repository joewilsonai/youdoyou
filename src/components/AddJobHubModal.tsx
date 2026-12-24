"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  FileText,
  Globe,
  Loader2,
  Puzzle,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { JobPosting, MasterResume } from "@/lib/types";

export interface AddJobHubModalProps {
  open: boolean;
  master: MasterResume | null;
  linkedInQueueCount: number;
  extensionConnected: boolean;
  isEvaluating: boolean;
  onClose: () => void;
  onEvaluateJob: (job: JobPosting) => Promise<boolean>;
  onOpenSearchModal: () => void;
  onOpenLinkedInModal: () => void;
}

const SAMPLE_LIVE_JD = `Senior AI Infrastructure Engineer - Stratos Labs
Location: Remote (US)
Compensation: $210,000 - $245,000 + equity

About Stratos Labs:
We build enterprise compliance and document retrieval pipelines for regulated financial services teams. We need a hands-on architect/engineer who owns AWS Kubernetes production reliability, Python/TypeScript evaluation harnesses, and enterprise security/SOC 2 onboarding with Fortune 500 CISOs.

Requirements:
- 7+ years shipping distributed cloud systems on AWS (EKS, Postgres, Terraform)
- Production experience building LLM/RAG evaluation pipelines and controlling inference cost/latency
- Track record navigating SOC 2 Type II and enterprise DLP security reviews
- Clear written communication and comfort mentoring senior engineers`;

type DetectedAtsLabel = "Greenhouse" | "Lever" | "Ashby" | "Careers URL";

type FetchFeedback = {
  kind: "ok" | "closed" | "error";
  text: string;
};

const BARE_HTTP_URL_REGEX = /^https?:\/\/\S+$/i;
const LINKEDIN_JOBS_URL_REGEX =
  /^(?:https?:\/\/)?(?:[\w-]+\.)?linkedin\.com\/jobs(?:\/|\?|$)\S*$/i;

function detectAtsLabel(url: string): DetectedAtsLabel {
  if (/greenhouse\.io/i.test(url)) return "Greenhouse";
  if (/lever\.co/i.test(url)) return "Lever";
  if (/ashbyhq\.com/i.test(url)) return "Ashby";
  return "Careers URL";
}

function AddJobHubModalContent({
  master,
  linkedInQueueCount,
  extensionConnected,
  isEvaluating,
  onClose,
  onEvaluateJob,
  onOpenSearchModal,
  onOpenLinkedInModal,
}: Omit<AddJobHubModalProps, "open">) {
  const [pasteInput, setPasteInput] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceAts, setSourceAts] = useState<JobPosting["sourceAts"]>("pasted");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [salaryRange, setSalaryRange] = useState("");
  const [showOverrides, setShowOverrides] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [fetchFeedback, setFetchFeedback] = useState<FetchFeedback | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Focus smart paste box on open & support Escape to close cleanly
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isEvaluating) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isEvaluating, onClose]);

  const trimmed = pasteInput.trim();
  const isLinkedInBareUrl = LINKEDIN_JOBS_URL_REGEX.test(trimmed);
  const isBareUrl = BARE_HTTP_URL_REGEX.test(trimmed);
  const isFetchableBareUrl = isBareUrl && !isLinkedInBareUrl;
  const detectedAtsLabel = isFetchableBareUrl ? detectAtsLabel(trimmed) : null;
  const isRawJdReady =
    !isLinkedInBareUrl && !isBareUrl && trimmed.length >= 60;

  const hasMasterResume = Boolean(
    master &&
      (master.experience.length > 0 ||
        master.summary.trim().length > 0 ||
        master.coreCompetencies.length > 0)
  );
  const primaryTargetRole = master?.targetRoles?.[0]?.trim() || "";

  const handlePasteChange = (nextValue: string) => {
    setPasteInput(nextValue);
    const nextTrimmed = nextValue.trim();

    // Clear stale URL fetch metadata if user empties box or pastes a brand-new URL
    if (
      !nextTrimmed ||
      BARE_HTTP_URL_REGEX.test(nextTrimmed) ||
      LINKEDIN_JOBS_URL_REGEX.test(nextTrimmed)
    ) {
      if (sourceUrl) setSourceUrl("");
      if (sourceAts !== "pasted") setSourceAts("pasted");
      if (fetchFeedback) setFetchFeedback(null);
    } else if (fetchFeedback && fetchFeedback.kind !== "ok") {
      setFetchFeedback(null);
    }
  };

  const handleFetchUrl = useCallback(async () => {
    const urlToFetch = pasteInput.trim();
    if (
      !urlToFetch ||
      !BARE_HTTP_URL_REGEX.test(urlToFetch) ||
      LINKEDIN_JOBS_URL_REGEX.test(urlToFetch)
    ) {
      return;
    }

    setFetching(true);
    setFetchFeedback(null);

    try {
      const res = await fetch("/api/fetch-jd", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: urlToFetch }),
      });
      const json = (await res.json()) as { job?: JobPosting; error?: string };

      if (!res.ok || !json.job) {
        throw new Error(json.error || "Could not fetch job posting URL.");
      }

      if (json.job.livenessStatus === "closed") {
        setFetchFeedback({
          kind: "closed",
          text: "Liveness Gate caught a closed or expired posting (404 or no longer accepting applications). Saved you from wasting tokens on a dead link.",
        });
        return;
      }

      setSourceUrl(json.job.url || urlToFetch);
      setSourceAts(json.job.sourceAts);
      setTitle(json.job.title || "");
      setCompany(json.job.company || "");
      setLocation(json.job.location || "");
      setSalaryRange(json.job.salaryRange || "");
      setPasteInput(json.job.rawText);
      setShowOverrides(true);
      setFetchFeedback({
        kind: "ok",
        text: `Fetched active ${json.job.sourceAts.toUpperCase()} posting (${json.job.rawText.length.toLocaleString()} chars) — ready for honest A–H scoring.`,
      });
    } catch (err) {
      setFetchFeedback({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not fetch URL. Paste the job description text directly instead.",
      });
    } finally {
      setFetching(false);
    }
  }, [pasteInput]);

  const handleLoadSample = () => {
    setSourceUrl("");
    setSourceAts("pasted");
    setTitle("Senior AI Infrastructure Engineer");
    setCompany("Stratos Labs");
    setLocation("Remote (US)");
    setSalaryRange("$210,000 - $245,000 + equity");
    setPasteInput(SAMPLE_LIVE_JD);
    setShowOverrides(true);
    setFetchFeedback(null);
  };

  const handleClearInput = () => {
    setPasteInput("");
    setSourceUrl("");
    setSourceAts("pasted");
    setTitle("");
    setCompany("");
    setLocation("");
    setSalaryRange("");
    setFetchFeedback(null);
    textareaRef.current?.focus();
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isRawJdReady || isEvaluating || fetching) return;

    const job: JobPosting = {
      id: `job-${Date.now()}`,
      title: title.trim() || "Evaluated Role",
      company: company.trim() || "Target Company",
      location: location.trim() || "See posting",
      salaryRange: salaryRange.trim() || "Not listed in posting",
      url: sourceUrl.trim() || undefined,
      sourceAts,
      rawText: trimmed,
      fetchedAt: new Date().toISOString(),
      livenessStatus: "active",
    };

    const ok = await onEvaluateJob(job);
    if (ok) onClose();
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === "Enter" && !e.shiftKey && isFetchableBareUrl && !fetching) {
      e.preventDefault();
      void handleFetchUrl();
      return;
    }
    if (
      e.key === "Enter" &&
      (e.metaKey || e.ctrlKey) &&
      isRawJdReady &&
      !isEvaluating &&
      !fetching
    ) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleRouteToSearch = () => {
    onClose();
    onOpenSearchModal();
  };

  const handleRouteToLinkedIn = () => {
    onClose();
    onOpenLinkedInModal();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-job-hub-title"
      onClick={() => {
        if (!isEvaluating) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-enter max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200/90 bg-white shadow-[0_28px_72px_-20px_rgba(15,23,42,0.32)]"
      >
        {/* Top header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 pt-5 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                <Sparkles className="h-3 w-3" />
                Add / Find Job
              </span>
              {hasMasterResume && (
                <span className="hidden items-center gap-1 text-[11px] text-slate-500 sm:inline-flex">
                  <ShieldCheck className="h-3 w-3 text-[#0F766E]" />
                  Honest A–H Scoring
                </span>
              )}
            </div>
            <h2
              id="add-job-hub-title"
              className="mt-1.5 font-display text-lg font-bold tracking-tight text-slate-900"
            >
              Bring in a role to score honestly
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Paste any ATS URL or raw job description below, search 17 live
              boards, or import clipped LinkedIn roles.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isEvaluating}
            aria-label="Close Add Job modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-5">
          {/* 3-way route strip */}
          <div
            role="tablist"
            aria-label="Job intake methods"
            className="grid gap-2.5 sm:grid-cols-3"
          >
            {/* 1. Active: Paste URL or JD */}
            <div
              role="tab"
              aria-selected="true"
              className="relative flex flex-col justify-between rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-left ring-1 ring-blue-600/10"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#2563EB] text-white shadow-xs">
                  <ClipboardPaste className="h-3.5 w-3.5" />
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1D4ED8] shadow-2xs ring-1 ring-blue-100">
                  Active
                </span>
              </div>
              <div className="mt-2.5">
                <div className="text-xs font-semibold text-slate-900">
                  Paste URL or JD
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Auto-detects ATS links &amp; raw text
                </div>
              </div>
            </div>

            {/* 2. Search 17 Live Boards */}
            <button
              type="button"
              role="tab"
              aria-selected="false"
              onClick={handleRouteToSearch}
              className="studio-card-interactive group flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3 text-left hover:border-slate-300"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700 transition-colors group-hover:bg-slate-900 group-hover:text-white">
                  <Search className="h-3.5 w-3.5" />
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-600" />
              </div>
              <div className="mt-2.5">
                <div className="text-xs font-semibold text-slate-900">
                  Search 17 Live Boards
                </div>
                <div className="mt-0.5 truncate text-[11px] text-slate-500">
                  {primaryTargetRole
                    ? `Match "${primaryTargetRole}"`
                    : "Greenhouse, Ashby, Remotive & more"}
                </div>
              </div>
            </button>

            {/* 3. LinkedIn Clipper */}
            <button
              type="button"
              role="tab"
              aria-selected="false"
              onClick={handleRouteToLinkedIn}
              className="studio-card-interactive group flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3 text-left hover:border-slate-300"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="relative inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700 transition-colors group-hover:bg-[#1D4ED8] group-hover:text-white">
                  <Puzzle className="h-3.5 w-3.5" />
                  {extensionConnected && (
                    <span
                      title="Chrome extension connected"
                      className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
                    />
                  )}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                    linkedInQueueCount > 0
                      ? "bg-blue-50 text-[#1D4ED8] ring-1 ring-blue-200/80"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {extensionConnected && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                    />
                  )}
                  {linkedInQueueCount} queued
                </span>
              </div>
              <div className="mt-2.5">
                <div className="text-xs font-semibold text-slate-900">
                  LinkedIn Clipper
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {extensionConnected
                    ? "Extension connected · 1-click import"
                    : "Clip LinkedIn roles behind login"}
                </div>
              </div>
            </button>
          </div>

          {/* Smart Paste Form */}
          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="add-job-smart-paste"
                  className="text-xs font-semibold text-slate-800"
                >
                  Paste a posting URL or full Job Description
                </label>
                <div className="flex items-center gap-3">
                  {pasteInput.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearInput}
                      className="text-[11px] font-medium text-slate-400 hover:text-slate-700"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="text-[11px] font-semibold text-slate-500 hover:text-[#1D4ED8] hover:underline"
                  >
                    Load sample JD
                  </button>
                </div>
              </div>

              <div className="relative mt-1.5">
                <textarea
                  ref={textareaRef}
                  id="add-job-smart-paste"
                  rows={isBareUrl || isLinkedInBareUrl ? 3 : 8}
                  value={pasteInput}
                  onChange={(e) => handlePasteChange(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  placeholder="Paste https://boards.greenhouse.io/company/jobs/... OR paste the full job description text directly..."
                  className="w-full resize-y rounded-xl border border-slate-200/95 bg-slate-50/55 px-3.5 py-3 font-mono text-xs leading-relaxed text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Smart Detection Context Bar */}
              <div className="mt-2 space-y-2">
                {/* Case 1: Bare LinkedIn Job URL */}
                {isLinkedInBareUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-blue-200/90 bg-blue-50/85 px-3.5 py-2.5 text-xs text-slate-700">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <Puzzle className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" />
                      <span className="leading-snug">
                        LinkedIn blocks server-side scraping behind login. Clip
                        it in 1 click with the LinkedIn Extension, or paste the
                        JD text below.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRouteToLinkedIn}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-[11px] font-semibold text-white shadow-2xs hover:bg-blue-700"
                    >
                      <Puzzle className="h-3.5 w-3.5" />
                      Open LinkedIn Clipper
                    </button>
                  </div>
                )}

                {/* Case 2: Bare ATS / Careers URL */}
                {isFetchableBareUrl && detectedAtsLabel && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-teal-200/90 bg-teal-50/75 px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2 text-xs text-[#0F766E]">
                      <span className="inline-flex items-center gap-1 rounded-md bg-teal-100/90 px-2 py-0.5 text-[11px] font-semibold text-[#0F766E]">
                        <Globe className="h-3 w-3" />
                        {detectedAtsLabel}
                      </span>
                      <span className="truncate text-slate-600">
                        Press{" "}
                        <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] text-slate-700">
                          Enter
                        </kbd>{" "}
                        or fetch live posting with liveness check
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={fetching}
                      onClick={() => void handleFetchUrl()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-55"
                    >
                      {fetching ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Fetching...
                        </>
                      ) : (
                        <>
                          <Globe className="h-3.5 w-3.5" />
                          Fetch Live Posting
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Case 3: Fetch feedback banner (ok / closed liveness gate / error) */}
                {fetchFeedback && (
                  <div
                    role={fetchFeedback.kind === "ok" ? "status" : "alert"}
                    className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      fetchFeedback.kind === "ok"
                        ? "border-teal-200/80 bg-teal-50/80 text-[#0F766E]"
                        : fetchFeedback.kind === "closed"
                        ? "border-amber-200/90 bg-amber-50/90 text-[#B45309]"
                        : "border-rose-200/90 bg-rose-50/90 text-[#BE123C]"
                    }`}
                  >
                    {fetchFeedback.kind === "ok" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span className="leading-snug">{fetchFeedback.text}</span>
                  </div>
                )}

                {/* Case 4: Raw Job Description detected (when not just showing fetch ok banner) */}
                {isRawJdReady && fetchFeedback?.kind !== "ok" && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/85 bg-slate-50/90 px-3.5 py-2 text-xs text-slate-700">
                    <div className="flex items-center gap-2">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                      <span>
                        Raw Job Description detected — ready for honest A–H
                        scoring
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                      {trimmed.length.toLocaleString()} chars
                    </span>
                  </div>
                )}

                {/* Gentle threshold hint if user started typing short non-URL text */}
                {trimmed.length > 0 &&
                  trimmed.length < 60 &&
                  !isBareUrl &&
                  !isLinkedInBareUrl && (
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        Paste a full https:// posting URL or at least 60
                        characters of job description text.
                      </span>
                      <span className="font-mono tabular-nums">
                        {trimmed.length}/60
                      </span>
                    </div>
                  )}
              </div>
            </div>

            {/* Optional collapsible Title & Company overrides */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/45">
              <button
                type="button"
                onClick={() => setShowOverrides((prev) => !prev)}
                aria-expanded={showOverrides}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <span className="flex items-center gap-2">
                  <span>Role title &amp; company overrides</span>
                  <span className="text-[11px] font-normal text-slate-400">
                    {title || company
                      ? `${title || "Auto-detected role"}${
                          company ? ` · ${company}` : ""
                        }`
                      : "Optional — auto-detected from JD"}
                  </span>
                </span>
                {showOverrides ? (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                )}
              </button>

              {showOverrides && (
                <div className="border-t border-slate-200/75 px-3.5 pt-3 pb-3.5">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="add-job-title-override"
                        className="text-[11px] font-medium text-slate-500"
                      >
                        Role title
                      </label>
                      <input
                        id="add-job-title-override"
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Auto-detected from posting"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="add-job-company-override"
                        className="text-[11px] font-medium text-slate-500"
                      >
                        Company
                      </label>
                      <input
                        id="add-job-company-override"
                        type="text"
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        placeholder="Auto-detected from posting"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none"
                      />
                    </div>
                  </div>
                  {(location || salaryRange || sourceUrl) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      {location && (
                        <span className="rounded-md bg-white px-2 py-0.5 ring-1 ring-slate-200/80">
                          {location}
                        </span>
                      )}
                      {salaryRange &&
                        salaryRange !== "Not listed in posting" && (
                          <span className="rounded-md bg-white px-2 py-0.5 ring-1 ring-slate-200/80">
                            {salaryRange}
                          </span>
                        )}
                      {sourceUrl && (
                        <span className="max-w-xs truncate rounded-md bg-white px-2 py-0.5 font-mono text-[10px] text-slate-400 ring-1 ring-slate-200/80">
                          {sourceUrl}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {!hasMasterResume && (
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/75 px-3.5 py-2 text-[11px] text-[#B45309]">
                Your Master Resume is still sparse — adding roles or{" "}
                <strong className="font-semibold">YouDoYouCanvas</strong> proof
                cards makes fit scoring sharper.
              </div>
            )}

            {/* Footer actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                JD text is treated strictly as untrusted data.
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isEvaluating}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!isRawJdReady || isEvaluating || fetching}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isEvaluating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Evaluating Fit...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      Evaluate Fit (A–H Scorecard)
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AddJobHubModal({
  open,
  ...rest
}: AddJobHubModalProps) {
  if (!open) return null;
  return <AddJobHubModalContent {...rest} />;
}
