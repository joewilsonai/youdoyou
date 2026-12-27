"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BellRing,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Inbox,
  MessageSquareText,
  PanelRightOpen,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { navigationUrl } from "@/lib/direct-apply-utils";
import { buildTrackerMarkdownTable } from "@/lib/career-ops-export";
import {
  fitBand,
  formatFitScore,
  formatTimestampFull,
  formatTimestampShort,
  getEffectiveStatusHistory,
  hasFitScore,
  hasWarmRelationship,
  jobFitLabel,
  visibleStatusHistory,
  WARMTH_META,
} from "@/lib/workspace-utils";
import type {
  ApplicationWorkspace,
  RelationshipWarmth,
  TrackerStatus,
} from "@/lib/types";
import { JobRelationshipJournal } from "./JobRelationshipJournal";

interface TrackerTabProps {
  workspaces: ApplicationWorkspace[];
  pendingInboxCount?: number;
  onSelectWorkspace: (id: string) => void;
  onUpdateWorkspace: (next: ApplicationWorkspace) => void;
  onDeleteWorkspace: (id: string) => void;
  onOpenInboxAgent?: () => void;
  onOpenImport?: () => void;
}

type SortKey = "fit" | "warmth" | "status" | "timeline";
type SortDirection = "asc" | "desc";

const PAGE_SIZE = 25;
const TABLE_VIEW = "(min-width: 80rem)"; // Tailwind xl

function subscribeToLayout(update: () => void) {
  const query = window.matchMedia(TABLE_VIEW);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

function TrackerPages({ page, pages, onChange, below = false }: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
  below?: boolean;
}) {
  const button = "min-h-11 rounded-[10px] border border-hairline bg-surface-well px-3 font-semibold enabled:hover:bg-surface-hover disabled:opacity-50";
  return (
    <nav aria-label={below ? "Pages after jobs" : "Job pages"}
      className="flex min-w-0 flex-wrap items-center justify-center gap-2 text-sm text-ink-1">
      <button type="button" aria-label="Previous page" disabled={page === 1}
        onClick={() => onChange(page - 1)} className={button}>
        Previous
      </button>
      <select aria-label="Go to page" value={page} onChange={e => onChange(Number(e.target.value))}
        className="min-h-11 rounded-[10px] border border-hairline bg-surface-input px-2 tabular-nums">
        {Array.from({ length: pages }, (_, i) => (
          <option key={i} value={i + 1}>Page {i + 1} of {pages}</option>
        ))}
      </select>
      <button type="button" aria-label="Next page" disabled={page === pages}
        onClick={() => onChange(page + 1)} className={button}>
        Next
      </button>
    </nav>
  );
}

interface FollowUpNudge {
  kind: "applied" | "interviewing";
  days: number;
  label: string;
  detail: string;
}

const STATUS_OPTIONS: Array<{ value: TrackerStatus; label: string }> = [
  { value: "evaluated", label: "Evaluated" },
  { value: "shortlisted", label: "Shortlisted" },
  { value: "applied", label: "Applied" },
  { value: "interviewing", label: "Interviewing" },
  { value: "offer", label: "Offer" },
  { value: "rejected", label: "Rejected" },
  { value: "no_answer", label: "No answer" },
  { value: "skipped", label: "Skipped" },
];

const WARMTH_RANK: Record<RelationshipWarmth, number> = {
  cold: 0,
  warm_contact: 1,
  referral_requested: 2,
  referral_submitted: 3,
  recruiter_active: 4,
  hiring_manager_direct: 5,
};

const WARMTH_BADGE_CLASSES: Record<RelationshipWarmth, string> = {
  cold: "border-hairline bg-surface-well text-ink-2",
  warm_contact: "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink",
  referral_requested:
    "border-tone-info-border bg-tone-info-bg text-tone-info-ink",
  referral_submitted:
    "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink",
  recruiter_active:
    "border-tone-info-border bg-tone-info-bg text-tone-info-ink",
  hiring_manager_direct:
    "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink",
};

function getScoreToneClass(ws: ApplicationWorkspace): string {
  if (!hasFitScore(ws)) return "border-hairline bg-surface-well text-ink-3";
  if (ws.job.livenessStatus === "closed" || ws.evaluation.blockG_legitimacy?.trustLevel === "high_risk" ||
      ws.evaluation.blockG_legitimacy?.promptInjectionDetected) {
    return "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink";
  }
  const score = ws.evaluation.overallScore;
  if (score >= 4.0) {
    return "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink";
  }
  if (score >= 3.3) {
    return "border-tone-info-border bg-tone-info-bg text-tone-info-ink";
  }
  return "border-tone-stop-border bg-tone-stop-bg text-tone-stop-ink";
}

