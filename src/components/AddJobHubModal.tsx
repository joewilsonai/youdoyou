"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Globe,
  Loader2,
  Puzzle,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { SOURCE_COUNT } from "@/lib/job-sources";
import { PREVIEW_DEMOS } from "@/lib/preview-demos";
import type { JobPosting, MasterResume } from "@/lib/types";
import { StudioDialog } from "./OnboardingWizard";

export interface AddJobHubModalProps {
  open: boolean;
  master: MasterResume | null;
  linkedInQueueCount?: number;
  extensionAllowed?: boolean;
  extensionConnected?: boolean;
  extensionVersion?: string;
  isEvaluating: boolean;
  onClose: () => void;
  onEvaluateJob: (job: JobPosting) => Promise<boolean>;
  onOpenSearchModal: () => void;
  onOpenLinkedInModal?: () => void;
}

const SAMPLE = PREVIEW_DEMOS.clinic.workspaces[0].job;
const MIN_CHARS = 60;
const BARE_HTTP_URL = /^https?:\/\/\S+$/i;
const LINKEDIN_JOB_URL =
  /^(?:https?:\/\/)?(?:[\w-]+\.)?linkedin\.com\/jobs(?:\/|\?|$)\S*$/i;

const FIELD = "w-full rounded-xl border border-hairline-strong bg-surface-input px-3 py-2.5 text-base text-ink-1 sm:text-sm";

export function AddJobHubModal({ open, ...props }: AddJobHubModalProps) {
  return open ? <AddJobHubModalContent {...props} /> : null;
}

