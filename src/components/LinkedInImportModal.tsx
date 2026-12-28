"use client";

import React, { useRef, useState } from "react";
import {
  Building2,
  CheckCircle2,
  DollarSign,
  ExternalLink,
  FileJson,
  Loader2,
  MapPin,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { LinkedInCapturedContact, SavedLinkedInJob } from "@/lib/types";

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
  onScoreAll?:()=>Promise<void>;
  batchRunning?:boolean;
  open: boolean;
  jobs: SavedLinkedInJob[];
  highlightedJobId?: string | null;
  isEvaluating: boolean;
  onClose: () => void;
  onEvaluateSavedJob: (job: SavedLinkedInJob) => Promise<boolean>;
  onRemoveSavedJob: (id: string) => void;
  onClearEvaluated: () => void;
  onImportJsonJobs: (jobs: SavedLinkedInJob[]) => number;
}

export function LinkedInImportModal({
  onScoreAll, batchRunning,
  open,
  jobs,
  highlightedJobId,
  isEvaluating,
  onClose,
  onEvaluateSavedJob,
  onRemoveSavedJob,
  onClearEvaluated,
  onImportJsonJobs,
}: LinkedInImportModalProps) {
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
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
      if(file.size>4*1024*1024) throw new Error("Use a file smaller than 4 MB.");
      const text = await file.text();
      const parsed = JSON.parse(text) as
        | { jobs?: SavedLinkedInJob[] }
        | SavedLinkedInJob[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.jobs)
        ? parsed.jobs
        : [];

      if(list.length>500) throw new Error("Import up to 500 jobs at a time.");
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
            : "Could not read the file. Choose a JSON export of your saved jobs.",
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
              <FileJson className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="linkedin-import-title"
                  className="font-display text-lg font-bold text-ink-1"
                >
                  Import saved LinkedIn jobs
                </h2>
              </div>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-2">
                Choose a JSON file with a list of jobs. Review each posting before scoring it.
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

        {onScoreAll && pendingCount>0 && <p className="px-5 py-2 text-sm text-ink-2">One AI run per job. Scoring stops at your daily limit. If you use your own key, your provider will bill each run.</p>}
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-well px-5 py-3 text-sm sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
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
            {onScoreAll && pendingCount>0 && (
              <button type="button" disabled={batchRunning || isEvaluating || Boolean(evaluatingId)}
                onClick={()=>void onScoreAll()}
                className="min-h-11 rounded-xl bg-orange-400 px-3 py-2 text-sm font-semibold text-black disabled:opacity-50">
                {batchRunning?"Scoring…":"Score all ("+pendingCount+")"}
              </button>
            )}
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
              className={`rounded-xl border px-4 py-2.5 text-sm font-semibold ${
                importFeedback.kind === "ok"
                  ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                  : "border-tone-stop-border bg-tone-stop-bg text-tone-stop-ink"
              }`}
            >
              {importFeedback.text}
            </div>
          )}

          {/* Queue Header */}
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wide text-ink-3 tabular-nums">
              Saved LinkedIn Jobs ({pendingCount} ready to score
              {evaluatedCount > 0 ? ` · ${evaluatedCount} scored` : ""})
            </h3>
          </div>

          {/* Saved LinkedIn Jobs List */}
          {jobs.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-hairline-strong bg-surface-well py-10 text-center">
              <FileJson className="mx-auto h-7 w-7 text-ink-3" />
              <p className="mt-2.5 text-sm font-semibold text-ink-1">
                No saved jobs yet
              </p>
              <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">
                For a single job, you can also paste the description in Add / Find Job.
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
                          <span className="rounded-full border border-tone-info-border bg-tone-info-bg px-2 py-0.5 font-mono text-sm font-bold uppercase text-tone-info-ink">
                            LinkedIn
                          </span>
                          {hasWarmPath && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-sm font-bold text-tone-pass-ink tabular-nums">
                              <Users className="h-3 w-3" />
                              Warm Path · {warmPathBadgeDetail}
                            </span>
                          )}
                          {isScored && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-sm font-bold text-tone-pass-ink">
                              <CheckCircle2 className="h-3 w-3" />
                              Scored
                            </span>
                          )}
                          <span className="rounded-full border border-hairline bg-surface-well px-2 py-0.5 font-mono text-sm text-ink-3 tabular-nums">
                            {job.rawText.length.toLocaleString()} chars
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm text-ink-2">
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
                          <div className="mt-2.5 rounded-xl border border-tone-pass-border bg-tone-pass-bg px-3 py-2.5 text-sm">
                            {connectionsSummaryLine && (
                              <div className="flex items-center gap-1.5 text-sm font-semibold text-tone-pass-ink">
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
                                      className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-ink-2"
                                    >
                                      <span className="font-semibold text-ink-1">
                                        {contact.name}
                                      </span>
                                      {contact.degree && (
                                        <span className="rounded-full border border-tone-pass-border bg-surface-well px-1.5 py-0.5 font-mono text-sm font-bold text-tone-pass-ink">
                                          {contact.degree}
                                        </span>
                                      )}
                                      {contact.isRecruiter && (
                                        <span className="rounded-full border border-tone-info-border bg-tone-info-bg px-1.5 py-0.5 text-sm font-bold text-tone-info-ink">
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

                            <p className="mt-1.5 text-sm text-tone-pass-ink/85">
                              Auto-seeded into Warm Contacts when you click Evaluate Fit.
                            </p>
                          </div>
                        )}

                        {job.rawText && (
                          <div className="mt-2">
                            <p
                              className={`text-sm leading-relaxed text-ink-2 ${
                                isExpanded
                                  ? "whitespace-pre-line rounded-xl border border-hairline bg-surface-input p-3 font-mono text-sm"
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
                                className="mt-1 text-sm font-semibold text-tone-info-ink hover:underline"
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
                            className="inline-flex items-center gap-1 rounded-[10px] border border-hairline bg-surface-well px-2.5 py-2 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                            title="Open original LinkedIn posting"
                          >
                            LinkedIn
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={batchRunning || isEvaluating || busyThis}
                          onClick={() => void handleEvaluate(job)}
                          className="ydy-tint-btn inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-sm font-semibold disabled:opacity-50"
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
