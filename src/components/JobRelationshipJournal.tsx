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

const CHANNEL_BADGE_CLASSES: Record<ActivityChannel, string> = {
  email: "border-tone-info-border bg-tone-info-bg text-tone-info-ink",
  linkedin_dm: "border-tone-info-border bg-tone-info-bg text-tone-info-ink",
  recruiter_call: "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink",
  interview: "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink",
  referral: "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink",
  note: "border-hairline bg-surface-well text-ink-2",
};

const TIMELINE_DOT_CLASSES: Record<StatusHistoryEventType, string> = {
  evaluated: "bg-ink-3",
  status_change: "bg-tone-pass-solid",
  rescored: "bg-tone-info-solid",
  resume_rewritten: "bg-tone-info-solid",
  resume_edited: "bg-tone-info-ink",
  direct_link_found: "bg-tone-pass-solid",
  warmth_change: "bg-tone-warn-solid",
  contact_added: "bg-tone-pass-ink",
  comms_logged: "bg-tone-info-solid",
};

const INPUT_CLASS =
  "h-9 w-full min-w-0 rounded-[10px] border border-hairline bg-surface-input px-3 text-xs text-ink-1 placeholder:text-ink-3 transition-colors focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg";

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
    <section className={`studio-card min-w-0 rounded-[18px] ${cardPadding}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink">
            <Users className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-display text-sm font-bold text-ink-1">
            Warm Intro &amp; Inside Contacts
          </h3>
        </div>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${WARMTH_BADGE_CLASSES[relationship.warmth]}`}
        >
          {warmthMeta.label}
        </span>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-ink-2">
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
              className={`h-7 rounded-[10px] border px-2.5 text-[11px] font-semibold transition-colors ${
                active
                  ? "border-tone-info-border bg-surface-selected text-tone-info-ink"
                  : "border-hairline bg-surface-well text-ink-2 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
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
          className={INPUT_CLASS}
        />
      </div>

      {/* Contacts list */}
      <div className="mt-4 space-y-2.5 border-t border-hairline pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold tracking-wide text-ink-3 uppercase tabular-nums">
            Inside Contacts &amp; Recruiters ({relationship.contacts.length})
          </span>
          <button
            type="button"
            onClick={() => setAddingContact((v) => !v)}
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-[10px] border px-2.5 text-[11px] font-semibold transition-colors ${
              addingContact
                ? "border-hairline-strong bg-surface-elevated text-ink-1 hover:bg-surface-hover"
                : "border-hairline bg-surface-well text-ink-1 hover:border-hairline-strong hover:bg-surface-hover"
            }`}
          >
            <UserPlus className="h-3 w-3" />
            {addingContact ? "Cancel" : "Add Contact"}
          </button>
        </div>

        {addingContact && (
          <form
            onSubmit={handleAddContact}
            className="space-y-2.5 rounded-xl border border-tone-info-border bg-tone-info-bg p-3 text-xs"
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
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-ink-2">
                  <input
                    type="checkbox"
                    checked={contactIsRecruiter}
                    onChange={(e) => setContactIsRecruiter(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-hairline-strong bg-surface-input accent-[var(--tone-info-solid)] focus:ring-2 focus:ring-tone-info-bg"
                  />
                  Recruiter
                </label>
              </div>
              <button
                type="submit"
                className="ydy-tint-btn h-8 rounded-[10px] px-3.5 text-[11px] font-semibold transition-colors"
              >
                Save Contact
              </button>
            </div>
          </form>
        )}

        {relationship.contacts.length === 0 && !addingContact ? (
          <p className="rounded-xl border border-dashed border-hairline bg-surface-well px-3.5 py-3 text-xs leading-relaxed text-ink-3">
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
                  className="flex items-start justify-between gap-2.5 rounded-xl border border-hairline bg-surface-well px-3.5 py-2.5 text-xs transition-colors hover:border-hairline-strong hover:bg-surface-hover"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-ink-1">{c.name}</span>
                      {c.role && (
                        <span className="text-ink-2">· {c.role}</span>
                      )}
                      {c.isRecruiter && (
                        <span className="rounded-full border border-tone-info-border bg-tone-info-bg px-2 py-0.5 text-[10px] font-bold text-tone-info-ink">
                          Recruiter
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-ink-3">
                      <span className="font-medium text-ink-2">
                        {c.relationship}
                      </span>
                      {c.email && (
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <a
                            href={`mailto:${c.email}`}
                            className="inline-flex items-center gap-1 truncate font-medium text-tone-info-ink hover:underline"
                          >
                            <Mail className="h-3 w-3 shrink-0" />
                            <span className="truncate">{c.email}</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleCopy(emailCopyKey, c.email!)}
                            title="Copy email address"
                            className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                              isEmailCopied
                                ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                                : "border-hairline bg-surface-panel text-ink-2 hover:border-hairline-strong hover:text-ink-1"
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
                          className="inline-flex items-center gap-0.5 font-medium text-tone-info-ink hover:underline"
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
                    className="shrink-0 rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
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
    <section className={`studio-card min-w-0 rounded-[18px] ${cardPadding}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-tone-info-border bg-tone-info-bg text-tone-info-ink">
            <MessageSquareText className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-display text-sm font-bold text-ink-1">
            Communication Journal
          </h3>
          <span className="rounded-full border border-hairline bg-surface-well px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 tabular-nums">
            {activityLog.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setAddingEntry((v) => !v)}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[11px] font-semibold transition-colors ${
            addingEntry
              ? "border border-hairline-strong bg-surface-elevated text-ink-1 hover:bg-surface-hover"
              : "ydy-tint-btn"
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          {addingEntry ? "Cancel" : "Log Email / DM / Note"}
        </button>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-ink-2">
        Paste email threads, LinkedIn DMs, recruiter screen notes, or comp
        details here—Real-Talk Liz sees them automatically when coaching you on
        this role.
      </p>

      {addingEntry && (
        <form
          onSubmit={handleAddActivity}
          className="mt-3 space-y-2.5 rounded-xl border border-tone-info-border bg-tone-info-bg p-3 text-xs"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              value={entryChannel}
              onChange={(e) =>
                setEntryChannel(e.target.value as ActivityChannel)
              }
              className="h-9 w-full min-w-0 rounded-[10px] border border-hairline bg-surface-input px-3 text-xs font-medium text-ink-1 transition-colors focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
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
            className="w-full resize-y rounded-[10px] border border-hairline bg-surface-input p-2.5 font-mono text-[11px] leading-relaxed text-ink-1 placeholder:font-sans placeholder:text-ink-3 transition-colors focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="ydy-tint-btn h-8 rounded-[10px] px-3.5 text-[11px] font-semibold transition-colors"
            >
              Save to Journal
            </button>
          </div>
        </form>
      )}

      <div className="mt-3.5 max-h-80 space-y-2 overflow-y-auto pr-0.5">
        {activityLog.length === 0 && !addingEntry ? (
          <p className="rounded-xl border border-dashed border-hairline bg-surface-well px-3.5 py-3 text-xs leading-relaxed text-ink-3">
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
                className="rounded-xl border border-hairline bg-surface-well p-3 text-xs transition-colors hover:border-hairline-strong hover:bg-surface-hover"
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
                        <span className="font-semibold text-ink-1">
                          {entry.contactName}
                        </span>
                      )}
                      <span
                        className="text-[10px] text-ink-3 tabular-nums"
                        title={formatTimestampFull(entry.date)}
                      >
                        {formatTimestampShort(entry.date)}
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed font-medium text-ink-1">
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
                        className="inline-flex h-6 items-center gap-0.5 rounded-[8px] border border-tone-info-border bg-tone-info-bg px-2 text-[10px] font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover"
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
                      className="rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-tone-stop-bg hover:text-tone-stop-ink"
                      title="Delete entry"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {entry.rawContent && expanded && (
                  <div className="mt-2.5 overflow-hidden rounded-xl border border-hairline bg-surface-panel">
                    <div className="flex items-center justify-between border-b border-hairline bg-surface-well px-2.5 py-1">
                      <span className="text-[10px] font-semibold text-ink-3">
                        Saved Thread / Notes
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(threadCopyKey, entry.rawContent!)
                        }
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          isThreadCopied
                            ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink"
                            : "border-hairline bg-surface-panel text-ink-2 hover:border-hairline-strong hover:text-ink-1"
                        }`}
                      >
                        {isThreadCopied ? "Copied ✓" : "Copy"}
                      </button>
                    </div>
                    <pre className="max-h-48 overflow-y-auto p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2">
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
      className={`studio-card min-w-0 rounded-[18px] ${cardPadding} ${
        sections === "all" ? "lg:col-span-2" : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-hairline bg-surface-well text-ink-2">
            <Clock className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-display text-sm font-bold text-ink-1">
            Step &amp; Change Timeline
          </h3>
          <span className="rounded-full border border-hairline bg-surface-well px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 tabular-nums">
            {timeline.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-ink-3 tabular-nums">
          <span>
            Evaluated:{" "}
            <strong className="text-ink-1">
              {formatTimestampShort(
                workspace.createdAt ||
                  workspace.job.fetchedAt ||
                  workspace.updatedAt
              )}
            </strong>
          </span>
          {workspace.appliedAt && (
            <span className="rounded-full border border-tone-pass-border bg-tone-pass-bg px-2 py-0.5 font-semibold text-tone-pass-ink">
              Applied: {formatTimestampShort(workspace.appliedAt)}
            </span>
          )}
        </div>
      </div>

      <ol className="relative mt-3.5 max-h-52 space-y-1.5 overflow-y-auto pr-1 text-xs">
        {timeline.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-hairline bg-surface-well px-3 py-2"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  TIMELINE_DOT_CLASSES[item.type] || "bg-tone-info-solid"
                }`}
              />
              <span className="font-semibold text-ink-1">{item.label}</span>
              {item.detail && (
                <span className="truncate text-[11px] text-ink-3">
                  — {item.detail}
                </span>
              )}
            </div>
            <span
              className="shrink-0 font-mono text-[10px] text-ink-3 tabular-nums"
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
      <div className="min-w-0 space-y-5">
        {journalCard}
        {timelineCard}
      </div>
    );
  }

  return (
    <div
      className={
        compact
          ? "grid min-w-0 gap-4 lg:grid-cols-2"
          : "grid min-w-0 gap-6 lg:grid-cols-2"
      }
    >
      {relationshipCard}
      {journalCard}
      {timelineCard}
    </div>
  );
}

