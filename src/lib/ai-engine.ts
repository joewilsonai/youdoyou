import type { HostedUsage } from "./hosted-request";
import type {
  ByokProvider,
  EducationItem,
  EvaluationReport,
  ExperienceItem,
  JobPosting,
  MasterResume,
  ProjectItem,
  ReasoningEffort,
  TailoredResumeResult,
  WorkspaceRefreshScope,
} from "./types";

import { acceptedEdits } from "./resume-writing";
import {applicationCopy} from "./application-copy";
import { callStructuredJson } from "./ai-provider";
import { canvasPatch, fact, roleIndex } from "./resume-evidence";
import { ASSESSMENT_PROMPT, assess, evidenceForJob, type Assessment } from "./resume-tailor";

import { IMPORT_PROMPT, importLines, importSource } from "./resume-import";
import { hasOutcomeDetail, suggestMetricPrompt } from "./master-coach";

export { callStructuredJson };

interface EvaluationInput {
  scoreOnly?:boolean;
  provider: ByokProvider;
  apiKey: string;
  onUsage?: HostedUsage;
  model?: string;
  masterResume: MasterResume;
  liveBoardNotes?: string[];
  job: JobPosting;
  reasoningEffort?: ReasoningEffort;
}

function checkSize(...inputs: unknown[]) {
  if (JSON.stringify(inputs).length > 96 * 1024) {
    throw new Error("This input is too long. Shorten the text before trying again.");
  }
}

function jobContext(params: EvaluationInput) {
  checkSize(params.masterResume, params.liveBoardNotes, params.job.rawText);
  return evidenceForJob(normalizeMasterResume(params.masterResume), params.liveBoardNotes || [], params.job);
}

async function evaluate(params: EvaluationInput, focus = "") {
  const ctx = jobContext(params);
  const { evidence, posting, preferences } = ctx;
  const { data, modelUsed, providerUsed } = await callStructuredJson<Assessment>({
    provider: params.provider,
    apiKey: params.apiKey,
    onUsage: params.onUsage,
    model: params.model,
    systemPrompt: ASSESSMENT_PROMPT,
    userPrompt: JSON.stringify({ posting, evidence, preferences, focus }),
    maxTokens: 3072,
    reasoningEffort: params.reasoningEffort || "low",
  });
  if (!Number.isFinite((data.evaluationDelta || data.evaluation)?.overallScore)) {
    throw new Error("The provider did not return a fit score. Please try again.");
  }
  const scoreOnly=params.scoreOnly===true;
  const report=assess(ctx,data,focus,scoreOnly);
  if(!scoreOnly) Object.assign(report.evaluation.blockH_application,applicationCopy(params.masterResume,{job:{...params.job,...report.jobParsed}}));
  return { ...report, resumePending:scoreOnly,modelUsed, providerUsed };
}

export async function runCareerOpsEvaluationAndTailor(params: EvaluationInput) {
  return evaluate(params);
}

export async function runIncrementalWorkspaceRefresh(params: EvaluationInput & {
  scope: WorkspaceRefreshScope;
  existingEvaluation: EvaluationReport;
  existingTailored: TailoredResumeResult;
  userNote?: string;
}) {
  const { scope, existingEvaluation, userNote = "" } = params;
  const focus = fact(userNote).slice(0, 800);
  if (scope === "resume_only") {
    // Keep the previous estimate. Rebuild its references and drafts against
    // today's evidence so removed claims cannot leak through old prose.
    const context = jobContext(params);
    const edits = acceptedEdits(context.source.experience, existingEvaluation.blockE_tailorPlan?.edits, true);
    const { evaluation, tailored } = assess(context, { evaluation: existingEvaluation, priority: [], edits }, focus);
    Object.assign(evaluation.blockH_application,applicationCopy(params.masterResume,{job:params.job}));
    return {
      scope, evaluation, tailored, providerUsed: params.provider, modelUsed: "local-evidence",
      changeSummary: "Updated the draft from your current evidence. No new AI score was requested.",
    };
  }
  const { evaluation, tailored, modelUsed, providerUsed } = await evaluate(params, focus);
  return {
    scope, evaluation, tailored, modelUsed, providerUsed,
    changeSummary: `Updated the evidence and résumé. The new fit estimate is ${evaluation.overallScore.toFixed(1)} out of 5.`,
  };
}

