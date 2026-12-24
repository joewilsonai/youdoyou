"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  DollarSign,
  ExternalLink,
  FileText,
  Inbox,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Puzzle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import type { StoredAiSettings } from "@/lib/storage";
import type {
  ApplicationWorkspace,
  CapturedInboxMessage,
  InboxParsedItem,
  InboxParsedKind,
  TrackerStatus,
} from "@/lib/types";
import {
  ACTIVITY_CHANNEL_LABELS,
  TRACKER_STATUS_LABELS,
  WARMTH_META,
  formatTimestampShort,
} from "@/lib/workspace-utils";

export interface InboxAgentModalProps {
  open: boolean;
  workspaces: ApplicationWorkspace[];
  capturedMessages: CapturedInboxMessage[];
  extensionConnected: boolean;
  aiSettings: StoredAiSettings;
  isEvaluating: boolean;
  onClose: () => void;
  onFileCommsToWorkspace: (
    workspaceId: string,
    item: InboxParsedItem
  ) => void;
  onEvaluateJobLead: (
    lead: NonNullable<InboxParsedItem["jobLead"]>
  ) => Promise<boolean>;
  onMarkCapturedProcessed: (ids: string[]) => void;
  onRemoveCaptured: (id: string) => void;
  onClearCaptured: () => void;
  onOpenExtensionModal: () => void;
  onNotify?: (kind: "ok" | "error", text: string) => void;
}

type ModalTab = "paste" | "captures";
type SourceOptionValue = "" | "email" | "linkedin_dm" | "job_alert";

interface IngestApiResponse {
  ok?: boolean;
  items?: InboxParsedItem[];
  usedFallback?: boolean;
  fallbackReason?: string;
  modelUsed?: string;
  providerUsed?: string;
  error?: string;
}

interface ParseMeta {
  usedFallback: boolean;
  fallbackReason?: string;
  modelUsed?: string;
  providerUsed?: string;
  sourceLabel: string;
}

const MAX_CLIENT_TEXT_CHARS = 30_000;
const MIN_PARSE_CHARS = 15;
const MAX_BATCH_CAPTURES = 5;

const SOURCE_OPTIONS: Array<{ value: SourceOptionValue; label: string }> = [
  { value: "", label: "Auto-detect" },
  { value: "email", label: "Email" },
  { value: "linkedin_dm", label: "LinkedIn DM" },
  { value: "job_alert", label: "Job Alert" },
];

const KIND_META: Record<
  InboxParsedKind,
  { label: string; badgeClass: string }
> = {
  interview_invite: {
    label: "Interview Invite",
    badgeClass: "border-teal-300 bg-teal-50 text-[#0F766E]",
  },
  recruiter_outreach: {
    label: "Recruiter Outreach",
    badgeClass: "border-blue-300 bg-blue-50 text-[#1D4ED8]",
  },
  offer: {
    label: "Offer",
    badgeClass: "border-emerald-300 bg-emerald-50 text-emerald-800",
  },
  application_update: {
    label: "Application Update",
    badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  referral_update: {
    label: "Referral Update",
    badgeClass: "border-cyan-300 bg-cyan-50 text-cyan-800",
  },
  rejection: {
    label: "Rejection",
    badgeClass: "border-slate-300 bg-slate-100 text-slate-700",
  },
  job_alert: {
    label: "Job Alert",
    badgeClass: "border-amber-300 bg-amber-50 text-[#B45309]",
  },
  scam_warning: {
    label: "Scam Warning",
    badgeClass: "border-rose-300 bg-rose-100 text-[#BE123C]",
  },
  other: {
    label: "Update",
    badgeClass: "border-slate-200 bg-slate-50 text-slate-600",
  },
};

const STATUS_BADGE_CLASS: Record<TrackerStatus, string> = {
  evaluated: "border-slate-200 bg-slate-50 text-slate-700",
  shortlisted: "border-indigo-200 bg-indigo-50 text-indigo-700",
  applied: "border-blue-200 bg-blue-50 text-[#1D4ED8]",
  interviewing: "border-teal-200 bg-teal-50 text-[#0F766E]",
  offer: "border-emerald-200 bg-emerald-50 text-emerald-800",
  skipped: "border-rose-200 bg-rose-50 text-[#BE123C]",
};

function getCaptureSourceBadge(source: CapturedInboxMessage["source"]): {
  label: string;
  className: string;
} {
  switch (source) {
    case "linkedin_dm":
      return {
        label: "LinkedIn DM",
        className: "border-[#0A66C2]/25 bg-[#0A66C2]/10 text-[#0A66C2]",
      };
    case "linkedin_notification":
      return {
        label: "Notification",
        className: "border-indigo-200 bg-indigo-50 text-indigo-700",
      };
    case "email":
      return {
        label: "Email",
        className: "border-slate-200 bg-slate-100 text-slate-700",
      };
    default:
      return {
        label: "Captured",
        className: "border-slate-200 bg-slate-100 text-slate-600",
      };
  }
}

function buildSampleRecruiterEmail(workspaces: ApplicationWorkspace[]): string {
  const target =
    workspaces.find((w) => w.trackerStatus !== "skipped") || workspaces[0];
  const company = target?.job.company?.trim() || "Meridian Cloud";
  const role = target?.job.title?.trim() || "Staff AI Solutions Architect";
  const slug =
    company
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 24) || "meridiancloud";

  return `From: Elena Vance <elena.vance@${slug}.com>
Subject: Interview Invitation: ${role} at ${company}
Date: Tue, 12 May 2026 15:20:00 +0000

Hi there,

Thanks again for sharing your background for the ${role} opening at ${company}. Our hiring manager reviewed your architecture and enterprise delivery work and would love to move straight into a 45-minute technical & scope screen next week.

Role snapshot:
- Compensation band: $215,000 - $245,000 base + equity
- Location: Remote (US)
- Interviewer: Marcus Sterling (VP of Solutions Architecture)

Could you share 2-3 windows on Tuesday or Wednesday afternoon PT? Happy to send the calendar invite and prep guide once you reply.

Best,
Elena Vance
Senior Technical Recruiter, ${company}`;
}

function isSupportedDropFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith(".eml") ||
    lower.endsWith(".txt") ||
    lower.endsWith(".msg") ||
    file.type.startsWith("text/") ||
    file.type === "message/rfc822"
  );
}

function deduplicateParsedItems(items: InboxParsedItem[]): InboxParsedItem[] {
  const seen = new Set<string>();
  return items.map((item, idx) => {
    const baseId = item.id?.trim() || `inbox-item-${idx + 1}`;
    let uniqueId = baseId;
    let suffix = 2;
    while (seen.has(uniqueId)) {
      uniqueId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    seen.add(uniqueId);
    return uniqueId === item.id ? item : { ...item, id: uniqueId };
  });
}

function InboxAgentModalContent({
  workspaces,
  capturedMessages,
  extensionConnected,
  aiSettings,
  isEvaluating,
  onClose,
  onFileCommsToWorkspace,
  onEvaluateJobLead,
  onMarkCapturedProcessed,
  onRemoveCaptured,
  onClearCaptured,
  onOpenExtensionModal,
  onNotify,
}: Omit<InboxAgentModalProps, "open">) {
  const unprocessedCaptured = useMemo(
    () => capturedMessages.filter((m) => !m.processed),
    [capturedMessages]
  );

  const [activeTab, setActiveTab] = useState<ModalTab>(() =>
    capturedMessages.some((m) => !m.processed) ? "captures" : "paste"
  );
  const [rawText, setRawText] = useState("");
  const [sourceHint, setSourceHint] = useState<SourceOptionValue>("");
  const [droppedFileNames, setDroppedFileNames] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [isParsing, setIsParsing] = useState(false);
  const [parsingCaptureId, setParsingCaptureId] = useState<string | null>(null);
  const [isBatchParsing, setIsBatchParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseMeta, setParseMeta] = useState<ParseMeta | null>(null);

  const [parsedItems, setParsedItems] = useState<InboxParsedItem[]>([]);
  const [selectedWorkspaceByItem, setSelectedWorkspaceByItem] = useState<
    Record<string, string>
  >({});
  const [filedIds, setFiledIds] = useState<Record<string, boolean>>({});
  const [evaluatingItemId, setEvaluatingItemId] = useState<string | null>(null);
  const [expandedCaptureId, setExpandedCaptureId] = useState<string | null>(
    null
  );
  const [expandedExcerptId, setExpandedExcerptId] = useState<string | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const resultsSectionRef = useRef<HTMLDivElement | null>(null);

  const workspaceIds = useMemo(
    () => new Set(workspaces.map((w) => w.id)),
    [workspaces]
  );

  const isBusy = isParsing || isEvaluating || Boolean(evaluatingItemId);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isBusy) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isBusy, onClose]);

  const workspaceCandidates = useMemo(
    () =>
      workspaces.map((w) => ({
        id: w.id,
        company: w.job.company,
        title: w.job.title,
        trackerStatus: w.trackerStatus,
      })),
    [workspaces]
  );

  const runIngestRequest = useCallback(
    async (params: {
      text: string;
      hint?: string;
      senderMeta?: {
        name?: string;
        role?: string;
        linkedinUrl?: string;
        url?: string;
      };
      sourceLabel: string;
      captureIdsToMark?: string[];
    }): Promise<boolean> => {
      const cleaned = params.text.trim();
      if (cleaned.length < MIN_PARSE_CHARS) {
        setParseError(
          `Paste or drop at least ${MIN_PARSE_CHARS} characters of an email, LinkedIn message, or job alert.`
        );
        return false;
      }

      setParseError(null);
      setIsParsing(true);

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        const useByok =
          aiSettings.mode === "byok" && Boolean(aiSettings.apiKey.trim());
        if (useByok) {
          headers["x-byok-key"] = aiSettings.apiKey.trim();
        }

        const res = await fetch("/api/ingest-inbox", {
          method: "POST",
          headers,
          body: JSON.stringify({
            rawText: cleaned.slice(0, MAX_CLIENT_TEXT_CHARS),
            sourceHint: params.hint || undefined,
            senderMeta: params.senderMeta,
            workspaces: workspaceCandidates,
            mode: useByok ? "byok" : "free_hosted",
            provider: aiSettings.provider,
            model: aiSettings.model,
          }),
        });

        const json = (await res.json()) as IngestApiResponse;
        if (!res.ok || !json.ok || !Array.isArray(json.items)) {
          throw new Error(
            json.error || "Could not parse inbox content. Please try again."
          );
        }

        const uniqueItems = deduplicateParsedItems(json.items);
        const initialSelections: Record<string, string> = {};
        for (const item of uniqueItems) {
          if (
            item.matchedWorkspaceId &&
            workspaceIds.has(item.matchedWorkspaceId)
          ) {
            initialSelections[item.id] = item.matchedWorkspaceId;
          } else {
            initialSelections[item.id] = "";
          }
        }

        setParsedItems(uniqueItems);
        setSelectedWorkspaceByItem(initialSelections);
        setFiledIds({});
        setExpandedExcerptId(null);
        setParseMeta({
          usedFallback: Boolean(json.usedFallback),
          fallbackReason: json.fallbackReason,
          modelUsed: json.modelUsed,
          providerUsed: json.providerUsed,
          sourceLabel: params.sourceLabel,
        });

        if (params.captureIdsToMark && params.captureIdsToMark.length > 0) {
          onMarkCapturedProcessed(params.captureIdsToMark);
        }

        onNotify?.(
          "ok",
          `Parsed ${uniqueItems.length} item${
            uniqueItems.length === 1 ? "" : "s"
          }${json.usedFallback ? " locally" : ""}.`
        );

        requestAnimationFrame(() => {
          resultsSectionRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
        });
        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Failed to parse inbox message.";
        setParseError(msg);
        onNotify?.("error", msg);
        return false;
      } finally {
        setIsParsing(false);
      }
    },
    [
      aiSettings.apiKey,
      aiSettings.mode,
      aiSettings.model,
      aiSettings.provider,
      onMarkCapturedProcessed,
      onNotify,
      workspaceCandidates,
      workspaceIds,
    ]
  );

  const ingestDroppedFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const supported = files.filter(isSupportedDropFile);
      if (supported.length === 0) {
        setParseError(
          "Drop .eml, .txt, or plain-text .msg files to parse email threads."
        );
        return;
      }

      setParseError(null);
      try {
        const readResults: Array<{ name: string; content: string }> = [];
        let trimmedLarge = false;

        for (const file of supported) {
          const text = await file.text();
          const cleaned = text.replace(/\0/g, "").trim();
          if (!cleaned) continue;
          if (cleaned.length > MAX_CLIENT_TEXT_CHARS) {
            trimmedLarge = true;
          }
          readResults.push({
            name: file.name,
            content: cleaned.slice(0, MAX_CLIENT_TEXT_CHARS),
          });
        }

        if (readResults.length === 0) {
          setParseError(
            "Those files appear empty or unreadable as plain text."
          );
          return;
        }

        const joined = readResults
          .map((f) => f.content)
          .join("\n\n--- MESSAGE ---\n\n");

        setRawText((prev) => {
          const existing = prev.trim();
          const combined = existing
            ? `${existing}\n\n--- MESSAGE ---\n\n${joined}`
            : joined;
          return combined.slice(0, MAX_CLIENT_TEXT_CHARS);
        });
        setDroppedFileNames((prev) =>
          Array.from(new Set([...prev, ...readResults.map((f) => f.name)]))
        );
        if (
          !sourceHint &&
          readResults.some((f) =>
            /\.(eml|msg)$/i.test(f.name)
          )
        ) {
          setSourceHint("email");
        }

        if (trimmedLarge) {
          onNotify?.(
            "ok",
            `Loaded ${readResults.length} file${
              readResults.length === 1 ? "" : "s"
            } (trimmed long attachments to ${(
              MAX_CLIENT_TEXT_CHARS / 1000
            ).toFixed(0)}k chars).`
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Could not read dropped file.";
        setParseError(msg);
      }
    },
    [onNotify, sourceHint]
  );

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await ingestDroppedFiles(files);
    }
    e.target.value = "";
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await ingestDroppedFiles(e.dataTransfer.files);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleLoadSample = () => {
    setRawText(buildSampleRecruiterEmail(workspaces));
    setSourceHint("email");
    setDroppedFileNames([]);
    setParseError(null);
    textareaRef.current?.focus();
  };

  const handleClearPaste = () => {
    setRawText("");
    setDroppedFileNames([]);
    setParseError(null);
    textareaRef.current?.focus();
  };

  const handleParsePaste = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isParsing) return;
    await runIngestRequest({
      text: rawText,
      hint: sourceHint || undefined,
      sourceLabel:
        droppedFileNames.length > 0
          ? `${droppedFileNames.length} file${
              droppedFileNames.length === 1 ? "" : "s"
            }`
          : "pasted inbox text",
    });
  };

  const handleParseSingleCapture = async (msg: CapturedInboxMessage) => {
    if (isParsing) return;
    setParsingCaptureId(msg.id);
    try {
      await runIngestRequest({
        text: msg.rawText,
        hint: msg.source,
        senderMeta: {
          name: msg.senderName,
          role: msg.senderRole,
          linkedinUrl: msg.senderLinkedinUrl,
          url: msg.url,
        },
        sourceLabel: msg.senderName
          ? `LinkedIn capture from ${msg.senderName}`
          : "LinkedIn capture",
        captureIdsToMark: [msg.id],
      });
    } finally {
      setParsingCaptureId(null);
    }
  };

  const handleParseBatchUnprocessed = async () => {
    if (isParsing || unprocessedCaptured.length === 0) return;
    const batch = unprocessedCaptured.slice(0, MAX_BATCH_CAPTURES);
    setIsBatchParsing(true);

    try {
      if (batch.length === 1) {
        const single = batch[0];
        await runIngestRequest({
          text: single.rawText,
          hint: single.source,
          senderMeta: {
            name: single.senderName,
            role: single.senderRole,
            linkedinUrl: single.senderLinkedinUrl,
            url: single.url,
          },
          sourceLabel: single.senderName
            ? `LinkedIn capture from ${single.senderName}`
            : "1 LinkedIn capture",
          captureIdsToMark: [single.id],
        });
        return;
      }

      const batchedText = batch
        .map((m, idx) => {
          const metaLines = [
            `[LinkedIn Capture ${idx + 1} · ${
              m.source === "linkedin_notification"
                ? "Notification"
                : "LinkedIn DM"
            }]`,
            m.senderName
              ? `From: ${m.senderName}${m.senderRole ? ` (${m.senderRole})` : ""}`
              : null,
            m.companyHint ? `Company: ${m.companyHint}` : null,
            m.subject ? `Subject: ${m.subject}` : null,
            m.senderLinkedinUrl
              ? `Sender LinkedIn: ${m.senderLinkedinUrl}`
              : null,
            m.url ? `URL: ${m.url}` : null,
          ].filter(Boolean);
          return `${metaLines.join("\n")}\n\n${m.rawText.trim()}`;
        })
        .join("\n\n--- MESSAGE ---\n\n");

      await runIngestRequest({
        text: batchedText,
        hint: "linkedin_dm",
        sourceLabel: `${batch.length} LinkedIn captures`,
        captureIdsToMark: batch.map((m) => m.id),
      });
    } finally {
      setIsBatchParsing(false);
    }
  };

  const handleFileSingle = (item: InboxParsedItem) => {
    const wsId = selectedWorkspaceByItem[item.id] || "";
    if (!wsId || filedIds[item.id]) return;
    onFileCommsToWorkspace(wsId, item);
    setFiledIds((prev) => ({ ...prev, [item.id]: true }));
  };

  const fileableMatchedItems = useMemo(
    () =>
      parsedItems.filter((item) => {
        if (filedIds[item.id]) return false;
        const selectedWsId = selectedWorkspaceByItem[item.id] || "";
        return Boolean(selectedWsId) && workspaceIds.has(selectedWsId);
      }),
    [filedIds, parsedItems, selectedWorkspaceByItem, workspaceIds]
  );

  const handleFileAllMatched = () => {
    if (fileableMatchedItems.length === 0) return;
    const nextFiled: Record<string, boolean> = { ...filedIds };
    for (const item of fileableMatchedItems) {
      const wsId = selectedWorkspaceByItem[item.id];
      if (!wsId) continue;
      onFileCommsToWorkspace(wsId, item);
      nextFiled[item.id] = true;
    }
    setFiledIds(nextFiled);
    onNotify?.(
      "ok",
      `Filed ${fileableMatchedItems.length} update${
        fileableMatchedItems.length === 1 ? "" : "s"
      } to your Pipeline journal.`
    );
  };

  const handleEvaluateLead = async (item: InboxParsedItem) => {
    if (!item.jobLead || isEvaluating || evaluatingItemId) return;
    setEvaluatingItemId(item.id);
    try {
      const ok = await onEvaluateJobLead(item.jobLead);
      if (ok) {
        onClose();
      }
    } finally {
      setEvaluatingItemId(null);
    }
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (
      e.key === "Enter" &&
      (e.metaKey || e.ctrlKey) &&
      rawText.trim().length >= MIN_PARSE_CHARS &&
      !isParsing
    ) {
      e.preventDefault();
      void handleParsePaste();
    }
  };

  const filedCount = useMemo(
    () => parsedItems.filter((item) => Boolean(filedIds[item.id])).length,
    [filedIds, parsedItems]
  );

  const trimmedLen = rawText.trim().length;
  const canParsePaste = trimmedLen >= MIN_PARSE_CHARS && !isParsing;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="inbox-agent-title"
      onClick={() => {
        if (!isBusy) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-enter flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_28px_72px_-20px_rgba(15,23,42,0.38)]"
      >
        {/* Obsidian Header */}
        <div className="border-b border-slate-800/80 bg-[#060A17] px-6 pt-5 pb-4 text-white">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-cyan-400 shadow-[0_0_20px_rgba(37,99,235,0.45)]">
                <Inbox className="h-4.5 w-4.5 text-white" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="inbox-agent-title"
                    className="font-display text-lg font-bold tracking-tight text-white"
                  >
                    Inbox &amp; Notification Agent
                  </h2>
                  <span className="inline-flex items-center rounded-full border border-blue-400/35 bg-blue-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-blue-200">
                    Emails · LinkedIn DMs · Job Alerts
                  </span>
                  {extensionConnected && (
                    <span className="hidden items-center gap-1.5 rounded-full border border-teal-400/35 bg-teal-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200 sm:inline-flex">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-teal-300"
                      />
                      Sidekick Connected
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  Drop <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px] text-slate-200">.eml</code> files, paste recruiter threads or job digests, or sync directly from LinkedIn Messaging &amp; Notifications via Chrome Sidekick v2.0.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              aria-label="Close Inbox Agent modal"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 2-View Tab Switcher */}
          <div
            role="tablist"
            aria-label="Inbox intake views"
            className="mt-4 inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-white/[0.06] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "paste"}
              onClick={() => setActiveTab("paste")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === "paste"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Paste / Drop Emails
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "captures"}
              onClick={() => setActiveTab("captures")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === "captures"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>
                LinkedIn Captures (
                <span className="tabular-nums">
                  {unprocessedCaptured.length}
                </span>
                )
              </span>
              {unprocessedCaptured.length > 0 && activeTab !== "captures" && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]"
                />
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Architectural Body */}
        <div className="flex-1 space-y-5 overflow-y-auto bg-slate-50/40 px-6 py-5">
          {/* TAB 1: Paste / Drop Emails, .eml Files, or Job Alert Digests */}
          {activeTab === "paste" && (
            <form onSubmit={handleParsePaste} className="space-y-4">
              {/* Drag-and-Drop Zone */}
              <div
                onDrop={(e) => void handleDrop(e)}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                className={`rounded-xl border border-dashed px-4 py-3.5 transition ${
                  isDragging
                    ? "border-[#2563EB] bg-blue-50/80 ring-2 ring-blue-500/20"
                    : "border-slate-300/90 bg-white hover:border-slate-400"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".eml,.txt,.msg,message/rfc822,text/plain"
                  onChange={(e) => void handleFileInputChange(e)}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                        isDragging
                          ? "border-blue-300 bg-blue-100 text-[#1D4ED8]"
                          : "border-slate-200 bg-slate-50 text-slate-600"
                      }`}
                    >
                      <Upload className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Drop{" "}
                        <span className="font-mono text-[11px] text-slate-700">
                          .eml
                        </span>
                        ,{" "}
                        <span className="font-mono text-[11px] text-slate-700">
                          .txt
                        </span>
                        , or text{" "}
                        <span className="font-mono text-[11px] text-slate-700">
                          .msg
                        </span>{" "}
                        files here
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Read 100% in-browser — drop multiple emails at once to
                        batch-parse headers, senders, and links cleanly.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
                  >
                    <FileText className="h-3.5 w-3.5 text-slate-500" />
                    Choose Files
                  </button>
                </div>

                {droppedFileNames.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
                    <span className="text-[11px] font-medium text-slate-500">
                      Loaded:
                    </span>
                    {droppedFileNames.map((name) => (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1 rounded-md border border-blue-200/80 bg-blue-50/75 px-2 py-0.5 font-mono text-[10px] font-medium text-[#1D4ED8]"
                      >
                        <FileText className="h-3 w-3" />
                        {name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Textarea & Source Controls */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="inbox-agent-textarea"
                    className="text-xs font-semibold text-slate-800"
                  >
                    Email thread, LinkedIn DM, or job alert digest
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      role="group"
                      aria-label="Message source hint"
                      className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-50 p-0.5"
                    >
                      {SOURCE_OPTIONS.map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => setSourceHint(opt.value)}
                          className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                            sourceHint === opt.value
                              ? "bg-white text-slate-900 shadow-2xs"
                              : "text-slate-500 hover:text-slate-800"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5">
                  <textarea
                    ref={textareaRef}
                    id="inbox-agent-textarea"
                    rows={7}
                    value={rawText}
                    onChange={(e) => {
                      setRawText(e.target.value);
                      if (parseError) setParseError(null);
                    }}
                    onKeyDown={handleTextareaKeyDown}
                    placeholder="Paste any recruiter email, interview invite, rejection, LinkedIn InMail, or job alert digest..."
                    className="w-full resize-y rounded-xl border border-slate-200/95 bg-slate-50/55 px-3.5 py-3 font-mono text-xs leading-relaxed text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Action Footer Bar */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={handleLoadSample}
                      className="text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                    >
                      Load sample recruiter email
                    </button>
                    {rawText.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearPaste}
                        className="text-[11px] font-medium text-slate-400 hover:text-slate-700"
                      >
                        Clear
                      </button>
                    )}
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {trimmedLen.toLocaleString()} chars
                      {trimmedLen > MAX_CLIENT_TEXT_CHARS
                        ? ` (first ${MAX_CLIENT_TEXT_CHARS.toLocaleString()} parsed)`
                        : ""}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={!canParsePaste}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isParsing && !parsingCaptureId && !isBatchParsing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Parsing &amp; Matching...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        Parse &amp; Match to Pipeline
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                  <span>
                    Incoming threads are treated as untrusted data and checked
                    for recruiter scams, payment red flags, and prompt
                    injection.
                  </span>
                </div>
              </div>
            </form>
          )}

          {/* TAB 2: LinkedIn Messaging & Notifications Captures */}
          {activeTab === "captures" && (
            <div className="space-y-3.5">
              {capturedMessages.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300/90 bg-white px-6 py-10 text-center">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-400">
                    <Puzzle className="h-5 w-5" />
                  </div>
                  <h3 className="mt-3 font-display text-sm font-bold text-slate-900">
                    No LinkedIn messages or notifications captured yet
                  </h3>
                  <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-slate-500">
                    When you browse{" "}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                      linkedin.com/messaging
                    </code>{" "}
                    or{" "}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                      linkedin.com/notifications
                    </code>
                    , the{" "}
                    <strong className="font-semibold text-slate-700">
                      YouDoYou Chrome Sidekick v2.0
                    </strong>{" "}
                    floating pill captures the open thread in 1 click and syncs
                    it right here.
                  </p>

                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    {!extensionConnected ? (
                      <button
                        type="button"
                        onClick={onOpenExtensionModal}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-800"
                      >
                        <Puzzle className="h-3.5 w-3.5" />
                        Install Chrome Sidekick v2.0
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <>
                        <a
                          href="https://www.linkedin.com/messaging/"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          Open LinkedIn Messaging
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <a
                          href="https://www.linkedin.com/notifications/"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Open Notifications
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab("paste")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Or paste text manually
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Captures Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-2xs">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {unprocessedCaptured.length} unprocessed
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-500 tabular-nums">
                        {capturedMessages.length} total capture
                        {capturedMessages.length === 1 ? "" : "s"}
                      </span>
                      {unprocessedCaptured.length > MAX_BATCH_CAPTURES && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                          Batches up to {MAX_BATCH_CAPTURES} per scan
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!extensionConnected && (
                        <button
                          type="button"
                          onClick={onOpenExtensionModal}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100/70"
                        >
                          <Puzzle className="h-3.5 w-3.5" />
                          Sidekick Setup
                        </button>
                      )}
                      {unprocessedCaptured.length > 0 && (
                        <button
                          type="button"
                          disabled={isParsing}
                          onClick={() => void handleParseBatchUnprocessed()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-800 disabled:opacity-50"
                        >
                          {isBatchParsing ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Batch Parsing...
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5" />
                              Parse All Unprocessed (
                              <span className="tabular-nums">
                                {unprocessedCaptured.length}
                              </span>
                              )
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isParsing}
                        onClick={onClearCaptured}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-45"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear All
                      </button>
                    </div>
                  </div>

                  {/* Captured Messages List */}
                  <div className="space-y-2.5">
                    {capturedMessages.map((msg) => {
                      const sourceBadge = getCaptureSourceBadge(msg.source);
                      const isThisParsing = parsingCaptureId === msg.id;
                      const isExpanded = expandedCaptureId === msg.id;

                      return (
                        <article
                          key={msg.id}
                          className={`rounded-xl border p-3.5 transition ${
                            msg.processed
                              ? "border-slate-200/80 bg-slate-50/75"
                              : "border-slate-200 bg-white shadow-2xs hover:border-slate-300"
                          }`}
                        >
                          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-display text-sm font-bold text-slate-900">
                                  {msg.senderName?.trim() ||
                                    msg.subject?.trim() ||
                                    "LinkedIn Message"}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${sourceBadge.className}`}
                                >
                                  {sourceBadge.label}
                                </span>
                                {msg.processed && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                                    <Check className="h-3 w-3" />
                                    Processed ✓
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                                  <Clock className="h-3 w-3" />
                                  {formatTimestampShort(msg.capturedAt)}
                                </span>
                              </div>

                              {(msg.senderRole || msg.companyHint || msg.subject) && (
                                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                                  {msg.senderRole && (
                                    <span className="font-medium text-slate-600">
                                      {msg.senderRole}
                                    </span>
                                  )}
                                  {msg.companyHint && (
                                    <span className="inline-flex items-center gap-1">
                                      <Building2 className="h-3 w-3 text-slate-400" />
                                      {msg.companyHint}
                                    </span>
                                  )}
                                  {msg.subject &&
                                    msg.subject !== msg.senderName && (
                                      <span className="truncate text-slate-500">
                                        {msg.subject}
                                      </span>
                                    )}
                                </div>
                              )}

                              <p
                                className={`mt-2 text-xs leading-relaxed text-slate-600 ${
                                  isExpanded
                                    ? "whitespace-pre-line rounded-lg border border-slate-100 bg-slate-50 p-2.5 font-mono text-[11px]"
                                    : "line-clamp-2"
                                }`}
                              >
                                {msg.rawText}
                              </p>

                              {msg.rawText.length > 180 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedCaptureId(
                                      isExpanded ? null : msg.id
                                    )
                                  }
                                  className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-500 hover:text-[#1D4ED8]"
                                >
                                  {isExpanded ? (
                                    <>
                                      Collapse
                                      <ChevronUp className="h-3 w-3" />
                                    </>
                                  ) : (
                                    <>
                                      Show full message
                                      <ChevronDown className="h-3 w-3" />
                                    </>
                                  )}
                                </button>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isParsing}
                                onClick={() =>
                                  void handleParseSingleCapture(msg)
                                }
                                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                                  msg.processed
                                    ? "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                    : "bg-slate-900 text-white hover:bg-slate-800"
                                }`}
                              >
                                {isThisParsing ? (
                                  <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    Parsing...
                                  </>
                                ) : (
                                  <>
                                    <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                                    {msg.processed
                                      ? "Re-parse"
                                      : "Parse & Match"}
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={isParsing}
                                onClick={() => onRemoveCaptured(msg.id)}
                                aria-label={`Delete captured message from ${
                                  msg.senderName || "LinkedIn"
                                }`}
                                title="Remove capture"
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-45"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Error Banner */}
          {parseError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200/90 bg-rose-50/90 px-4 py-3 text-xs text-[#BE123C]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1 leading-snug">{parseError}</div>
              <button
                type="button"
                onClick={() => setParseError(null)}
                aria-label="Dismiss error"
                className="rounded p-0.5 text-rose-400 hover:text-rose-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Local Fallback Calm Notice */}
          {parseMeta?.usedFallback && parsedItems.length > 0 && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/75 px-4 py-2.5 text-xs text-[#B45309]"
            >
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-amber-600" />
                <span>Parsed locally — review matches below</span>
              </div>
              {parseMeta.fallbackReason && (
                <span className="text-[11px] text-amber-800/80">
                  {parseMeta.fallbackReason}
                </span>
              )}
            </div>
          )}

          {/* Parsed Results & Review Queue */}
          {parsedItems.length > 0 && (
            <section
              ref={resultsSectionRef}
              aria-label="Parsed results and review queue"
              className="space-y-3.5 border-t border-slate-200/80 pt-5"
            >
              {/* Queue Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-sm font-bold tracking-tight text-slate-900">
                    Parsed Results &amp; Review Queue
                  </h3>
                  <span className="inline-flex items-center rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                    {parsedItems.length} item
                    {parsedItems.length === 1 ? "" : "s"}
                  </span>
                  {filedCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E] tabular-nums">
                      <CheckCircle2 className="h-3 w-3" />
                      {filedCount}/{parsedItems.length} filed
                    </span>
                  )}
                  {parseMeta && !parseMeta.usedFallback && (
                    <span className="hidden rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 sm:inline-flex">
                      Parsed from {parseMeta.sourceLabel}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {fileableMatchedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={handleFileAllMatched}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-teal-800"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      File All Matched (
                      <span className="tabular-nums">
                        {fileableMatchedItems.length}
                      </span>
                      )
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setParsedItems([]);
                      setParseMeta(null);
                      setFiledIds({});
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                  >
                    Clear Queue
                  </button>
                </div>
              </div>

              {/* Parsed Item Cards */}
              <div className="space-y-3">
                {parsedItems.map((item) => {
                  const kindMeta = KIND_META[item.kind] || KIND_META.other;
                  const channelLabel =
                    ACTIVITY_CHANNEL_LABELS[item.channel] || "Note";
                  const hasScamSignals =
                    Array.isArray(item.scamSignals) &&
                    item.scamSignals.length > 0;
                  const isFiled = Boolean(filedIds[item.id]);
                  const selectedWsId = selectedWorkspaceByItem[item.id] || "";
                  const isAutoMatched =
                    Boolean(item.matchedWorkspaceId) &&
                    selectedWsId === item.matchedWorkspaceId;
                  const showCommsFiling =
                    !item.jobLead ||
                    item.kind !== "job_alert" ||
                    Boolean(item.matchedWorkspaceId);
                  const isEvaluatingThis = evaluatingItemId === item.id;
                  const isExcerptExpanded = expandedExcerptId === item.id;
                  const warmthMeta = item.suggestedWarmth
                    ? WARMTH_META[item.suggestedWarmth]
                    : null;

                  return (
                    <article
                      key={item.id}
                      className={`rounded-xl border p-4 transition ${
                        hasScamSignals
                          ? "border-rose-300 bg-white shadow-xs ring-1 ring-rose-500/10"
                          : isFiled
                          ? "border-teal-200/90 bg-teal-50/20"
                          : "border-slate-200/95 bg-white shadow-2xs"
                      }`}
                    >
                      {/* Top Header Row */}
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${kindMeta.badgeClass}`}
                            >
                              {item.kind === "scam_warning" && (
                                <ShieldAlert className="h-3 w-3" />
                              )}
                              {kindMeta.label}
                            </span>

                            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {channelLabel}
                            </span>

                            {item.receivedAt && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                                <Clock className="h-3 w-3" />
                                {formatTimestampShort(item.receivedAt)}
                              </span>
                            )}
                          </div>

                          <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <h4 className="font-display text-sm font-bold text-slate-900">
                              {item.company}
                            </h4>
                            {item.roleTitle && (
                              <span className="text-xs font-medium text-slate-600">
                                · {item.roleTitle}
                              </span>
                            )}
                          </div>
                        </div>

                        {isFiled && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-[#0F766E]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Filed ✓
                          </span>
                        )}
                      </div>

                      {/* Scam / Red-Flag Alert Banner */}
                      {hasScamSignals && item.scamSignals && (
                        <div
                          role="alert"
                          className="mt-3 rounded-xl border border-rose-300 bg-rose-50/95 p-3.5 text-rose-900"
                        >
                          <div className="flex items-center gap-2 text-xs font-bold text-[#BE123C]">
                            <ShieldAlert className="h-4 w-4 shrink-0" />
                            <span>
                              Scam / Red-Flag Alert (
                              <span className="tabular-nums">
                                {item.scamSignals.length}
                              </span>{" "}
                              detected)
                            </span>
                          </div>
                          <ul className="mt-2 space-y-1 pl-5 text-xs leading-relaxed text-rose-900 list-disc">
                            {item.scamSignals.map((signal, idx) => (
                              <li key={`${item.id}-scam-${idx}`}>{signal}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Extracted Contact + Suggested Status & Warmth Chips */}
                      {(item.contact || item.suggestedStatus || warmthMeta) && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {item.contact && (
                            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/90 bg-slate-50/90 px-2.5 py-1 text-[11px] text-slate-700">
                              <UserCheck className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                              <span className="font-semibold text-slate-900">
                                {item.contact.name}
                              </span>
                              {item.contact.role && (
                                <span className="text-slate-500">
                                  · {item.contact.role}
                                </span>
                              )}
                              {item.contact.email && (
                                <span className="font-mono text-[10px] text-slate-500">
                                  ({item.contact.email})
                                </span>
                              )}
                              {item.contact.isRecruiter && (
                                <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-[#1D4ED8]">
                                  Recruiter
                                </span>
                              )}
                              {item.contact.linkedinUrl && (
                                <a
                                  href={item.contact.linkedinUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center text-[#0A66C2] hover:underline"
                                  title="Open sender LinkedIn profile"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          )}

                          {item.suggestedStatus && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                STATUS_BADGE_CLASS[item.suggestedStatus]
                              }`}
                            >
                              Status:{" "}
                              {TRACKER_STATUS_LABELS[item.suggestedStatus]}
                            </span>
                          )}

                          {warmthMeta && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${warmthMeta.badgeClass}`}
                            >
                              Warmth: {warmthMeta.shortLabel}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Crisp Summary */}
                      <p className="mt-3 text-xs leading-relaxed text-slate-700">
                        {item.summary}
                      </p>

                      {/* Next Action Chip */}
                      {item.nextAction && (
                        <div className="mt-2.5 inline-flex max-w-full items-start gap-2 rounded-lg border border-blue-200/75 bg-blue-50/60 px-3 py-1.5 text-[11px] text-slate-700">
                          <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
                          <span>
                            <strong className="font-semibold text-slate-900">
                              Next action:
                            </strong>{" "}
                            {item.nextAction}
                          </span>
                        </div>
                      )}

                      {/* Collapsible Grounding Excerpt */}
                      {item.rawExcerpt && (
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedExcerptId(
                                isExcerptExpanded ? null : item.id
                              )
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-700"
                          >
                            {isExcerptExpanded ? (
                              <>
                                Hide source excerpt
                                <ChevronUp className="h-3 w-3" />
                              </>
                            ) : (
                              <>
                                View source excerpt
                                <ChevronDown className="h-3 w-3" />
                              </>
                            )}
                          </button>
                          {isExcerptExpanded && (
                            <p className="mt-1.5 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-600">
                              {item.rawExcerpt}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Job Alert / Job Lead Evaluation Panel */}
                      {item.jobLead && (
                        <div className="mt-3.5 rounded-xl border border-blue-200/80 bg-gradient-to-br from-blue-50/65 via-white to-slate-50/70 p-3.5">
                          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-md bg-[#1D4ED8]/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#1D4ED8]">
                                  Job Lead
                                </span>
                                <span className="font-display text-xs font-bold text-slate-900">
                                  {item.jobLead.title}
                                </span>
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                                <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                                  <Building2 className="h-3 w-3 text-slate-400" />
                                  {item.jobLead.company}
                                </span>
                                {item.jobLead.location && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3 w-3 text-slate-400" />
                                    {item.jobLead.location}
                                  </span>
                                )}
                                {item.jobLead.salaryRange &&
                                  item.jobLead.salaryRange.toLowerCase() !==
                                    "not listed" && (
                                    <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700">
                                      <DollarSign className="h-3 w-3" />
                                      {item.jobLead.salaryRange.replace(
                                        /^\$/,
                                        ""
                                      )}
                                    </span>
                                  )}
                                {item.jobLead.url && (
                                  <a
                                    href={item.jobLead.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] hover:underline"
                                  >
                                    Posting Link
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={isEvaluating || Boolean(evaluatingItemId)}
                              onClick={() => void handleEvaluateLead(item)}
                              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-50"
                            >
                              {isEvaluatingThis ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Evaluating Fit...
                                </>
                              ) : (
                                <>
                                  <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
                                  Evaluate Fit Now →
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Comms Filing Control Bar */}
                      {showCommsFiling && (
                        <div className="mt-3.5 flex flex-col gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 sm:flex-row sm:items-center">
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex items-center justify-between gap-2">
                              <label
                                htmlFor={`workspace-select-${item.id}`}
                                className="text-[11px] font-semibold text-slate-600"
                              >
                                Match to Pipeline Role
                              </label>
                              {isAutoMatched && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0F766E]">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Auto-matched
                                </span>
                              )}
                            </div>
                            <select
                              id={`workspace-select-${item.id}`}
                              value={selectedWsId}
                              disabled={isFiled}
                              onChange={(e) =>
                                setSelectedWorkspaceByItem((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2563EB] focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                            >
                              <option value="">
                                {workspaces.length === 0
                                  ? "No jobs in Pipeline yet — evaluate a role first"
                                  : "Select a tracked job in your Pipeline..."}
                              </option>
                              {workspaces.map((ws) => (
                                <option key={ws.id} value={ws.id}>
                                  {ws.job.company} — {ws.job.title} (
                                  {TRACKER_STATUS_LABELS[ws.trackerStatus]})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:self-end">
                            {isFiled ? (
                              <span className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-1.5 text-xs font-bold text-[#0F766E] sm:w-auto">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Filed ✓
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={!selectedWsId}
                                onClick={() => handleFileSingle(item)}
                                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                              >
                                <Check className="h-3.5 w-3.5" />
                                File to Pipeline Journal
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export function InboxAgentModal({ open, ...rest }: InboxAgentModalProps) {
  if (!open) return null;
  return <InboxAgentModalContent {...rest} />;
}
