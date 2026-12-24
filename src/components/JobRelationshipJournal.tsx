"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Mail,
  MessageSquareText,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  ACTIVITY_CHANNEL_LABELS,
  formatTimestampFull,
  formatTimestampShort,
  getEffectiveStatusHistory,
  WARMTH_META,
} from "@/lib/workspace-utils";
import type {
  ActivityChannel,
  ApplicationWorkspace,
  JobActivityEntry,
  JobContact,
  JobRelationship,
  RelationshipWarmth,
} from "@/lib/types";

interface JobRelationshipJournalProps {
  workspace: ApplicationWorkspace;
  onUpdateWorkspace: (next: ApplicationWorkspace) => void;
  compact?: boolean;
}

const WARMTH_ORDER: RelationshipWarmth[] = [
  "cold",
  "warm_contact",
  "referral_requested",
  "referral_submitted",
  "recruiter_active",
  "hiring_manager_direct",
];

const CHANNEL_ORDER: ActivityChannel[] = [
  "email",
  "linkedin_dm",
  "recruiter_call",
  "interview",
  "referral",
  "note",
];

export function JobRelationshipJournal({
  workspace,
  onUpdateWorkspace,
  compact = false,
}: JobRelationshipJournalProps) {
  const relationship: JobRelationship = workspace.relationship || {
    warmth: "cold",
    contacts: [],
    routingNote: "",
  };
  const activityLog: JobActivityEntry[] = workspace.activityLog || [];

  // Contact form state
  const [addingContact, setAddingContact] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactRole, setContactRole] = useState("");
  const [contactRel, setContactRel] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactLinkedin, setContactLinkedin] = useState("");
  const [contactIsRecruiter, setContactIsRecruiter] = useState(false);

  // Activity journal form state
  const [addingEntry, setAddingEntry] = useState(false);
  const [entryChannel, setEntryChannel] = useState<ActivityChannel>("email");
  const [entryContact, setEntryContact] = useState("");
  const [entrySummary, setEntrySummary] = useState("");
  const [entryRawContent, setEntryRawContent] = useState("");
  const [expandedEntries, setExpandedEntries] = useState<Record<string, boolean>>({});

  const warmthMeta = WARMTH_META[relationship.warmth];

  const saveRelationship = (nextRel: JobRelationship) => {
    onUpdateWorkspace({
      ...workspace,
      relationship: nextRel,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim()) return;
    const newContact: JobContact = {
      id: `contact-${Date.now()}`,
      name: contactName.trim(),
      role: contactRole.trim(),
      relationship: contactRel.trim() || (contactIsRecruiter ? "Recruiter" : "Inside contact"),
      email: contactEmail.trim() || undefined,
      linkedinUrl: contactLinkedin.trim() || undefined,
      isRecruiter: contactIsRecruiter,
    };

    const nextWarmth: RelationshipWarmth =
      relationship.warmth === "cold"
        ? contactIsRecruiter
          ? "recruiter_active"
          : "warm_contact"
        : relationship.warmth;

    saveRelationship({
      ...relationship,
      warmth: nextWarmth,
      contacts: [...relationship.contacts, newContact],
    });
    setContactName("");
    setContactRole("");
    setContactRel("");
    setContactEmail("");
    setContactLinkedin("");
    setContactIsRecruiter(false);
    setAddingContact(false);
  };

  const handleDeleteContact = (id: string) => {
    saveRelationship({
      ...relationship,
      contacts: relationship.contacts.filter((c) => c.id !== id),
    });
  };

  const handleAddActivity = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSummary =
      entrySummary.trim() ||
      entryRawContent
        .trim()
        .split("\n")
        .find((line) => line.trim())
        ?.slice(0, 90) ||
      "";
    if (!cleanSummary && !entryRawContent.trim()) return;

    const newEntry: JobActivityEntry = {
      id: `act-${Date.now()}`,
      date: new Date().toISOString(),
      channel: entryChannel,
      contactName: entryContact.trim() || undefined,
      summary: cleanSummary,
      rawContent: entryRawContent.trim() || undefined,
    };

    onUpdateWorkspace({
      ...workspace,
      activityLog: [newEntry, ...activityLog],
      updatedAt: new Date().toISOString(),
    });
    setEntryContact("");
    setEntrySummary("");
    setEntryRawContent("");
    setAddingEntry(false);
  };

  const handleDeleteActivity = (id: string) => {
    onUpdateWorkspace({
      ...workspace,
      activityLog: activityLog.filter((item) => item.id !== id),
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div
      className={
        compact
          ? "grid gap-4 lg:grid-cols-2"
          : "grid gap-6 lg:grid-cols-2"
      }
    >
      {/* Left: Relationship & Warm Intro */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#0F766E]" />
            <h3 className="font-display text-sm font-bold text-slate-900">
              Relationship &amp; Warm Intro
            </h3>
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${warmthMeta.badgeClass}`}
          >
            {warmthMeta.label}
          </span>
        </div>

        <p className="mt-1.5 text-xs text-slate-600">{warmthMeta.nudge}</p>

        {/* Warmth selector */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {WARMTH_ORDER.map((w) => {
            const active = relationship.warmth === w;
            return (
              <button
                key={w}
                type="button"
                onClick={() => saveRelationship({ ...relationship, warmth: w })}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {WARMTH_META[w].shortLabel}
              </button>
            );
          })}
        </div>

        {/* Routing note */}
        <div className="mt-3">
          <input
            value={relationship.routingNote || ""}
            onChange={(e) =>
              saveRelationship({
                ...relationship,
                routingNote: e.target.value,
              })
            }
            placeholder="Routing note (e.g., 'Ask Sarah for referral link before applying direct')"
            className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
        </div>

        {/* Contacts list */}
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
              Inside Contacts &amp; Recruiters ({relationship.contacts.length})
            </span>
            <button
              type="button"
              onClick={() => setAddingContact((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <UserPlus className="h-3 w-3" />
              {addingContact ? "Cancel" : "Add Contact"}
            </button>
          </div>

          {addingContact && (
            <form
              onSubmit={handleAddContact}
              className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3 text-xs"
            >
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Contact name *"
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
                <input
                  value={contactRole}
                  onChange={(e) => setContactRole(e.target.value)}
                  placeholder="Title / Role (e.g. Staff Eng, Tech Recruiter)"
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
                <input
                  value={contactRel}
                  onChange={(e) => setContactRel(e.target.value)}
                  placeholder="How you know them (e.g. Former teammate)"
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
                <input
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-1 items-center gap-3">
                  <input
                    value={contactLinkedin}
                    onChange={(e) => setContactLinkedin(e.target.value)}
                    placeholder="LinkedIn URL (optional)"
                    className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <label className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={contactIsRecruiter}
                      onChange={(e) => setContactIsRecruiter(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Recruiter
                  </label>
                </div>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                >
                  Save Contact
                </button>
              </div>
            </form>
          )}

          {relationship.contacts.length === 0 && !addingContact ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-3 py-2.5 text-xs text-slate-500">
              Know someone at {workspace.job.company} or talking to a recruiter? Add them here so your Pipeline &amp; Real-Talk Liz track your warm path.
            </p>
          ) : (
            <div className="space-y-1.5">
              {relationship.contacts.map((c) => (
                <div
                  key={c.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900">{c.name}</span>
                      {c.role && (
                        <span className="text-slate-600">· {c.role}</span>
                      )}
                      {c.isRecruiter && (
                        <span className="rounded bg-cyan-100 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800">
                          Recruiter
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span>{c.relationship}</span>
                      {c.email && (
                        <a
                          href={`mailto:${c.email}`}
                          className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline"
                        >
                          <Mail className="h-3 w-3" />
                          {c.email}
                        </a>
                      )}
                      {c.linkedinUrl && (
                        <a
                          href={
                            c.linkedinUrl.startsWith("http")
                              ? c.linkedinUrl
                              : `https://${c.linkedinUrl}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#0A66C2] hover:underline"
                        >
                          LinkedIn
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteContact(c.id)}
                    className="shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Remove contact"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Communication & Activity Journal */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquareText className="h-4 w-4 text-[#1D4ED8]" />
            <h3 className="font-display text-sm font-bold text-slate-900">
              Communication &amp; Activity Journal ({activityLog.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setAddingEntry((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3 w-3" />
            {addingEntry ? "Cancel" : "Log Email / DM / Note"}
          </button>
        </div>

        <p className="mt-1.5 text-xs text-slate-600">
          Paste email threads, LinkedIn DMs, recruiter screen notes, or comp details here—Real-Talk Liz sees them automatically when coaching you on this role.
        </p>

        {addingEntry && (
          <form
            onSubmit={handleAddActivity}
            className="mt-3 space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3 text-xs"
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                value={entryChannel}
                onChange={(e) =>
                  setEntryChannel(e.target.value as ActivityChannel)
                }
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              >
                {CHANNEL_ORDER.map((ch) => (
                  <option key={ch} value={ch}>
                    {ACTIVITY_CHANNEL_LABELS[ch]}
                  </option>
                ))}
              </select>
              <input
                value={entryContact}
                onChange={(e) => setEntryContact(e.target.value)}
                placeholder="Who? (e.g. Recruiter name)"
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <input
              value={entrySummary}
              onChange={(e) => setEntrySummary(e.target.value)}
              placeholder="1-line summary (e.g. 'Recruiter confirmed $65/hr C2H & wants screen Tuesday')"
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />

            <textarea
              rows={4}
              value={entryRawContent}
              onChange={(e) => setEntryRawContent(e.target.value)}
              placeholder="Paste the raw email chain, LinkedIn message, or call notes here (optional)..."
              className="w-full resize-y rounded-md border border-slate-200 bg-white p-2.5 font-mono text-[11px] leading-relaxed text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-md bg-[#1D4ED8] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
              >
                Save to Journal
              </button>
            </div>
          </form>
        )}

        <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-0.5">
          {activityLog.length === 0 && !addingEntry ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-3 py-3 text-xs text-slate-500">
              No messages or call notes logged yet. Paste any recruiter email or LinkedIn thread so you never dig through inboxes before an interview.
            </p>
          ) : (
            activityLog.map((entry) => {
              const expanded = Boolean(expandedEntries[entry.id]);
              return (
                <article
                  key={entry.id}
                  className="rounded-lg border border-slate-100 bg-slate-50/75 p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {ACTIVITY_CHANNEL_LABELS[entry.channel]}
                        </span>
                        {entry.contactName && (
                          <span className="font-semibold text-slate-800">
                            {entry.contactName}
                          </span>
                        )}
                        <span
                          className="text-[10px] text-slate-400 tabular-nums"
                          title={formatTimestampFull(entry.date)}
                        >
                          {formatTimestampShort(entry.date)}
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-slate-900">
                        {entry.summary}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {entry.rawContent && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedEntries((prev) => ({
                              ...prev,
                              [entry.id]: !prev[entry.id],
                            }))
                          }
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8] hover:bg-blue-50"
                        >
                          {expanded ? "Hide" : "Thread"}
                          {expanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteActivity(entry.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete entry"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {entry.rawContent && expanded && (
                    <pre className="mt-2 max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-700">
                      {entry.rawContent}
                    </pre>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom full-width: Automatic Timestamped Step & Change History */}
      {(() => {
        const timeline = getEffectiveStatusHistory(workspace);
        return (
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-slate-600" />
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Step &amp; Change Timeline ({timeline.length})
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 tabular-nums">
                <span>
                  Evaluated:{" "}
                  <strong className="text-slate-700">
                    {formatTimestampShort(
                      workspace.createdAt ||
                        workspace.job.fetchedAt ||
                        workspace.updatedAt
                    )}
                  </strong>
                </span>
                {workspace.appliedAt && (
                  <span className="rounded bg-teal-50 px-2 py-0.5 font-semibold text-[#0F766E]">
                    Applied: {formatTimestampShort(workspace.appliedAt)}
                  </span>
                )}
              </div>
            </div>

            <ol className="mt-3 max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {timeline.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-1.5"
                >
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#1D4ED8]" />
                    <span className="font-semibold text-slate-800">
                      {item.label}
                    </span>
                    {item.detail && (
                      <span className="truncate text-[11px] text-slate-500">
                        — {item.detail}
                      </span>
                    )}
                  </div>
                  <span
                    className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums"
                    title={formatTimestampFull(item.timestamp)}
                  >
                    {formatTimestampFull(item.timestamp)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        );
      })()}
    </div>
  );
}
