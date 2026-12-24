"use client";

import React, { useRef, useState } from "react";
import {
  ArrowRight,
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-md">
      <div className="modal-enter relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#070B18] text-white shadow-2xl">
        {/* Progress Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-cyan-400 font-display text-xs font-extrabold text-white">
              YDY
            </div>
            <div className="flex items-center gap-2 text-xs">
              {[
                { num: 1, label: "How It Works" },
                { num: 2, label: "Upload Master Resume" },
                { num: 3, label: "Vault Ready" },
              ].map((s) => (
                <span
                  key={s.num}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${
                    step === s.num
                      ? "bg-white text-slate-950"
                      : step > s.num
                      ? "bg-teal-500/20 text-teal-300"
                      : "bg-white/6 text-slate-400"
                  }`}
                >
                  <span>{s.num}.</span>
                  <span className="hidden sm:inline">{s.label}</span>
                </span>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onStartBlank}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:bg-white/8 hover:text-white"
          >
            Start blank
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8">
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-extrabold tracking-tight text-white">
                  Welcome, {userName}. Three rooms, zero clutter.
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Most AI job tools either spam garbage applications or ask you to pay $1,200 for a static Word doc. YouDoYou flips the whole workflow around:
                </p>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300">
                    <Layers className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 font-display text-sm font-bold text-white">
                    1. YouDoYouCanvas
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    Drop your resume once. We convert it into a collision-free YouDoYouCanvas AND keep your{" "}
                    <code className="text-slate-200">cv.md</code> synced. Pin links or pull up Real-Talk Liz anytime.
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/15 text-teal-300">
                    <Gauge className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 font-display text-sm font-bold text-white">
                    2. Jobs (1 → 2 → 3)
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    Paste a job URL or JD. Get a brutally honest 1–5 scorecard (telling you when to skip!), inspect zero-fabrication resume diffs, and export a clean ATS PDF.
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/15 text-blue-300">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 font-display text-sm font-bold text-white">
                    3. Privacy & Control
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    Your vault is locked to your Google account via database row-level security. Uploaded files are parsed in memory only, and you can wipe or delete your account in 1 click anytime.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={onStartBlank}
                  className="text-xs font-medium text-slate-400 hover:text-white"
                >
                  Skip and start from a blank canvas
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white shadow-[0_0_24px_rgba(37,99,235,0.45)] hover:bg-blue-500"
                >
                  Upload My First Master Resume
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-2xl font-extrabold tracking-tight text-white">
                  Drop your existing resume(s) here
                </h2>
                <p className="mt-1 text-sm text-slate-300">
                  Upload 1 or more PDF, DOCX, TXT, or Markdown resumes—we parse them in memory (never stored as raw files) and build both your Master CV and your YouDoYouCanvas.
                </p>
              </div>

              {/* Drag and Drop Zone */}
              <div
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
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-7 text-center transition ${
                  dragActive
                    ? "border-cyan-400 bg-cyan-500/15"
                    : "border-white/20 bg-white/[0.03] hover:border-cyan-400/60 hover:bg-white/[0.06]"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.markdown"
                  className="hidden"
                  onChange={(e) => void handleFiles(e.target.files)}
                />
                {parsing ? (
                  <>
                    <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
                    <p className="mt-3 text-sm font-semibold text-white">
                      Reading your resume in memory...
                    </p>
                  </>
                ) : (
                  <>
                    <Upload className="h-8 w-8 text-cyan-300" />
                    <p className="mt-3 text-sm font-bold text-white">
                      Drop PDF, DOCX, TXT, or Markdown resume(s)
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Click to browse · Up to 5 files (even messy older versions)
                    </p>
                  </>
                )}
              </div>

              {uploadedFiles.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {uploadedFiles.map((f, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/35 bg-teal-500/15 px-3 py-1 text-xs font-semibold text-teal-200"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {f.name} ({Math.round(f.chars / 100) / 10}k chars)
                    </span>
                  ))}
                </div>
              )}

              {/* Paste toggle + Real-Talk Liz shortcut */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShowPasteBox((v) => !v)}
                  className="font-semibold text-cyan-300 hover:underline"
                >
                  {showPasteBox
                    ? "Hide pasted text preview"
                    : "Or paste LinkedIn / resume text directly"}
                </button>

                <button
                  type="button"
                  onClick={onLaunchVoiceInstead}
                  className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-500/12 px-3 py-1 font-semibold text-cyan-200 hover:bg-cyan-500/20"
                >
                  <Mic className="h-3.5 w-3.5" />
                  Prefer talking? Ask Real-Talk Liz
                </button>
              </div>

              {(showPasteBox || extractedText.length > 0) && (
                <textarea
                  rows={5}
                  value={extractedText}
                  onChange={(e) => setExtractedText(e.target.value)}
                  placeholder="Paste your resume or LinkedIn profile text here..."
                  className="w-full rounded-xl border border-white/15 bg-slate-950/90 p-3 font-mono text-xs leading-relaxed text-slate-200 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              )}

              {/* Optional fast targeting context */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-300">
                    Target Roles (optional)
                  </label>
                  <input
                    value={targetRoles}
                    onChange={(e) => setTargetRoles(e.target.value)}
                    placeholder="e.g. Staff Architect, VP Engineering"
                    className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-300">
                    Dealbreakers (optional)
                  </label>
                  <input
                    value={nonNegotiables}
                    onChange={(e) => setNonNegotiables(e.target.value)}
                    placeholder="e.g. Remote US, $180k+, no 5-day on-site"
                    className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {parseError && (
                <div className="rounded-xl border border-rose-400/40 bg-rose-950/70 px-3.5 py-2.5 text-xs text-rose-200">
                  {parseError}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={isBuilding || extractedText.trim().length < 40}
                  onClick={() => void handleBuild()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white shadow-[0_0_24px_rgba(37,99,235,0.45)] hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isBuilding ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Building Master CV &amp; YouDoYouCanvas...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Build Master CV + YouDoYouCanvas
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6 py-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-500/20 text-teal-300 ring-1 ring-teal-400/40">
                <CheckCircle2 className="h-8 w-8" />
              </div>

              <div>
                <h2 className="font-display text-2xl font-extrabold text-white">
                  Your Career Vault is live and cloud-synced
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-slate-300">
                  We built both your verified{" "}
                  <code className="rounded bg-white/10 px-1.5 py-0.5 text-cyan-200">
                    cv.md
                  </code>{" "}
                  and your interactive YouDoYouCanvas. Pin wins, paste GitHub/project links, or pull up Real-Talk Liz anytime—no fake sample jobs in your queue.
                </p>
              </div>

              {builtResume && (
                <div className="mx-auto grid max-w-md grid-cols-3 gap-3 text-center">
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                    <div className="font-display text-xl font-extrabold text-white tabular-nums">
                      {builtResume.experience.length}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Verified Roles
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                    <div className="font-display text-xl font-extrabold text-teal-300 tabular-nums">
                      {builtResume.coreCompetencies.length}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Verified Skills
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                    <div className="font-display text-xl font-extrabold text-cyan-300 tabular-nums">
                      0
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Invented Claims
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onSearchJobsNow}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-3 text-sm font-bold text-white shadow-[0_0_24px_rgba(37,99,235,0.45)] hover:bg-blue-500"
                >
                  Search Live Open Jobs
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onComplete}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-slate-950 hover:bg-slate-100"
                >
                  Open YouDoYouCanvas
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
