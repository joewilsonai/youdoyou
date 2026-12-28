import type {
  ActivityChannel,
  ApplicationWorkspace,
  MasterResume,
  RelationshipWarmth,
  StatusHistoryEntry,
  StatusHistoryEventType,
  TrackerStatus,
  VerdictLevel,
} from "./types";

/**
 * Deterministic, SSR-safe FNV-1a fingerprint of the candidate's Master Resume
 * + live YouDoYouCanvas notes. Used to detect when a job's evaluation or
 * tailored resume is stale after the candidate adds new verified proof.
 */
export function computeMasterFingerprint(
  master: MasterResume,
  liveBoardNotes: string[] = []
): string {
  const payload = JSON.stringify({
    headline: master.headline,
    summary: master.summary,
    targetRoles: master.targetRoles,
    coreCompetencies: master.coreCompetencies,
    experience: master.experience.map((e) => ({
      company: e.company,
      role: e.role,
      dates: e.dates,
      bullets: e.bullets,
    })),
    projects: master.projects.map((p) => ({
      name: p.name,
      summary: p.summary,
      tech: p.tech,
    })),
    education: master.education,
    certifications: master.certifications,
    notes: liveBoardNotes.map((n) => n.trim()).filter(Boolean),
  });

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

export const WARMTH_META: Record<
  RelationshipWarmth,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    darkBadgeClass: string;
    nudge: string;
    isWarm: boolean;
  }
> = {
  cold: {
    label: "Cold Application",
    shortLabel: "Cold",
    badgeClass: "border-slate-200 bg-slate-50 text-slate-600",
    darkBadgeClass: "border-slate-500/40 bg-slate-500/15 text-slate-300",
    nudge: "No inside contact logged yet—apply via the direct company URL or check LinkedIn for 1st/2nd-degree connections first.",
    isWarm: false,
  },
  warm_contact: {
    label: "Warm Contact Inside",
    shortLabel: "Warm Contact",
    badgeClass: "border-amber-300 bg-amber-50 text-amber-800",
    darkBadgeClass: "border-amber-400/45 bg-amber-500/20 text-amber-200",
    nudge: "You know someone inside—message them before submitting cold so you don't get stuck in the general pile.",
    isWarm: true,
  },
  referral_requested: {
    label: "Referral Requested",
    shortLabel: "Referral Asked",
    badgeClass: "border-blue-300 bg-blue-50 text-[#1D4ED8]",
    darkBadgeClass: "border-blue-400/45 bg-blue-500/20 text-blue-200",
    nudge: "Hold off on cold-submitting if their ATS requires applying through your contact's referral link.",
    isWarm: true,
  },
  referral_submitted: {
    label: "Referral Submitted",
    shortLabel: "Referred",
    badgeClass: "border-teal-300 bg-teal-50 text-[#0F766E]",
    darkBadgeClass: "border-teal-400/45 bg-teal-500/20 text-teal-200",
    nudge: "Referral is in! Track recruiter follow-ups and paste emails/DMs in the journal below.",
    isWarm: true,
  },
  recruiter_active: {
    label: "Recruiter Active",
    shortLabel: "Recruiter Active",
    badgeClass: "border-cyan-300 bg-cyan-50 text-cyan-800",
    darkBadgeClass: "border-cyan-400/45 bg-cyan-500/20 text-cyan-200",
    nudge: "Recruiter is engaged—log every call note, comp range mentioned, and email thread below.",
    isWarm: true,
  },
  hiring_manager_direct: {
    label: "Hiring Manager Direct",
    shortLabel: "HM Direct",
    badgeClass: "border-emerald-300 bg-emerald-50 text-emerald-800",
    darkBadgeClass: "border-emerald-400/45 bg-emerald-500/20 text-emerald-200",
    nudge: "Direct line to the decision-maker—tailor tightly around their team's pain points and keep every touchpoint logged.",
    isWarm: true,
  },
};

export const ACTIVITY_CHANNEL_LABELS: Record<ActivityChannel, string> = {
  email: "Email Thread",
  linkedin_dm: "LinkedIn DM",
  recruiter_call: "Recruiter Call",
  interview: "Interview Note",
  referral: "Referral Update",
  note: "Note",
};

export function hasWarmRelationship(ws: ApplicationWorkspace): boolean {
  const warmth = ws.relationship?.warmth || "cold";
  return (
    WARMTH_META[warmth].isWarm || (ws.relationship?.contacts?.length || 0) > 0
  );
}