function AddJobHubModalContent({
  master,
  linkedInQueueCount = 0,
  extensionAllowed,
  extensionConnected,
  extensionVersion,
  isEvaluating,
  onClose,
  onEvaluateJob,
  onOpenSearchModal,
  onOpenLinkedInModal,
}: Omit<AddJobHubModalProps, "open">) {
  const [pasteInput, setPasteInput] = useState("");
  const [source, setSource] = useState<JobPosting | null>(null);
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [showOverrides, setShowOverrides] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const busy = isEvaluating || fetching;
  const trimmed = pasteInput.trim();
  const linkedInUrl = LINKEDIN_JOB_URL.test(trimmed);
  const postingUrl = !linkedInUrl && BARE_HTTP_URL.test(trimmed);
  const ready = !linkedInUrl && !postingUrl && trimmed.length >= MIN_CHARS;

  useEffect(() => () => request.current?.abort(), []);

  function setPosting(job: JobPosting | null) {
    setSource(job);
    setTitle(job?.title || "");
    setCompany(job?.company || "");
    setShowOverrides(Boolean(job));
    setError("");
  }

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const next = e.target.value;
    const value = next.trim();
    const input = e.nativeEvent as InputEvent;
    // Keep corrections while editing, but never carry an earlier job's details
    // into an empty box, another link, or a wholesale text replacement.
    if (!value || BARE_HTTP_URL.test(value) || LINKEDIN_JOB_URL.test(value) ||
      (pasteInput && (input.data === next || input.inputType === "insertReplacementText"))) {
      setPosting(null);
    }
    setPasteInput(next);
    setError("");
  }

  async function handleFetchUrl() {
    if (!postingUrl || busy) return;
    const controller = new AbortController();
    request.current = controller;
    setFetching(true);
    setError("");
    try {
      const res = await fetch("/api/fetch-jd", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
        signal: controller.signal,
      });
      const { job, error } = await res.json().catch(() => ({})) as {
        job?: JobPosting;
        error?: string;
      };
      if (!res.ok || !job) {
        setError(error || "Couldn’t read that link. Paste the full job description instead.");
      } else if (job.livenessStatus === "closed") {
        setError("This posting appears to be closed. Try another link.");
      } else if (!job.rawText?.trim()) {
        setError("We couldn’t find the job description. Paste it here instead.");
      } else {
        setPosting({ ...job, url: job.url || trimmed });
        setPasteInput(job.rawText);
      }
    } catch {
      if (!controller.signal.aborted) setError("Couldn’t load the posting. Try again or paste the description.");
    } finally {
      setFetching(false);
    }
  }

  async function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (postingUrl) return handleFetchUrl();
    if (!ready) return;
    setError("");
    const ok = await onEvaluateJob({
      id: `job-${Date.now()}`,
      title: title.trim() || "Evaluated Role",
      company: company.trim() || "Target Company",
      location: source?.location || "See posting",
      salaryRange: source?.salaryRange || "Not listed in posting",
      url: source?.url,
      sourceAts: source?.sourceAts ?? "pasted",
      rawText: trimmed,
      fetchedAt: new Date().toISOString(),
      livenessStatus: source?.livenessStatus ?? "unknown",
    }).catch(() => false);
    if (ok) onClose();
    else setError("Couldn’t evaluate this job. Your text is still here.");
  }

  return (
    <StudioDialog
      titleId="add-job-hub-title"
      onDismiss={isEvaluating ? undefined : onClose}
      dismissOnBackdrop
    >
      <form
        onSubmit={handleSubmit}
        className="ydy-modal-shell modal-enter flex w-full min-w-0 max-w-2xl flex-col overflow-hidden rounded-[20px]"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-4 py-2 sm:px-6 sm:py-3">
          <h2 id="add-job-hub-title" className="font-display text-xl font-bold">Add a job</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isEvaluating}
            aria-label="Close Add Job modal"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-hover disabled:opacity-40"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                onClose();
                onOpenSearchModal();
              }}
              className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-hairline-strong bg-surface-well px-3 py-2 text-left text-sm font-semibold hover:bg-surface-hover"
            >
              <Search className="size-4 shrink-0 text-tone-info-ink" />
              Search {SOURCE_COUNT} job boards
              <ArrowRight className="ml-auto size-4 shrink-0 text-ink-2" />
            </button>
            {linkedInQueueCount > 0 && onOpenLinkedInModal && (
              <button
                type="button"
                disabled={busy}
                className="min-h-11 px-2 text-sm font-medium text-tone-info-ink"
                onClick={() => {
                  onClose();
                  onOpenLinkedInModal();
                }}
              >
                Review saved jobs ({linkedInQueueCount})
              </button>
            )}
          </div>

          <section aria-label="Chrome extension" className="rounded-xl border border-tone-info-border bg-tone-info-bg px-3 pb-2.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <a
                href="/extension"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 font-semibold text-tone-info-ink hover:underline"
              >
                <Puzzle aria-hidden="true" className="size-4" />
                Chrome extension
                <ExternalLink aria-hidden="true" className="size-3.5" />
                <span className="sr-only"> permissions and usage guide (opens in a new tab)</span>
              </a>
              <span role="status" className="text-ink-2">
                {extensionAllowed === true ? (
                  <>
                    {extensionConnected ? "Last paired in this tab" : "Not yet detected"}
                    {extensionVersion && ` · ${extensionConnected ? "v" : "Requires v"}${extensionVersion}`}
                  </>
                ) : "Preview only"}
              </span>
            </div>
            {extensionAllowed === true ? (
              <>
                <p className="text-ink-2">Save LinkedIn jobs to your queue and review application fields before filling them.</p>
                <details className="group mt-1">
                  <summary tabIndex={0} className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-medium text-tone-info-ink">
                    Private setup and troubleshooting
                    <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
                  </summary>
                  <ol className="list-decimal space-y-2 pl-5 leading-relaxed text-ink-2">
                    <li>Use desktop Chrome 116 or newer. Unzip only a trusted private build for your own use.</li>
                    <li>Open <code className="wrap-anywhere">chrome://extensions</code>, turn on <strong>Developer mode</strong> and choose <strong>Load unpacked</strong>. Select the folder containing <code>manifest.json</code>.</li>
                    <li>In the extension settings, check the Studio address. Choose <strong>Open Studio</strong> and sign in to pair. Refresh any open LinkedIn tabs.</li>
                    <li>After an update, click <strong>Reload</strong> on the extension card, then refresh Studio, LinkedIn and any open application tabs.</li>
                  </ol>
                  <p className="mt-3 leading-relaxed text-ink-2">
                    Check that jobs have synced first. Signing out, changing accounts or Studio sites, or opening a Studio without extension access clears the local queue, including unsynced jobs. Restarting Chrome or reloading the extension clears the side panel’s session. Choose <strong>Share with side panel</strong> in Studio again.
                  </p>
                </details>
              </>
            ) : (
              <p className="text-ink-2">LinkedIn saving and application assistance are private. Paste a job below or search the job boards above.</p>
            )}
          </section>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <label htmlFor="add-job-smart-paste" className="text-sm font-semibold">Job link or description</label>
              {pasteInput ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPosting(null);
                    setPasteInput("");
                    textareaRef.current?.focus();
                  }}
                  className="min-h-9 text-sm text-ink-2 hover:underline"
                >
                  Clear
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPosting(SAMPLE);
                    setPasteInput(SAMPLE.rawText);
                  }}
                  className="min-h-9 text-sm font-medium text-tone-info-ink hover:underline"
                >
                  Load sample
                </button>
              )}
            </div>
            <textarea
              ref={textareaRef}
              data-initial-focus
              id="add-job-smart-paste"
              rows={postingUrl || linkedInUrl ? 3 : 6}
              value={pasteInput}
              readOnly={busy}
              onChange={handleChange}
              onPaste={e => {
                const { selectionStart, selectionEnd, value } = e.currentTarget;
                if (value && selectionStart === 0 && selectionEnd === value.length) setPosting(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing &&
                  (postingUrl || ((e.metaKey || e.ctrlKey) && ready))) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="Paste a link from the employer’s website or the full job description."
              aria-describedby="posting-guidance"
              className={`mt-1.5 resize-y leading-relaxed ${FIELD}`}
            />
            <div id="posting-guidance" role="status" className="mt-1 text-sm leading-relaxed text-ink-2">
              {linkedInUrl ? (
                <p className="text-tone-info-ink">Copy the job description from LinkedIn and paste it here in place of the link.</p>
              ) : postingUrl ? (
                <p>Load the posting, then check the details.</p>
              ) : (
                <>
                  {source && (
                    <p className="flex items-start gap-2 text-tone-info-ink">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                      {source === SAMPLE ? "This sample job also uses one AI run." : "Posting loaded. Check the text and details below."}
                    </p>
                  )}
                  {!ready && <p>Paste a full link or at least {MIN_CHARS} characters of job text. {trimmed && `(${trimmed.length}/${MIN_CHARS})`}</p>}
                </>
              )}
            </div>
          </div>

          {!postingUrl && !linkedInUrl && (
            <div className="rounded-xl border border-hairline bg-surface-well">
              <button
                type="button"
                onClick={() => setShowOverrides(prev => !prev)}
                aria-expanded={showOverrides}
                className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium text-ink-2 hover:text-ink-1"
              >
                Job title and company (optional)
                <ChevronDown className={`size-4 shrink-0 ${showOverrides ? "rotate-180" : ""}`} />
              </button>
              {showOverrides && (
                <div className="grid gap-3 border-t border-hairline p-3 text-sm sm:grid-cols-2">
                  <label>
                    Job title
                    <input
                      id="add-job-title-override"
                      value={title}
                      readOnly={busy}
                      onChange={e => setTitle(e.target.value)}
                      placeholder="From the posting"
                      className={`mt-1.5 ${FIELD}`}
                    />
                  </label>
                  <label>
                    Company
                    <input
                      id="add-job-company-override"
                      value={company}
                      readOnly={busy}
                      onChange={e => setCompany(e.target.value)}
                      placeholder="From the posting"
                      className={`mt-1.5 ${FIELD}`}
                    />
                  </label>
                  {source && (
                    <p className="wrap-anywhere text-sm leading-relaxed text-ink-2 sm:col-span-2">
                      {[source.location, source.salaryRange, source.url].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {!master?.experience.length && (
            <p className="rounded-xl border border-tone-warn-border bg-tone-warn-bg p-3 text-sm text-tone-warn-ink">
              Add your work history to your résumé before checking a job.
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline px-4 py-3 sm:px-6 sm:py-4">
          {error && (
            <div role="alert" className="flex max-h-20 w-full items-start gap-2 overflow-y-auto text-sm text-tone-stop-ink">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span className="wrap-anywhere">{error}</span>
            </div>
          )}
          <span className="w-full text-sm text-ink-2 sm:mr-auto sm:w-auto">
            Checking a job uses one AI run.
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={isEvaluating}
            className="min-h-11 rounded-xl border border-hairline-strong px-3 text-sm font-medium hover:bg-surface-hover disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || (!postingUrl && !ready)}
            className="ydy-tint-btn inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50 sm:flex-none"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : postingUrl ? <Globe className="size-4" /> : <Sparkles className="size-4" />}
            {fetching ? "Loading…" : isEvaluating ? "Checking…" : postingUrl ? "Load posting" : "Check my fit"}
          </button>
        </div>
      </form>
    </StudioDialog>
  );
}