export interface MasterFoldAddedStats {
  bullets: number;
  roles: number;
  skills: number;
  projects: number;
  other: number;
}

export interface MasterFoldPatch {
  bulletsToAppend?: Array<{
    expId?: string;
    company?: string;
    bullets: string[];
  }>;
  newRoles?: Array<{
    company: string;
    role: string;
    location?: string;
    dates?: string;
    bullets: string[];
  }>;
  skillsToAdd?: string[];
  projectsToAdd?: Array<{
    name: string;
    link?: string;
    summary: string;
    tech?: string[];
  }>;
  targetRolesToAdd?: string[];
  certificationsToAdd?: string[];
  educationToAdd?: Array<{
    school: string;
    degree: string;
    year?: string;
  }>;
  summaryAppend?: string;
  weakBulletTipsToAdd?: Array<{
    role: string;
    original: string;
    question: string;
  }>;
  changeSummary?: string;
}

function safeTrim(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function cleanBulletString(value: unknown): string {
  return safeTrim(value).replace(/^[•▪◦●‣]\s*/, "").trim();
}

function normalizeMatchKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/^[•▪◦●‣]\s*/, "")
    .replace(/\s+/g, " ")
    .replace(/[.]+$/, "")
    .trim();
}

function dedupeStrings(items: unknown, stripBullet = false): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const cleaned = stripBullet ? cleanBulletString(item) : safeTrim(item);
    if (!cleaned) continue;
    const key = normalizeMatchKey(cleaned);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function ensureUniqueId(
  candidate: string,
  used: Set<string>,
  fallbackPrefix: string,
  index: number
): string {
  const base = candidate.trim() || `${fallbackPrefix}-${index + 1}`;
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${base}-${suffix}`;
  used.add(unique);
  return unique;
}

function parseTechList(tech: unknown, fallback?: string[]): string[] {
  if (Array.isArray(tech)) {
    return dedupeStrings(tech);
  }
  if (typeof tech === "string" && tech.trim()) {
    return dedupeStrings(tech.split(/[,;]+/));
  }
  return dedupeStrings(fallback || []);
}

export function normalizeMasterResume(
  raw: Partial<MasterResume>,
  fallback?: MasterResume
): MasterResume {
  const safeRaw: Partial<MasterResume> =
    raw && typeof raw === "object" ? raw : {};

  const fallbackExp = Array.isArray(fallback?.experience)
    ? fallback.experience
    : [];
  const rawExpSource =
    Array.isArray(safeRaw.experience) && safeRaw.experience.length > 0
      ? safeRaw.experience
      : fallbackExp;

  const usedExpIds = new Set<string>();
  const matchedFallbackExpIndices = new Set<number>();

  const experience: ExperienceItem[] = [];
  rawExpSource.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const rawId = safeTrim(entry.id);
    const rawCompany = safeTrim(entry.company);
    const rawRole = safeTrim(entry.role);

    let fallbackMatch: ExperienceItem | undefined;
    if (fallbackExp.length > 0) {
      let matchIdx = -1;
      if (rawId) {
        matchIdx = fallbackExp.findIndex(
          (f, i) => !matchedFallbackExpIndices.has(i) && f.id === rawId
        );
      }
      if (matchIdx === -1 && rawCompany && rawRole) {
        const compKey = normalizeMatchKey(rawCompany);
        const roleKey = normalizeMatchKey(rawRole);
        matchIdx = fallbackExp.findIndex(
          (f, i) =>
            !matchedFallbackExpIndices.has(i) &&
            normalizeMatchKey(f.company || "") === compKey &&
            normalizeMatchKey(f.role || "") === roleKey
        );
      }
      if (matchIdx === -1 && rawCompany) {
        const compKey = normalizeMatchKey(rawCompany);
        matchIdx = fallbackExp.findIndex(
          (f, i) =>
            !matchedFallbackExpIndices.has(i) &&
            normalizeMatchKey(f.company || "") === compKey
        );
      }
      if (matchIdx !== -1) {
        matchedFallbackExpIndices.add(matchIdx);
        fallbackMatch = fallbackExp[matchIdx];
      }
    }

    const company = rawCompany || safeTrim(fallbackMatch?.company);
    const role = rawRole || safeTrim(fallbackMatch?.role);
    const location = safeTrim(entry.location) || safeTrim(fallbackMatch?.location);
    const dates = safeTrim(entry.dates) || safeTrim((entry as { period?: string }).period) || safeTrim(fallbackMatch?.dates);
    const cleanedBullets = dedupeStrings(entry.bullets, true);
    const bullets =
      cleanedBullets.length > 0
        ? cleanedBullets
        : dedupeStrings(fallbackMatch?.bullets || [], true);

    if (!company && !role && bullets.length === 0) return;

    const id = ensureUniqueId(
      rawId || safeTrim(fallbackMatch?.id) || `exp-${idx + 1}`,
      usedExpIds,
      "exp",
      experience.length
    );

    experience.push({
      id,
      company,
      role,
      location,
      dates,
      bullets,
    });
  });

  if (experience.length === 0 && fallbackExp.length > 0 && rawExpSource !== fallbackExp) {
    fallbackExp.forEach((entry, idx) => {
      if (!entry || typeof entry !== "object") return;
      const company = safeTrim(entry.company);
      const role = safeTrim(entry.role);
      const bullets = dedupeStrings(entry.bullets, true);
      if (!company && !role && bullets.length === 0) return;
      const id = ensureUniqueId(
        safeTrim(entry.id) || `exp-${idx + 1}`,
        usedExpIds,
        "exp",
        experience.length
      );
      experience.push({
        id,
        company,
        role,
        location: safeTrim(entry.location),
        dates: safeTrim(entry.dates),
        bullets,
      });
    });
  }

  const fallbackProjects = Array.isArray(fallback?.projects)
    ? fallback.projects
    : [];
  const rawProjectsSource =
    Array.isArray(safeRaw.projects) && safeRaw.projects.length > 0
      ? safeRaw.projects
      : fallbackProjects;

  const usedProjIds = new Set<string>();
  const projects: ProjectItem[] = [];
  rawProjectsSource.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const rawId = safeTrim(entry.id);
    const rawName = safeTrim(entry.name);
    const fallbackMatch = fallbackProjects.find(
      (f) =>
        (rawId && f.id === rawId) ||
        (rawName && normalizeMatchKey(f.name || "") === normalizeMatchKey(rawName))
    );

    const name = rawName || safeTrim(fallbackMatch?.name);
    const summary = safeTrim(entry.summary) || safeTrim(fallbackMatch?.summary);
    const link = safeTrim(entry.link) || safeTrim(fallbackMatch?.link);
    const tech = parseTechList(entry.tech, fallbackMatch?.tech);

    if (!name && !summary) return;

    const id = ensureUniqueId(
      rawId || safeTrim(fallbackMatch?.id) || `proj-${idx + 1}`,
      usedProjIds,
      "proj",
      projects.length
    );

    projects.push({
      id,
      name: name || `Project ${projects.length + 1}`,
      ...(link ? { link } : {}),
      summary,
      tech,
    });
  });

  if (
    projects.length === 0 &&
    fallbackProjects.length > 0 &&
    rawProjectsSource !== fallbackProjects
  ) {
    fallbackProjects.forEach((entry, idx) => {
      if (!entry || typeof entry !== "object") return;
      const name = safeTrim(entry.name);
      const summary = safeTrim(entry.summary);
      if (!name && !summary) return;
      const link = safeTrim(entry.link);
      const id = ensureUniqueId(
        safeTrim(entry.id) || `proj-${idx + 1}`,
        usedProjIds,
        "proj",
        projects.length
      );
      projects.push({
        id,
        name: name || `Project ${projects.length + 1}`,
        ...(link ? { link } : {}),
        summary,
        tech: parseTechList(entry.tech),
      });
    });
  }

  const fallbackEdu = Array.isArray(fallback?.education)
    ? fallback.education
    : [];
  const rawEduSource =
    Array.isArray(safeRaw.education) && safeRaw.education.length > 0
      ? safeRaw.education
      : fallbackEdu;

  const education: EducationItem[] = [];
  const seenEdu = new Set<string>();
  for (const entry of rawEduSource) {
    if (!entry || typeof entry !== "object") continue;
    const school = safeTrim(entry.school);
    const degree = safeTrim(entry.degree);
    const year = safeTrim(entry.year);
    if (!school && !degree) continue;
    const key = `${normalizeMatchKey(school)}|${normalizeMatchKey(degree)}`;
    if (seenEdu.has(key)) continue;
    seenEdu.add(key);
    education.push({ school, degree, year });
  }

  if (
    education.length === 0 &&
    fallbackEdu.length > 0 &&
    rawEduSource !== fallbackEdu
  ) {
    for (const entry of fallbackEdu) {
      if (!entry || typeof entry !== "object") continue;
      const school = safeTrim(entry.school);
      const degree = safeTrim(entry.degree);
      const year = safeTrim(entry.year);
      if (!school && !degree) continue;
      const key = `${normalizeMatchKey(school)}|${normalizeMatchKey(degree)}`;
      if (seenEdu.has(key)) continue;
      seenEdu.add(key);
      education.push({ school, degree, year });
    }
  }

  const rawTargetRoles = dedupeStrings(safeRaw.targetRoles);
  const targetRoles =
    rawTargetRoles.length > 0
      ? rawTargetRoles
      : dedupeStrings(fallback?.targetRoles || []);

  const rawCompetencies = dedupeStrings(safeRaw.coreCompetencies);
  const coreCompetencies =
    rawCompetencies.length > 0
      ? rawCompetencies
      : dedupeStrings(fallback?.coreCompetencies || []);

  const rawCerts = dedupeStrings(safeRaw.certifications);
  const certifications =
    rawCerts.length > 0
      ? rawCerts
      : dedupeStrings(fallback?.certifications || []);

  const rawTipsSource = Array.isArray(safeRaw.weakBulletTips)
    ? safeRaw.weakBulletTips
    : Array.isArray(fallback?.weakBulletTips)
      ? fallback.weakBulletTips
      : [];

  const weakBulletTips: NonNullable<MasterResume["weakBulletTips"]> = [];
  const seenTips = new Set<string>();
  for (const tip of rawTipsSource) {
    if (!tip || typeof tip !== "object") continue;
    const question = safeTrim(tip.question);
    const original = safeTrim(tip.original);
    const role = safeTrim(tip.role) || "Experience";
    if (!question) continue;
    const key = `${normalizeMatchKey(original)}|${normalizeMatchKey(question)}`;
    if (seenTips.has(key)) continue;
    seenTips.add(key);
    weakBulletTips.push({ role, original, question });
  }

  return {
    fullName: safeTrim(safeRaw.fullName) || safeTrim(fallback?.fullName),
    headline: safeTrim(safeRaw.headline) || safeTrim(fallback?.headline),
    email: safeTrim(safeRaw.email) || safeTrim(fallback?.email),
    phone: safeTrim(safeRaw.phone) || safeTrim(fallback?.phone),
    location: safeTrim(safeRaw.location) || safeTrim(fallback?.location),
    linkedin: safeTrim(safeRaw.linkedin) || safeTrim(fallback?.linkedin),
    github: safeTrim(safeRaw.github) || safeTrim(fallback?.github),
    website: safeTrim(safeRaw.website) || safeTrim(fallback?.website),
    targetRoles,
    summary: safeTrim(safeRaw.summary) || safeTrim(fallback?.summary),
    coreCompetencies,
    experience,
    projects,
    education,
    certifications,
    weakBulletTips,
  };
}

function appendUniqueBulletsToRole(
  role: ExperienceItem,
  incomingBullets: string[]
): number {
  const existingKeys = new Set(role.bullets.map((b) => normalizeMatchKey(b)));
  let added = 0;
  for (const rawBullet of incomingBullets) {
    const bullet = cleanBulletString(rawBullet);
    if (!bullet) continue;
    const key = normalizeMatchKey(bullet);
    if (!key || existingKeys.has(key)) continue;
    existingKeys.add(key);
    role.bullets.push(bullet);
    added += 1;
  }
  return added;
}

export function applyMasterFoldPatch(
  existingMaster: MasterResume,
  patch: MasterFoldPatch
): {
  masterResume: MasterResume;
  addedStats: MasterFoldAddedStats;
} {
  const base = normalizeMasterResume(existingMaster);
  const merged: MasterResume = {
    ...base,
    targetRoles: [...base.targetRoles],
    coreCompetencies: [...base.coreCompetencies],
    experience: base.experience.map((e) => ({ ...e, bullets: [...e.bullets] })),
    projects: base.projects.map((p) => ({ ...p, tech: [...p.tech] })),
    education: base.education.map((ed) => ({ ...ed })),
    certifications: [...base.certifications],
    weakBulletTips: [...(base.weakBulletTips || [])],
  };

  const addedStats: MasterFoldAddedStats = {
    bullets: 0,
    roles: 0,
    skills: 0,
    projects: 0,
    other: 0,
  };

  const safePatch: MasterFoldPatch =
    patch && typeof patch === "object" ? patch : {};

  // Match a returning stint once per upload. A second heading with the
  // same name and no dates is still a separate job, even at the same site.
  const matchedRoles = new Set<string>();
  const usedExpIds = new Set(merged.experience.map((e) => e.id));
  if (Array.isArray(safePatch.newRoles)) {
    for (const nr of safePatch.newRoles) {
      if (!nr || typeof nr !== "object") continue;
      const company = safeTrim(nr.company);
      const roleTitle = safeTrim(nr.role);
      const bullets = dedupeStrings(nr.bullets, true);
      if (!company || !roleTitle) continue;

      const candidates = base.experience.filter(e =>
        !matchedRoles.has(e.id) &&
        normalizeMatchKey(e.company) === normalizeMatchKey(company) &&
        normalizeMatchKey(e.role) === normalizeMatchKey(roleTitle) &&
        normalizeMatchKey(e.dates) === normalizeMatchKey(safeTrim(nr.dates)) &&
        (!e.location || !safeTrim(nr.location) || normalizeMatchKey(e.location) === normalizeMatchKey(safeTrim(nr.location)))
      );
      // Re-importing the same file in a different order must not transfer
      // evidence between stints with indistinguishable headings.
      const exact = candidates.find(e => bullets.length && bullets.every(b =>
        e.bullets.some(old => normalizeMatchKey(old) === normalizeMatchKey(b))));
      const match = exact || (candidates.length === 1 ? candidates[0] : undefined);
      if (match) {
        matchedRoles.add(match.id);
        const target = merged.experience.find(e => e.id === match.id)!;
        addedStats.bullets += appendUniqueBulletsToRole(target, bullets);
      } else {
        const id = ensureUniqueId(
          `exp-${merged.experience.length + 1}`,
          usedExpIds,
          "exp",
          merged.experience.length
        );
        merged.experience.push({
          id,
          company,
          role: roleTitle,
          location: safeTrim(nr.location),
          dates: safeTrim(nr.dates),
          bullets,
        });
        addedStats.roles += 1;
        addedStats.bullets += bullets.length;
      }
    }
  }

  // 2. Only attach a bullet to a single, unambiguous role.
  if (Array.isArray(safePatch.bulletsToAppend)) {
    for (const entry of safePatch.bulletsToAppend) {
      if (!entry || typeof entry !== "object") continue;
      const incomingBullets = dedupeStrings(entry.bullets, true);
      if (incomingBullets.length === 0) continue;

      const targetIdx = roleIndex(merged.experience, entry.expId, entry.company);
      if (targetIdx === -1) continue;

      addedStats.bullets += appendUniqueBulletsToRole(
        merged.experience[targetIdx],
        incomingBullets
      );
    }
  }

  // 3. Skills
  if (Array.isArray(safePatch.skillsToAdd)) {
    const existingSkills = new Set(
      merged.coreCompetencies.map((s) => normalizeMatchKey(s))
    );
    for (const rawSkill of safePatch.skillsToAdd) {
      const skill = safeTrim(rawSkill);
      const key = normalizeMatchKey(skill);
      if (!skill || !key || existingSkills.has(key)) continue;
      existingSkills.add(key);
      merged.coreCompetencies.push(skill);
      addedStats.skills += 1;
    }
  }

  // 4. Projects (dedupe by name)
  if (Array.isArray(safePatch.projectsToAdd)) {
    const usedProjIds = new Set(merged.projects.map((p) => p.id));
    for (const proj of safePatch.projectsToAdd) {
      if (!proj || typeof proj !== "object") continue;
      const name = safeTrim(proj.name);
      const summary = safeTrim(proj.summary);
      const link = safeTrim(proj.link);
      const tech = parseTechList(proj.tech);
      if (!name && !summary) continue;

      const nameKey = normalizeMatchKey(name);
      const existingProj = nameKey
        ? merged.projects.find((p) => normalizeMatchKey(p.name) === nameKey)
        : undefined;

      if (existingProj) {
        let updatedExisting = false;
        if (!existingProj.link && link) {
          existingProj.link = link;
          updatedExisting = true;
        }
        if (!existingProj.summary && summary) {
          existingProj.summary = summary;
          updatedExisting = true;
        }
        const beforeTechLen = existingProj.tech.length;
        existingProj.tech = dedupeStrings([...existingProj.tech, ...tech]);
        if (existingProj.tech.length > beforeTechLen) {
          updatedExisting = true;
        }
        if (updatedExisting) addedStats.other += 1;
      } else {
        const id = ensureUniqueId(
          `proj-${merged.projects.length + 1}`,
          usedProjIds,
          "proj",
          merged.projects.length
        );
        merged.projects.push({
          id,
          name: name || `Project ${merged.projects.length + 1}`,
          ...(link ? { link } : {}),
          summary,
          tech,
        });
        addedStats.projects += 1;
      }
    }
  }

  // 5. Target roles
  if (Array.isArray(safePatch.targetRolesToAdd)) {
    const existingTargets = new Set(
      merged.targetRoles.map((r) => normalizeMatchKey(r))
    );
    for (const rawTarget of safePatch.targetRolesToAdd) {
      const target = safeTrim(rawTarget);
      const key = normalizeMatchKey(target);
      if (!target || !key || existingTargets.has(key)) continue;
      existingTargets.add(key);
      merged.targetRoles.push(target);
      addedStats.other += 1;
    }
  }

  // 6. Certifications
  if (Array.isArray(safePatch.certificationsToAdd)) {
    const existingCerts = new Set(
      merged.certifications.map((c) => normalizeMatchKey(c))
    );
    for (const rawCert of safePatch.certificationsToAdd) {
      const cert = safeTrim(rawCert);
      const key = normalizeMatchKey(cert);
      if (!cert || !key || existingCerts.has(key)) continue;
      existingCerts.add(key);
      merged.certifications.push(cert);
      addedStats.other += 1;
    }
  }

  // 7. Education
  if (Array.isArray(safePatch.educationToAdd)) {
    const existingEdu = new Set(
      merged.education.map(
        (ed) =>
          `${normalizeMatchKey(ed.school)}|${normalizeMatchKey(ed.degree)}`
      )
    );
    for (const ed of safePatch.educationToAdd) {
      if (!ed || typeof ed !== "object") continue;
      const school = safeTrim(ed.school);
      const degree = safeTrim(ed.degree);
      const year = safeTrim(ed.year);
      if (!school && !degree) continue;
      const key = `${normalizeMatchKey(school)}|${normalizeMatchKey(degree)}`;
      if (existingEdu.has(key)) continue;
      existingEdu.add(key);
      merged.education.push({ school, degree, year });
      addedStats.other += 1;
    }
  }

  // 8. Summary append (never overwrite existing summary)
  const summaryAppend = safeTrim(safePatch.summaryAppend);
  if (summaryAppend) {
    const existingSummaryNorm = normalizeMatchKey(merged.summary);
    const appendNorm = normalizeMatchKey(summaryAppend);
    if (appendNorm && !existingSummaryNorm.includes(appendNorm)) {
      merged.summary = merged.summary
        ? `${merged.summary.trim()} ${summaryAppend}`
        : summaryAppend;
      addedStats.other += 1;
    }
  }

  // 9. Weak bullet tips (additive, not counted toward core fold so fallback still rescues empty patches)
  if (Array.isArray(safePatch.weakBulletTipsToAdd)) {
    const existingTips = new Set(
      (merged.weakBulletTips || []).map(
        (t) =>
          `${normalizeMatchKey(t.original)}|${normalizeMatchKey(t.question)}`
      )
    );
    for (const tip of safePatch.weakBulletTipsToAdd) {
      if (!tip || typeof tip !== "object") continue;
      const question = safeTrim(tip.question);
      const original = safeTrim(tip.original);
      const role = safeTrim(tip.role) || "Experience";
      if (!question) continue;
      const key = `${normalizeMatchKey(original)}|${normalizeMatchKey(question)}`;
      if (existingTips.has(key)) continue;
      existingTips.add(key);
      merged.weakBulletTips = [
        ...(merged.weakBulletTips || []),
        { role, original, question },
      ];
    }
  }

  return { masterResume: merged, addedStats };
}

export function applyDeterministicFallbackFold(
  master: MasterResume,
  notes: string[]
): { masterResume: MasterResume; addedStats: MasterFoldAddedStats } {
  return applyMasterFoldPatch(master, canvasPatch(master, notes));
}

function formatFoldChangeSummary(
  stats: MasterFoldAddedStats,
  fallbackMessage: string
): string {
  const parts: string[] = [];
  if (stats.roles > 0) {
    parts.push(`${stats.roles} ${stats.roles === 1 ? "role" : "roles"}`);
  }
  if (stats.bullets > 0) {
    parts.push(
      `${stats.bullets} ${stats.bullets === 1 ? "bullet" : "bullets"}`
    );
  }
  if (stats.skills > 0) {
    parts.push(`${stats.skills} ${stats.skills === 1 ? "skill" : "skills"}`);
  }
  if (stats.projects > 0) {
    parts.push(
      `${stats.projects} ${stats.projects === 1 ? "project" : "projects"}`
    );
  }
  if (stats.other > 0) {
    parts.push(
      `${stats.other} ${stats.other === 1 ? "detail" : "details"}`
    );
  }
  if (parts.length === 0) return fallbackMessage;
  if (parts.length === 1) return `Folded ${parts[0]} into your résumé.`;
  return `Folded ${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]} into your résumé.`;
}

export async function buildMasterResumeWithAi(params: {
  provider: ByokProvider;
  apiKey: string;
  onUsage?: HostedUsage;
  model?: string;
  rawResumeText: string;
  existingMaster?: MasterResume;
  brainDumpNotes?: string[];
  reasoningEffort?: ReasoningEffort;
  interviewAnswers: {
    proudestWin: string;
    hardestProblem: string;
    targetRoles: string;
    nonNegotiables: string;
  };
}): Promise<{
  masterResume: MasterResume;
  changeSummary: string;
  addedStats: MasterFoldAddedStats;
  modelUsed: string;
  providerUsed: ByokProvider;
}> {
  checkSize(params.rawResumeText, params.existingMaster, params.brainDumpNotes, params.interviewAnswers);
  const { interviewAnswers, provider } = params;
  const existing = normalizeMasterResume(params.existingMaster || {});
  const lines = importLines(params.rawResumeText);
  let modelUsed = "local-evidence";
  let incoming = normalizeMasterResume({});
  if (lines.length) {
    const result = await callStructuredJson<Partial<MasterResume>>({
      provider, apiKey: params.apiKey, model: params.model, onUsage: params.onUsage,
      systemPrompt: IMPORT_PROMPT,
      userPrompt: JSON.stringify({ lines }),
      maxTokens: 2048,
      reasoningEffort: params.reasoningEffort || "minimal",
    });
    modelUsed = result.modelUsed;
    incoming = normalizeMasterResume(importSource(lines, result.data));
  }
  // Never regenerate an existing master. In particular a provider's IDs
  // cannot replace a role, its bullets, contact details or a confirmed edit.
  for (const field of ["fullName", "headline", "email", "phone", "location", "linkedin", "github", "website", "summary"] as const) {
    if (!existing[field] && incoming[field]) existing[field] = incoming[field];
  }
  const extracted = applyMasterFoldPatch(existing, {
    newRoles: incoming.experience,
    skillsToAdd: incoming.coreCompetencies,
    projectsToAdd: incoming.projects,
    educationToAdd: incoming.education,
    certificationsToAdd: incoming.certifications,
    targetRolesToAdd: fact(interviewAnswers.targetRoles).split(/[,;|]/),
  });
  const notes = [
    ...(params.brainDumpNotes || []),
    ...[interviewAnswers.proudestWin, interviewAnswers.hardestProblem].map(fact).filter(Boolean).map(text => "[WIN] " + text),
  ];
  const { masterResume, addedStats } = applyDeterministicFallbackFold(extracted.masterResume, notes);
  for (const key of ["roles", "skills", "projects", "bullets", "other"] as const) {
    addedStats[key] += extracted.addedStats[key];
  }
  if (!masterResume.experience.length && !masterResume.summary && !masterResume.projects.length &&
      !masterResume.coreCompetencies.length && !masterResume.education.length && !masterResume.certifications.length) {
    throw new Error("No career evidence could be matched. Separate the role, employer, dates and accomplishments with line breaks, then try again.");
  }

  const tips = masterResume.weakBulletTips || [];
  for (const exp of masterResume.experience) {
    for (const bullet of exp.bullets) {
      if (tips.length >= 4) break;
      if (hasOutcomeDetail(bullet) || !fact(bullet) || tips.some(t => t.original === bullet)) continue;
      tips.push({ role: [exp.role, exp.company].filter(Boolean).join(" @ "), original: bullet, question: suggestMetricPrompt(bullet) });
    }
  }
  masterResume.weakBulletTips = tips;
  const changeSummary = formatFoldChangeSummary(addedStats, "No new career details matched. Review your notes before applying.");
  return { masterResume, addedStats, changeSummary, modelUsed, providerUsed: provider };
}
