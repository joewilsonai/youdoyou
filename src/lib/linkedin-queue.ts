import { extractSalary, isMissingFact } from "./job-facts";
import type { LinkedInCapturedContact, SavedLinkedInJob } from "./types";

/**
 * Saved LinkedIn jobs live in the user's account, one row per job in
 * `youdoyou_workspaces`. Their row ids start with this prefix, so they are never
 * read as scored workspaces and never removed when workspaces are saved.
 */
export const LINKEDIN_ROW_PREFIX = "__linkedin__:";
export const LIZ_MEMORY_ROW_ID = "__liz_memory__";

export const MAX_JOBS_PER_SYNC = 100;

export function isReservedRowId(id: string): boolean {
  return id === LIZ_MEMORY_ROW_ID || id.startsWith(LINKEDIN_ROW_PREFIX);
}

export function linkedInJobKey(
  job: Pick<SavedLinkedInJob, "linkedinJobId" | "company" | "title">
): string {
  if (job.linkedinJobId) return `li:${job.linkedinJobId}`;
  return `txt:${job.company.trim().toLowerCase()}::${job.title.trim().toLowerCase()}`;
}

// Encoded, because a title can hold quotes and commas that break a database filter.
export function linkedInRowId(key: string): string {
  return `${LINKEDIN_ROW_PREFIX}${encodeURIComponent(key)}`;
}

export function mergeLinkedInQueues(
  existing: SavedLinkedInJob[],
  incoming: SavedLinkedInJob[]
): SavedLinkedInJob[] {
  const byKey = new Map<string, SavedLinkedInJob>();
  for (const item of existing) {
    byKey.set(linkedInJobKey(item), item);
  }
  for (const item of incoming) {
    const key = linkedInJobKey(item);
    const prev = byKey.get(key);
    if (prev) {
      const prevContacts = prev.contacts || [];
      const nextContacts = item.contacts || [];
      byKey.set(key, {
        ...prev,
        ...item,
        id: prev.id || item.id,
        location: isMissingFact(item.location) ? prev.location : item.location,
        salaryRange: isMissingFact(item.salaryRange)
          ? prev.salaryRange
          : item.salaryRange,
        rawText:
          item.rawText.length >= prev.rawText.length ? item.rawText : prev.rawText,
        contacts:
          nextContacts.length >= prevContacts.length ? nextContacts : prevContacts,
        connectionsCount: Math.max(
          prev.connectionsCount || 0,
          item.connectionsCount || 0
        ) || undefined,
        alumniCount: Math.max(
          prev.alumniCount || 0,
          item.alumniCount || 0
        ) || undefined,
        connectionsSummary: item.connectionsSummary || prev.connectionsSummary,
        evaluatedWorkspaceId:
          prev.evaluatedWorkspaceId || item.evaluatedWorkspaceId,
        importedAt: prev.importedAt || item.importedAt,
      });
    } else {
      byKey.set(key, item);
    }
  }
  return Array.from(byKey.values()).sort((a, b) =>
    (b.savedAt || "").localeCompare(a.savedAt || "")
  );
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

function sanitizeContact(raw: unknown): LinkedInCapturedContact | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const name = text(c.name, 120);
  if (!name) return null;
  const contact: LinkedInCapturedContact = {
    name,
    role: text(c.role, 200),
    relationship: text(c.relationship, 200),
  };
  const linkedinUrl = text(c.linkedinUrl, 300);
  if (/^https?:\/\//i.test(linkedinUrl)) contact.linkedinUrl = linkedinUrl;
  const degree = text(c.degree, 20);
  if (degree) contact.degree = degree;
  if (c.isRecruiter === true) contact.isRecruiter = true;
  return contact;
}

/** Pay from the description when LinkedIn's own pay field had nothing. */
export function withPay(job: SavedLinkedInJob): SavedLinkedInJob {
  if (!isMissingFact(job.salaryRange)) return job;
  const found = extractSalary(job.rawText);
  return found ? { ...job, salaryRange: found } : job;
}

/** Returns null when there is nothing worth keeping (no title and no company). */
export function sanitizeSavedJob(
  raw: unknown,
  now: string
): SavedLinkedInJob | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = text(r.title, 200);
  const company = text(r.company, 140);
  const linkedinJobId = text(r.linkedinJobId, 60);
  if (!title && !company) return null;

  const url = text(r.url, 600);
  const job: SavedLinkedInJob = {
    id: text(r.id, 200) || `li-${linkedinJobId || `${company}-${title}`}`,
    title: title || "LinkedIn Role",
    company: company || "Company",
    location: text(r.location, 140) || "See posting",
    salaryRange: text(r.salaryRange, 100) || "Not listed",
    url: /^https?:\/\//i.test(url) ? url : "",
    rawText: text(r.rawText, 18000),
    savedAt: text(r.savedAt, 40) || now,
    contacts: (Array.isArray(r.contacts) ? r.contacts : [])
      .slice(0, 25)
      .map(sanitizeContact)
      .filter((c): c is LinkedInCapturedContact => Boolean(c)),
  };
  if (linkedinJobId) job.linkedinJobId = linkedinJobId;
  const workplaceType = text(r.workplaceType, 40);
  if (workplaceType) job.workplaceType = workplaceType;
  const connectionsSummary = text(r.connectionsSummary, 280);
  if (connectionsSummary) job.connectionsSummary = connectionsSummary;
  const connectionsCount = count(r.connectionsCount);
  if (connectionsCount) job.connectionsCount = connectionsCount;
  const alumniCount = count(r.alumniCount);
  if (alumniCount) job.alumniCount = alumniCount;
  const importedAt = text(r.importedAt, 40);
  if (importedAt) job.importedAt = importedAt;
  const evaluatedWorkspaceId = text(r.evaluatedWorkspaceId, 200);
  if (evaluatedWorkspaceId) job.evaluatedWorkspaceId = evaluatedWorkspaceId;
  return withPay(job);
}
