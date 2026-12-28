import { confirmationOptions, type Confirmation } from "@/lib/confirm-facts";
import { cleanText, fact } from "@/lib/resume-evidence";
import type { ExperienceItem, MasterResume, TailoredResumeResult } from "@/lib/types";

export function sameRole(master: MasterResume, role: ExperienceItem) {
  const matches = master.experience.filter(source => source.id === role.id);
  if (!role.id || matches.length !== 1) return false;
  return (["role", "company", "dates", "location"] as const).every(key => matches[0][key] === role[key]);
}

type Addition = { draft: TailoredResumeResult; option: Confirmation | null } | { error: string; duplicate?: boolean };

function matchingLine(lines: string[], input: string) {
  const normalized = cleanText(input).toLowerCase();
  return normalized && lines.find(line => cleanText(line).toLowerCase() === normalized);
}

export function inDraft(draft: TailoredResumeResult, roleId: string | null, input: string) {
  const lines = roleId === null ? draft.coreCompetencies : draft.experience.find(e => e.id === roleId)?.bullets;
  return Boolean(lines && matchingLine(lines, input));
}

// A role is identifiable only by its stable ID and all of its displayed source
// fields. Recheck on submit, even if the picker was populated earlier.
export function forgottenFact(
  master: MasterResume, original: TailoredResumeResult, roleId: string | null, input: string,
): Addition {
  const text = input.trim();
  if (!text) return { error: "Type what you forgot first." };
  if (!fact(text)) return { error: "Enter a fact about your work without instructions or code." };
  const role = original.experience.find(e => e.id === roleId);
  if (roleId !== null && (!role || !sameRole(master, role) ||
      original.experience.filter(e => e.id === roleId).length !== 1)) {
    return { error: "Choose a role that matches your master resume." };
  }
  if (inDraft(original, roleId, text)) {
    return { error: "That’s already in this resume. No changes made.", duplicate: true };
  }
  // Tailoring may have trimmed the user's line. Restore its original wording
  // under the same role without writing a second copy to the master.
  const source = role ? master.experience.find(e => e.id === role.id)?.bullets : master.coreCompetencies;
  const existing = source && matchingLine(source, text);
  const line = existing || text;
  const draft = role ? {
    ...original, experience: original.experience.map(e =>
      e === role ? { ...e, bullets: [...e.bullets, line] } : e),
  } : { ...original, coreCompetencies: [...original.coreCompetencies, line] };
  if (existing) return { draft, option: null };
  const option = confirmationOptions(master, draft).find(o =>
    o.kind === (role ? "bullet" : "competency") && o.roleId === role?.id && o.text === text);
  if (!option) return { error: "Couldn’t match this fact to the selected role. Check where to save it." };
  return { draft, option };
}

export function restoreMaster(master: MasterResume): TailoredResumeResult {
  return {
    headline: master.headline, summary: master.summary, experience: master.experience,
    coreCompetencies: master.coreCompetencies, projects: master.projects, diffs: [],
    integrityAudit: {
      verifiedBulletCount: 0, unverifiedTermsFlagged: [], auditNote: "",
      reframedBulletCount: 0, fabricatedSkillsCount: 0,
    },
  };
}
