"use client";

import React, { useRef, useState } from "react";
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Puzzle,
  DollarSign,
  Download,
  ExternalLink,
  FileJson,
  Loader2,
  MapPin,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { SavedLinkedInJob } from "@/lib/types";

interface LinkedInImportModalProps {
  open: boolean;
  extensionConnected: boolean;
  extensionVersion: string | null;
  jobs: SavedLinkedInJob[];
  highlightedJobId?: string | null;
  isEvaluating: boolean;
  onClose: () => void;
  onSyncExtension: () => void;
  onEvaluateSavedJob: (job: SavedLinkedInJob) => Promise<boolean>;
  onRemoveSavedJob: (id: string) => void;
  onClearEvaluated: () => void;
  onImportJsonJobs: (jobs: SavedLinkedInJob[]) => number;
}

export function LinkedInImportModal({
  open,
  extensionConnected,
  extensionVersion,
  jobs,
  highlightedJobId,
  isEvaluating,
  onClose,
  onSyncExtension,
  onEvaluateSavedJob,
  onRemoveSavedJob,
  onClearEvaluated,
  onImportJsonJobs,
}: LinkedInImportModalProps) {
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showInstallGuide, setShowInstallGuide] = useState(!extensionConnected);
  const [importFeedback, setImportFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const evaluatedCount = jobs.filter((j) => Boolean(j.evaluatedWorkspaceId)).length;
  const pendingCount = jobs.length - evaluatedCount;

  const handleEvaluate = async (job: SavedLinkedInJob) => {
    setEvaluatingId(job.id);
    setImportFeedback(null);
    try {
      const ok = await onEvaluateSavedJob(job);
      if (ok) onClose();
    } finally {
      setEvaluatingId(null);
    }
  };

  const handleJsonUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as
        | { jobs?: SavedLinkedInJob[] }
        | SavedLinkedInJob[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.jobs)
        ? parsed.jobs
        : [];

      const valid = list
        .filter((item) => item && (item.title || item.rawText))
        .map((item, idx) => ({
          id:
            item.id ||
            (item.linkedinJobId
              ? `li-${item.linkedinJobId}`
              : `li-json-${Date.now()}-${idx}`),
          linkedinJobId: item.linkedinJobId || "",
          title: String(item.title || "LinkedIn Role").trim(),
          company: String(item.company || "Company").trim(),
          location: String(item.location || "See posting").trim(),
          workplaceType: item.workplaceType || "",
          salaryRange: item.salaryRange || "Not listed",
          url: String(item.url || "").trim(),
          rawText: String(item.rawText || "").trim(),
          savedAt: item.savedAt || new Date().toISOString(),
        }));

      if (valid.length === 0) {
        throw new Error("No valid LinkedIn jobs found in that JSON file.");
      }

      const added = onImportJsonJobs(valid);
      setImportFeedback({
        kind: "ok",
        text: `Imported ${added} job${added === 1 ? "" : "s"} from ${file.name}.`,
      });
    } catch (err) {
      setImportFeedback({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not read JSON file. Export from the YouDoYou LinkedIn Clipper popup.",
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="modal-enter flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-[#060A17] px-6 py-4 text-white">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-cyan-400 shadow-[0_0_20px_rgba(37,99,235,0.45)]">
              <Puzzle className="h-4.5 w-4.5 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  LinkedIn Clipper &amp; Saved Jobs Queue
                </h2>
                {extensionConnected ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/40 bg-teal-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200">
                    <CheckCircle2 className="h-3 w-3" />
                    Extension Connected{extensionVersion ? ` v${extensionVersion}` : ""}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                    Extension not detected yet
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-300">
                Save roles while browsing LinkedIn Jobs—full descriptions sync straight here for honest 1–5 fit scoring. Never auto-submits.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/90 px-6 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/youdoyou-linkedin-clipper.zip?v=1.1.0"
              download="youdoyou-linkedin-clipper-v1.1.zip"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
            >
              <Download className="h-3.5 w-3.5" />
              Download Chrome Extension v1.1 (.zip)
            </a>

            <button
              type="button"
              onClick={() => setShowInstallGuide((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
            >
              {showInstallGuide ? "Hide Setup Steps" : "30-sec Install Guide"}
              {showInstallGuide ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleJsonUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
            >
              <FileJson className="h-3.5 w-3.5 text-slate-500" />
              Import JSON
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSyncExtension}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600 hover:text-slate-900"
              title="Re-sync saved LinkedIn jobs from the Chrome extension"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync
            </button>
            {evaluatedCount > 0 && (
              <button
                type="button"
                onClick={onClearEvaluated}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600 hover:text-rose-700"
              >
                Clear Scored ({evaluatedCount})
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {importFeedback && (
            <div
              className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                importFeedback.kind === "ok"
                  ? "border-teal-200 bg-teal-50 text-[#0F766E]"
                  : "border-rose-200 bg-rose-50 text-[#BE123C]"
              }`}
            >
              {importFeedback.text}
            </div>
          )}

          {/* Setup Guide */}
          {(showInstallGuide || !extensionConnected) && (
            <div className="rounded-xl border border-blue-200/80 bg-gradient-to-br from-blue-50/70 via-white to-cyan-50/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Install YouDoYou LinkedIn Clipper in Chrome (30 seconds)
                </h3>
                {extensionConnected && (
                  <button
                    type="button"
                    onClick={() => setShowInstallGuide(false)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                  >
                    Hide
                  </button>
                )}
              </div>
              <ol className="mt-2.5 grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
                <li className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                  <strong className="text-[#1D4ED8]">1. Download &amp; Unzip</strong>
                  <p className="mt-0.5 text-slate-600">
                    Click <strong>Download Chrome Extension (.zip)</strong> above and unzip the folder.
                  </p>
                </li>
                <li className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                  <strong className="text-[#1D4ED8]">2. Open Extensions</strong>
                  <p className="mt-0.5 text-slate-600">
                    In Chrome, Brave, Arc, or Edge go to{" "}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                      chrome://extensions
                    </code>{" "}
                    and turn <strong>Developer mode</strong> ON.
                  </p>
                </li>
                <li className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                  <strong className="text-[#1D4ED8]">3. Load Unpacked</strong>
                  <p className="mt-0.5 text-slate-600">
                    Click <strong>Load unpacked</strong> and select the unzipped{" "}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                      youdoyou-linkedin-clipper
                    </code>{" "}
                    folder.
                  </p>
                </li>
                <li className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                  <strong className="text-[#1D4ED8]">4. Clip on LinkedIn</strong>
                  <p className="mt-0.5 text-slate-600">
                    Browse{" "}
                    <a
                      href="https://www.linkedin.com/jobs/"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-[#1D4ED8] underline"
                    >
                      linkedin.com/jobs
                    </a>{" "}
                    and click <strong>+ Save Job</strong> or <strong>Evaluate →</strong>.
                  </p>
                </li>
              </ol>
              <p className="mt-2.5 text-[11px] text-slate-500">
                100% browser-local: reads only the LinkedIn job page you already have open. Never touches LinkedIn credentials and never auto-applies.
              </p>
            </div>
          )}

          {/* Queue Header */}
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Saved LinkedIn Jobs ({pendingCount} ready to score
              {evaluatedCount > 0 ? ` · ${evaluatedCount} scored` : ""})
            </h3>
          </div>

          {/* Saved LinkedIn Jobs List */}
          {jobs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-10 text-center">
              <Puzzle className="mx-auto h-7 w-7 text-slate-300" />
              <p className="mt-2.5 text-sm font-semibold text-slate-700">
                No LinkedIn jobs queued yet
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                {extensionConnected
                  ? "Your extension is live! Head to linkedin.com/jobs and click + Save Job on any posting—it will appear here automatically."
                  : "Install the Chrome extension above (or click Import JSON) to pull saved LinkedIn roles straight into YouDoYou."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => {
                const busyThis = evaluatingId === job.id;
                const isHighlighted = highlightedJobId === job.id;
                const isExpanded = expandedId === job.id;
                const hasSalary =
                  Boolean(job.salaryRange) &&
                  job.salaryRange.toLowerCase() !== "not listed";
                const isScored = Boolean(job.evaluatedWorkspaceId);

                return (
                  <article
                    key={job.id}
                    className={`rounded-xl border p-4 transition ${
                      isHighlighted
                        ? "border-[#1D4ED8] bg-blue-50/40 ring-2 ring-blue-500/20"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-display text-sm font-bold text-slate-900">
                            {job.title}
                          </h4>
                          <span className="rounded-full bg-[#0A66C2]/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#0A66C2]">
                            LinkedIn
                          </span>
                          {isScored && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-[#0F766E]">
                              <CheckCircle2 className="h-3 w-3" />
                              Scored
                            </span>
                          )}
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-500">
                            {job.rawText.length.toLocaleString()} chars
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                            <Building2 className="h-3.5 w-3.5 text-slate-400" />
                            {job.company}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            {job.location}
                          </span>
                          {hasSalary && (
                            <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700">
                              <DollarSign className="h-3.5 w-3.5" />
                              {job.salaryRange.replace(/^\$/, "")}
                            </span>
                          )}
                        </div>

                        {job.rawText && (
                          <div className="mt-2">
                            <p
                              className={`text-xs leading-relaxed text-slate-600 ${
                                isExpanded
                                  ? "whitespace-pre-line rounded-lg border border-slate-100 bg-slate-50 p-3 font-mono text-[11px]"
                                  : "line-clamp-2"
                              }`}
                            >
                              {isExpanded ? job.rawText : job.rawText.slice(0, 260)}
                            </p>
                            {job.rawText.length > 260 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedId(isExpanded ? null : job.id)
                                }
                                className="mt-1 text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                              >
                                {isExpanded ? "Collapse JD" : "Preview captured JD"}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {job.url && (
                          <a
                            href={job.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            title="Open original LinkedIn posting"
                          >
                            LinkedIn
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={isEvaluating || busyThis}
                          onClick={() => void handleEvaluate(job)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {busyThis ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Scoring...
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
                              {isScored ? "Re-Score" : "Evaluate Fit"}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveSavedJob(job.id)}
                          className="rounded-lg border border-slate-200 p-2 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                          title="Remove from saved LinkedIn queue"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
