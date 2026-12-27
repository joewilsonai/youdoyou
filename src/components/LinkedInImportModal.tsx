"use client";

import React, { useRef, useState } from "react";
import {
  ArrowUpCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Download,
  ExternalLink,
  FileJson,
  Inbox,
  Loader2,
  MapPin,
  Puzzle,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { EXTENSION_VERSION } from "@/lib/extension-version";
import type { LinkedInCapturedContact, SavedLinkedInJob } from "@/lib/types";

function isExtensionOutdated(
  version: string | null,
  targetVersion = EXTENSION_VERSION
): boolean {
  if (!version) return false;
  const parse = (raw: string) =>
    raw
      .trim()
      .replace(/^v/i, "")
      .split(".")
      .map((segment) => {
        const parsed = Number.parseInt(segment, 10);
        return Number.isFinite(parsed) ? parsed : 0;
      });
  const current = parse(version);
  const target = parse(targetVersion);
  const maxLen = Math.max(current.length, target.length);
  for (let i = 0; i < maxLen; i += 1) {
    const a = current[i] ?? 0;
    const b = target[i] ?? 0;
    if (a < b) return true;
    if (a > b) return false;
  }
  return false;
}

function safeExternalUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed;
}

function parseOptionalCount(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.floor(parsed);
    }
  }
  return undefined;
}

