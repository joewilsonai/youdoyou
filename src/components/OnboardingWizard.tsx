"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Loader2,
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
  onLaunchVoiceInstead?: () => void;
  onComplete: () => void;
  onSearchJobsNow: () => void;
  onStartBlank: () => void;
  isBuilding: boolean;
}

// The studio also shows progress, account settings and errors over these dialogs.
// Keep keyboard navigation local without covering those other layers.
export function StudioDialog({
  titleId,
  onDismiss,
  dismissOnBackdrop = false,
  children,
}: {
  titleId: string;
  onDismiss?: () => void;
  dismissOnBackdrop?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement;
    const first = dialog.querySelector<HTMLElement>("[data-initial-focus]");
    (first ?? dialog).focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  function handleKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onDismiss?.();
      return;
    }
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
      "button, input, select, textarea, a[href], [tabindex]"
    )].filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const focused = document.activeElement;
    if (event.shiftKey && (focused === first || !controls.some(el => el === focused))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && focused === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      ref={ref}
      role="dialog"
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={handleKey}
      onClick={(e) => {
        if (dismissOnBackdrop && e.target === e.currentTarget) onDismiss?.();
      }}
      className="ydy-studio-dialog fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 outline-none backdrop-blur-md sm:p-5"
    >
      {children}
    </div>
  );
}

const MIN_CHARS = 40;
const MAX_CHARS = 30_000;
const MAX_FILES = 5;
const FIELD = "w-full rounded-xl border border-hairline-strong bg-surface-input px-3 py-2.5 text-base text-ink-1 sm:text-sm";
const ACTION = "ydy-tint-btn inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-55";
const SECONDARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-hairline-strong bg-surface-well px-4 py-2 text-sm font-medium hover:bg-surface-hover disabled:opacity-55";

export function OnboardingWizard({ open, ...props }: OnboardingWizardProps) {
  return open ? <WizardContent {...props} /> : null;
}

