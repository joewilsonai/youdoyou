import type {
  ApplicationWorkspace,
  JobContact,
  RelationshipWarmth,
  TrackerStatus,
  VerdictLevel,
} from "./types";
import { TRACKER_STATUS_LABELS, WARMTH_META } from "./workspace-utils";

/** One job read from an applications.md table, before the user confirms it. */
export interface TrackerImportRow {
  /** 1-based line in the file, so a problem can be found by eye. */
  line: number;
  company: string;
  title: string;
  /** ISO timestamp, or "" when the file has no readable date. */
  date: string;
  /** 1.0 - 5.0, or null when the file has no score. */
  score: number | null;
  status: TrackerStatus;
  /** The status exactly as the file has it. */
  statusText: string;
  /** False when the status word was not recognized and "evaluated" was assumed. */
  statusKnown: boolean;
  salaryRange: string;
  location: string;
  url?: string;
  warmth: RelationshipWarmth;
  contactNames: string[];
  notes: string;
}

export interface TrackerImportSkip {
  line: number;
  reason: string;
  text: string;
}

export interface TrackerImportResult {
  rows: TrackerImportRow[];
  skipped: TrackerImportSkip[];
  /** False when no table with company and role columns was found. */
  foundTable: boolean;
}

type Column =
  | "number"
  | "date"
  | "company"
  | "role"
  | "score"
  | "status"
  | "salary"
  | "location"
  | "url"
  | "warmth"
  | "via"
  | "notes"
  | "ignored";

const COLUMN_PATTERNS: Array<[Column, RegExp]> = [
  ["number", /^(#|no\.?|num|number|id)$/],
  ["date", /^(date|timestamp|applied|evaluated)\b/],
  ["company", /^(company|employer|empresa)\b/],
  ["role", /^(role|title|job title|position|job|puesto|rol)$/],
  ["score", /^(score|fit|rating)\b/],
  ["status", /^(status|state|stage|estado)$/],
  ["salary", /^(compensation|comp|salary|pay)\b/],
  ["location", /^location\b/],
  ["url", /^(url|link|job url|posting)$/],
  ["warmth", /^warmth\b/],
  ["via", /^via$/],
  ["notes", /^(notes?|comments?)$/],
];

// Keys are statuses the app may or may not have yet; statusFromText checks.
const STATUS_WORDS: Array<[string, RegExp]> = [
  ["no_answer", /^(no (answer|response|reply)|ghosted|sin respuesta)\b/],
  ["rejected", /^(reject(ed|ion)?|declined|rechazad[ao])\b/],
  [
    "skipped",
    /^(skip(ped)?|discarded|withdrawn|withdrew|closed|expired|descartad[ao]|no aplicar)\b/,
  ],
  ["offer", /^(offer(ed)?|accepted|hired|oferta)\b/],
  ["interviewing", /^(interview(ing|ed|s)?|entrevista)\b/],
  ["applied", /^(applied|submitted|sent|responded|response|aplicad[ao]|respondido)\b/],
  ["shortlisted", /^(shortlist(ed)?|saved)\b/],
  ["evaluated", /^(evaluated|scored|new|evaluada)\b/],
];

/** Splits a table line into cells, leaving escaped pipes inside their cell. */
function splitCells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return inner
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replaceAll("\\|", "|").trim());
}

function isDividerRow(cells: string[]): boolean {
  return cells.every((cell) => /^:?-+:?$/.test(cell));
}

function plainText(cell: string): string {
  return cell
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Cell text, or "" for the dashes and N/A people put in empty cells. */
function valueOf(cell: string | undefined): string {
  const text = plainText(cell || "");
  return /^([-–—?]*|n\/?a|none|tbd)$/i.test(text) ? "" : text;
}

/** Notes have no link of their own to open, so the address stays in the text. */
function spellOutLinks(cell: string | undefined): string | undefined {
  return cell?.replace(/\[([^\]]*)\]\((https?:[^)]*)\)/g, "$1 ($2)");
}

function linkIn(cell: string | undefined): string | undefined {
  return cell?.match(/https?:\/\/[^\s)>\]|]+/i)?.[0];
}

function columnsFromHeader(cells: string[]): Column[] | null {
  const seen = new Set<Column>();
  const columns = cells.map((cell): Column => {
    const name = plainText(cell).toLowerCase();
    const column = COLUMN_PATTERNS.find(([, re]) => re.test(name))?.[0];
    if (!column || seen.has(column)) return "ignored";
    seen.add(column);
    return column;
  });
  return seen.has("company") && seen.has("role") ? columns : null;
}

