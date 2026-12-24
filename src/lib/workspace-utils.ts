import type {
  ActivityChannel,
  ApplicationWorkspace,
  MasterResume,
  RelationshipWarmth,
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
      const dateStr = entry.date.slice(0, 10);
      const rawSnippet = entry.rawContent?.trim()
        ? `\n    Pasted content: ${entry.rawContent.trim().slice(0, 900)}`
        : "";
      return `  - [${dateStr} · ${ACTIVITY_CHANNEL_LABELS[entry.channel]}${
        entry.contactName ? ` w/ ${entry.contactName}` : ""
      }] ${entry.summary}${rawSnippet}`;
    });
    parts.push(`Communication & Activity Journal (${log.length} entries):\n${recent.join("\n")}`);
  }

  return parts.join("\n\n");
}