function WizardContent({
  onBuildFromUpload,
  onComplete,
  onSearchJobsNow,
  onStartBlank,
  isBuilding,
}: Omit<OnboardingWizardProps, "open">) {
  const [step, setStep] = useState<1 | 2>(1);
  const [uploadedFiles, setUploadedFiles] = useState<string[]>([]);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [extractedText, setExtractedText] = useState("");
  const [targetRoles, setTargetRoles] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState("");
  const [builtResume, setBuiltResume] = useState<MasterResume | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const upload = useRef<AbortController | null>(null);
  const busy = isBuilding || parsing;
  const textLength = extractedText.trim().length;
  const dismiss = step === 2 ? onComplete : onStartBlank;

  useEffect(() => () => upload.current?.abort(), []);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  async function handleFiles(files: FileList | null) {
    if (!files?.length || busy) return;
    if (files.length + uploadedFiles.length > MAX_FILES) {
      setParseError(`Choose up to ${MAX_FILES} files in total. This batch was not added.`);
      return;
    }
    const size = Array.from(files).reduce((total, file) => total + file.size, 0);
    if (uploadedBytes + size > 4 * 1024 * 1024) {
      setParseError("Choose smaller files. Your résumé uploads can total up to 4 MB.");
      return;
    }
    setParsing(true);
    setParseError("");
    const controller = new AbortController();
    upload.current = controller;
    try {
      const formData = new FormData();
      for (const file of files) formData.append("files", file);
      const res = await fetch("/api/parse-resume", {
        method: "POST",
        mode: "same-origin",
        redirect: "error",
        body: formData,
        signal: controller.signal,
      });
      const json = await res.json().catch(() => ({})) as {
        files?: Array<{ name: string }>;
        combinedText?: string;
        error?: string;
      };
      const text = json.combinedText?.trim();
      if (!res.ok || !text) {
        setParseError(json.error || "Couldn’t read that file. Try a smaller file or paste the text.");
        return;
      }
      setUploadedBytes(prev => prev + size);
      setUploadedFiles(prev => [...prev, ...(json.files || []).map(f => f.name)]);
      setExtractedText(prev => prev ? `${prev}\n\n${text}` : text);
    } catch {
      if (!controller.signal.aborted) setParseError("The upload failed. Try again or paste your text.");
    } finally {
      setParsing(false);
    }
  }

  async function handleBuild() {
    if (busy || textLength < MIN_CHARS || textLength > MAX_CHARS) return;
    setParseError("");
    const result = await onBuildFromUpload({
      rawText: extractedText.trim(),
      answers: {
        proudestWin: "",
        hardestProblem: "",
        targetRoles: targetRoles.trim(),
        nonNegotiables: "",
      },
    }).catch(() => null);
    if (!result) {
      setParseError("We couldn’t build a draft. Your text is still here. Check your AI access before trying again.");
      return;
    }
    setBuiltResume(result);
    setStep(2);
  }

  const weakBulletCount = builtResume?.weakBulletTips?.length ?? 0;

  return (
    <StudioDialog titleId="onboarding-wizard-title" onDismiss={isBuilding ? undefined : dismiss}>
      <div className="ydy-modal-shell modal-enter flex w-full min-w-0 max-w-2xl flex-col overflow-hidden rounded-[20px] text-ink-1">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline bg-surface-well px-4 py-2 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="ydy-app-icon flex size-8 items-center justify-center rounded-[10px] text-sm font-extrabold text-white">YDY</span>
            <span className="text-sm font-medium text-ink-2">Step {step} of 2</span>
          </div>
          <button
            type="button"
            onClick={dismiss}
            disabled={isBuilding}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-ink-2 hover:bg-surface-hover hover:text-ink-1"
          >
            {step === 2 ? "Close" : "Skip for now"}
            <X className="size-4" />
          </button>
        </div>

        <div key={step} className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-7">
          <h2
            ref={headingRef}
            tabIndex={-1}
            data-initial-focus
            id="onboarding-wizard-title"
            className="wrap-anywhere font-display text-2xl font-bold leading-tight outline-none"
          >
            {step === 1 ? "Start with your résumé" : "Review your résumé"}
          </h2>

          {step === 1 && (
            <div className="mt-3 space-y-4">
              <p className="text-sm leading-relaxed text-ink-2">
                Upload or paste your résumé. Remove anything you don’t want to share with the AI provider.
                {" "}<a href="/privacy" target="_blank" rel="noreferrer" className="text-tone-info-ink underline underline-offset-2">Privacy</a>
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.txt,.md,.markdown"
                className="hidden"
                disabled={busy}
                aria-label="Upload résumé files"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={busy}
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
                className={`flex w-full flex-col items-center gap-1 rounded-xl border border-dashed p-4 text-center text-sm hover:border-tone-info-border hover:bg-surface-hover ${
                  dragActive ? "border-tone-info-border bg-surface-selected" : "border-hairline-strong bg-surface-well"
                }`}
              >
                <span className="flex items-center gap-2 font-semibold text-tone-info-ink">
                  {parsing ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  {parsing ? "Reading files…" : "Choose files or drop them here"}
                </span>
                <span className="text-sm text-ink-2">Up to {MAX_FILES} files · 4 MB total · PDF, DOCX, TXT or Markdown</span>
              </button>
              {parseError && (
                <div role="alert" className="wrap-anywhere rounded-xl border border-tone-stop-border bg-tone-stop-bg p-3 text-sm text-tone-stop-ink">
                  {parseError}
                </div>
              )}
              {uploadedFiles.length > 0 && (
                <p role="status" className="wrap-anywhere text-sm text-ink-2">Added {uploadedFiles.join(", ")}</p>
              )}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <label htmlFor="onboarding-resume-text" className="font-medium">Résumé or work history</label>
                  {(extractedText || uploadedFiles.length > 0) && (
                    <button
                      type="button"
                      disabled={busy}
                      className="min-h-9 text-sm text-tone-info-ink hover:underline"
                      onClick={() => {
                        setExtractedText("");
                        setUploadedFiles([]);
                        setUploadedBytes(0);
                        setParseError("");
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <textarea
                  id="onboarding-resume-text"
                  rows={4}
                  value={extractedText}
                  readOnly={busy}
                  aria-describedby="resume-length"
                  aria-invalid={textLength > MAX_CHARS}
                  onChange={(e) => {
                    setExtractedText(e.target.value);
                    setParseError("");
                  }}
                  placeholder="Paste your work history here…"
                  className={FIELD}
                />
                <p id="resume-length" className="text-sm text-ink-2">
                  {textLength > MAX_CHARS
                    ? "Shorten the text to 30,000 characters before building your résumé."
                    : textLength < MIN_CHARS
                    ? `Add at least ${MIN_CHARS} characters (${textLength}/${MIN_CHARS}).`
                    : `${textLength.toLocaleString()} characters`}
                </p>
              </div>

              <div className="text-sm">
                <label>
                  Jobs you want <span className="text-ink-2">(optional)</span>
                  <input
                    id="onboarding-target-roles"
                    value={targetRoles}
                    readOnly={isBuilding}
                    onChange={(e) => setTargetRoles(e.target.value)}
                    placeholder="Office manager, sales lead"
                    className={`mt-1.5 ${FIELD}`}
                  />
                </label>
              </div>
            </div>
          )}

          {step === 2 && builtResume && (
            <div className="mt-3 space-y-4">
              <p className="text-sm leading-relaxed text-ink-2">
                Check your job titles, dates and skills against your original. You can edit each section before comparing jobs.
              </p>
              <div className="flex flex-wrap gap-4 rounded-xl border border-hairline bg-surface-well p-4 text-sm">
                <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-tone-pass-ink" /> In your draft</span>
                <span>{builtResume.experience.length} {builtResume.experience.length === 1 ? "role" : "roles"}</span>
                <span>{builtResume.coreCompetencies.length} {builtResume.coreCompetencies.length === 1 ? "skill" : "skills"}</span>
              </div>
              {weakBulletCount > 0 && (
                <p className="text-sm text-tone-warn-ink">
                  {weakBulletCount} {weakBulletCount === 1 ? "suggestion" : "suggestions"} to review. Only add numbers you can confirm.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline px-4 py-3 sm:px-7 sm:py-4">
          {step === 1 && (
            <>
              <span className="min-w-0 flex-1 basis-56 text-sm leading-snug text-ink-2">Building uses one AI run. By default you get up to 3 AI runs a day while the shared budget lasts.</span>
              <button type="button" disabled={busy || textLength < MIN_CHARS || textLength > MAX_CHARS} onClick={handleBuild} className={`w-full sm:w-auto ${ACTION}`}>
                {isBuilding ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                {isBuilding ? "Building…" : "Build my résumé"}
              </button>
            </>
          )}
          {step === 2 && (
            <>
              <button type="button" onClick={onComplete} className={`w-full sm:w-auto ${ACTION}`}>Open my résumé</button>
              <button type="button" onClick={onSearchJobsNow} className={`w-full sm:w-auto ${SECONDARY}`}>Search jobs</button>
            </>
          )}
        </div>
      </div>
    </StudioDialog>
  );
}