/**
 * Formats a job's Relationship & Warm Intro contacts + recent Communication Journal
 * entries so Real-Talk Liz can coach the user on follow-ups, recruiter emails, and referrals.
 */
export function formatRelationshipAndJournalForLiz(
  ws: ApplicationWorkspace
): string {
  const parts: string[] = [];
  const rel = ws.relationship;
  if (rel && (rel.warmth !== "cold" || rel.contacts.length > 0 || rel.routingNote)) {
    const contactLines = rel.contacts.map(
      (c) =>
        `  - ${c.name}${c.role ? ` (${c.role})` : ""}${
          c.isRecruiter ? " [Recruiter]" : ""
        } · ${c.relationship || "Contact"}${c.email ? ` · ${c.email}` : ""}`
    );
    parts.push(
      `Relationship & Warm Intro: ${WARMTH_META[rel.warmth].label}${
        rel.routingNote ? ` — Note: ${rel.routingNote}` : ""
      }${contactLines.length > 0 ? `\n${contactLines.join("\n")}` : ""}`
    );
  }

  const log = ws.activityLog || [];
  if (log.length > 0) {
    const recent = log.slice(0, 5).map((entry) => {
      const dateStr = entry.date.slice(0, 16).replace("T", " ");
      const rawSnippet = entry.rawContent?.trim()
        ? `\n    Pasted content: ${entry.rawContent.trim().slice(0, 900)}`
        : "";
      return `  - [${dateStr} · ${ACTIVITY_CHANNEL_LABELS[entry.channel]}${
        entry.contactName ? ` w/ ${entry.contactName}` : ""
      }] ${entry.summary}${rawSnippet}`;
    });
    parts.push(`Communication & Activity Journal (${log.length} entries):\n${recent.join("\n")}`);
  }

  const history = getEffectiveStatusHistory(ws);
  if (history.length > 0) {
    const recentSteps = history
      .slice(0, 6)
      .map((h) => `  - ${h.timestamp.slice(0, 16).replace("T", " ")} UTC: ${h.label}`);
    parts.push(`Step Timeline:\n${recentSteps.join("\n")}`);
  }

  return parts.join("\n\n");
}

export const TRACKER_STATUS_LABELS: Record<TrackerStatus, string> = {
  evaluated: "Evaluated",
  shortlisted: "Shortlisted",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  no_answer: "No answer",
  skipped: "Skipped",
};

const MAX_HISTORY_ENTRIES = 60;

export function appendStatusHistory(
  existing: StatusHistoryEntry[] | undefined,
  entry: {
    type: StatusHistoryEventType;
    label: string;
    detail?: string;
    timestamp?: string;
  },
  coalesceWindowMs = 0
): StatusHistoryEntry[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  const ts = entry.timestamp || new Date().toISOString();

  // Optional coalescing (e.g. live resume edits within 5 minutes update the latest timestamp cleanly instead of spamming)
  if (coalesceWindowMs > 0 && list.length > 0 && list[0].type === entry.type) {
    const prevMs = Date.parse(list[0].timestamp);
    const nextMs = Date.parse(ts);
    if (
      Number.isFinite(prevMs) &&
      Number.isFinite(nextMs) &&
      Math.abs(nextMs - prevMs) <= coalesceWindowMs
    ) {
      list[0] = {
        ...list[0],
        label: entry.label,
        detail: entry.detail ?? list[0].detail,
        timestamp: ts,
      };
      return list;
    }
  }

  const nextEntry: StatusHistoryEntry = {
    id: `hist-${Date.now()}-${list.length}`,
    type: entry.type,
    label: entry.label,
    timestamp: ts,
    detail: entry.detail,
  };
  return [nextEntry, ...list].slice(0, MAX_HISTORY_ENTRIES);
}

/**
 * Automatically diffs previous vs next ApplicationWorkspace on any update and records
 * timestamped milestones (status changes, appliedAt, warmth changes, contacts, comms,
 * direct apply link found, live resume edits) without requiring manual logging.
 */
