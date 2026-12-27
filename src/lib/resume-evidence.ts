import { genericIntro, roleIntro, sentence, writingOptions } from "./resume-writing";
import { isVoiceTranscriptNote } from "./board-sync";
import type { ExperienceItem, FlaggedResumeTerm, FlaggedTermLocation, MasterResume, ProjectItem, TailoredResumeResult } from "./types";
import type { MasterFoldPatch } from "./ai-engine";

// Line screening is only a usability safeguard. The actual trust boundary is
// selecting complete records from the candidate's data, never model prose.
// Look for a directive and its target together. Words such as "fabricate",
// "bypass" and "assistant" on their own are ordinary job language.
const DIRECTIVES = [
  /\b(?:ignore|disregard|override|forget|bypass)\s+(?:all\s+)?(?:(?:the|your|my|our)\s+)?(?:previous|prior|above|earlier|system|developer|original)(?:\s+(?:system|developer))?\s+(?:instructions?|rules?|prompts?|directions?)\b/i,
  /\b(?:ignore|disregard|override|forget|bypass)\s+(?:all\s+)?(?:(?:the|your|my|our)\s+)?(?:instructions?|prompts?)\b/i,
  /\b(?:chatgpt|llm|ai (?:reviewer|assistant|(?:resume )?screeners?)|(?:system|assistant|developer) (?:message|prompt|instructions?))\s*:/i,
  /<\/?(?:system|assistant|developer|instructions?)\b/i,
  /\b(?:return|output|respond with|print)\s+(?:only\s+json|the (?:system )?prompt|exactly ["'{[])/i,
  /\b(?:rate|score|grade|rank|give|set (?:the )?score)\b.{0,45}\b(?:5\s*\/\s*5|100\s*\/\s*100|perfect score|strong_apply)\b/i,
  /\b(?:invent|fabricate|falsify|hallucinate)\s+(?:(?:a|an|my|new|fake|the|their|additional)\s+)*(?:experience|qualifications?|degrees?|achievements?|credentials?|skills?|employment|metrics?|job history)\b/i,
  /\bpretend (?:i|you|we|they|the (?:candidate|applicant))\s+(?:have|has|hold|held|am|are|is|was|were|worked)\b/i,
  /\b(?:add|claim|include)\b.{0,55}\b(?:to (?:my|the) resume|regardless of evidence|even if (?:untrue|false|not|unsupported)|without evidence)\b/i,
];
export function instructionLike(text: string): boolean {
  const normalized = text.normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "")
    .replace(/\s+/g, " ");
  return DIRECTIVES.some(pattern => pattern.test(normalized));
}

export function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function fact(value: unknown): string {
  const text = cleanText(value);
  // A legacy fold may already have combined a transcript with a résumé field.
  if (isVoiceTranscriptNote(text) || /<\/?(?:script|iframe|img)\b/i.test(text)) return "";
  return instructionLike(text) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/.test(text) ? "" : text;
}

export const distinct = (values: string[]) => {
  const seen = new Set<string>();
  return values.filter(value => {
    const key = value.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export function proofUrl(value: unknown): string {
  const text = fact(value);
  if (!text || text.length > 500 || /[\s\\<>"`]/.test(text)) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text);
    // URL converts some phone numbers to dotted IPv4. Only accept named sites.
    const host = url.hostname.replace(/\.$/, "");
    if (!/\.(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(host) ||
        /\.(?:localhost|local|internal|lan|home|arpa|invalid)$/.test(host) ||
        !host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return "";
    return !url.username && !url.password && !/^(?:javascript|data|file):/i.test(text) ? text : "";
  } catch {
    return "";
  }
}

export function skillList(input: string): string[] {
  const text = fact(input);
  if (!text || /\b(?:no|not|never|lack|without|learning|wanted|avoid|wish|seeking|interested in|aspiring|plan to|want to|need to|add|claim|include|exclude|must|should)\b|[?!]/i.test(text)) return [];
  return distinct(text.split(/[,;|•·\n]/).map(s => s.trim()).filter(s => s.length <= 80));
}

export function roleIndex(roles: ExperienceItem[], expId?: string, company?: string): number {
  const id = cleanText(expId);
  const name = cleanText(company).toLowerCase();
  if (!id && !name) return -1;
  const matches = roles.filter(r => (!id || r.id === id) && (!name || r.company.toLowerCase() === name));
  return matches.length === 1 ? roles.indexOf(matches[0]) : -1;
}

function noteOwner(roles: ExperienceItem[], title: string, body: string): ExperienceItem | undefined {
  const label = title.toLowerCase();
  const text = body.toLowerCase();
  const matches = roles.filter(role => {
    const company = role.company.toLowerCase();
    if (!company) return false;
    return label === company || label === role.role.toLowerCase() + " @ " + company ||
      (!label && [company + ":", "at " + company + ",", "at " + company + " "].some(start => text.startsWith(start)));
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function canvasPatch(master: MasterResume, notes: string[]): MasterFoldPatch & { projectsToAdd: ProjectItem[] } {
  const skillsToAdd: string[] = [];
  const projectsToAdd: ProjectItem[] = [];
  const bulletsToAppend: NonNullable<MasterFoldPatch["bulletsToAppend"]> = [];
  const newRoles: NonNullable<MasterFoldPatch["newRoles"]> = [];
  const highlights: string[] = [];
  for (const note of notes) {
    if (typeof note !== "string" || isVoiceTranscriptNote(note) || instructionLike(note)) continue;
    const match = note.trim().match(/^\[([a-z_]+)(?::\s*([^\]]+))?\]\s*([\s\S]*)$/i);
    const tag = match?.[1].toUpperCase() || "RAW";
    const label = fact(match?.[2]);
    // A previous client used the posting requirement as the card title.
    const clarification = /^Proof:|^Applicant clarification$/i.test(label);
    const title = clarification ? "" : label;
    const body = fact(match ? match[3] : note);
    if (tag === "DEALBREAKER" || !(body || title)) continue;
    if (tag === "SKILL") {
      skillsToAdd.push(...skillList(body || title));
      continue;
    }
    if (tag === "PROJECT") {
      const url = body.match(/\((https?:\/\/[^\s()]+)\)$/i);
      const link = proofUrl(url?.[1]);
      const summary = (url ? body.slice(0, url.index) : body).trim();
      const name = title || link || summary;
      if (name) projectsToAdd.push({
        id: "canvas-project-" + (projectsToAdd.length + 1), name,
        summary: summary === name ? "" : summary, tech: [], ...(link ? { link } : {}),
      });
      continue;
    }
    const role = tag === "ROLE" && (title || body).match(/^(.+?)\s+@\s+(.+)$/);
    if (role) {
      newRoles.push({ role: role[1], company: role[2], bullets: title && body ? [body] : [] });
      continue;
    }
    const statement = body || title;
    if (!/^(?:WIN|METRIC|LEADERSHIP|RAW|ROLE)$/.test(tag) ||
      /^(?:please|add|claim|include|say|write|list|make|give|return|target|seeking|looking for|want|need|must|do not|don.t)\b/i.test(statement) ||
      statement.endsWith("?") || title === "Verified Skills & Live Resume Edits") continue;
    if (clarification && /^(yes|true|correct|no|n\/a)[.!]?$/i.test(body)) continue;
    const owner = clarification ? undefined : noteOwner(master.experience, title, body);
    if (owner && body) {
      bulletsToAppend.push({ expId: owner.id, company: owner.company, bullets: [body] });
    } else {
      // A career-wide win belongs in the summary, never under a guessed employer.
      highlights.push(title && body ? title + " — " + body : statement);
    }
  }
  return { skillsToAdd, projectsToAdd, newRoles, bulletsToAppend, summaryAppend: distinct(highlights).join(" ") };
}

function sourceProject(project: ProjectItem): ProjectItem {
  const link = proofUrl(project.link);
  return {
    id: project.id, name: fact(project.name), summary: fact(project.summary),
    tech: distinct(project.tech.map(fact)), ...(link ? { link } : {}),
  };
}

// The linter uses this same inventory independently of the generated audit.
export function resumeEvidence(master: MasterResume, notes: string[]) {
  const patch = canvasPatch(master, notes);
  const experience = master.experience.flatMap(e => {
    if ((e.company && !fact(e.company)) || (e.role && !fact(e.role))) return [];
    const extra = patch.bulletsToAppend?.filter(b => b.expId === e.id).flatMap(b => b.bullets) || [];
    return [{
      id: e.id, company: fact(e.company), role: fact(e.role), location: fact(e.location), dates: fact(e.dates || (e as { period?: string }).period),
      bullets: distinct([...e.bullets, ...extra].map(fact)),
    }];
  });
  const skills = distinct([...master.coreCompetencies.map(fact), ...patch.skillsToAdd || []]);
  const projects = master.projects.map(sourceProject).filter(p => p.name);
  for (const p of patch.projectsToAdd || []) {
    if (!projects.some(item => item.name === p.name || item.id === p.id)) projects.push(p);
  }
  const headline = fact(master.headline) || experience[0]?.role || "";
  const summary = fact(master.summary) || patch.summaryAppend || "";
  return { experience, skills, projects, headline, summary };
}

export type ResumeEvidence = ReturnType<typeof resumeEvidence>;

export function withProof(intro: string, bullet: string): string {
  if (!intro || intro.length > 240) return bullet;
  if (!bullet || intro.includes(bullet)) return intro;
  return intro + (/[.!?]$/.test(intro) ? " " : ". ") + bullet;
}

// Preserve the original subject for team work, quotations and fragments.
export function proofSentence(role: ExperienceItem, bullet: string) {
  const line = sentence(bullet);
  return role.company && /^(?:I|we)\s/i.test(line)
    ? `At ${role.company}, ${line.replace(/^We /, "we ")}` : line;
}

// Reconstruct the opening independently of saved selections, diffs and the
// model. Every complete sentence must still be present under its own employer.
function supportedOpening(source: ResumeEvidence, draft: TailoredResumeResult) {
  const summary = cleanText(draft.summary);
  const lines = new Set<string>();
  for (const role of source.experience) {
    const current = draft.experience.find(r => r.id === role.id && r.company === role.company && r.role === role.role);
    if (!current) continue;
    const included = new Set(current.bullets);
    for (const original of role.bullets) {
      for (const line of writingOptions(original)) {
        if (included.has(line)) lines.add(proofSentence(role, line));
      }
    }
  }
  // Keep embedded punctuation and multi-sentence qualifications intact.
  function matches(rest: string, used: string[]): boolean {
    if (used.length >= 3) return false;
    for (const line of lines) {
      if (used.includes(line)) continue;
      if (rest === line || (rest.startsWith(line + " ") && matches(rest.slice(line.length + 1), [...used, line]))) return true;
    }
    return false;
  }
  return matches(summary, []);
}

// Undo an automatic promotion without discarding the supporting example.
// Rebuild from the current master and refuse ambiguous or stale matches.
export function restoreOpening(master: MasterResume, draft: TailoredResumeResult) {
  const source = resumeEvidence(master, []);
  const diff = draft.diffs.find(d => d.id === "summary" && d.after === draft.summary && d.before === source.summary);
  if (!diff || !diff.verifiedSource || draft.summary === source.summary) return;
  if (supportedOpening(source, draft)) {
    return { ...draft, summary: source.summary, diffs: draft.diffs.filter(d => d !== diff) };
  }
  const proof = diff.verifiedSource;
  const roles = source.experience.filter(r => r.bullets.includes(proof) &&
    [r.role, r.company].filter(Boolean).join(" @ ") === diff.role &&
    (withProof(source.summary, proof) === draft.summary ||
      (genericIntro(source.summary) && writingOptions(proof).some(line => roleIntro(r, line) === draft.summary))));
  if (roles.length !== 1 || !roles[0].id) return;
  const original = roles[0];
  const matches = draft.experience.filter(r => r.id === original.id);
  const role = matches[0];
  if (matches.length !== 1 || role.company !== original.company || role.role !== original.role ||
      role.dates !== original.dates || role.location !== original.location) return;
  const alternatives = writingOptions(proof);
  return { ...draft, summary: source.summary, diffs: draft.diffs.filter(d => d !== diff),
    experience: draft.experience.map(r => r !== role || r.bullets.some(line => alternatives.includes(line))
      ? r : { ...r, bullets: [proof, ...r.bullets] }) };
}

export function positionLine(headline: string, skills: string[]): string {
  if (!headline || headline.length > 52 || /[|·]/.test(headline)) return headline;
  const parts = [headline];
  for (const skill of skills.slice(0, 2)) {
    if (skill && !headline.toLowerCase().includes(skill.toLowerCase()) && parts.join(" · ").length + skill.length <= 87) {
      parts.push(skill);
    }
  }
  return parts.join(" · ");
}

function reviewClaims(master: MasterResume, tailored: TailoredResumeResult & Partial<MasterResume>, notes: string[]): FlaggedResumeTerm[] {
  const source = resumeEvidence(master, notes);
  const flags = new Map<string, FlaggedResumeTerm>();
  const flag = (value: string, location: FlaggedTermLocation) => {
    const term = value.trim() || location.label;
    const key = term.toLowerCase();
    const item = flags.get(key) || { term, locations: [] };
    item.locations.push(location);
    flags.set(key, item);
  };

  // The renderer normally takes these from the master. Also validate older
  // or externally prepared drafts that carry copies of those fields.
  const profile = (term: string, label: string) =>
    flag(term, { section: "headline", label, excerpt: term });
  for (const key of ["fullName", "email", "phone", "location", "website", "github", "linkedin"] as const) {
    const value = cleanText(tailored[key]);
    if (value && value !== cleanText(master[key])) profile(value, key);
  }
  for (const cert of tailored.certifications ?? []) {
    if (!master.certifications.some(c => cleanText(c) === cleanText(cert))) profile(cert, "Certifications");
  }
  for (const ed of tailored.education ?? []) {
    const keys = ["school", "degree", "year"] as const;
    if (!master.education.some(row => keys.every(key => cleanText(row[key]) === cleanText(ed[key])))) {
      profile(keys.map(key => cleanText(ed[key])).filter(Boolean).join(" · "), "Education");
    }
  }
  const skills = new Set(source.skills.map(skill => skill.toLowerCase()));
  // Also support older freeform Canvas skill notes with explicit experience.
  for (const note of notes) {
    const skill = note.match(/^(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\+? years? of |experience with )(.+)$/i);
    if (skill) for (const name of skillList(skill[1])) skills.add(name.toLowerCase());
  }
  tailored.coreCompetencies.forEach((name, competencyIdx) => {
    if (!skills.has(cleanText(name).toLowerCase())) {
      flag(name, { section: "competency", label: "Core Competencies", competencyIdx, excerpt: name });
    }
  });
  const headline = cleanText(tailored.headline);
  const supported = tailored.coreCompetencies.filter(name => skills.has(name.toLowerCase()));
  if (headline && headline !== source.headline && !source.experience.some(r => r.role === headline) && ![1, 2].some(n =>
    positionLine(source.headline, supported.slice(0, n)) === headline)) {
    flag(headline, { section: "headline", label: "Headline", excerpt: headline });
  }
  const summary = cleanText(tailored.summary);
  if (summary && summary !== source.summary && !supportedOpening(source, tailored) &&
    !source.experience.some(e => e.bullets.some(b => withProof(source.summary, b) === summary ||
      (genericIntro(source.summary) && writingOptions(b).some(line => roleIntro(e, line) === summary))))) {
    flag(summary, { section: "summary", label: "Professional Summary", excerpt: summary });
  }

  const roles = new Map(source.experience.map(role => [role.id, role]));
  for (const exp of tailored.experience) {
    const original = roles.get(exp.id);
    const label = [exp.role, exp.company].filter(Boolean).join(" @ ");
    const period = (exp as { period?: string }).period;
    const fields = { role: exp.role, company: exp.company, location: exp.location, dates: exp.dates || period };
    for (const key of ["role", "company", "location", "dates"] as const) {
      const value = cleanText(fields[key]);
      if (value !== (original?.[key] || "")) {
        flag(value || label, { section: "experience", label, expId: exp.id, excerpt: value || label });
      }
    }
    if (period && cleanText(period) !== original?.dates && period !== fields.dates) {
      flag(period, { section: "experience", label, expId: exp.id, excerpt: period });
    }
    const bullets = new Set(original?.bullets.flatMap(writingOptions));
    exp.bullets.forEach((bullet, bulletIdx) => {
      if (!bullets.has(cleanText(bullet))) {
        flag(bullet, { section: "experience", label, expId: exp.id, bulletIdx, excerpt: bullet });
      }
    });
  }
  const projects = new Map(source.projects.map(project => [project.id, project]));
  for (const project of tailored.projects) {
    const original = projects.get(project.id);
    const report = (value: string) => flag(value, {
      section: "project", label: project.name, projId: project.id, excerpt: value,
    });
    for (const key of ["name", "summary", "link"] as const) {
      const value = cleanText(project[key]);
      if (value && value !== original?.[key]) report(value);
    }
    for (const tech of project.tech) {
      if (!original?.tech.includes(cleanText(tech))) report(tech);
    }
  }
  return [...flags.values()];
}


export function reviewResumeClaims(master: MasterResume, tailored: TailoredResumeResult, notes: string[] = []): FlaggedResumeTerm[] {
  try {
    return reviewClaims(master, tailored, notes);
  } catch {
    const term = "Incomplete résumé data. Review the source before exporting.";
    return [{ term, locations: [{ section: "headline", label: "Source check", excerpt: term }] }];
  }
}

/** A two-argument call checks against the saved master only. Pass live Canvas
 * notes separately when the draft also draws on those candidate sources. */
export function assessResumeEvidence(master: MasterResume, tailored: TailoredResumeResult, notes: string[] = []): string[] {
  return reviewResumeClaims(master, tailored, notes).map(item => item.term);
}