function sanitizeImportedContacts(raw: unknown): LinkedInCapturedContact[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: LinkedInCapturedContact[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const name = String(record.name ?? "").trim().slice(0, 120);
    if (!name) continue;
    const linkedinUrl = safeExternalUrl(record.linkedinUrl);
    const dedupeKey = linkedinUrl
      ? `url:${linkedinUrl.toLowerCase().replace(/\/+$/, "")}`
      : `name:${name.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const role = String(record.role ?? "").trim().slice(0, 180);
    const relationship = String(record.relationship ?? "").trim().slice(0, 120);
    const degree = String(record.degree ?? "").trim().slice(0, 20);
    const isRecruiter = Boolean(record.isRecruiter);

    const contact: LinkedInCapturedContact = {
      name,
      role,
      relationship,
      ...(linkedinUrl ? { linkedinUrl } : {}),
      ...(isRecruiter ? { isRecruiter: true } : {}),
      ...(degree ? { degree } : {}),
    };
    out.push(contact);
  }

  return out;
}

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
  const hasExtensionUpdate =
    extensionConnected && isExtensionOutdated(extensionVersion);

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

      const valid: SavedLinkedInJob[] = list
        .filter((item) => item && (item.title || item.rawText))
        .map((item, idx) => {
          const connectionsCount = parseOptionalCount(item.connectionsCount);
          const alumniCount = parseOptionalCount(item.alumniCount);
          const connectionsSummary =
            typeof item.connectionsSummary === "string"
              ? item.connectionsSummary.trim().slice(0, 280)
              : "";
          const contacts = sanitizeImportedContacts(item.contacts);

          return {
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
            ...(connectionsCount !== undefined ? { connectionsCount } : {}),
            ...(alumniCount !== undefined ? { alumniCount } : {}),
            ...(connectionsSummary ? { connectionsSummary } : {}),
            ...(contacts.length > 0 ? { contacts } : {}),
          };
        });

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
            : "Could not read JSON file. Export from the YouDoYou Chrome Sidekick popup.",
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="linkedin-import-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-5"
    >
      <div className="modal-enter ydy-modal-shell flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[20px]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <div className="ydy-app-icon mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white">
              <Puzzle className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="linkedin-import-title"
                  className="font-display text-lg font-bold text-ink-1"
                >
                  Chrome Sidekick v{EXTENSION_VERSION} &amp; LinkedIn Queue
                </h2>
                {extensionConnected ? (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2.5 py-0.5 text-[11px] font-semibold text-tone-pass-ink tabular-nums">
                      <CheckCircle2 className="h-3 w-3" />
                      Extension Connected{extensionVersion ? ` v${extensionVersion}` : ""}
                    </span>
                    {hasExtensionUpdate && (
                      <button
                        type="button"
                        onClick={() => setShowInstallGuide(true)}
                        className="inline-flex items-center gap-1 rounded-full border border-tone-warn-border bg-tone-warn-bg px-2.5 py-0.5 text-[11px] font-semibold text-tone-warn-ink transition-colors hover:bg-tone-warn-bg-hover"
                        title={`Download Chrome Sidekick v${EXTENSION_VERSION} and reload in chrome://extensions`}
                      >
                        <ArrowUpCircle className="h-3 w-3" />
                        Update to v{EXTENSION_VERSION} available
                      </button>
                    )}
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-tone-warn-border bg-tone-warn-bg px-2.5 py-0.5 text-[11px] font-semibold text-tone-warn-ink">
                    Extension not detected yet
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
                Clips LinkedIn JDs + visible inside connections &amp; hiring team into Warm Contacts, autofills ATS forms on Greenhouse/Lever/Ashby/Workday (strictly manual &ldquo;You Press Submit&rdquo;), and captures LinkedIn DMs &amp; notifications into Inbox Agent.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-3 transition-colors hover:border-hairline hover:bg-surface-hover hover:text-ink-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-well px-5 py-3 text-xs sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/youdoyou-linkedin-clipper.zip?v=${EXTENSION_VERSION}`}
              download={`youdoyou-chrome-sidekick-v${EXTENSION_VERSION}.zip`}
              className="ydy-tint-btn inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              Download Chrome Sidekick v{EXTENSION_VERSION} (.zip)
            </a>

            <button
              type="button"
              onClick={() => setShowInstallGuide((v) => !v)}
              className="inline-flex items-center gap-1 rounded-[10px] border border-hairline bg-surface-panel px-3 py-1.5 font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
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
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-panel px-3 py-1.5 font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
            >
              <FileJson className="h-3.5 w-3.5 text-ink-3" />
              Import JSON
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSyncExtension}
              className="inline-flex items-center gap-1 rounded-[10px] border border-hairline bg-surface-panel px-2.5 py-1.5 font-semibold text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
              title="Re-sync saved LinkedIn jobs & contacts from Chrome Sidekick"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync
            </button>
            {evaluatedCount > 0 && (
              <button
                type="button"
                onClick={onClearEvaluated}
                className="rounded-[10px] border border-hairline bg-surface-panel px-2.5 py-1.5 font-semibold text-ink-2 transition-colors hover:border-tone-stop-border hover:bg-tone-stop-bg hover:text-tone-stop-ink tabular-nums"
              >
                Clear Scored ({evaluatedCount})
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {importFeedback && (
            <div
              className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                importFeedback.kind === "ok"
                  ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                  : "border-tone-stop-border bg-tone-stop-bg text-tone-stop-ink"
              }`}
            >
              {importFeedback.text}
            </div>
          )}

          {/* Setup Guide */}
          {(showInstallGuide || !extensionConnected) && (
            <div className="studio-card rounded-[18px] p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-ink-1">
                  Install YouDoYou Chrome Sidekick v{EXTENSION_VERSION} (30 seconds)
                </h3>
                {extensionConnected && (
                  <button
                    type="button"
                    onClick={() => setShowInstallGuide(false)}
                    className="text-xs font-semibold text-ink-3 transition-colors hover:text-ink-1"
                  >
                    Hide
                  </button>
                )}
              </div>

              {hasExtensionUpdate && (
                <div className="mt-2.5 rounded-xl border border-tone-warn-border bg-tone-warn-bg px-3 py-2 text-xs text-tone-warn-ink">
                  <strong>Upgrade ready:</strong> You&apos;re connected with{" "}
                  <code className="rounded-md border border-tone-warn-border bg-surface-well px-1.5 py-0.5 font-mono text-[11px] text-ink-1">
                    v{extensionVersion}
                  </code>
                  . Download v{EXTENSION_VERSION} above, replace your unzipped extension folder, and click{" "}
                  <strong>&#8635; Reload</strong> in{" "}
                  <code className="rounded-md border border-tone-warn-border bg-surface-well px-1.5 py-0.5 font-mono text-[11px] text-ink-1">
                    chrome://extensions
                  </code>{" "}
                  to unlock Inside Connections Capture, ATS Autofill Sidekick, and Inbox Capture.
                </div>
              )}

              {/* 3 capabilities */}
              <div className="mt-3 grid gap-2.5 text-xs sm:grid-cols-3">
                <div className="min-w-0 rounded-xl border border-tone-pass-border bg-tone-pass-bg p-3">
                  <div className="flex items-center gap-1.5 font-bold text-tone-pass-ink">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    Inside Connections Capture
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-2">
                    Clips full LinkedIn JDs <strong className="text-ink-1">+ auto-captures visible inside connections &amp; hiring team</strong> into Warm Contacts.
                  </p>
                </div>

                <div className="min-w-0 rounded-xl border border-tone-info-border bg-tone-info-bg p-3">
                  <div className="flex items-center gap-1.5 font-bold text-tone-info-ink">
                    <Wand2 className="h-3.5 w-3.5 shrink-0" />
                    ATS Autofill Sidekick
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-2">
                    Fills Greenhouse, Lever, Ashby, Workday &amp; more from your tailored Apply Packet — strictly manual <strong className="text-ink-1">&ldquo;You Press Submit&rdquo;</strong>.
                  </p>
                </div>

                <div className="min-w-0 rounded-xl border border-hairline-strong bg-surface-elevated p-3">
                  <div className="flex items-center gap-1.5 font-bold text-ink-1">
                    <Inbox className="h-3.5 w-3.5 shrink-0 text-tone-info-ink" />
                    LinkedIn Inbox Capture
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-2">
                    <strong className="text-ink-1">1-click LinkedIn Messaging &amp; Notification capture</strong> straight into Inbox Agent for recruiter triage.
                  </p>
                </div>
              </div>

              <ol className="mt-3 grid gap-2 text-xs text-ink-2 sm:grid-cols-2">
                <li className="min-w-0 rounded-xl border border-hairline bg-surface-well p-3">
                  <strong className="text-tone-info-ink">1. Download &amp; Unzip</strong>
                  <p className="mt-0.5 text-ink-2">
                    Click <strong className="text-ink-1">Download Chrome Sidekick v{EXTENSION_VERSION} (.zip)</strong> above and unzip the folder.
                  </p>
                </li>
                <li className="min-w-0 rounded-xl border border-hairline bg-surface-well p-3">
                  <strong className="text-tone-info-ink">2. Open Extensions</strong>
                  <p className="mt-0.5 text-ink-2">
                    In Chrome, Brave, Arc, or Edge go to{" "}
                    <code className="rounded-md border border-hairline bg-surface-input px-1.5 py-0.5 font-mono text-[11px] text-ink-1">
                      chrome://extensions
                    </code>{" "}
                    and turn <strong className="text-ink-1">Developer mode</strong> ON.
                  </p>
                </li>
                <li className="min-w-0 rounded-xl border border-hairline bg-surface-well p-3">
                  <strong className="text-tone-info-ink">3. Load Unpacked (or Reload)</strong>
                  <p className="mt-0.5 text-ink-2">
                    Click <strong className="text-ink-1">Load unpacked</strong> and select the unzipped{" "}
                    <code className="rounded-md border border-hairline bg-surface-input px-1.5 py-0.5 font-mono text-[11px] text-ink-1">
                      youdoyou-linkedin-clipper
                    </code>{" "}
                    folder (updating from v1.x? Replace the folder &amp; click <strong className="text-ink-1">Reload</strong>).
                  </p>
                </li>
                <li className="min-w-0 rounded-xl border border-hairline bg-surface-well p-3">
                  <strong className="text-tone-info-ink">4. Clip, Autofill &amp; Capture</strong>
                  <p className="mt-0.5 text-ink-2">
                    Browse{" "}
                    <a
                      href="https://www.linkedin.com/jobs/"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-tone-info-ink underline"
                    >
                      linkedin.com/jobs
                    </a>{" "}
                    to clip JDs + contacts, capture LinkedIn DMs to Inbox Agent, or autofill ATS forms manually.
                  </p>
                </li>
              </ol>
              <p className="mt-2.5 text-[11px] text-ink-3">
                100% browser-local: reads only the LinkedIn or ATS pages you open and actively trigger. Never touches credentials and never auto-submits.
              </p>
            </div>
          )}

          {/* Queue Header */}
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-ink-3 tabular-nums">
              Saved LinkedIn Jobs ({pendingCount} ready to score
              {evaluatedCount > 0 ? ` · ${evaluatedCount} scored` : ""})
            </h3>
          </div>

          {/* Saved LinkedIn Jobs List */}
          {jobs.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-hairline-strong bg-surface-well py-10 text-center">
              <Puzzle className="mx-auto h-7 w-7 text-ink-3" />
              <p className="mt-2.5 text-sm font-semibold text-ink-1">
                No LinkedIn jobs queued yet
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-ink-2">
                {extensionConnected
                  ? "Your Chrome Sidekick is live! Head to linkedin.com/jobs and click + Save Job on any posting—the JD and visible inside connections will appear here automatically."
                  : `Install Chrome Sidekick v${EXTENSION_VERSION} above (or click Import JSON) to pull saved LinkedIn roles & warm connections straight into YouDoYou.`}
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
                const capturedContacts = Array.isArray(job.contacts)
                  ? job.contacts
                  : [];
                const connectionsCount =
                  typeof job.connectionsCount === "number" &&
                  job.connectionsCount > 0
                    ? job.connectionsCount
                    : 0;
                const alumniCount =
                  typeof job.alumniCount === "number" && job.alumniCount > 0
                    ? job.alumniCount
                    : 0;
                const hasWarmPath =
                  capturedContacts.length > 0 ||
                  connectionsCount > 0 ||
                  alumniCount > 0;
                const warmPathBadgeDetail =
                  capturedContacts.length > 0
                    ? `${capturedContacts.length} contact${capturedContacts.length === 1 ? "" : "s"}`
                    : connectionsCount > 0
                    ? `${connectionsCount} connection${connectionsCount === 1 ? "" : "s"} here`
                    : `${alumniCount} alumni here`;
                const fallbackSummaryParts = [
                  connectionsCount > 0
                    ? `${connectionsCount} connection${connectionsCount === 1 ? "" : "s"} work here`
                    : null,
                  alumniCount > 0
                    ? `${alumniCount} alumni work here`
                    : null,
                ].filter((part): part is string => Boolean(part));
                const connectionsSummaryLine =
                  job.connectionsSummary?.trim() ||
                  fallbackSummaryParts.join(" · ");

                return (
                  <article
                    key={job.id}
                    className={`rounded-[18px] p-4 transition-colors ${
                      isHighlighted
                        ? "border border-tone-info-border bg-surface-selected ring-2 ring-tone-info-bg"
                        : "studio-card studio-card-interactive"
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-display text-sm font-bold text-ink-1">
                            {job.title}
                          </h4>
                          <span className="rounded-full border border-tone-info-border bg-tone-info-bg px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-tone-info-ink">
                            LinkedIn
                          </span>
                          {hasWarmPath && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-[10px] font-bold text-tone-pass-ink tabular-nums">
                              <Users className="h-3 w-3" />
                              Warm Path · {warmPathBadgeDetail}
                            </span>
                          )}
                          {isScored && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-[10px] font-bold text-tone-pass-ink">
                              <CheckCircle2 className="h-3 w-3" />
                              Scored
                            </span>
                          )}
                          <span className="rounded-full border border-hairline bg-surface-well px-2 py-0.5 font-mono text-[10px] text-ink-3 tabular-nums">
                            {job.rawText.length.toLocaleString()} chars
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-ink-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-ink-1">
                            <Building2 className="h-3.5 w-3.5 text-ink-3" />
                            {job.company}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-ink-3" />
                            {job.location}
                          </span>
                          {hasSalary && (
                            <span className="inline-flex items-center gap-0.5 font-medium text-tone-pass-ink tabular-nums">
                              <DollarSign className="h-3.5 w-3.5" />
                              {job.salaryRange.replace(/^\$/, "")}
                            </span>
                          )}
                        </div>

                        {hasWarmPath && (
                          <div className="mt-2.5 rounded-xl border border-tone-pass-border bg-tone-pass-bg px-3 py-2.5 text-xs">
                            {connectionsSummaryLine && (
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-tone-pass-ink">
                                <Users className="h-3.5 w-3.5 shrink-0" />
                                <span>{connectionsSummaryLine}</span>
                              </div>
                            )}

                            {capturedContacts.length > 0 && (
                              <ul
                                className={`${
                                  connectionsSummaryLine ? "mt-1.5" : ""
                                } space-y-1`}
                              >
                                {capturedContacts.map((contact, idx) => {
                                  const profileUrl = safeExternalUrl(
                                    contact.linkedinUrl
                                  );
                                  const roleText =
                                    contact.role?.trim() ||
                                    contact.relationship?.trim() ||
                                    "";
                                  return (
                                    <li
                                      key={`${contact.name}-${contact.linkedinUrl || idx}`}
                                      className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-ink-2"
                                    >
                                      <span className="font-semibold text-ink-1">
                                        {contact.name}
                                      </span>
                                      {contact.degree && (
                                        <span className="rounded-full border border-tone-pass-border bg-surface-well px-1.5 py-0.5 font-mono text-[10px] font-bold text-tone-pass-ink">
                                          {contact.degree}
                                        </span>
                                      )}
                                      {contact.isRecruiter && (
                                        <span className="rounded-full border border-tone-info-border bg-tone-info-bg px-1.5 py-0.5 text-[10px] font-bold text-tone-info-ink">
                                          Recruiter
                                        </span>
                                      )}
                                      {roleText && (
                                        <span className="text-ink-2">
                                          · {roleText}
                                        </span>
                                      )}
                                      {profileUrl && (
                                        <a
                                          href={profileUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-0.5 font-semibold text-tone-info-ink hover:underline"
                                          title={`Open ${contact.name} on LinkedIn`}
                                        >
                                          LinkedIn
                                          <ExternalLink className="h-2.5 w-2.5" />
                                        </a>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}

                            <p className="mt-1.5 text-[11px] text-tone-pass-ink/85">
                              Auto-seeded into Warm Contacts when you click Evaluate Fit.
                            </p>
                          </div>
                        )}

                        {job.rawText && (
                          <div className="mt-2">
                            <p
                              className={`text-xs leading-relaxed text-ink-2 ${
                                isExpanded
                                  ? "whitespace-pre-line rounded-xl border border-hairline bg-surface-input p-3 font-mono text-[11px]"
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
                                className="mt-1 text-[11px] font-semibold text-tone-info-ink hover:underline"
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
                            className="inline-flex items-center gap-1 rounded-[10px] border border-hairline bg-surface-well px-2.5 py-2 text-xs font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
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
                          className="ydy-tint-btn inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                        >
                          {busyThis ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Scoring...
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5" />
                              {isScored ? "Re-Score" : "Evaluate Fit"}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveSavedJob(job.id)}
                          className="rounded-[10px] border border-hairline bg-surface-well p-2 text-ink-3 transition-colors hover:border-tone-stop-border hover:bg-tone-stop-bg hover:text-tone-stop-ink"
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