export function recordWorkspaceChange(
  prev: ApplicationWorkspace | undefined,
  next: ApplicationWorkspace
): ApplicationWorkspace {
  const now = next.updatedAt || new Date().toISOString();
  if (!prev) {
    return {
      ...next,
      createdAt: next.createdAt || next.job.fetchedAt || now,
      appliedAt:
        next.appliedAt || (next.trackerStatus === "applied" ? now : undefined),
    };
  }

  let history = Array.isArray(next.statusHistory)
    ? [...next.statusHistory]
    : Array.isArray(prev.statusHistory)
    ? [...prev.statusHistory]
    : [];

  // Seed an initial evaluated milestone for legacy workspaces that predate statusHistory
  if (history.length === 0) {
    history = [
      {
        id: `hist-seed-${prev.id}`,
        type: "evaluated",
        label: `Evaluated ${prev.evaluation.overallScore.toFixed(1)}/5`,
        timestamp: prev.createdAt || prev.job.fetchedAt || prev.updatedAt || now,
      },
    ];
  }

  let appliedAt = next.appliedAt || prev.appliedAt;

  // 1. Pipeline status transition
  if (prev.trackerStatus !== next.trackerStatus) {
    const fromLabel = TRACKER_STATUS_LABELS[prev.trackerStatus] || prev.trackerStatus;
    const toLabel = TRACKER_STATUS_LABELS[next.trackerStatus] || next.trackerStatus;
    history = appendStatusHistory(history, {
      type: "status_change",
      label: `Status: ${fromLabel} → ${toLabel}`,
      timestamp: now,
    });
    if (next.trackerStatus === "applied") {
      appliedAt = now;
    }
  }

  // 2. Direct apply link discovered/updated
  if (
    next.job.directApplyUrl &&
    next.job.directApplyUrl !== prev.job.directApplyUrl
  ) {
    let host = next.job.directApplyUrl;
    try {
      host = new URL(next.job.directApplyUrl).hostname.replace(/^www\./i, "");
    } catch {
      // keep raw
    }
    history = appendStatusHistory(history, {
      type: "direct_link_found",
      label: `Direct apply link saved (${host})`,
      timestamp: now,
    });
  }

  // 3. Relationship warmth transition
  const prevWarmth = prev.relationship?.warmth || "cold";
  const nextWarmth = next.relationship?.warmth || "cold";
  if (prevWarmth !== nextWarmth) {
    history = appendStatusHistory(history, {
      type: "warmth_change",
      label: `Warmth: ${WARMTH_META[prevWarmth].shortLabel} → ${WARMTH_META[nextWarmth].shortLabel}`,
      timestamp: now,
    });
  }

  // 4. New inside contact added
  const prevContacts = prev.relationship?.contacts || [];
  const nextContacts = next.relationship?.contacts || [];
  if (nextContacts.length > prevContacts.length) {
    const prevIds = new Set(prevContacts.map((c) => c.id));
    const added = nextContacts.filter((c) => !prevIds.has(c.id));
    for (const c of added) {
      history = appendStatusHistory(history, {
        type: "contact_added",
        label: `Added contact: ${c.name}${c.role ? ` (${c.role})` : ""}`,
        timestamp: now,
      });
    }
  }

  // 5. New communication journal entry logged
  const prevLog = prev.activityLog || [];
  const nextLog = next.activityLog || [];
  if (nextLog.length > prevLog.length) {
    const prevIds = new Set(prevLog.map((e) => e.id));
    const added = nextLog.filter((e) => !prevIds.has(e.id));
    for (const entry of added) {
      history = appendStatusHistory(history, {
        type: "comms_logged",
        label: `Logged ${ACTIVITY_CHANNEL_LABELS[entry.channel]}: ${entry.summary.slice(0, 70)}`,
        timestamp: entry.date || now,
      });
    }
  }

  // 6. Live tailored resume edit (coalesced within 5 minutes so typing stays crisp)
  if (
    prev.tailored !== next.tailored &&
    prev.lastRefreshedAt === next.lastRefreshedAt
  ) {
    const prevJson = JSON.stringify({
      headline: prev.tailored.headline,
      summary: prev.tailored.summary,
      coreCompetencies: prev.tailored.coreCompetencies,
      experience: prev.tailored.experience,
      projects: prev.tailored.projects,
    });
    const nextJson = JSON.stringify({
      headline: next.tailored.headline,
      summary: next.tailored.summary,
      coreCompetencies: next.tailored.coreCompetencies,
      experience: next.tailored.experience,
      projects: next.tailored.projects,
    });
    if (prevJson !== nextJson) {
      history = appendStatusHistory(
        history,
        {
          type: "resume_edited",
          label: "Edited tailored resume live",
          timestamp: now,
        },
        5 * 60 * 1000
      );
    }
  }

  return {
    ...next,
    createdAt: next.createdAt || prev.createdAt || prev.job.fetchedAt || now,
    appliedAt,
    statusHistory: history,
  };
}

