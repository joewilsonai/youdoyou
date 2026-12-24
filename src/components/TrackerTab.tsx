"use client";

import React, { useEffect, useMemo, useState } from "react";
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
  Users,
  X,
} from "lucide-react";
import { buildTrackerMarkdownTable } from "@/lib/career-ops-export";
import {
  formatTimestampFull,
  formatTimestampShort,
  getEffectiveStatusHistory,
  hasWarmRelationship,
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
}

type SortKey = "fit" | "warmth" | "status" | "timeline";
type SortDirection = "asc" | "desc";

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

const STATUS_RANK: Record<TrackerStatus, number> = {
  skipped: 0,
  evaluated: 1,
  shortlisted: 2,
  applied: 3,
  interviewing: 4,
  offer: 5,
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
      detail: `${silentDays}d since last activity — click to log follow-up or check contacts`,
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
      detail: `${days}d since last interview touchpoint — click to review thread or follow up`,
    };
  }

  return null;
}

function matchesSearch(ws: ApplicationWorkspace, rawQuery: string): boolean {
  const normalized = rawQuery.trim().toLowerCase();
  if (!normalized) return true;

  const fields = [
    ws.job.company || "",
    ws.job.title || "",
    ws.job.location || "",
    ws.notes || "",
    ...(ws.relationship?.contacts || []).map((c) => c.name || ""),
  ].map((s) => s.toLowerCase());

  const tokens = normalized.split(/\s+/).filter(Boolean);
  return tokens.every((token) => fields.some((field) => field.includes(token)));
}

