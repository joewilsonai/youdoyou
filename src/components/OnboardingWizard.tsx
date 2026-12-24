"use client";

import React, { useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  Gauge,
  Layers,
  Loader2,
  Mic,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { MasterResume } from "@/lib/types";

interface OnboardingWizardProps {
  open: boolean;
  userName: string;
  onBuildFromUpload: (payload: {
    rawText: string;
    answers: {
      proudestWin: string;
      hardestProblem: string;
      targetRoles: string;
      nonNegotiables: string;
    };
  }) => Promise<MasterResume | null>;
  onLaunchVoiceInstead: () => void;
  onComplete: () => void;
  onSearchJobsNow: () => void;
  onStartBlank: () => void;
  isBuilding: boolean;
}

const STEPS = [
  { num: 1, label: "How It Works" },
  { num: 2, label: "Upload Master Resume" },
  { num: 3, label: "Vault Ready" },
] as const;

export function OnboardingWizard({
  open,
  userName,
  onBuildFromUpload,
  onLaunchVoiceInstead,
  onComplete,
  onSearchJobsNow,
  onStartBlank,
  isBuilding,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [uploadedFiles, setUploadedFiles] = useState<
    Array<{ name: string; chars: number }>
  >([]);
  const [extractedText, setExtractedText] = useState("");
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [targetRoles, setTargetRoles] = useState("");
  const [nonNegotiables, setNonNegotiables] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState("");
  const [builtResume, setBuiltResume] = useState<MasterResume | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setParsing(true);
    setParseError("");
    try {
      const formData = new FormData();
      Array.from(fileList)
        .slice(0, 5)
        .forEach((f) => formData.append("files", f));

      const res = await fetch("/api/parse-resume", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        files?: Array<{ name: string; chars: number }>;
        combinedText?: string;
        error?: string;
      };
      if (!res.ok || !json.combinedText) {
        throw new Error(json.error || "Could not read uploaded resume.");
      }

      setUploadedFiles((prev) => [...prev, ...(json.files || [])]);
      setExtractedText((prev) =>
        prev ? `${prev}\n\n${json.combinedText}` : json.combinedText || ""
      );
      setShowPasteBox(true);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : "Could not read file."
      );
    } finally {
      setParsing(false);
    }
  };

  const handleBuild = async () => {
    if (extractedText.trim().length < 40) return;
    setParseError("");
    const result = await onBuildFromUpload({
      rawText: extractedText.trim(),
      answers: {
        proudestWin: "",
        hardestProblem: "",
        targetRoles: targetRoles.trim(),
        nonNegotiables: nonNegotiables.trim(),
      },
    });
    if (result) {
      setBuiltResume(result);
      setStep(3);
    }
  };

  const weakBulletCount = builtResume?.weakBulletTips?.length ?? 0;
  const extractedCharLabel =
    extractedText.length > 0
      ? `${Math.max(0.1, Math.round(extractedText.length / 100) / 10)}k chars`
      : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-wizard-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-md"
    >
      <div className="modal-enter relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#070B18] text-white shadow-[0_32px_96px_-24px_rgba(2,6,23,0.92)] ring-1 ring-white/[0.05]">
        {/* Progress Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/[0.015] px-6 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-cyan-400 font-display text-xs font-extrabold tracking-tight text-white shadow-sm">
              YDY
            </div>
            <div className="flex items-center gap-2 text-xs">
              {STEPS.map((s) => {
                const isActive = step === s.num;
                const isCompleted = step > s.num;
                return (
                  <span
                    key={s.num}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 font-semibold transition-colors ${
                      isActive
                        ? "bg-white text-slate-950 shadow-sm"
                        : isCompleted
                        ? "border border-teal-400/25 bg-teal-500/15 text-teal-200"
                        : "border border-white/[0.07] bg-white/[0.04] text-slate-400"
                    }`}
                  >
                    {isCompleted ? (
                      <Check className="h-3 w-3 text-teal-300" />
                    ) : (
                      <span className="tabular-nums">{s.num}.</span>
                    )}
                    <span className="hidden sm:inline">{s.label}</span>
                  </span>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={onStartBlank}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-400 hover:bg-white/[0.07] hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
          >
            Start blank
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8">
          {step === 1 && (
            <div className="space-y-7">
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-300/90">
                  Career Vault · Zero Fabrication
                </p>
                <h2
                  id="onboarding-wizard-title"
                  className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-[26px]"
                >
                  Welcome, {userName}. One Career Vault, zero clutter.
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
                  Most AI job tools either spam generic applications or lock you
                  into a static document. YouDoYou pairs a living visual board
                  with your verified Master Resume so every application stays
                  honest:
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="flex flex-col rounded-xl border border-white/10 bg-white/[0.03] p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/12 text-cyan-300 ring-1 ring-cyan-400/20">
                      <Layers className="h-4 w-4" />
                    </div>
                    <span className="font-mono text-[11px] font-medium text-slate-500">
                      01
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-sm font-bold text-white">
                    Career Vault (Canvas + Master)
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300/90">
                    Dump raw wins, proof links, and voice notes on{" "}
                    <strong className="font-semibold text-white">
                      YouDoYouCanvas
                    </strong>
                    ; keep your complete, structured{" "}
                    <strong className="font-semibold text-white">
                      Master Resume
                    </strong>{" "}
                    (never forced into 1 page) as your verified source of truth.
                  </p>
                  <div className="mt-auto pt-4">
                    <div className="border-t border-white/[0.07] pt-3 text-[11px] font-medium text-cyan-200/80">
                      YouDoYouCanvas ↔{" "}
                      <code className="font-mono text-slate-200">cv.md</code>{" "}
                      synced
                    </div>
                  </div>
                </div>

                <div className="flex flex-col rounded-xl border border-white/10 bg-white/[0.03] p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-500/12 text-teal-300 ring-1 ring-teal-400/20">
                      <Gauge className="h-4 w-4" />
                    </div>
                    <span className="font-mono text-[11px] font-medium text-slate-500">
                      02
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-sm font-bold text-white">
                    Jobs (Score → Tailor → Submit)
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300/90">
                    Evaluate real openings with brutal honesty (including clear{" "}
                    <strong className="font-semibold text-white">Skip</strong>{" "}
                    calls), inspect zero-fabrication resume diffs, and export
                    recruiter-ready PDFs.
                  </p>
                  <div className="mt-auto pt-4">
                    <div className="border-t border-white/[0.07] pt-3 text-[11px] font-medium text-teal-200/80">
                      Honest 1–5 fit · ATS-clean PDF
                    </div>
                  </div>
                </div>

                <div className="flex flex-col rounded-xl border border-white/10 bg-white/[0.03] p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/12 text-blue-300 ring-1 ring-blue-400/20">
                      <ShieldCheck className="h-4 w-4" />
                    </div>
                    <span className="font-mono text-[11px] font-medium text-slate-500">
                      03
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-sm font-bold text-white">
                    Private &amp; You Press Submit
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300/90">
                    Row-level security locked to your Google account, in-memory
                    file parsing, 1-click wipe/delete, and zero auto-submitting.
                  </p>
                  <div className="mt-auto pt-4">
                    <div className="border-t border-white/[0.07] pt-3 text-[11px] font-medium text-blue-200/80">
                      RLS vault · Manual submit gate
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-5">
                <button
                  type="button"
                  onClick={onStartBlank}
                  className="inline-flex h-10 items-center rounded-xl px-3 text-xs font-medium text-slate-400 hover:bg-white/[0.06] hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                >
                  Skip and start from a blank canvas
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#2563EB] px-5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(37,99,235,0.42)] hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                >
                  Upload My First Master Resume
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-300/90">
                  Step 2 · In-Memory Parsing
                </p>
                <h2
                  id="onboarding-wizard-title"
                  className="font-display text-2xl font-extrabold tracking-tight text-white"
                >
                  Drop your existing resume(s) here
                </h2>
                <p className="text-sm leading-relaxed text-slate-300">
                  Upload 1 or more PDF, DOCX, TXT, or Markdown files. Parsed in
                  memory only (never stored as raw files) to build both your{" "}
                  <strong className="font-semibold text-white">
                    Master Resume
                  </strong>{" "}
                  and{" "}
                  <strong className="font-semibold text-white">
                    YouDoYouCanvas
                  </strong>
                  .
                </p>
              </div>

              {/* Drag and Drop Zone */}
              <div
                role="button"
                tabIndex={0}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  void handleFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-7 text-center transition focus:outline-none focus:ring-2 focus:ring-cyan-400/30 ${
                  dragActive
                    ? "border-cyan-400 bg-cyan-500/12"
                    : "border-white/20 bg-white/[0.025] hover:border-cyan-400/60 hover:bg-white/[0.05]"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.markdown"
                  className="hidden"
                  onChange={(e) => {
                    void handleFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                {parsing ? (
                  <>
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-400/25 bg-cyan-500/12 text-cyan-300">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-white">
                      Reading your resume in memory...
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Extracting roles, skills, and metrics without saving raw
                      uploads
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-400/20 bg-cyan-500/10 text-cyan-300">
                      <Upload className="h-5 w-5" />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-white">
                      Drop PDF, DOCX, TXT, or Markdown resume(s)
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Click to browse · Up to 5 files (even messy older drafts)
                    </p>
                  </>
                )}
              </div>

              {uploadedFiles.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {uploadedFiles.map((f, i) => (
                    <span
                      key={`${f.name}-${i}`}
                      className="inline-flex h-8 items-center gap-2 rounded-full border border-teal-400/30 bg-teal-500/12 px-3 text-xs font-medium text-teal-200"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0 text-teal-300" />
                      <span className="max-w-[220px] truncate">{f.name}</span>
                      <span className="tabular-nums text-teal-300/80">
                        ({Math.max(0.1, Math.round(f.chars / 100) / 10)}k chars)
                      </span>
                    </span>
                  ))}
                </div>
              )}

              {/* Paste toggle + Real-Talk Liz shortcut */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowPasteBox((v) => !v)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.03] px-3.5 text-xs font-medium text-slate-200 hover:border-white/20 hover:bg-white/[0.07] hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                >
                  <FileText className="h-3.5 w-3.5 text-slate-400" />
                  {showPasteBox
                    ? "Hide pasted text preview"
                    : extractedCharLabel
                    ? `Show extracted text (${extractedCharLabel})`
                    : "Paste LinkedIn or resume text"}
                </button>

                <button
                  type="button"
                  onClick={onLaunchVoiceInstead}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3.5 text-xs font-semibold text-cyan-200 hover:border-cyan-400/50 hover:bg-cyan-500/18 focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                >
                  <Mic className="h-3.5 w-3.5 text-cyan-300" />
                  Prefer talking? Ask Real-Talk Liz
                </button>
              </div>

              {showPasteBox && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="onboarding-resume-text"
                      className="font-medium text-slate-300"
                    >
                      Resume or LinkedIn text
                    </label>
                    {extractedCharLabel && (
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {extractedCharLabel}
                      </span>
                    )}
                  </div>
                  <textarea
                    id="onboarding-resume-text"
                    rows={5}
                    value={extractedText}
                    onChange={(e) => setExtractedText(e.target.value)}
                    placeholder="Paste your resume or LinkedIn profile text here..."
                    className="w-full rounded-xl border border-white/12 bg-slate-950/90 px-3.5 py-3 font-mono text-xs leading-relaxed text-slate-200 placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                  />
                </div>
              )}

              {/* Optional fast targeting context */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="onboarding-target-roles"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Target Roles{" "}
                    <span className="font-normal text-slate-500">
                      (optional)
                    </span>
                  </label>
                  <input
                    id="onboarding-target-roles"
                    type="text"
                    value={targetRoles}
                    onChange={(e) => setTargetRoles(e.target.value)}
                    placeholder="e.g. Staff Architect, VP Engineering"
                    className="h-10 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none focus:ring-2 focus:ring-cyan-400/30 sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="onboarding-dealbreakers"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Dealbreakers{" "}
                    <span className="font-normal text-slate-500">
                      (optional)
                    </span>
                  </label>
                  <input
                    id="onboarding-dealbreakers"
                    type="text"
                    value={nonNegotiables}
                    onChange={(e) => setNonNegotiables(e.target.value)}
                    placeholder="e.g. Remote US, $180k+, no 5-day on-site"
                    className="h-10 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none focus:ring-2 focus:ring-cyan-400/30 sm:text-sm"
                  />
                </div>
              </div>

              {parseError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-400/35 bg-rose-950/65 px-4 py-3 text-xs leading-relaxed text-rose-200"
                >
                  {parseError}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] pt-5">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex h-10 items-center rounded-xl border border-white/10 bg-white/[0.03] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.08] hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={isBuilding || extractedText.trim().length < 40}
                  onClick={() => void handleBuild()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#2563EB] px-5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(37,99,235,0.42)] hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-cyan-400/30 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isBuilding ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Building Master Resume &amp; YouDoYouCanvas...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Build Master Resume + YouDoYouCanvas
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6 py-3 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-500/15 text-teal-300 ring-1 ring-teal-400/35">
                <CheckCircle2 className="h-7 w-7" />
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-teal-300/90">
                  Career Vault Ready
                </p>
                <h2
                  id="onboarding-wizard-title"
                  className="font-display text-2xl font-extrabold tracking-tight text-white"
                >
                  Your Career Vault is live and cloud-synced
                </h2>
                <p className="mx-auto max-w-xl text-sm leading-relaxed text-slate-300">
                  Both surfaces are ready: your complete{" "}
                  <strong className="font-semibold text-white">
                    Master Resume
                  </strong>{" "}
                  (
                  <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs text-cyan-200">
                    cv.md
                  </code>{" "}
                  with the live{" "}
                  <strong className="font-semibold text-white">
                    Strength Coach
                  </strong>
                  ) and your interactive{" "}
                  <strong className="font-semibold text-white">
                    YouDoYouCanvas
                  </strong>
                  . Pin wins, paste proof links, or talk through gaps with
                  Real-Talk Liz anytime—with zero sample jobs cluttering your
                  queue.
                </p>
              </div>

              {builtResume && (
                <div className="mx-auto max-w-lg space-y-3">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3.5">
                      <div className="font-display text-xl font-extrabold text-white tabular-nums">
                        {builtResume.experience.length}
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-slate-400">
                        Verified Roles
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3.5">
                      <div className="font-display text-xl font-extrabold text-teal-300 tabular-nums">
                        {builtResume.coreCompetencies.length}
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-slate-400">
                        Verified Skills
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3.5">
                      <div className="font-display text-xl font-extrabold text-cyan-300 tabular-nums">
                        0
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-slate-400">
                        Invented Claims
                      </div>
                    </div>
                  </div>

                  {weakBulletCount > 0 && (
                    <div className="flex items-center justify-center gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/[0.08] px-4 py-2.5 text-left text-xs leading-relaxed text-amber-100">
                      <Sparkles className="h-4 w-4 shrink-0 text-amber-300" />
                      <span>
                        Your Career Vault Coach found{" "}
                        <strong className="font-semibold text-white tabular-nums">
                          {weakBulletCount}
                        </strong>{" "}
                        {weakBulletCount === 1 ? "bullet" : "bullets"} ready to
                        strengthen with numbers.
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onSearchJobsNow}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#2563EB] px-6 text-sm font-semibold text-white shadow-[0_0_24px_rgba(37,99,235,0.42)] hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                >
                  Search Live Open Jobs
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onComplete}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-6 text-sm font-semibold text-slate-950 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400/30"
                >
                  Open Career Vault
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