/**
 * Returns the job's chronological milestone list (newest first), gracefully synthesizing
 * baseline milestones for older workspaces saved before statusHistory existed.
 */
export function getEffectiveStatusHistory(
  ws: ApplicationWorkspace
): StatusHistoryEntry[] {
  if (Array.isArray(ws.statusHistory) && ws.statusHistory.length > 0) {
    return ws.statusHistory;
  }
  const fallback: StatusHistoryEntry[] = [];
  if (ws.appliedAt) {
    fallback.push({
      id: `fallback-applied-${ws.id}`,
      type: "status_change",
      label: "Marked Applied",
      timestamp: ws.appliedAt,
    });
  }
  if (ws.lastRefreshedAt) {
    fallback.push({
      id: `fallback-refreshed-${ws.id}`,
      type: "rescored",
      label: `Refreshed (${ws.evaluation.overallScore.toFixed(1)}/5)`,
      timestamp: ws.lastRefreshedAt,
    });
  }
  fallback.push({
    id: `fallback-eval-${ws.id}`,
    type: "evaluated",
    label: `Evaluated ${ws.evaluation.overallScore.toFixed(1)}/5 (${ws.evaluation.verdict.replaceAll("_", " ")})`,
    timestamp: ws.createdAt || ws.job.fetchedAt || ws.updatedAt,
  });
  return fallback.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

const fitLabels: Record<VerdictLevel, string> = {
  review: "Review the fit",
  strong_apply: "Strong fit",
  apply_tailored: "Worth a shot",
  stretch: "It’s a stretch",
  skip: "Probably skip it",
};

/** Prefer the saved verdict. Closed postings and employer warnings take precedence. */
export function jobFitLabel({ job, evaluation, imported }: Pick<ApplicationWorkspace, "job" | "evaluation" | "imported">): string {
  if (job.livenessStatus === "closed") return "Likely closed";
  if (imported?.score === null) return "Unscored";
  const risk = evaluation.blockG_legitimacy;
  if (risk?.trustLevel === "high_risk" || risk?.promptInjectionDetected) return "Check the employer first";
  return needsFitReview(evaluation) ? fitLabels.review : fitLabels[evaluation.verdict] ?? fitLabels.review;
}

/** Only for averages and file previews, which have no saved verdict. */
export function fitBand(score: number): string {
  return score >= 4 ? "Strong fit" : score >= 3.3 ? "Good fit" : score >= 2.6 ? "Stretch" : "Low fit";
}

/** Old timeline entries include scores. Keep the original records for file exports. */
export function visibleStatusHistory(ws: ApplicationWorkspace): StatusHistoryEntry[] {
  return getEffectiveStatusHistory(ws).map(entry => {
    if (entry.type !== "evaluated" && entry.type !== "rescored") return entry;
    const numeric = /\d(?:\.\d+)?\s*(?:\/|out of)\s*5\b/i;
    if (!numeric.test(entry.label) && !numeric.test(entry.detail ?? "")) return entry;
    return {
      ...entry,
      label: entry.type === "rescored" ? "Updated job fit" : "Checked job fit",
      detail: numeric.test(entry.detail ?? "") ? undefined : entry.detail,
    };
  });
}

// Older model reports could inherit a strong estimate with no weighted
// criteria. Keep them out of ratings and auto-actions until re-evaluated.
export function needsFitReview(evaluation: ApplicationWorkspace["evaluation"]) {
  return evaluation.verdict === "review" || (evaluation.fitModel?.version === 1 &&
    (!Array.isArray(evaluation.blockB_matches) ||
      !evaluation.blockB_matches.some(m => m?.requirement && (m.severity === "medium" || m.severity === "high"))));
}

/** Exclude imported jobs without a score and incomplete reviews. */
export function hasFitScore(ws: ApplicationWorkspace): boolean {
  return (!ws.imported || ws.imported.score !== null) && !needsFitReview(ws.evaluation);
}

export function formatFitScore(ws: ApplicationWorkspace, missing = "—"): string {
  return hasFitScore(ws) ? ws.evaluation.overallScore.toFixed(1) : missing;
}

export function formatTimestampShort(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatTimestampFull(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