const STATUS_RANK: Record<TrackerStatus, number> = {
  skipped: 0,
  rejected: 1,
  no_answer: 2,
  evaluated: 3,
  shortlisted: 4,
  applied: 5,
  interviewing: 6,
  offer: 7,
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function parseIsoMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function daysSince(iso: string | undefined, nowMs: number | null): number | null {
  if (nowMs === null || !iso) return null;
  const ms = parseIsoMs(iso);
  if (ms <= 0) return null;
  return Math.max(0, Math.floor((nowMs - ms) / MS_PER_DAY));
}

function getLatestTimelineMs(ws: ApplicationWorkspace): number {
  const latestStepTs = getEffectiveStatusHistory(ws)[0]?.timestamp;
  return Math.max(parseIsoMs(latestStepTs), parseIsoMs(ws.updatedAt));
}

function getFollowUpNudge(
  ws: ApplicationWorkspace,
  nowMs: number | null
): FollowUpNudge | null {
  if (nowMs === null) return null;

  if (ws.trackerStatus === "applied") {
    const appliedRefIso = ws.appliedAt || ws.updatedAt;
    const latestActivityIso = ws.activityLog?.[0]?.date;
    const latestTouchMs = Math.max(
      parseIsoMs(appliedRefIso),
      parseIsoMs(latestActivityIso)
    );
    if (latestTouchMs <= 0) return null;
    const silentDays = Math.max(0, Math.floor((nowMs - latestTouchMs) / MS_PER_DAY));
    if (silentDays < 5) return null;
    const appliedDays = daysSince(appliedRefIso, nowMs) ?? silentDays;
    return {
      kind: "applied",
      days: appliedDays,
      label: `Applied ${appliedDays}d ago · Follow up?`,
      detail: `${silentDays} days since the last update. Review contacts or record a follow-up.`,
    };
  }

  if (ws.trackerStatus === "interviewing") {
    const latestActivityIso = ws.activityLog?.[0]?.date;
    const latestTouchMs = Math.max(
      parseIsoMs(latestActivityIso),
      parseIsoMs(ws.updatedAt)
    );
    if (latestTouchMs <= 0) return null;
    const days = Math.max(0, Math.floor((nowMs - latestTouchMs) / MS_PER_DAY));
    if (days < 4) return null;
    return {
      kind: "interviewing",
      days,
      label: `Check in (${days}d)`,
      detail: `${days} days since the last interview update. Review messages or follow up.`,
    };
  }

  return null;
}

function matchesSearch(ws: ApplicationWorkspace, tokens: string[]): boolean {
  if (!tokens.length) return true;

  const fields = [
    ws.job.company || "",
    ws.job.title || "",
    ws.job.location || "",
    ws.notes || "",
    ...(ws.relationship?.contacts || []).map((c) => c.name || ""),
  ].map((s) => s.toLowerCase());

  return tokens.every((token) => fields.some((field) => field.includes(token)));
}

export function TrackerTab({
  workspaces,
  pendingInboxCount,
  onSelectWorkspace,
  onUpdateWorkspace,
  onDeleteWorkspace,
  onOpenInboxAgent,
  onOpenImport,
}: TrackerTabProps) {
  const [filterStatus, setFilterStatus] = useState<TrackerStatus | "all">("all");
  const [warmOnly, setWarmOnly] = useState(false);
  const [followUpOnly, setFollowUpOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("timeline");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [requestedPage, setPage] = useState(1);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const [editingNote, setEditingNote] = useState<ApplicationWorkspace | null>(null);
  const tableView = useSyncExternalStore(
    subscribeToLayout, () => window.matchMedia(TABLE_VIEW).matches, () => false
  );
  const [drawerWorkspaceId, setDrawerWorkspaceId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const initTimer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, 0);
    const refreshInterval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15 * 60 * 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(refreshInterval);
    };
  }, []);

  const drawerWorkspace = useMemo(
    () =>
      drawerWorkspaceId
        ? workspaces.find((w) => w.id === drawerWorkspaceId) ?? null
        : null,
    [drawerWorkspaceId, workspaces]
  );

  useEffect(() => {
    if (!drawerWorkspace) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerWorkspaceId(null);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerWorkspace]);

  const nudgesById = useMemo(() => {
    const map = new Map<string, FollowUpNudge>();
    if (nowMs === null) return map;
    for (const ws of workspaces) {
      const nudge = getFollowUpNudge(ws, nowMs);
      if (nudge) {
        map.set(ws.id, nudge);
      }
    }
    return map;
  }, [workspaces, nowMs]);

  const followUpCount = nudgesById.size;
  const appliedNudgeCount = useMemo(() => {
    let count = 0;
    for (const nudge of nudgesById.values()) {
      if (nudge.kind === "applied") count += 1;
    }
    return count;
  }, [nudgesById]);

  const interviewNudgeCount = useMemo(() => {
    let count = 0;
    for (const nudge of nudgesById.values()) {
      if (nudge.kind === "interviewing") count += 1;
    }
    return count;
  }, [nudgesById]);

  const handleSort = (key: SortKey) => {
    setPage(1);
    if (sortKey === key) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const filteredAndSorted = useMemo(() => {
    // Updating a note saves immediately and changes updatedAt. Keep that row
    // in place while typing, even when editing on page two or matching a note.
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const timeline = new Map<string, number>();
    const filtered = workspaces.filter((w) => {
      if (filterStatus !== "all" && w.trackerStatus !== filterStatus) return false;
      if (warmOnly && !hasWarmRelationship(w)) return false;
      if (followUpOnly && !nudgesById.has(w.id)) return false;
      const baseline = editingNote?.id === w.id ? editingNote : w;
      if (!matchesSearch(baseline, tokens)) return false;
      timeline.set(w.id, getLatestTimelineMs(baseline));
      return true;
    });

    const dir = sortDir === "asc" ? 1 : -1;

    return filtered.sort((a, b) => {
      const recentFirst = timeline.get(b.id)! - timeline.get(a.id)!;
      let diff = 0;
      if (sortKey === "fit") {
        diff = a.evaluation.overallScore - b.evaluation.overallScore;
      } else if (sortKey === "warmth") {
        const aRank = WARMTH_RANK[a.relationship?.warmth || "cold"];
        const bRank = WARMTH_RANK[b.relationship?.warmth || "cold"];
        diff = aRank - bRank;
      } else if (sortKey === "status") {
        diff = STATUS_RANK[a.trackerStatus] - STATUS_RANK[b.trackerStatus];
      } else {
        diff = -recentFirst;
      }

      if (diff !== 0) return diff * dir;

      // Deterministic tie-breakers
      if (recentFirst !== 0) return recentFirst;
      const scoreTie = b.evaluation.overallScore - a.evaluation.overallScore;
      if (scoreTie !== 0) return scoreTie;
      return a.id.localeCompare(b.id);
    });
  }, [
    workspaces,
    filterStatus,
    warmOnly,
    followUpOnly,
    nudgesById,
    searchQuery,
    editingNote,
    sortKey,
    sortDir,
  ]);

  const total = filteredAndSorted.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pages);
  const offset = (page - 1) * PAGE_SIZE;
  const visibleJobs = filteredAndSorted.slice(offset, offset + PAGE_SIZE);
  const turnPageFromEnd = (next: number) => {
    setPage(next);
    requestAnimationFrame(() => {
      resultsHeading.current?.focus({ preventScroll: true });
      resultsHeading.current?.scrollIntoView({ block: "start" });
    });
  };

  const hasActiveFilters =
    filterStatus !== "all" ||
    warmOnly ||
    followUpOnly ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setPage(1);
    setFilterStatus("all");
    setWarmOnly(false);
    setFollowUpOnly(false);
    setSearchQuery("");
  };

  const countBy = (s: TrackerStatus) =>
    workspaces.filter((w) => w.trackerStatus === s).length;

  const warmCount = workspaces.filter(hasWarmRelationship).length;

  const avgApplied = (() => {
    const list = workspaces.filter(
      (w) =>
        hasFitScore(w) &&
        (w.trackerStatus === "applied" ||
          w.trackerStatus === "shortlisted" ||
          w.trackerStatus === "interviewing")
    );
    if (!list.length) return "—";
    return fitBand(list.reduce((acc, w) => acc + w.evaluation.overallScore, 0) / list.length);
  })();

  const exportMarkdown = () => {
    const md = buildTrackerMarkdownTable(workspaces);
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "applications.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    const headers = [
      "Evaluated At",
      "Applied At",
      "Last Updated",
      "Company",
      "Role",
      "Score",
      "Verdict",
      "Warmth",
      "Inside Contacts",
      "Activity Count",
      "Latest Activity",
      "Step History",
      "Status",
      "Salary",
      "URL",
      "Notes",
    ];
    const rows = workspaces.map((w) => {
      const warmth = w.relationship?.warmth || "cold";
      const contacts = (w.relationship?.contacts || [])
        .map((c) => `${c.name}${c.role ? ` (${c.role})` : ""}`)
        .join("; ");
      const log = w.activityLog || [];
      const latestActivity = log[0]
        ? `${formatTimestampFull(log[0].date)} [${log[0].channel}]: ${log[0].summary}`
        : "";
      const historySummary = getEffectiveStatusHistory(w)
        .slice(0, 8)
        .map((h) => `${formatTimestampShort(h.timestamp)} - ${h.label}`)
        .join(" | ");
      return [
        w.createdAt || w.job.fetchedAt || w.updatedAt,
        w.appliedAt || "",
        w.updatedAt,
        w.job.company,
        w.job.title,
        formatFitScore(w, ""),
        hasFitScore(w) ? w.evaluation.verdict : "",
        WARMTH_META[warmth].label,
        contacts,
        String(log.length),
        latestActivity,
        historySummary,
        w.trackerStatus,
        w.job.salaryRange,
        w.job.directApplyUrl || w.job.url || "",
        w.notes,
      ]
        .map((cell) => `"${String(cell).replaceAll('"', '""')}"`)
        .join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "youdoyou-pipeline.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return (
        <ArrowUpDown className="h-3.5 w-3.5 text-ink-3 transition-colors group-hover:text-ink-1" />
      );
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-tone-info-ink" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-tone-info-ink" />
    );
  };

  const getAriaSort = (
    key: SortKey
  ): "ascending" | "descending" | "none" => {
    if (sortKey !== key) return "none";
    return sortDir === "asc" ? "ascending" : "descending";
  };

  const drawerNudge = drawerWorkspace
    ? nudgesById.get(drawerWorkspace.id) ?? null
    : null;
  const drawerWarmthKey: RelationshipWarmth =
    drawerWorkspace?.relationship?.warmth || "cold";
  const drawerWarmthMeta = WARMTH_META[drawerWarmthKey];
  const drawerApplyHref = navigationUrl(drawerWorkspace?.job.directApplyUrl)?.href ||
    navigationUrl(drawerWorkspace?.job.url)?.href;

  const deleteJob = (job: ApplicationWorkspace) => {
    const label = [job.job.title, job.job.company].filter(Boolean).join(" at ");
    if (!window.confirm("Delete " + label + " and its saved notes, drafts and history? This cannot be undone.")) return;
    if (drawerWorkspaceId === job.id) setDrawerWorkspaceId(null);
    onDeleteWorkspace(job.id);
  };

  return (
    <div className="min-w-0 space-y-5">
      {/* Funnel summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: "Saved jobs",
            value: String(workspaces.length),
            badge: null,
          },
          {
            label: "Connections",
            value: String(warmCount),
            badge: null,
          },
          {
            label: "Applied",
            value: String(countBy("applied")),
            badge:
              nowMs !== null && appliedNudgeCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setFilterStatus("applied");
                    setFollowUpOnly(true);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-tone-warn-border bg-tone-warn-bg px-2 py-0.5 text-sm font-semibold text-tone-warn-ink tabular-nums transition-colors hover:bg-tone-warn-bg-hover"
                  title="Filter to applied roles due for follow-up"
                >
                  <BellRing className="h-2.5 w-2.5" />
                  {appliedNudgeCount} due
                </button>
              ) : null,
          },
          {
            label: "Interviewing",
            value: String(countBy("interviewing")),
            badge:
              nowMs !== null && interviewNudgeCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setFilterStatus("interviewing");
                    setFollowUpOnly(true);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-tone-info-border bg-tone-info-bg px-2 py-0.5 text-sm font-semibold text-tone-info-ink tabular-nums transition-colors hover:bg-tone-info-bg-hover"
                  title="Filter to interviewing roles ready for check-in"
                >
                  <Clock className="h-2.5 w-2.5" />
                  {interviewNudgeCount} check-in
                </button>
              ) : null,
          },
          {
            label: "Skipped",
            value: String(countBy("skipped")),
            badge: null,
          },
          {
            label: "Average fit",
            value: avgApplied,
            badge: null,
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="studio-card min-w-0 rounded-[18px] p-4"
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="truncate text-sm font-medium text-ink-3">
                {stat.label}
              </div>
              {stat.badge}
            </div>
            <div className="mt-1 font-display text-2xl font-bold text-ink-1 tabular-nums">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Command Center Search & Filter Toolbar */}
      <div className="studio-card min-w-0 space-y-3 rounded-[18px] p-4">
        {/* Top row: Search + Export */}
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => { setPage(1); setSearchQuery(e.target.value); }}
              placeholder="Search company, role, contact, or note..."
              aria-label="Search company, role, contact, or note"
              className="w-full rounded-[10px] border border-hairline bg-surface-input py-2 pr-8 pl-9 text-sm text-ink-1 placeholder:text-ink-3 transition-colors focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => { setPage(1); setSearchQuery(""); }}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-[8px] p-1 text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-1"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 sm:justify-end">
            {hasActiveFilters && (
              <span className="text-sm font-medium text-ink-3 tabular-nums">
                Showing {filteredAndSorted.length} of {workspaces.length}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {onOpenInboxAgent && (
                <button
                  type="button"
                  onClick={onOpenInboxAgent}
                  title="Add recruiter emails, LinkedIn messages or job alerts to saved jobs"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-sm font-semibold whitespace-nowrap transition-colors ${
                    pendingInboxCount && pendingInboxCount > 0
                      ? "border border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink hover:bg-tone-pass-bg-hover"
                      : "ydy-tint-btn"
                  }`}
                >
                  <Inbox className="h-3.5 w-3.5 shrink-0" />
                  <span>Add messages</span>
                  {pendingInboxCount && pendingInboxCount > 0 ? (
                    <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-tone-pass-solid px-1.5 text-sm font-bold leading-none text-white tabular-nums">
                      {pendingInboxCount}
                    </span>
                  ) : null}
                </button>
              )}
              {onOpenImport && (
                <button
                  type="button"
                  onClick={onOpenImport}
                  title="Import jobs from a saved job table"
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3 text-sm font-semibold whitespace-nowrap text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                >
                  <Upload className="h-3.5 w-3.5 text-ink-2" />
                  Import
                </button>
              )}
              <button
                type="button"
                onClick={exportMarkdown}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3 text-sm font-semibold whitespace-nowrap text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
              >
                <Download className="h-3.5 w-3.5 text-ink-2" />
                Job list (.md)
              </button>
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3 text-sm font-semibold whitespace-nowrap text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
              >
                <Download className="h-3.5 w-3.5 text-ink-2" />
                Spreadsheet (.csv)
              </button>
            </div>
          </div>
        </div>

        {/* Bottom row: Status segmented control + Connections + Follow-Up Nudge chip */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-hairline pt-3">
          <div className="ydy-segmented flex max-w-full flex-wrap items-center gap-1 rounded-xl p-1">
            <button
              type="button"
              aria-pressed={filterStatus === "all"}
              onClick={() => { setPage(1); setFilterStatus("all"); }}
              className={`rounded-[9px] px-3 py-1.5 text-sm font-semibold tabular-nums transition-colors ${
                filterStatus === "all"
                  ? "ydy-segmented-active"
                  : "text-ink-2 hover:text-ink-1"
              }`}
            >
              All ({workspaces.length})
            </button>
            {STATUS_OPTIONS.map((opt) => {
              const count = countBy(opt.value);
              const isActive = filterStatus === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => { setPage(1); setFilterStatus(opt.value); }}
                  className={`rounded-[9px] px-3 py-1.5 text-sm font-semibold transition-colors ${
                    isActive
                      ? "ydy-segmented-active"
                      : "text-ink-2 hover:text-ink-1"
                  }`}
                >
                  {opt.label}
                  {count > 0 && (
                    <span
                      className={`ml-1 tabular-nums ${
                        isActive ? "text-ink-2" : "text-ink-3"
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mx-0.5 hidden h-4 w-px bg-hairline sm:block" />

          <button
            type="button"
            aria-pressed={warmOnly}
            onClick={() => { setPage(1); setWarmOnly((v) => !v); }}
            className={`inline-flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-sm font-semibold tabular-nums transition-colors ${
              warmOnly
                ? "border-tone-pass-solid bg-tone-pass-solid text-white hover:brightness-110"
                : "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink hover:bg-tone-pass-bg-hover"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Connections ({warmCount})
          </button>

          {nowMs !== null && (followUpCount > 0 || followUpOnly) && (
            <button
              type="button"
              aria-pressed={followUpOnly}
              onClick={() => { setPage(1); setFollowUpOnly((v) => !v); }}
              className={`inline-flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-sm font-semibold tabular-nums transition-colors ${
                followUpOnly
                  ? "border-tone-warn-solid bg-tone-warn-solid text-white hover:brightness-110"
                  : "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink hover:bg-tone-warn-bg-hover"
              }`}
            >
              <BellRing className="h-3.5 w-3.5" />
              Follow-ups ({followUpCount})
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto rounded-[10px] px-2.5 py-1.5 text-sm font-semibold text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-1"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      <div className={pages > 1 ? "flex flex-wrap items-center justify-between gap-2" : "sr-only"}>
        <h2 ref={resultsHeading} tabIndex={-1} aria-live="polite" aria-atomic="true"
          className="scroll-mt-20 text-sm font-semibold text-ink-2 tabular-nums">
          {total ? "Jobs " + (offset + 1) + "–" + (offset + visibleJobs.length) + " of " + total : "No jobs found"}
        </h2>
        {pages > 1 && <TrackerPages page={page} pages={pages} onChange={setPage} />}
      </div>

      {/* Mount only the current layout and page. Filters and exports still see all jobs. */}
      {!tableView ? (
      <div className="min-w-0 space-y-3 wrap-anywhere">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-0.5">
          <span className="text-sm font-semibold text-ink-3">Sort by</span>
          <div className="ydy-segmented flex flex-wrap items-center gap-1 rounded-xl p-1">
            {(
              [
                { key: "timeline", label: "Timeline" },
                { key: "fit", label: "Fit" },
                { key: "warmth", label: "Connections" },
                { key: "status", label: "Status" },
              ] as Array<{ key: SortKey; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-pressed={sortKey === opt.key}
                onClick={() => handleSort(opt.key)}
                className={`group inline-flex items-center gap-1 rounded-[9px] px-2.5 py-1 text-sm font-semibold transition-colors ${
                  sortKey === opt.key
                    ? "ydy-segmented-active"
                    : "text-ink-2 hover:text-ink-1"
                }`}
              >
                {opt.label}
                {renderSortIcon(opt.key)}
              </button>
            ))}
          </div>
        </div>

        {filteredAndSorted.length === 0 ? (
          <div className="studio-card rounded-[18px] px-6 py-10 text-center">
            <p className="text-sm font-semibold text-ink-1">
              {workspaces.length === 0
                ? "No saved jobs yet."
                : "No jobs match these filters."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 inline-flex items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3 py-1.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
              >
                Clear search &amp; filters
              </button>
            )}
          </div>
        ) : (
          visibleJobs.map((ws) => {
            const scoreColor = getScoreToneClass(ws);
            const warmthKey = ws.relationship?.warmth || "cold";
            const warmthMeta = WARMTH_META[warmthKey];
            const warmthBadgeClass = WARMTH_BADGE_CLASSES[warmthKey];
            const contactsCount = ws.relationship?.contacts?.length || 0;
            const logCount = ws.activityLog?.length || 0;
            const history = visibleStatusHistory(ws);
            const latestStep = history[0];
            const nudge = nudgesById.get(ws.id) ?? null;
            const isSelectedInDrawer = drawerWorkspaceId === ws.id;
            const applyHref = navigationUrl(ws.job.directApplyUrl)?.href || navigationUrl(ws.job.url)?.href;

            return (
              <article
                key={ws.id}
                className={`min-w-0 rounded-[18px] border p-4 transition-colors ${
                  isSelectedInDrawer
                    ? "border-tone-info-border bg-surface-selected"
                    : "studio-card"
                }`}
              >
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onSelectWorkspace(ws.id)}
                      className="max-w-full wrap-anywhere text-left font-display text-base font-semibold leading-snug text-ink-1 transition-colors hover:text-tone-info-ink hover:underline"
                    >
                      {ws.job.title}
                    </button>
                    <div className="mt-0.5 truncate text-sm text-ink-2">
                      {ws.job.company}
                    </div>
                  </div>
                  <span
                    className={`inline-flex max-w-[46%] shrink-0 rounded-2xl border px-2.5 py-0.5 text-center text-sm font-semibold ${scoreColor}`}
                  >
                    {jobFitLabel(ws)}
                  </span>
                </div>

                {(ws.job.salaryRange || ws.job.location) && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink-3 tabular-nums">
                    {ws.job.salaryRange && (
                      <span className="font-medium text-ink-2">
                        {ws.job.salaryRange}
                      </span>
                    )}
                    {ws.job.salaryRange && ws.job.location && <span>·</span>}
                    {ws.job.location && <span>{ws.job.location}</span>}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDrawerWorkspaceId(ws.id)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-semibold tabular-nums transition-colors ${warmthBadgeClass}`}
                    title="Review contacts and messages"
                  >
                    {warmthMeta.shortLabel}
                    {contactsCount > 0 ? ` (${contactsCount})` : ""}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDrawerWorkspaceId(ws.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-well px-2 py-0.5 text-sm font-medium text-ink-2 tabular-nums transition-colors hover:border-hairline-strong hover:text-ink-1"
                  >
                    <MessageSquareText className="h-3 w-3 text-ink-3" />
                    {logCount > 0 ? `${logCount} logged` : "Contacts"}
                  </button>

                  {nudge && (
                    <button
                      type="button"
                      onClick={() => setDrawerWorkspaceId(ws.id)}
                      title={nudge.detail}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-sm font-semibold tabular-nums transition-colors ${
                        nudge.kind === "applied"
                          ? "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink hover:bg-tone-warn-bg-hover"
                          : "border-tone-info-border bg-tone-info-bg text-tone-info-ink hover:bg-tone-info-bg-hover"
                      }`}
                    >
                      {nudge.kind === "applied" ? (
                        <BellRing className="h-2.5 w-2.5 shrink-0" />
                      ) : (
                        <Clock className="h-2.5 w-2.5 shrink-0" />
                      )}
                      {nudge.label}
                    </button>
                  )}

                  {ws.appliedAt && !nudge && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-sm font-semibold text-tone-pass-ink tabular-nums">
                      Applied {formatTimestampShort(ws.appliedAt)}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setDrawerWorkspaceId(ws.id)}
                  className="mt-2.5 flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-well px-3 py-2 text-left transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                  title={`View the job history (${history.length} events)`}
                >
                  <div className="min-w-0 flex-1">
                    {latestStep && (
                      <div className="truncate text-sm font-medium text-ink-1">
                        {latestStep.label}
                      </div>
                    )}
                    <div className="mt-0.5 inline-flex items-center gap-1 text-sm text-ink-3 tabular-nums">
                      <Clock className="h-3 w-3 shrink-0" />
                      {formatTimestampShort(
                        latestStep?.timestamp || ws.updatedAt
                      )}
                      {history.length > 1 ? ` · ${history.length} steps` : ""}
                    </div>
                  </div>
                  <PanelRightOpen className="h-3.5 w-3.5 shrink-0 text-ink-3" />
                </button>

                <div className="mt-2.5">
                  <input
                    value={ws.notes}
                    onFocus={() => setEditingNote(ws)}
                    onBlur={() => setEditingNote(null)}
                    onChange={(e) =>
                      onUpdateWorkspace({
                        ...ws,
                        notes: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder="Add a note…"
                    aria-label={`Quick note for ${ws.job.company} ${ws.job.title}`}
                    className="w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-1.5 text-sm text-ink-1 placeholder:text-ink-3 transition-colors focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                  />
                </div>

                <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
                  <select
                    value={ws.trackerStatus}
                    onChange={(e) =>
                      onUpdateWorkspace({
                        ...ws,
                        trackerStatus: e.target.value as TrackerStatus,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    aria-label={`Application status for ${ws.job.company} ${ws.job.title}`}
                    className="min-h-11 min-w-0 flex-1 basis-36 rounded-[10px] border border-hairline bg-surface-input px-2.5 py-1.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDrawerWorkspaceId(ws.id)}
                      className={`inline-flex items-center gap-1 rounded-[10px] border px-2.5 py-1.5 text-sm font-semibold transition-colors ${
                        isSelectedInDrawer
                          ? "border-tone-info-border bg-surface-selected text-tone-info-ink"
                          : "border-hairline bg-surface-well text-ink-1 hover:border-hairline-strong hover:bg-surface-hover"
                      }`}
                      title="Review contacts, notes and history"
                    >
                      <PanelRightOpen className="h-3 w-3" />
                      Details
                    </button>
                    {applyHref && (
                      <a
                        href={applyHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-1"
                        title={"Open posting on " + new URL(applyHref).hostname}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteJob(ws)}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
                      aria-label={"Delete saved job " + ws.job.title + " at " + ws.job.company}
                      title="Delete saved job"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      ) : (
      <div className="studio-card overflow-hidden rounded-[18px]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-hairline bg-surface-well text-ink-3">
                <th
                  className="px-4 py-3 font-semibold whitespace-nowrap"
                  aria-sort={getAriaSort("fit")}
                >
                  <button
                    type="button"
                    onClick={() => handleSort("fit")}
                    className={`group -ml-1.5 inline-flex items-center gap-1 rounded-[8px] px-1.5 py-0.5 transition-colors hover:bg-surface-hover ${
                      sortKey === "fit"
                        ? "text-ink-1"
                        : "text-ink-3 hover:text-ink-1"
                    }`}
                  >
                    Fit
                    {renderSortIcon("fit")}
                  </button>
                </th>
                <th
                  className="px-4 py-3 font-semibold whitespace-nowrap"
                  aria-sort={getAriaSort("warmth")}
                >
                  <button
                    type="button"
                    onClick={() => handleSort("warmth")}
                    className={`group -ml-1.5 inline-flex items-center gap-1 rounded-[8px] px-1.5 py-0.5 transition-colors hover:bg-surface-hover ${
                      sortKey === "warmth"
                        ? "text-ink-1"
                        : "text-ink-3 hover:text-ink-1"
                    }`}
                  >
                    Connections
                    {renderSortIcon("warmth")}
                  </button>
                </th>
                <th className="px-4 py-3 font-semibold text-ink-3">
                  Job and company
                </th>
                <th className="px-4 py-3 font-semibold text-ink-3">
                  Pay and location
                </th>
                <th
                  className="px-4 py-3 font-semibold whitespace-nowrap"
                  aria-sort={getAriaSort("status")}
                >
                  <button
                    type="button"
                    onClick={() => handleSort("status")}
                    className={`group -ml-1.5 inline-flex items-center gap-1 rounded-[8px] px-1.5 py-0.5 transition-colors hover:bg-surface-hover ${
                      sortKey === "status"
                        ? "text-ink-1"
                        : "text-ink-3 hover:text-ink-1"
                    }`}
                  >
                    Status
                    {renderSortIcon("status")}
                  </button>
                </th>
                <th
                  className="px-4 py-3 font-semibold whitespace-nowrap"
                  aria-sort={getAriaSort("timeline")}
                >
                  <button
                    type="button"
                    onClick={() => handleSort("timeline")}
                    className={`group -ml-1.5 inline-flex items-center gap-1 rounded-[8px] px-1.5 py-0.5 transition-colors hover:bg-surface-hover ${
                      sortKey === "timeline"
                        ? "text-ink-1"
                        : "text-ink-3 hover:text-ink-1"
                    }`}
                  >
                    History
                    {renderSortIcon("timeline")}
                  </button>
                </th>
                <th className="px-4 py-3 font-semibold text-ink-3">Notes</th>
                <th className="px-4 py-3 text-right font-semibold text-ink-3">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {filteredAndSorted.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center">
                    <p className="text-sm font-semibold text-ink-1">
                      {workspaces.length === 0
                        ? "No saved jobs yet."
                        : "No jobs match these filters."}
                    </p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3 py-1.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                      >
                        Clear search &amp; filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                visibleJobs.map((ws) => {
                  const scoreColor = getScoreToneClass(ws);
                  const warmthKey = ws.relationship?.warmth || "cold";
                  const warmthMeta = WARMTH_META[warmthKey];
                  const warmthBadgeClass = WARMTH_BADGE_CLASSES[warmthKey];
                  const contactsCount = ws.relationship?.contacts?.length || 0;
                  const logCount = ws.activityLog?.length || 0;
                  const history = visibleStatusHistory(ws);
                  const latestStep = history[0];
                  const nudge = nudgesById.get(ws.id) ?? null;
                  const isSelectedInDrawer = drawerWorkspaceId === ws.id;
                  const applyHref = navigationUrl(ws.job.directApplyUrl)?.href || navigationUrl(ws.job.url)?.href;

                  return (
                    <tr
                      key={ws.id}
                      className={`align-middle transition-colors ${
                        isSelectedInDrawer
                          ? "bg-surface-selected"
                          : "hover:bg-surface-hover"
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-sm font-semibold ${scoreColor}`}
                        >
                          {jobFitLabel(ws)}
                        </span>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDrawerWorkspaceId(ws.id)}
                          className="group flex flex-col items-start gap-1 text-left"
                          title="Review contacts and messages"
                        >
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-semibold tabular-nums ${warmthBadgeClass}`}
                          >
                            {warmthMeta.shortLabel}
                            {contactsCount > 0 ? ` (${contactsCount})` : ""}
                          </span>
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-ink-3 tabular-nums transition-colors group-hover:text-tone-info-ink">
                            <MessageSquareText className="h-3 w-3" />
                            {logCount > 0
                              ? `${logCount} logged`
                              : "Contacts"}
                          </span>
                        </button>
                      </td>

                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onSelectWorkspace(ws.id)}
                          className="text-left font-semibold text-ink-1 transition-colors hover:text-tone-info-ink hover:underline"
                        >
                          {ws.job.title}
                        </button>
                        <div className="text-ink-2">{ws.job.company}</div>
                      </td>

                      <td className="px-4 py-3 text-ink-2">
                        <div className="tabular-nums">{ws.job.salaryRange}</div>
                        <div className="text-sm text-ink-3">
                          {ws.job.location}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <select
                          value={ws.trackerStatus}
                          onChange={(e) =>
                            onUpdateWorkspace({
                              ...ws,
                              trackerStatus: e.target.value as TrackerStatus,
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          aria-label={`Application status for ${ws.job.company} ${ws.job.title}`}
                          className="rounded-[10px] border border-hairline bg-surface-input px-2.5 py-1.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          {nudge && (
                            <button
                              type="button"
                              onClick={() => setDrawerWorkspaceId(ws.id)}
                              title={nudge.detail}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-sm font-semibold tabular-nums transition-colors ${
                                nudge.kind === "applied"
                                  ? "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink hover:bg-tone-warn-bg-hover"
                                  : "border-tone-info-border bg-tone-info-bg text-tone-info-ink hover:bg-tone-info-bg-hover"
                              }`}
                            >
                              {nudge.kind === "applied" ? (
                                <BellRing className="h-2.5 w-2.5 shrink-0" />
                              ) : (
                                <Clock className="h-2.5 w-2.5 shrink-0" />
                              )}
                              {nudge.label}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setDrawerWorkspaceId(ws.id)}
                            className="group flex flex-col items-start gap-0.5 text-left"
                            title={`View the job history (${history.length} events)`}
                          >
                            {ws.appliedAt && !nudge && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 text-sm font-semibold text-tone-pass-ink tabular-nums">
                                Applied {formatTimestampShort(ws.appliedAt)}
                              </span>
                            )}
                            {latestStep && (
                              <span className="line-clamp-1 max-w-[210px] text-sm font-medium text-ink-2 transition-colors group-hover:text-tone-info-ink">
                                {latestStep.label}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 text-sm text-ink-3 tabular-nums transition-colors group-hover:text-ink-2">
                              <Clock className="h-3 w-3" />
                              {formatTimestampShort(
                                latestStep?.timestamp || ws.updatedAt
                              )}
                              {history.length > 1
                                ? ` · ${history.length} steps`
                                : ""}
                            </span>
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <input
                          value={ws.notes}
                          onFocus={() => setEditingNote(ws)}
                          onBlur={() => setEditingNote(null)}
                          onChange={(e) =>
                            onUpdateWorkspace({
                              ...ws,
                              notes: e.target.value,
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          placeholder="Add a note…"
                          aria-label={`Quick note for ${ws.job.company} ${ws.job.title}`}
                          className="w-full min-w-[160px] rounded-[10px] border border-transparent bg-transparent px-2.5 py-1.5 text-sm text-ink-1 placeholder:text-ink-3 transition-colors hover:border-hairline hover:bg-surface-well focus:border-tone-info-border focus:bg-surface-input focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                        />
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDrawerWorkspaceId(ws.id)}
                            className={`inline-flex items-center gap-1 rounded-[10px] border px-2.5 py-1.5 text-sm font-semibold transition-colors ${
                              isSelectedInDrawer
                                ? "border-tone-info-border bg-surface-selected text-tone-info-ink"
                                : "border-hairline bg-surface-well text-ink-1 hover:border-hairline-strong hover:bg-surface-hover"
                            }`}
                            title="Review contacts, notes and history"
                          >
                            <PanelRightOpen className="h-3 w-3" />
                            Details
                          </button>
                          {applyHref && (
                            <a
                              href={applyHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-1"
                              title={"Open posting on " + new URL(applyHref).hostname}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteJob(ws)}
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
                            aria-label={"Delete saved job " + ws.job.title + " at " + ws.job.company}
                            title="Delete saved job"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      )}
      {pages > 1 && <TrackerPages page={page} pages={pages} onChange={turnPageFromEnd} below />}

      {/* Smooth Slide-Over Detail Drawer */}
      {drawerWorkspace && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label={`${drawerWorkspace.job.title} at ${drawerWorkspace.job.company} details`}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDrawerWorkspaceId(null);
            }
          }}
        >
          <aside className="slide-over-enter ydy-modal-shell flex h-full w-full max-w-2xl flex-col overflow-hidden rounded-l-[20px] border-y-0 border-r-0">
            {/* Sticky Drawer Header */}
            <div className="shrink-0 border-b border-hairline bg-surface-elevated px-5 py-4 sm:px-6 sm:py-5">
              <div className="flex min-w-0 items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold tracking-wide text-tone-info-ink uppercase">
                    {drawerWorkspace.job.company}
                  </div>
                  <h2 className="mt-0.5 font-display text-lg font-bold leading-snug text-ink-1 sm:text-xl">
                    {drawerWorkspace.job.title}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-ink-2 tabular-nums">
                    {drawerWorkspace.job.salaryRange && (
                      <span>{drawerWorkspace.job.salaryRange}</span>
                    )}
                    {drawerWorkspace.job.salaryRange &&
                      drawerWorkspace.job.location && (
                        <span className="text-ink-3">·</span>
                      )}
                    {drawerWorkspace.job.location && (
                      <span className="text-ink-3">
                        {drawerWorkspace.job.location}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDrawerWorkspaceId(null)}
                  aria-label="Close job details"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-hairline bg-surface-well text-ink-3 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Fit, Warmth & Follow-Up Badges */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-semibold ${getScoreToneClass(
                    drawerWorkspace
                  )}`}
                >
                  {jobFitLabel(drawerWorkspace)}
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-semibold ${WARMTH_BADGE_CLASSES[drawerWarmthKey]}`}
                >
                  {drawerWarmthMeta.label}
                </span>
                {drawerNudge && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-semibold tabular-nums ${
                      drawerNudge.kind === "applied"
                        ? "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink"
                        : "border-tone-info-border bg-tone-info-bg text-tone-info-ink"
                    }`}
                  >
                    <BellRing className="h-3 w-3" />
                    {drawerNudge.label}
                  </span>
                )}
              </div>

              {/* Quick Status, Apply on employer’s site & Primary Open Workspace CTA */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-hairline pt-3.5">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="drawer-status-select"
                    className="text-sm font-semibold text-ink-3"
                  >
                    Status
                  </label>
                  <select
                    id="drawer-status-select"
                    value={drawerWorkspace.trackerStatus}
                    onChange={(e) =>
                      onUpdateWorkspace({
                        ...drawerWorkspace,
                        trackerStatus: e.target.value as TrackerStatus,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="rounded-[10px] border border-hairline bg-surface-input px-2.5 py-1.5 text-sm font-semibold text-ink-1 transition-colors hover:border-hairline-strong focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {drawerApplyHref && (
                    <a
                      href={drawerApplyHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex max-w-full items-center gap-1.5 rounded-[10px] border border-hairline bg-surface-well px-3 py-1.5 text-sm font-semibold wrap-anywhere text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-ink-2" />
                      Open posting on {new URL(drawerApplyHref).hostname}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = drawerWorkspace.id;
                      setDrawerWorkspaceId(null);
                      onSelectWorkspace(targetId);
                    }}
                    className="ydy-tint-btn inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-1.5 text-sm font-semibold"
                  >
                    Open job
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Drawer Body */}
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-surface-canvas p-5 sm:p-6">
              {/* Quick Notes Card */}
              <div className="studio-card min-w-0 rounded-[18px] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-ink-3" />
                    <label
                      htmlFor="drawer-quick-notes"
                      className="font-display text-sm font-bold text-ink-1"
                    >
                      Job notes
                    </label>
                  </div>
                  <span className="text-sm text-ink-3">
                    Saves automatically
                  </span>
                </div>
                <textarea
                  id="drawer-quick-notes"
                  rows={3}
                  value={drawerWorkspace.notes}
                  onChange={(e) =>
                    onUpdateWorkspace({
                      ...drawerWorkspace,
                      notes: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  placeholder="Add salary expectations, interview reminders or follow-up dates…"
                  className="mt-2.5 w-full resize-y rounded-[10px] border border-hairline bg-surface-input p-3 text-sm leading-relaxed text-ink-1 placeholder:text-ink-3 transition-colors focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
                />
              </div>

              {/* Full Relationship, Comms Journal & Timestamped History */}
              <div className="min-w-0 [&>div]:lg:grid-cols-1 [&>div>*]:lg:col-span-1">
                <JobRelationshipJournal
                  key={drawerWorkspace.id}
                  workspace={drawerWorkspace}
                  onUpdateWorkspace={onUpdateWorkspace}
                />
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
