import type { MasterResume, TailoredResumeResult } from "./types";

type Kind = "summary" | "headline" | "competency" | "bullet";
export interface Confirmation {
  kind: Kind;
  text: string;
  roleId?: string;
  label: string;
  key: string;
}

export function confirmationOptions(master: MasterResume, draft: TailoredResumeResult) {
  const options = new Map<string, Confirmation>();
  const add = (kind: Kind, label: string, raw: string, roleId?: string) => {
    const text = raw.trim();
    if (!text) return;
    // Bind a checkbox to the exact text and role, never a mutable row index.
    const key = JSON.stringify([kind, roleId, label, text]);
    options.set(key, { key, label, kind, text, roleId });
  };
  const includes = (lines: string[], value: string) =>
    lines.some(s => s.trim().toLowerCase() === value.trim().toLowerCase());
  for (const skill of draft.coreCompetencies) {
    if (!includes(master.coreCompetencies, skill)) add("competency", "Add skill", skill);
  }
  for (const exp of draft.experience) {
    const source = master.experience.filter(e => e.id === exp.id);
    if (source.length !== 1 || !exp.id ||
        (["company","role","dates","location"] as const).some(k => source[0][k] !== exp[k])) continue;
    for (const line of exp.bullets) {
      if (!includes(source[0].bullets, line)) {
        add("bullet", [exp.role, exp.company, exp.dates].filter(Boolean).join(" · "), line, exp.id);
      }
    }
  }
  if (draft.headline && draft.headline.trim() !== master.headline) add("headline","Replace master headline",draft.headline);
  if (draft.summary && draft.summary.trim() !== master.summary) add("summary","Replace master summary",draft.summary);
  return [...options.values()];
}

export function confirmFacts(master: MasterResume, draft: TailoredResumeResult, keys: string[]) {
  const accepted = confirmationOptions(master,draft).filter(option => keys.includes(option.key));
  if (!accepted.length) return master;
  const next = { ...master };
  const at = new Date().toISOString();
  const confirmed = [...(master.confirmedFacts ?? [])];
  for (const {kind, text, roleId} of accepted) {
    if (kind === "competency") next.coreCompetencies = [...next.coreCompetencies, text];
    else if (kind === "bullet") next.experience = next.experience.map(exp =>
      exp.id === roleId ? {...exp, bullets:[...exp.bullets,text]} : exp);
    else next[kind] = text;
    confirmed.push({kind,text,roleId,source:"user",at});
  }
  next.confirmedFacts = confirmed;
  return next;
}
