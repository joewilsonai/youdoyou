import type {
  ByokProvider, EvaluationReport, JobPosting, MasterResume, ReasoningEffort,
  TailoredResumeResult,
} from "./types";

export type RunOptions = {
  mode?: "free_hosted" | "byok";
  provider?: ByokProvider;
  model?: string;
  reasoningEffort?: ReasoningEffort;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

export function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function hasStrings(row: Record<string, unknown>, fields: string[]) {
  return fields.every(key => typeof row[key] === "string");
}

export function validOptions(body: RunOptions) {
  return isRecord(body) &&
    (body.mode === undefined || body.mode === "free_hosted" || body.mode === "byok") &&
    (body.provider === undefined ||
      ["openrouter", "gemini", "openai", "anthropic"].includes(body.provider)) &&
    (body.model === undefined || isText(body.model, 160)) &&
    (body.reasoningEffort === undefined ||
      ["minimal", "low", "medium", "high"].includes(body.reasoningEffort));
}

function resumeSections(value: Record<string, unknown>) {
  return hasStrings(value, ["headline", "summary"]) && strings(value.coreCompetencies) &&
    Array.isArray(value.experience) && value.experience.every(entry =>
      isRecord(entry) && hasStrings(entry, ["id", "company", "role", "location", "dates"]) &&
      strings(entry.bullets)) &&
    Array.isArray(value.projects) && value.projects.every(entry =>
      isRecord(entry) && hasStrings(entry, ["id", "name", "summary"]) &&
      (entry.link === undefined || isText(entry.link, 2048)) && strings(entry.tech));
}

export function validMaster(value: unknown): value is MasterResume {
  return isRecord(value) && resumeSections(value) &&
    hasStrings(value, ["fullName", "email", "phone", "location"]) &&
    strings(value.targetRoles) && strings(value.certifications) &&
    Array.isArray(value.education) && value.education.every(item =>
      isRecord(item) && hasStrings(item, ["school", "degree", "year"]));
}

export function validJob(value: unknown): value is JobPosting {
  return isRecord(value) && isText(value.title, 320) && isText(value.company, 320) &&
    isText(value.location, 500) && isText(value.salaryRange, 500) &&
    typeof value.rawText === "string" && !!value.rawText.trim();
}

export function validTailored(value: unknown): value is TailoredResumeResult {
  return isRecord(value) && resumeSections(value) &&
    Array.isArray(value.diffs) && value.diffs.every(isRecord) && isRecord(value.integrityAudit);
}

export function validEvaluation(value: unknown): value is EvaluationReport {
  return isRecord(value) && Number.isFinite(value.overallScore) &&
    hasStrings(value, ["verdict", "verdictHeadline", "verdictSummary"]) &&
    ["axes", "blockB_matches", "blockC_gaps"].every(k => Array.isArray(value[k])) &&
    ["blockD_compLevel", "blockE_tailorPlan", "blockF_interview",
      "blockG_legitimacy", "blockH_application"].every(k => isRecord(value[k]));
}
