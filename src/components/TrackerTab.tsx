"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  MessageSquareText,
  Trash2,
  Users,
} from "lucide-react";
import { buildTrackerMarkdownTable } from "@/lib/career-ops-export";
import {
  formatTimestampFull,
  formatTimestampShort,
  getEffectiveStatusHistory,
  hasWarmRelationship,
  WARMTH_META,
} from "@/lib/workspace-utils";
import type { ApplicationWorkspace, TrackerStatus } from "@/lib/types";
import { JobRelationshipJournal } from "./JobRelationshipJournal";

interface TrackerTabProps {
  workspaces: ApplicationWorkspace[];
  onSelectWorkspace: (id: string) => void;
  onUpdateWorkspace: (next: ApplicationWorkspace) => void;
  onDeleteWorkspace: (id: string) => void;
}

const STATUS_OPTIONS: Array<{ value: TrackerStatus; label: string }> = [
  { value: "evaluated", label: "Evaluated" },
  { value: "shortlisted", label: "Shortlisted" },
  { value: "applied", label: "Applied" },
  { value: "interviewing", label: "Interviewing" },
  { value: "offer", label: "Offer" },
  { value: "skipped", label: "Skipped" },
];

export function TrackerTab({
  workspaces,
  onSelectWorkspace,
  onUpdateWorkspace,
  onDeleteWorkspace,
}: TrackerTabProps) {
  const [filterStatus, setFilterStatus] = useState<TrackerStatus | "all">("all");
  const [warmOnly, setWarmOnly] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = workspaces.filter((w) => {
    if (filterStatus !== "all" && w.trackerStatus !== filterStatus) return false;
    if (warmOnly && !hasWarmRelationship(w)) return false;
    return true;
  });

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

  return (
    <div className="space-y-6">
      {/* Funnel summary */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Total Evaluated", value: String(workspaces.length) },
          { label: "Warm / Inside", value: String(warmCount) },
          { label: "Applied", value: String(countBy("applied")) },
          { label: "Interviewing", value: String(countBy("interviewing")) },
          { label: "Skipped (Saved Time)", value: String(countBy("skipped")) },
          { label: "Avg Active Fit", value: `${avgApplied} / 5` },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="text-xs font-medium text-slate-500">
              {stat.label}
            </div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-1.5">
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
          {STATUS_OPTIONS.map((opt) => (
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
            </button>
          ))}
          <button
            type="button"
            onClick={() => setWarmOnly((v) => !v)}
            className={`ml-1 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              warmOnly
                ? "border-teal-600 bg-teal-600 text-white"
                : "border-teal-200 bg-teal-50/70 text-[#0F766E] hover:bg-teal-100"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Warm / Inside ({warmCount})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            applications.md
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Pipeline table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-4 py-3 font-semibold">Fit</th>
                <th className="px-4 py-3 font-semibold">Warmth &amp; Inside</th>
                <th className="px-4 py-3 font-semibold">Role &amp; Company</th>
                <th className="px-4 py-3 font-semibold">Comp / Location</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Step Timeline</th>
                <th className="px-4 py-3 font-semibold">Notes</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((ws) => {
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
                const isExpanded = expandedId === ws.id;
                const applyHref = ws.job.directApplyUrl || ws.job.url;

                return (
                  <React.Fragment key={ws.id}>
                    <tr className="align-middle hover:bg-slate-50/70">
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
                          onClick={() =>
                            setExpandedId(isExpanded ? null : ws.id)
                          }
                          className="group flex flex-col items-start gap-1 text-left"
                          title="Click to manage inside contacts, referral status, and email/DM journal"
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
                            {isExpanded ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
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
                      <td className="px-4 py-3">
                        <select
                          value={ws.trackerStatus}
                          onChange={(e) =>
                            onUpdateWorkspace({
                              ...ws,
                              trackerStatus: e.target.value as TrackerStatus,
                              updatedAt: new Date().toISOString(),
                            })
                          }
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
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(isExpanded ? null : ws.id)
                          }
                          className="group flex flex-col items-start gap-0.5 text-left"
                          title={`Click to view full timestamped step history (${history.length} events)`}
                        >
                          {ws.appliedAt && (
                            <span className="inline-flex items-center gap-1 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F766E] tabular-nums">
                              Applied {formatTimestampShort(ws.appliedAt)}
                            </span>
                          )}
                          {latestStep && (
                            <span className="line-clamp-1 max-w-[200px] text-[11px] font-medium text-slate-700 group-hover:text-[#1D4ED8]">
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
                          className="w-full min-w-[160px] rounded-md border border-transparent bg-transparent px-2 py-1 text-xs text-slate-700 hover:border-slate-200 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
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
                            onClick={() => onDeleteWorkspace(ws.id)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Delete evaluation"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={8} className="p-4">
                          <JobRelationshipJournal
                            workspace={ws}
                            onUpdateWorkspace={onUpdateWorkspace}
                            compact
                          />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
