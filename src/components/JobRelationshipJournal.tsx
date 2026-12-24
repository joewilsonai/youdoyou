"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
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
  StatusHistoryEventType,
} from "@/lib/types";

export type JobRelationshipJournalSections =
  | "all"
  | "relationship"
  | "journal_and_timeline";

interface JobRelationshipJournalProps {
  workspace: ApplicationWorkspace;
  onUpdateWorkspace: (next: ApplicationWorkspace) => void;
  compact?: boolean;
  sections?: JobRelationshipJournalSections;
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

const CHANNEL_BADGE_CLASSES: Record<ActivityChannel, string> = {
  email: "border-blue-200 bg-blue-50 text-[#1D4ED8]",
  linkedin_dm: "border-sky-200 bg-sky-50 text-sky-800",
  recruiter_call: "border-teal-200 bg-teal-50 text-[#0F766E]",
  interview: "border-indigo-200 bg-indigo-50 text-indigo-800",
  referral: "border-emerald-200 bg-emerald-50 text-emerald-800",
  note: "border-slate-200 bg-slate-100 text-slate-700",
};

const TIMELINE_DOT_CLASSES: Record<StatusHistoryEventType, string> = {
  evaluated: "bg-slate-400",
  status_change: "bg-[#0F766E]",
  rescored: "bg-[#1D4ED8]",
  resume_rewritten: "bg-[#1D4ED8]",
  resume_edited: "bg-blue-400",
  direct_link_found: "bg-teal-500",
  warmth_change: "bg-amber-500",
  contact_added: "bg-emerald-500",
  comms_logged: "bg-indigo-500",
};

const INPUT_CLASS =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 transition focus:border-[#1D4ED8] focus:ring-2 focus:ring-blue-500/15 focus:outline-none";

export function JobRelationshipJournal({
  workspace,
  onUpdateWorkspace,
  compact = false,
  sections = "all",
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
  const [expandedEntries, setExpandedEntries] = useState<
    Record<string, boolean>
  >({});

  // Subtle clipboard feedback for contact emails & pasted threads
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const warmthMeta = WARMTH_META[relationship.warmth];
  const cardPadding = compact ? "p-4" : "p-4 sm:p-5";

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
      relationship:
        contactRel.trim() ||
        (contactIsRecruiter ? "Recruiter" : "Inside contact"),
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

  const relationshipCard = (
    <section className={`studio-card rounded-2xl ${cardPadding}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-teal-200/80 bg-teal-50 text-[#0F766E]">
            <Users className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-display text-sm font-bold text-slate-900">
            Warm Intro &amp; Inside Contacts
          </h3>
        </div>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${warmthMeta.badgeClass}`}
        >
          {warmthMeta.label}
        </span>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-slate-600">
        {warmthMeta.nudge}
      </p>

      {/* Warmth selector */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {WARMTH_ORDER.map((w) => {
          const active = relationship.warmth === w;
          return (
            <button
              key={w}
              type="button"
              onClick={() => saveRelationship({ ...relationship, warmth: w })}
              className={`h-7 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                active
                  ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                  : "border-slate-200 bg-slate-50/90 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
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
          className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-800 placeholder:text-slate-400 transition focus:border-[#1D4ED8] focus:bg-white focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
        />
      </div>

      {/* Contacts list */}
      <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
            Inside Contacts &amp; Recruiters ({relationship.contacts.length})
          </span>
          <button
            type="button"
            onClick={() => setAddingContact((v) => !v)}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
              addingContact
                ? "border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            <UserPlus className="h-3 w-3" />
            {addingContact ? "Cancel" : "Add Contact"}
          </button>
        </div>

        {addingContact && (
          <form
            onSubmit={handleAddContact}
            className="space-y-2.5 rounded-xl border border-blue-200/90 bg-blue-50/40 p-3 text-xs"
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contact name *"
                className={INPUT_CLASS}
              />
              <input
                value={contactRole}
                onChange={(e) => setContactRole(e.target.value)}
                placeholder="Title / Role (e.g. Staff Eng, Recruiter)"
                className={INPUT_CLASS}
              />
              <input
                value={contactRel}
                onChange={(e) => setContactRel(e.target.value)}
                placeholder="How you know them (e.g. Former teammate)"
                className={INPUT_CLASS}
              />
              <input
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="Email (optional)"
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <input
                  value={contactLinkedin}
                  onChange={(e) => setContactLinkedin(e.target.value)}
                  placeholder="LinkedIn URL (optional)"
                  className={INPUT_CLASS}
                />
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={contactIsRecruiter}
                    onChange={(e) => setContactIsRecruiter(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#1D4ED8] focus:ring-2 focus:ring-blue-500/20"
                  />
                  Recruiter
                </label>
              </div>
              <button
                type="submit"
                className="h-8 rounded-lg bg-slate-900 px-3.5 text-[11px] font-semibold text-white hover:bg-slate-800"
              >
                Save Contact
              </button>
            </div>
          </form>
        )}

        {relationship.contacts.length === 0 && !addingContact ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3.5 py-3 text-xs leading-relaxed text-slate-500">
            Know someone at {workspace.job.company} or talking to a recruiter?
            Add them here so your Pipeline &amp; Real-Talk Liz track your warm
            path.
          </p>
        ) : (
          <div className="space-y-2">
            {relationship.contacts.map((c) => {
              const emailCopyKey = `contact-email-${c.id}`;
              const isEmailCopied = copiedId === emailCopyKey;
              return (
                <div
                  key={c.id}
                  className="flex items-start justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5 text-xs transition hover:border-slate-300/80 hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900">{c.name}</span>
                      {c.role && (
                        <span className="text-slate-600">· {c.role}</span>
                      )}
                      {c.isRecruiter && (
                        <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-bold text-cyan-800">
                          Recruiter
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500">
                      <span className="font-medium text-slate-600">
                        {c.relationship}
                      </span>
                      {c.email && (
                        <span className="inline-flex items-center gap-1">
                          <a
                            href={`mailto:${c.email}`}
                            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline"
                          >
                            <Mail className="h-3 w-3" />
                            {c.email}
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleCopy(emailCopyKey, c.email!)}
                            title="Copy email address"
                            className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold transition ${
                              isEmailCopied
                                ? "border-teal-300 bg-teal-50 text-[#0F766E]"
                                : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-800"
                            }`}
                          >
                            {isEmailCopied ? (
                              <>
                                <Check className="h-2.5 w-2.5" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-2.5 w-2.5" />
                                Copy
                              </>
                            )}
                          </button>
                        </span>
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
                          className="inline-flex items-center gap-0.5 font-medium text-[#0A66C2] hover:underline"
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
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    title="Remove contact"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );

  const journalCard = (
    <section className={`studio-card rounded-2xl ${cardPadding}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-[#1D4ED8]">
            <MessageSquareText className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-display text-sm font-bold text-slate-900">
            Communication Journal
          </h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600 tabular-nums">
            {activityLog.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setAddingEntry((v) => !v)}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition ${
            addingEntry
              ? "border border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200/70"
              : "bg-slate-900 text-white hover:bg-slate-800"
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          {addingEntry ? "Cancel" : "Log Email / DM / Note"}
        </button>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-slate-600">
        Paste email threads, LinkedIn DMs, recruiter screen notes, or comp
        details here—Real-Talk Liz sees them automatically when coaching you on
        this role.
      </p>

      {addingEntry && (
        <form
          onSubmit={handleAddActivity}
          className="mt-3 space-y-2.5 rounded-xl border border-blue-200/90 bg-blue-50/40 p-3 text-xs"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              value={entryChannel}
              onChange={(e) =>
                setEntryChannel(e.target.value as ActivityChannel)
              }
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 transition focus:border-[#1D4ED8] focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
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
              className={INPUT_CLASS}
            />
          </div>

          <input
            value={entrySummary}
            onChange={(e) => setEntrySummary(e.target.value)}
            placeholder="1-line summary (e.g. 'Recruiter confirmed $65/hr C2H & wants screen Tuesday')"
            className={INPUT_CLASS}
          />

          <textarea
            rows={4}
            value={entryRawContent}
            onChange={(e) => setEntryRawContent(e.target.value)}
            placeholder="Paste the raw email chain, LinkedIn message, or call notes here (optional)..."
            className="w-full resize-y rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] leading-relaxed text-slate-800 placeholder:font-sans placeholder:text-slate-400 transition focus:border-[#1D4ED8] focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="h-8 rounded-lg bg-[#1D4ED8] px-3.5 text-[11px] font-semibold text-white hover:bg-blue-800"
            >
              Save to Journal
            </button>
          </div>
        </form>
      )}

      <div className="mt-3.5 max-h-80 space-y-2 overflow-y-auto pr-0.5">
        {activityLog.length === 0 && !addingEntry ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3.5 py-3 text-xs leading-relaxed text-slate-500">
            No messages or call notes logged yet. Paste any recruiter email or
            LinkedIn thread so you never dig through inboxes before an
            interview.
          </p>
        ) : (
          activityLog.map((entry) => {
            const expanded = Boolean(expandedEntries[entry.id]);
            const threadCopyKey = `thread-${entry.id}`;
            const isThreadCopied = copiedId === threadCopyKey;
            return (
              <article
                key={entry.id}
                className="rounded-xl border border-slate-200/80 bg-slate-50/75 p-3 text-xs transition hover:border-slate-300/80 hover:bg-slate-50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${CHANNEL_BADGE_CLASSES[entry.channel]}`}
                      >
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
                    <p className="mt-1.5 leading-relaxed font-medium text-slate-900">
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
                        className="inline-flex h-6 items-center gap-0.5 rounded-md border border-blue-200/70 bg-white px-2 text-[10px] font-semibold text-[#1D4ED8] hover:bg-blue-50"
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
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      title="Delete entry"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {entry.rawContent && expanded && (
                  <div className="mt-2.5 overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-2.5 py-1">
                      <span className="text-[10px] font-semibold text-slate-500">
                        Saved Thread / Notes
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(threadCopyKey, entry.rawContent!)
                        }
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                          isThreadCopied
                            ? "border-teal-300 bg-teal-50 text-[#0F766E]"
                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                        }`}
                      >
                        {isThreadCopied ? "Copied ✓" : "Copy"}
                      </button>
                    </div>
                    <pre className="max-h-48 overflow-y-auto p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-700">
                      {entry.rawContent}
                    </pre>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );

  const timeline = getEffectiveStatusHistory(workspace);
  const timelineCard = (
    <section
      className={`studio-card rounded-2xl ${cardPadding} ${
        sections === "all" ? "lg:col-span-2" : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
            <Clock className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-display text-sm font-bold text-slate-900">
            Step &amp; Change Timeline
          </h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600 tabular-nums">
            {timeline.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 tabular-nums">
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
            <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 font-semibold text-[#0F766E]">
              Applied: {formatTimestampShort(workspace.appliedAt)}
            </span>
          )}
        </div>
      </div>

      <ol className="relative mt-3.5 max-h-52 space-y-1.5 overflow-y-auto pr-1 text-xs">
        {timeline.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/75 px-3 py-2"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  TIMELINE_DOT_CLASSES[item.type] || "bg-[#1D4ED8]"
                }`}
              />
              <span className="font-semibold text-slate-800">{item.label}</span>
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
    </section>
  );

  if (sections === "relationship") {
    return relationshipCard;
  }

  if (sections === "journal_and_timeline") {
    return (
      <div className="space-y-5">
        {journalCard}
        {timelineCard}
      </div>
    );
  }

  return (
    <div
      className={
        compact ? "grid gap-4 lg:grid-cols-2" : "grid gap-6 lg:grid-cols-2"
      }
    >
      {relationshipCard}
      {journalCard}
      {timelineCard}
    </div>
  );
}

