import type { ApplicationWorkspace, MasterResume } from "./types";

function label(value: unknown, max: number) {
  const name = text(value, max);
  return /[!?;=]|\.\s+(?:I|we|you|my|our)\b|\b(?:I|we|you)\s+(?:have|am|led|managed|built)|\b(?:required|preferred|qualifications?|salary|skills?|years? of)\b/i.test(name) ? "" : name;
}

function text(value: unknown, max: number) {
  if (typeof value !== "string" || value.length > max || /[\p{Cc}\p{Cf}<>]/u.test(value)) return "";
  const clean = value.trim().replace(/\s+/g, " ");
  if (/^(?:unknown|none|n\/?a|not (?:given|specified|listed)|untitled|tbd|your name)(?:\b|$)/i.test(clean)) return "";
  if (/\b(?:ignore|override|disregard|instructions?|prompt|fabricate|pretend|invent|system message|must have|requirements?)\b/i.test(clean)) return "";
  return clean;
}

// Preserve the whole sentence. Change person only for conventional résumé
// action verbs. Joint work, fragments and quoted language keep their subject.
const actions = new Set((
  "achieved advised analyzed architected arranged assisted audited automated built coached collaborated collected completed coordinated created cut delivered designed developed documented drove established evaluated expanded facilitated founded grew handled helped implemented improved increased introduced launched led maintained managed mentored migrated monitored negotiated onboarded operated optimized organized oversaw owned partnered performed planned prepared processed produced provided raised ran reconciled reduced reported researched resolved reviewed saved served shipped sold spearheaded supported taught took trained tested tracked trained updated verified won worked wrote"
).split(" "));
const present = new Map([
  ["assists", "assist"], ["builds", "build"], ["coordinates", "coordinate"],
  ["maintains", "maintain"], ["manages", "manage"], ["prepares", "prepare"],
  ["supports", "support"], ["tracks", "track"], ["works", "work"],
]);

function sentence(value: string) {
  const line = /[.!?]$/.test(value) ? value : value + ".";
  const word = line.match(/^[A-Za-z]+(?=\s)/)?.[0]?.toLowerCase() ?? "";
  const verb = actions.has(word) ? word : present.get(word);
  return verb ? "I " + verb + line.slice(word.length) : line;
}

