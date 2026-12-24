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
import type { LinkedInCapturedContact, SavedLinkedInJob } from "@/lib/types";

const LATEST_EXTENSION_VERSION = "2.0.0";

function isExtensionOutdated(
  version: string | null,
  targetVersion = LATEST_EXTENSION_VERSION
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md">
      <div className="modal-enter studio-card flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[24px] bg-white/95 shadow-[0_32px_84px_-20px_rgba(2,6,23,0.45)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-[#060A17] px-6 py-4 text-white">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-cyan-400 shadow-[0_0_20px_rgba(37,99,235,0.45)]">
              <Puzzle className="h-4.5 w-4.5 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  Chrome Sidekick v2.0 &amp; LinkedIn Queue
                </h2>
                {extensionConnected ? (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/40 bg-teal-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200">
                      <CheckCircle2 className="h-3 w-3" />
                      Extension Connected{extensionVersion ? ` v${extensionVersion}` : ""}
                    </span>
                    {hasExtensionUpdate && (
                      <button
                        type="button"
                        onClick={() => setShowInstallGuide(true)}
                        className="inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/30"
                        title="Download Chrome Sidekick v2.0 and reload in chrome://extensions"
                      >
                        <ArrowUpCircle className="h-3 w-3" />
                        Update to v2.0 available
                      </button>
                    )}
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                    Extension not detected yet
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-300">
                Clips LinkedIn JDs + visible inside connections &amp; hiring team into Warm Contacts, autofills ATS forms on Greenhouse/Lever/Ashby/Workday (strictly manual &ldquo;You Press Submit&rdquo;), and captures LinkedIn DMs &amp; notifications into Inbox Agent.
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
              href="/youdoyou-linkedin-clipper.zip?v=2.0.0"
              download="youdoyou-chrome-sidekick-v2.0.zip"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
            >
              <Download className="h-3.5 w-3.5" />
              Download Chrome Sidekick v2.0 (.zip)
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
              title="Re-sync saved LinkedIn jobs & contacts from Chrome Sidekick"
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
                  Install YouDoYou Chrome Sidekick v2.0 (30 seconds)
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

              {hasExtensionUpdate && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-900">
                  <strong>Upgrade ready:</strong> You&apos;re connected with{" "}
                  <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                    v{extensionVersion}
                  </code>
                  . Download v2.0 above, replace your unzipped extension folder, and click{" "}
                  <strong>&#8635; Reload</strong> in{" "}
                  <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                    chrome://extensions
                  </code>{" "}
                  to unlock Inside Connections Capture, ATS Autofill Sidekick, and Inbox Capture.
                </div>
              )}

              {/* 3 v2.0 Capabilities */}
              <div className="mt-2.5 grid gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-lg border border-teal-200/80 bg-teal-50/50 p-2.5">
                  <div className="flex items-center gap-1.5 font-bold text-[#0F766E]">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    Inside Connections Capture
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Clips full LinkedIn JDs <strong>+ auto-captures visible inside connections &amp; hiring team</strong> into Warm Contacts.
                  </p>
                </div>

                <div className="rounded-lg border border-blue-200/80 bg-blue-50/50 p-2.5">
                  <div className="flex items-center gap-1.5 font-bold text-[#1D4ED8]">
                    <Wand2 className="h-3.5 w-3.5 shrink-0" />
                    ATS Autofill Sidekick
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Fills Greenhouse, Lever, Ashby, Workday &amp; more from your tailored Apply Packet — strictly manual <strong>&ldquo;You Press Submit&rdquo;</strong>.
                  </p>
                </div>

                <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/50 p-2.5">
                  <div className="flex items-center gap-1.5 font-bold text-indigo-700">
                    <Inbox className="h-3.5 w-3.5 shrink-0" />
                    LinkedIn Inbox Capture
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    <strong>1-click LinkedIn Messaging &amp; Notification capture</strong> straight into Inbox Agent for recruiter triage.
                  </p>
                </div>
              </div>

              <ol className="mt-2.5 grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
                <li className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                  <strong className="text-[#1D4ED8]">1. Download &amp; Unzip</strong>
                  <p className="mt-0.5 text-slate-600">
                    Click <strong>Download Chrome Sidekick v2.0 (.zip)</strong> above and unzip the folder.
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
                  <strong className="text-[#1D4ED8]">3. Load Unpacked (or Reload)</strong>
                  <p className="mt-0.5 text-slate-600">
                    Click <strong>Load unpacked</strong> and select the unzipped{" "}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                      youdoyou-linkedin-clipper
                    </code>{" "}
                    folder (updating from v1.x? Replace the folder &amp; click <strong>Reload</strong>).
                  </p>
                </li>
                <li className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                  <strong className="text-[#1D4ED8]">4. Clip, Autofill &amp; Capture</strong>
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
                    to clip JDs + contacts, capture LinkedIn DMs to Inbox Agent, or autofill ATS forms manually.
                  </p>
                </li>
              </ol>
              <p className="mt-2.5 text-[11px] text-slate-500">
                100% browser-local: reads only the LinkedIn or ATS pages you open and actively trigger. Never touches credentials and never auto-submits.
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
                  ? "Your Chrome Sidekick is live! Head to linkedin.com/jobs and click + Save Job on any posting—the JD and visible inside connections will appear here automatically."
                  : "Install Chrome Sidekick v2.0 above (or click Import JSON) to pull saved LinkedIn roles & warm connections straight into YouDoYou."}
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
                          {hasWarmPath && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-[#0F766E]">
                              <Users className="h-3 w-3" />
                              Warm Path · {warmPathBadgeDetail}
                            </span>
                          )}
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

                        {hasWarmPath && (
                          <div className="mt-2.5 rounded-lg border border-teal-200/80 bg-teal-50/60 px-3 py-2 text-xs">
                            {connectionsSummaryLine && (
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0F766E]">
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
                                      className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-700"
                                    >
                                      <span className="font-semibold text-slate-900">
                                        {contact.name}
                                      </span>
                                      {contact.degree && (
                                        <span className="rounded bg-teal-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0F766E]">
                                          {contact.degree}
                                        </span>
                                      )}
                                      {contact.isRecruiter && (
                                        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-[#1D4ED8]">
                                          Recruiter
                                        </span>
                                      )}
                                      {roleText && (
                                        <span className="text-slate-600">
                                          · {roleText}
                                        </span>
                                      )}
                                      {profileUrl && (
                                        <a
                                          href={profileUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-0.5 font-semibold text-[#0A66C2] hover:underline"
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

                            <p className="mt-1.5 text-[11px] text-[#0F766E]/80">
                              Auto-seeded into Warm Contacts when you click Evaluate Fit.
                            </p>
                          </div>
                        )}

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