export function TrackerTab({
  workspaces,
  pendingInboxCount,
  onSelectWorkspace,
  onUpdateWorkspace,
  onDeleteWorkspace,
  onOpenInboxAgent,
}: TrackerTabProps) {
  const [filterStatus, setFilterStatus] = useState<TrackerStatus | "all">("all");
  const [warmOnly, setWarmOnly] = useState(false);
  const [followUpOnly, setFollowUpOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("timeline");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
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
    if (sortKey === key) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const filteredAndSorted = useMemo(() => {
    const filtered = workspaces.filter((w) => {
      if (filterStatus !== "all" && w.trackerStatus !== filterStatus) return false;
      if (warmOnly && !hasWarmRelationship(w)) return false;
      if (followUpOnly && !nudgesById.has(w.id)) return false;
      if (!matchesSearch(w, searchQuery)) return false;
      return true;
    });

    const dir = sortDir === "asc" ? 1 : -1;

    return [...filtered].sort((a, b) => {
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
        diff = getLatestTimelineMs(a) - getLatestTimelineMs(b);
      }

      if (diff !== 0) return diff * dir;

      // Deterministic tie-breakers
      const timelineTie = getLatestTimelineMs(b) - getLatestTimelineMs(a);
      if (timelineTie !== 0) return timelineTie;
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
    sortKey,
    sortDir,
  ]);

  const hasActiveFilters =
    filterStatus !== "all" ||
    warmOnly ||
    followUpOnly ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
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
        w.trackerStatus === "applied" ||
        w.trackerStatus === "shortlisted" ||
        w.trackerStatus === "interviewing"
    );
    if (!list.length) return "—";
    return (
      list.reduce((acc, w) => acc + w.evaluation.overallScore, 0) / list.length
    ).toFixed(1);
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
        w.evaluation.overallScore.toFixed(1),
        w.evaluation.verdict,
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
        <ArrowUpDown className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-slate-500" />
      );
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-[#1D4ED8]" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[#1D4ED8]" />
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
  const drawerApplyHref =
    drawerWorkspace?.job.directApplyUrl || drawerWorkspace?.job.url;

  return (
    <div className="space-y-5">
      {/* Funnel summary KPIs */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: "Total Evaluated",
            value: String(workspaces.length),
            badge: null,
          },
          {
            label: "Warm / Inside",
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
                    setFilterStatus("applied");
                    setFollowUpOnly(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100"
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
                    setFilterStatus("interviewing");
                    setFollowUpOnly(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#1D4ED8] hover:bg-blue-100"
                  title="Filter to interviewing roles ready for check-in"
                >
                  <Clock className="h-2.5 w-2.5" />
                  {interviewNudgeCount} check-in
                </button>
              ) : null,
          },
          {
            label: "Skipped (Saved Time)",
            value: String(countBy("skipped")),
            badge: null,
          },
          {
            label: "Avg Active Fit",
            value: `${avgApplied} / 5`,
            badge: null,
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="studio-card rounded-xl p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-500">
                {stat.label}
              </div>
              {stat.badge}
            </div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Command Center Search & Filter Toolbar */}
      <div className="studio-card space-y-3 rounded-xl p-4">
        {/* Top row: Search + Export */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company, role, contact, or note..."
              aria-label="Search company, role, contact, or note"
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-2 pr-8 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:bg-white focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
            {hasActiveFilters && (
              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                Showing {filteredAndSorted.length} of {workspaces.length}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {onOpenInboxAgent && (
                <button
                  type="button"
                  onClick={onOpenInboxAgent}
                  title="Ingest recruiter emails, LinkedIn DMs, or job alerts into your Pipeline"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                    pendingInboxCount && pendingInboxCount > 0
                      ? "border-teal-300 bg-teal-50 text-[#0F766E] hover:bg-teal-100/80"
                      : "border-slate-900 bg-slate-900 text-white hover:bg-slate-800"
                  }`}
                >
                  <Inbox className="h-3.5 w-3.5 shrink-0" />
                  <span>Inbox Agent</span>
                  {pendingInboxCount && pendingInboxCount > 0 ? (
                    <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0F766E] px-1.5 text-[10px] font-bold leading-none text-white tabular-nums">
                      {pendingInboxCount}
                    </span>
                  ) : null}
                </button>
              )}
              <button
                type="button"
                onClick={exportMarkdown}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                applications.md
              </button>
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>
          </div>
        </div>

        {/* Bottom row: Status tabs + Warm / Inside + Follow-Up Nudge chip */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => setFilterStatus("all")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              filterStatus === "all"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            All ({workspaces.length})
          </button>
          {STATUS_OPTIONS.map((opt) => {
            const count = countBy(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFilterStatus(opt.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  filterStatus === opt.value
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {opt.label}
                {count > 0 && (
                  <span
                    className={`ml-1 tabular-nums ${
                      filterStatus === opt.value
                        ? "text-slate-300"
                        : "text-slate-400"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}

          <div className="mx-1 hidden h-4 w-px bg-slate-200 sm:block" />

          <button
            type="button"
            onClick={() => setWarmOnly((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              warmOnly
                ? "border-teal-600 bg-teal-600 text-white"
                : "border-teal-200 bg-teal-50/70 text-[#0F766E] hover:bg-teal-100"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Warm / Inside ({warmCount})
          </button>

          {nowMs !== null && (followUpCount > 0 || followUpOnly) && (
            <button
              type="button"
              onClick={() => setFollowUpOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                followUpOnly
                  ? "border-amber-600 bg-amber-600 text-white"
                  : "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
              }`}
            >
              <BellRing className="h-3.5 w-3.5" />
              Follow-Ups ({followUpCount})
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Sortable Pipeline Table */}
      <div className="studio-card overflow-hidden rounded-xl">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-slate-500">
                <th
                  className="px-4 py-3 font-semibold whitespace-nowrap"
                  aria-sort={getAriaSort("fit")}
                >
                  <button
                    type="button"
                    onClick={() => handleSort("fit")}
                    className={`group inline-flex items-center gap-1 rounded px-1 py-0.5 -ml-1 transition hover:bg-slate-200/60 ${
                      sortKey === "fit" ? "text-slate-900" : "text-slate-500"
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
                    className={`group inline-flex items-center gap-1 rounded px-1 py-0.5 -ml-1 transition hover:bg-slate-200/60 ${
                      sortKey === "warmth" ? "text-slate-900" : "text-slate-500"
                    }`}
                  >
                    Warmth &amp; Inside
                    {renderSortIcon("warmth")}
                  </button>
                </th>
                <th className="px-4 py-3 font-semibold">Role &amp; Company</th>
                <th className="px-4 py-3 font-semibold">Comp / Location</th>
                <th
                  className="px-4 py-3 font-semibold whitespace-nowrap"
                  aria-sort={getAriaSort("status")}
                >
                  <button
                    type="button"
                    onClick={() => handleSort("status")}
                    className={`group inline-flex items-center gap-1 rounded px-1 py-0.5 -ml-1 transition hover:bg-slate-200/60 ${
                      sortKey === "status" ? "text-slate-900" : "text-slate-500"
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
                    className={`group inline-flex items-center gap-1 rounded px-1 py-0.5 -ml-1 transition hover:bg-slate-200/60 ${
                      sortKey === "timeline" ? "text-slate-900" : "text-slate-500"
                    }`}
                  >
                    Step Timeline
                    {renderSortIcon("timeline")}
                  </button>
                </th>
                <th className="px-4 py-3 font-semibold">Notes</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAndSorted.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center">
                    <p className="text-sm font-semibold text-slate-700">
                      {workspaces.length === 0
                        ? "No evaluated roles in your pipeline yet."
                        : "No roles match your current search or filters."}
                    </p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Clear search &amp; filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredAndSorted.map((ws) => {
                  const scoreColor =
                    ws.evaluation.overallScore >= 4.0
                      ? "bg-teal-50 text-[#0F766E] border-teal-200"
                      : ws.evaluation.overallScore >= 3.3
                      ? "bg-blue-50 text-[#1D4ED8] border-blue-200"
                      : "bg-rose-50 text-[#BE123C] border-rose-200";
                  const warmthKey = ws.relationship?.warmth || "cold";
                  const warmthMeta = WARMTH_META[warmthKey];
                  const contactsCount = ws.relationship?.contacts?.length || 0;
                  const logCount = ws.activityLog?.length || 0;
                  const history = getEffectiveStatusHistory(ws);
                  const latestStep = history[0];
                  const nudge = nudgesById.get(ws.id) ?? null;
                  const isSelectedInDrawer = drawerWorkspaceId === ws.id;
                  const applyHref = ws.job.directApplyUrl || ws.job.url;

                  return (
                    <tr
                      key={ws.id}
                      className={`align-middle transition-colors ${
                        isSelectedInDrawer
                          ? "bg-blue-50/50"
                          : "hover:bg-slate-50/75"
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-md border px-2 py-1 font-mono font-bold tabular-nums ${scoreColor}`}
                        >
                          {ws.evaluation.overallScore.toFixed(1)}
                        </span>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDrawerWorkspaceId(ws.id)}
                          className="group flex flex-col items-start gap-1 text-left"
                          title="Open slide-over drawer to manage contacts, warmth, and email/DM journal"
                        >
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${warmthMeta.badgeClass}`}
                          >
                            {warmthMeta.shortLabel}
                            {contactsCount > 0 ? ` (${contactsCount})` : ""}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 group-hover:text-[#1D4ED8]">
                            <MessageSquareText className="h-3 w-3" />
                            {logCount > 0
                              ? `${logCount} logged`
                              : "Contacts & log"}
                          </span>
                        </button>
                      </td>

                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onSelectWorkspace(ws.id)}
                          className="text-left font-semibold text-slate-900 hover:text-[#1D4ED8] hover:underline"
                        >
                          {ws.job.title}
                        </button>
                        <div className="text-slate-500">{ws.job.company}</div>
                      </td>

                      <td className="px-4 py-3 text-slate-600">
                        <div>{ws.job.salaryRange}</div>
                        <div className="text-[11px] text-slate-400">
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
                          aria-label={`Pipeline status for ${ws.job.company} ${ws.job.title}`}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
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
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums transition ${
                                nudge.kind === "applied"
                                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                  : "border-blue-200 bg-blue-50 text-[#1D4ED8] hover:bg-blue-100"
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
                            title={`Open slide-over drawer to view full timestamped step history (${history.length} events)`}
                          >
                            {ws.appliedAt && !nudge && (
                              <span className="inline-flex items-center gap-1 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F766E] tabular-nums">
                                Applied {formatTimestampShort(ws.appliedAt)}
                              </span>
                            )}
                            {latestStep && (
                              <span className="line-clamp-1 max-w-[210px] text-[11px] font-medium text-slate-700 group-hover:text-[#1D4ED8]">
                                {latestStep.label}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 tabular-nums group-hover:text-slate-600">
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
                          onChange={(e) =>
                            onUpdateWorkspace({
                              ...ws,
                              notes: e.target.value,
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          placeholder="Add quick note..."
                          aria-label={`Quick note for ${ws.job.company} ${ws.job.title}`}
                          className="w-full min-w-[160px] rounded-md border border-transparent bg-transparent px-2 py-1 text-xs text-slate-700 hover:border-slate-200 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                        />
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDrawerWorkspaceId(ws.id)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                              isSelectedInDrawer
                                ? "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                            }`}
                            title="Open contacts, journal, notes, and timeline drawer"
                          >
                            <PanelRightOpen className="h-3 w-3" />
                            Details
                          </button>
                          {applyHref && (
                            <a
                              href={applyHref}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                              title={
                                ws.job.directApplyUrl
                                  ? "Open direct company apply page"
                                  : "Open posting"
                              }
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (drawerWorkspaceId === ws.id) {
                                setDrawerWorkspaceId(null);
                              }
                              onDeleteWorkspace(ws.id);
                            }}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Delete evaluation"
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

      {/* Smooth Slide-Over Detail Drawer */}
      {drawerWorkspace && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`${drawerWorkspace.job.title} at ${drawerWorkspace.job.company} details`}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDrawerWorkspaceId(null);
            }
          }}
        >
          <aside className="slide-over-enter flex h-full w-full max-w-2xl flex-col overflow-hidden rounded-l-[24px] border-l border-[var(--glass-border)] bg-[var(--bg-paper)] shadow-2xl">
            {/* Obsidian Sticky Drawer Header */}
            <div className="shrink-0 border-b border-slate-800 bg-[radial-gradient(ellipse_at_top_left,rgba(37,99,235,0.28)_0%,#0B1120_58%,#060913_100%)] px-5 py-4 text-white sm:px-6 sm:py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-semibold tracking-wide text-cyan-300/90 uppercase">
                    {drawerWorkspace.job.company}
                  </div>
                  <h2 className="mt-0.5 font-display text-lg font-bold leading-snug text-white sm:text-xl">
                    {drawerWorkspace.job.title}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
                    {drawerWorkspace.job.salaryRange && (
                      <span>{drawerWorkspace.job.salaryRange}</span>
                    )}
                    {drawerWorkspace.job.salaryRange &&
                      drawerWorkspace.job.location && <span>·</span>}
                    {drawerWorkspace.job.location && (
                      <span>{drawerWorkspace.job.location}</span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDrawerWorkspaceId(null)}
                  aria-label="Close detail drawer"
                  className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Fit, Warmth & Follow-Up Badges */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${
                    drawerWorkspace.evaluation.overallScore >= 4.0
                      ? "border-teal-400/45 bg-teal-500/20 text-teal-200"
                      : drawerWorkspace.evaluation.overallScore >= 3.3
                      ? "border-blue-400/45 bg-blue-500/20 text-blue-200"
                      : "border-rose-400/45 bg-rose-500/20 text-rose-200"
                  }`}
                >
                  Fit {drawerWorkspace.evaluation.overallScore.toFixed(1)} / 5.0
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${drawerWarmthMeta.darkBadgeClass}`}
                >
                  {drawerWarmthMeta.label}
                </span>
                {drawerNudge && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                      drawerNudge.kind === "applied"
                        ? "border-amber-400/45 bg-amber-500/20 text-amber-200"
                        : "border-blue-400/45 bg-blue-500/20 text-blue-200"
                    }`}
                  >
                    <BellRing className="h-3 w-3" />
                    {drawerNudge.label}
                  </span>
                )}
              </div>

              {/* Quick Status, Direct Apply & Primary Open Workspace CTA */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-3.5">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="drawer-status-select"
                    className="text-[11px] font-semibold text-slate-400"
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
                    className="rounded-lg border border-white/15 bg-slate-900/90 px-2.5 py-1.5 text-xs font-semibold text-white focus:border-blue-400 focus:outline-none"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option
                        key={opt.value}
                        value={opt.value}
                        className="bg-slate-900 text-white"
                      >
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-white/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {drawerWorkspace.job.directApplyUrl
                        ? "Direct Apply"
                        : "Job Posting"}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = drawerWorkspace.id;
                      setDrawerWorkspaceId(null);
                      onSelectWorkspace(targetId);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-500"
                  >
                    Open Job Workspace
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Drawer Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
              {/* Quick Notes Card */}
              <div className="studio-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-slate-600" />
                    <label
                      htmlFor="drawer-quick-notes"
                      className="font-display text-sm font-bold text-slate-900"
                    >
                      Pipeline Notes
                    </label>
                  </div>
                  <span className="text-[11px] text-slate-400">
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
                  placeholder="Jot down comp expectations, referral timing, interview prep reminders, or follow-up dates..."
                  className="mt-2.5 w-full resize-y rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:bg-white focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
                />
              </div>

              {/* Full Relationship, Comms Journal & Timestamped Step Timeline */}
              <div className="[&>div]:lg:grid-cols-1 [&>div>*]:lg:col-span-1">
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
