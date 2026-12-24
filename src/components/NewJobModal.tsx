"use client";

import React, { useState } from "react";
import { Puzzle, Globe, Loader2, Sparkles, X } from "lucide-react";
import type { JobPosting } from "@/lib/types";

interface NewJobModalProps {
  open: boolean;
  onClose: () => void;
  onEvaluateJob: (job: JobPosting) => Promise<boolean>;
  onOpenLinkedInImport?: () => void;
  isEvaluating: boolean;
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

export function NewJobModal({
  open,
  onClose,
  onEvaluateJob,
  onOpenLinkedInImport,
  isEvaluating,
}: NewJobModalProps) {
  const [urlInput, setUrlInput] = useState("");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [salaryRange, setSalaryRange] = useState("");
  const [rawText, setRawText] = useState("");
  const [sourceAts, setSourceAts] = useState<JobPosting["sourceAts"]>("pasted");
  const [fetching, setFetching] = useState(false);
  const [fetchMsg, setFetchMsg] = useState<{
    kind: "ok" | "error" | "closed";
    text: string;
  } | null>(null);
  const isLinkedInUrl = /linkedin\.com\/jobs/i.test(urlInput);

  if (!open) return null;

  const handleFetchUrl = async () => {
    if (!urlInput.trim()) return;
    setFetching(true);
    setFetchMsg(null);
    try {
      const res = await fetch("/api/fetch-jd", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const json = (await res.json()) as { job?: JobPosting; error?: string };
      if (!res.ok || !json.job) {
        throw new Error(json.error || "Could not fetch job URL.");
      }
      if (json.job.livenessStatus === "closed") {
        setFetchMsg({
          kind: "closed",
          text: "Liveness Gate caught a closed/expired posting (404 or no longer accepting applications). Saved you from wasting tokens on a dead link.",
        });
        return;
      }
      setTitle(json.job.title);
      setCompany(json.job.company);
      setLocation(json.job.location);
      setSalaryRange(json.job.salaryRange);
      setRawText(json.job.rawText);
      setSourceAts(json.job.sourceAts);
      setFetchMsg({
        kind: "ok",
        text: `Fetched active ${json.job.sourceAts.toUpperCase()} posting (${json.job.rawText.length.toLocaleString()} chars). Ready to evaluate.`,
      });
    } catch (err) {
      setFetchMsg({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not fetch URL. Paste the JD text below directly.",
      });
    } finally {
      setFetching(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim()) return;
    const job: JobPosting = {
      id: `job-${Date.now()}`,
      title: title.trim() || "Evaluated Role",
      company: company.trim() || "Target Company",
      location: location.trim() || "See posting",
      salaryRange: salaryRange.trim() || "Not listed in posting",
      url: urlInput.trim() || undefined,
      sourceAts,
      rawText: rawText.trim(),
      fetchedAt: new Date().toISOString(),
      livenessStatus: "active",
    };
    const ok = await onEvaluateJob(job);
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Evaluate a New Job (A-H Scorecard + Honest Tailor)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Fetch any public Greenhouse, Lever, or Ashby URL—or paste the job description directly. YouDoYou treats JD text strictly as untrusted data.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Live URL Fetcher */}
          <div>
            <label className="text-xs font-semibold text-slate-800">
              Job Posting URL (Greenhouse / Lever / Ashby / Careers Page)
            </label>
            <div className="mt-1 flex gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://boards.greenhouse.io/company/jobs/123456"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
              <button
                type="button"
                disabled={fetching || !urlInput.trim()}
                onClick={() => void handleFetchUrl()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
              >
                {fetching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Globe className="h-3.5 w-3.5" />
                )}
                Fetch Live
              </button>
            </div>
            {isLinkedInUrl && onOpenLinkedInImport && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-slate-700">
                <span>
                  LinkedIn blocks server-side fetching behind login—use the{" "}
                  <strong className="text-[#1D4ED8]">YouDoYou LinkedIn Clipper</strong>{" "}
                  Chrome extension to clip &amp; import LinkedIn jobs in 1 click.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLinkedInImport();
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  <Puzzle className="h-3 w-3" />
                  Open Clipper
                </button>
              </div>
            )}
            {fetchMsg && (
              <div
                className={`mt-2 rounded-lg px-3 py-2 text-xs ${
                  fetchMsg.kind === "ok"
                    ? "bg-teal-50 text-[#0F766E]"
                    : fetchMsg.kind === "closed"
                    ? "bg-amber-50 text-[#B45309]"
                    : "bg-rose-50 text-[#BE123C]"
                }`}
              >
                {fetchMsg.text}
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Role title (optional — auto-detected)"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
            <input
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company (optional — auto-detected)"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-800">
                Job Description Text
              </label>
              <button
                type="button"
                onClick={() => {
                  setTitle("Senior AI Infrastructure Engineer");
                  setCompany("Stratos Labs");
                  setLocation("Remote (US)");
                  setSalaryRange("$210,000 - $245,000 + equity");
                  setRawText(SAMPLE_LIVE_JD);
                }}
                className="text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                Load sample JD
              </button>
            </div>
            <textarea
              required
              rows={9}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste the full job description here..."
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50/50 p-3 font-mono text-xs leading-relaxed text-slate-800 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isEvaluating || rawText.trim().length < 40}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50"
            >
              {isEvaluating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Running A-H Scorecard & Honest Tailor...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Run A-H Evaluation
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