// Compare whole tokens within a single role. Keep the complete source line
// (including any qualifications) in the first example's original position.
function distinctFacts(bullets: string[]) {
  const selected: { line: string; key: string }[] = [];
  for (const value of bullets) {
    const line = text(value, 310);
    if (!line) continue;
    const tokens = sentence(line).normalize("NFKC").toLowerCase()
      .replace(/^i (?:also )?/, "")
      .match(/[+-]?\p{Sc}?\d+(?:[.,]\d+)*%?|[\p{L}\p{N}]+(?:\+\+|#)?/gu);
    if (!tokens?.length) continue;
    const key = " " + tokens.join(" ") + " ";
    if (selected.some((fact) => fact.key.includes(key))) continue;
    let index = selected.length;
    for (let i = selected.length - 1; i >= 0; i--) {
      if (key.includes(selected[i].key)) {
        selected.splice(i, 1);
        index = i;
      }
    }
    selected.splice(index, 0, { line, key });
  }
  return selected.map((fact) => fact.line);
}

function question(facts: string) {
  if (/\bdashboards?\b/i.test(facts))
    return "What decision should your team be able to make at a glance from a dashboard?";
  if (/\b(?:pilots?|prototypes?)\b/i.test(facts) && /\b(?:AI|production)\b/i.test(facts))
    return "What does a customer need to see in a pilot before they trust it in production?";
  if (/\b(?:clinic|patients?|appointments?|scheduling)\b/i.test(facts))
    return "Where do patients lose the most time between making an appointment and seeing someone?";
  if (/\b(?:sales reps?|renewals?)\b/i.test(facts))
    return "Which early signs tell your team that a customer may need extra attention before renewal?";
  if (/\binventory\b/i.test(facts) && /\b(?:excel|trackers?|spreadsheets?)\b/i.test(facts))
    return "When a count and a spreadsheet disagree, how do you tell a missing entry from a timing difference?";
  if (/\b(?:evaluation|evals?|regression|model|inference|LLM)\b/i.test(facts))
    return "Which failures should stop a release, even when the average score improves?";
  if (/\b(?:cloud|migration|infrastructure|platform|reliability)\b/i.test(facts))
    return "How do you decide which parts of a system to change first and which to leave alone?";
  if (/\b(?:sales|customers?|accounts?|clients?|support)\b/i.test(facts))
    return "Where do customers most often need a second conversation to resolve something?";
  if (/\b(?:reports?|analytics|data|tracking)\b/i.test(facts))
    return "Which decision would you most like to make easier with better information?";
  return "What would you want the person in this role to have changed after the first three months?";
}

// A job title may rank existing examples. Only the target salutation and
// application line use posting text. No generated or tailored fields are read.
export function applicationCopy(master: MasterResume, workspace: Pick<ApplicationWorkspace,"job">) {
  const title = label(workspace.job?.title, 100);
  const company = label(workspace.job?.company, 90);
  const name = label(master.fullName, 90);
  const terms = new Set(title.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const match = (value: string) =>
    [...terms].filter((term) => value.toLowerCase().split(/[^\p{L}\p{N}]+/u).includes(term)).length;
  const needs = new Set((workspace.job?.rawText || "").slice(0,16000).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  for (const common of ["your","have","from","work","with","will","that","this","about","team","their","years","into","other","role","company"]) needs.delete(common);
  const roles = (Array.isArray(master.experience) ? master.experience : []).flatMap((entry) => {
    const role = label(entry?.role, 95);
    const employer = label(entry?.company, 95);
    if (!role || !employer || !Array.isArray(entry?.bullets)) return [];
    const facts = distinctFacts(entry.bullets);
    if (!facts.length) return [];
    const rank = (line: string) => {
      const words=new Set(line.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
      const relevant=[...words].filter(word=>needs.has(word)).length;
      const outcome=/\bfrom\b.+\bto\b|%|\b(?:cut|reduced|increased|grew|saved)\b/i.test(line);
      return match(line)*4 + relevant*2 + Number(/\d/.test(line)) + Number(outcome)*3;
    };
    const best = [...facts].sort((a, b) => rank(b) - rank(a)).slice(0, 2);
    const position = role + " at " + employer;
    const describe = (points: string[]) => {
      const lines = points.map(sentence);
      if (!lines.every((line) => /^I\s/.test(line))) {
        return position + "\n" + points.map((s) => "• " + s).join("\n");
      }
      if (lines[1] && /^I assisted /.test(lines[0]) && /assistant/i.test(role)) lines.reverse();
      if (lines[1] && /^I (assisted|helped|supported) /.test(lines[1])) {
        lines[1] = lines[1].replace(/^I /, "I also ");
      }
      return "As " + position + ", " + lines.join(" ");
    };
    return [{ position, facts, best, describe, score: match(role) * 9 + rank(best[0]) }];
  });

  if (!roles.length) return { coverLetter: "", headline: "", about: "" };
  const lead = [...roles].sort((a, b) => b.score - a.score)[0];
  const greeting = company ? "Dear " + company + " hiring team," : "Dear hiring team,";
  const opening = title ? "I’m applying for the " + title + " position." : "";
  const invitation = "I’d welcome a conversation about how you approach that question and what I could contribute.";
  const coverLetter = [
    greeting,
    ...(opening ? [opening] : []),
    lead.describe(lead.best),
    question(lead.best.join(" ")) + " " + invitation,
    name ? "Thank you for your time,\n" + name : "Thank you for your time.",
  ].join("\n\n");

  // A LinkedIn profile describes the person, independent of the target job.
  const profile = roles[0];
  const detail = profile.facts.filter((s) => s.length + profile.position.length + 3 <= 220)
    .sort((a, b) => Number(/\d/.test(b)) - Number(/\d/.test(a)))[0];
  const headline = detail ? profile.position + " | " + detail.replace(/\.$/, "") : profile.position;
  const about = roles.slice(0, 3).map((r) => r.describe(r.facts.slice(0, 2))).join("\n\n");
  return { coverLetter, headline, about };
}