function isoDate(text: string): string {
  const parts = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (parts) {
    const [, y, m, d, hh, mm] = parts;
    const date = new Date(
      // Noon UTC keeps a date without a time on the same day in most time zones
      Date.UTC(+y, +m - 1, +d, hh ? +hh : 12, mm ? +mm : 0)
    );
    return date.getUTCMonth() === +m - 1 && date.getUTCDate() === +d
      ? date.toISOString()
      : "";
  }
  // "Dec 10, 2026" and the like; needs a year, or the parser would invent one
  if (!/\d{4}/.test(text)) return "";
  const ms = Date.parse(`${text} 12:00 UTC`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

function scoreFrom(text: string): number | null {
  const parts = text.match(/(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?/);
  if (!parts) return null;
  const outOf = parts[2] ? Number(parts[2]) : 5;
  const score = (Number(parts[1]) / outOf) * 5;
  if (!Number.isFinite(score) || score <= 0 || score > 5) return null;
  return Math.max(1, Math.round(score * 10) / 10);
}

function statusFromText(text: string): { status: TrackerStatus; known: boolean } {
  const word = text.toLowerCase().replaceAll("_", " ").replace(/^[^a-z]+/, "");
  const match = STATUS_WORDS.find(([, re]) => re.test(word))?.[0];
  if (!match) return { status: "evaluated", known: false };
  return {
    // A finished application must not look open while the app lacks its status
    status: match in TRACKER_STATUS_LABELS ? (match as TrackerStatus) : "skipped",
    known: true,
  };
}

/** Reads the "referral requested (Ana, Bo)" cell that our own export writes. */
function warmthFrom(text: string): {
  warmth: RelationshipWarmth;
  contactNames: string[];
} {
  const [, label = "", names = ""] = text.match(/^([^(]*)(?:\((.*)\))?$/) || [];
  const key = label.trim().toLowerCase().replaceAll(" ", "_");
  return {
    warmth: key in WARMTH_META ? (key as RelationshipWarmth) : "cold",
    contactNames: names.split(",").map(valueOf).filter(Boolean),
  };
}

/**
 * Reads the job tables in an applications.md. Columns are found by their header, so
 * the career-ops layout, this app's own export and hand-edited variants all work.
 */
export function parseApplicationsMarkdown(markdown: string): TrackerImportResult {
  const result: TrackerImportResult = { rows: [], skipped: [], foundTable: false };
  let columns: Column[] | null = null;

  markdown.split(/\r\n|\r|\n/).forEach((text, index) => {
    if (!/(?<!\\)\|/.test(text)) {
      columns = null;
      return;
    }
    let cells = splitCells(text);
    const header = columnsFromHeader(cells);
    if (header) {
      columns = header;
      result.foundTable = true;
      return;
    }
    if (!columns || isDividerRow(cells)) return;

    // An unescaped "|" in the last column (usually notes) splits it: join it back
    if (cells.length > columns.length) {
      const last = columns.length - 1;
      cells = [...cells.slice(0, last), cells.slice(last).join(" | ")];
    }
    const cellFor = (column: Column) => cells[columns!.indexOf(column)];
    const line = index + 1;
    const company = valueOf(cellFor("company"));
    const title = valueOf(cellFor("role"));
    if (!company || !title) {
      if (cells.some(valueOf)) {
        result.skipped.push({
          line,
          reason: company ? "No role" : title ? "No company" : "No company or role",
          text: text.trim().slice(0, 160),
        });
      }
      return;
    }

    const statusText = valueOf(cellFor("status"));
    const { status, known } = statusFromText(statusText);
    const via = valueOf(cellFor("via"));
    result.rows.push({
      line,
      company,
      title,
      date: isoDate(valueOf(cellFor("date"))),
      score: scoreFrom(valueOf(cellFor("score"))),
      status,
      statusText,
      statusKnown: known,
      salaryRange: valueOf(cellFor("salary")),
      location: valueOf(cellFor("location")),
      url:
        linkIn(cellFor("url")) ||
        linkIn(cellFor("role")) ||
        linkIn(cellFor("company")),
      ...warmthFrom(valueOf(cellFor("warmth"))),
      notes: [via && `Via ${via}`, valueOf(spellOutLinks(cellFor("notes")))]
        .filter(Boolean)
        .join(" · "),
    });
  });

  return result;
}

/** Same company and role, ignoring case, spacing and punctuation. */
export function trackerJobKey(company: string, title: string): string {
  const clean = (value: string) =>
    value
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}+#]+/gu, "");
  return `${clean(company)}|${clean(title)}`;
}

export type ImportConflict = "in_pipeline" | "repeated";

/** Which rows are already in the Pipeline or appear earlier in the same file. */
export function findImportConflicts(
  rows: TrackerImportRow[],
  workspaces: ApplicationWorkspace[]
): Array<ImportConflict | null> {
  const existing = new Set(
    workspaces.map((w) => trackerJobKey(w.job.company, w.job.title))
  );
  const seen = new Set<string>();
  return rows.map((row) => {
    const key = trackerJobKey(row.company, row.title);
    if (existing.has(key)) return "in_pipeline";
    if (seen.has(key)) return "repeated";
    seen.add(key);
    return null;
  });
}

function verdictFor(score: number | null): VerdictLevel {
  if (score === null) return "stretch";
  if (score >= 4.0) return "strong_apply";
  if (score >= 3.3) return "apply_tailored";
  return score >= 2.6 ? "stretch" : "skip";
}

const APPLIED_STATUSES = new Set<string>([
  "applied",
  "interviewing",
  "offer",
  "rejected",
  "no_answer",
]);

/**
 * Turns a confirmed row into a Pipeline job. It carries only what the file said: the
 * scorecard and tailored resume stay empty until the user scores the real posting.
 */
export function workspaceFromTrackerRow(
  row: TrackerImportRow,
  importedAt: string,
  index: number
): ApplicationWorkspace {
  const id = `ws-import-${Date.parse(importedAt)}-${index}`;
  const date = row.date || importedAt;
  const contacts: JobContact[] = row.contactNames.map((name, i) => ({
    id: `${id}-contact-${i}`,
    name,
    role: "",
    relationship: "Contact",
  }));

  return {
    id,
    isDemo: false,
    imported: { score: row.score, statusText: row.statusText },
    job: {
      id: `job-${id}`,
      title: row.title,
      company: row.company,
      location: row.location,
      salaryRange: row.salaryRange,
      url: row.url,
      sourceAts: "pasted",
      rawText: "",
      fetchedAt: date,
      livenessStatus: "unknown",
    },
    evaluation: {
      overallScore: row.score ?? 0,
      verdict: verdictFor(row.score),
      verdictHeadline: "Imported from applications.md",
      verdictSummary: "Not scored in YouDoYou yet.",
      applyThresholdMet: (row.score ?? 0) >= 3.3,
      axes: [],
      blockB_matches: [],
      blockC_gaps: [],
      blockD_compLevel: {
        targetLevel: "",
        candidateCalibration: "",
        compAssessment: "",
        titleSignal: "",
      },
      blockE_tailorPlan: {
        summaryAngle: "",
        keywordsToGround: [],
        bulletsToLeadWith: [],
        doNotClaim: [],
      },
      blockF_interview: {
        starStories: [],
        redFlagQuestionsToAsk: [],
        likelyPushback: [],
      },
      blockG_legitimacy: {
        trustLevel: "caution",
        signals: [],
        promptInjectionDetected: false,
      },
      blockH_application: {
        coverNote: "",
        outreachMessage: "",
        applicationQuestions: [],
      },
    },
    tailored: {
      headline: "",
      summary: "",
      coreCompetencies: [],
      experience: [],
      projects: [],
      diffs: [],
      integrityAudit: {
        fabricatedSkillsCount: 0,
        verifiedBulletCount: 0,
        reframedBulletCount: 0,
        unverifiedTermsFlagged: [],
        auditNote: "",
      },
    },
    trackerStatus: row.status,
    checklist: {
      reviewedScorecard: false,
      verifiedZeroFabrications: false,
      checkedAtsLint: false,
      reviewedCoverNote: false,
      readyToPressSubmitMyself: false,
    },
    notes: row.notes,
    createdAt: date,
    appliedAt: APPLIED_STATUSES.has(row.status) ? date : undefined,
    updatedAt: date,
    ...(row.warmth !== "cold" || contacts.length > 0
      ? { relationship: { warmth: row.warmth, contacts } }
      : {}),
    statusHistory: [
      {
        id: `hist-${id}`,
        type: "status_change",
        label: `${TRACKER_STATUS_LABELS[row.status]} (from applications.md)`,
        timestamp: date,
        detail: row.statusText
          ? `The file said "${row.statusText}"`
          : "The file had no status",
      },
    ],
  };
}

/** Puts a fresh evaluation in an imported job's place, keeping its Pipeline record. */
export function keepTrackerRecord(
  scored: ApplicationWorkspace,
  imported: ApplicationWorkspace
): ApplicationWorkspace {
  return {
    ...scored,
    id: imported.id,
    job: {
      ...scored.job,
      company: imported.job.company,
      title: imported.job.title,
      url: scored.job.url || imported.job.url,
    },
    trackerStatus:
      imported.trackerStatus === "evaluated"
        ? scored.trackerStatus
        : imported.trackerStatus,
    notes: imported.notes,
    createdAt: imported.createdAt,
    appliedAt: imported.appliedAt,
    relationship: imported.relationship ?? scored.relationship,
    activityLog: imported.activityLog,
    statusHistory: [
      ...(scored.statusHistory || []),
      ...(imported.statusHistory || []),
    ],
  };
}
