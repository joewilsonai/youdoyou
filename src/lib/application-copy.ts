import { checkedPage, relatedLine } from "./company-brief";
import { letterRequirements } from "./letter-requirements";
import { fact } from "./resume-evidence";
import { editLine } from "./resume-writing";
import type { ApplicationWorkspace, MasterResume } from "./types";

function label(value: unknown, max: number) {
  const name = text(value, max);
  return /[!?;=]|\.\s+(?:I|we|you|my|our)\b|\b(?:I|we|you)\s+(?:have|am|led|managed|built)|\b(?:required|preferred|qualifications?|salary|skills?|years? of)\b/i.test(name) ? "" : name;
}

function text(value: unknown, max: number) {
  if (typeof value !== "string" || value.length > max || /[\p{Cc}\p{Cf}<>]/u.test(value)) return "";
  const clean = value.trim().replace(/\s+/g, " ");
  if (/^(?:unknown|none|n\/?a|not (?:given|specified|listed)|untitled|tbd|your name)(?:\b|$)/i.test(clean)) return "";
  return fact(clean);
}

// Preserve the whole sentence. Change person only for conventional résumé
// action verbs. Joint work, fragments and quoted language keep their subject.
const actions = new Set((
  "achieved advised analyzed architected arranged assisted audited automated built coached collaborated collected completed coordinated created cut delivered designed developed documented drove established evaluated expanded facilitated founded grew handled helped implemented improved increased introduced launched led maintained managed mentored migrated monitored negotiated onboarded operated optimized organized oversaw owned partnered performed planned prepared processed produced provided raised ran reconciled reduced reported researched resolved reviewed saved scheduled served shipped sold spearheaded supervised supported taught took trained tested tracked updated verified won worked wrote"
).split(" "));
const present = new Map([
  ["assists", "assist"], ["builds", "build"], ["coordinates", "coordinate"],
  ["maintains", "maintain"], ["manages", "manage"], ["prepares", "prepare"],
  ["supports", "support"], ["tracks", "track"], ["works", "work"],
  ["fabricate", "fabricate"], ["prepare", "prepare"], ["coordinate", "coordinate"],
  ["organize", "organize"], ["supervise", "supervise"], ["maintain", "maintain"],
]);

function sentence(value: string) {
  const line = /[.!?]$/.test(value) ? value : value + ".";
  if (/^Responsible for [a-z]+\.$/i.test(line)) return line.replace(/^Responsible for /i, "I was responsible for ");
  // Limit ambiguous openings to recognisable actions. "Review board" or
  // "Filled positions report" may simply name a committee or a document.
  if (/^(?:Review (?:unfilled|open|incoming|pending|new) (?:appointments|requests|orders|cases)|Filled \d+ (?:canceled |cancelled |open )?(?:visits|appointments|shifts|vacancies))\b/i.test(line))
    return "I " + line[0].toLowerCase() + line.slice(1);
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

// A next step can draw on the applicant's topic. It cannot invent what
// they did, what caused a change, or which problems the employer has.
function discussion(facts: string) {
  if (/\bwaitlists?\b/i.test(facts) && /\b(?:appointments?|visits?)\b/i.test(facts))
    return "I’d be glad to talk about how your front desk could fill appointment openings on short notice.";
  if (/\bsales forecasts?\b/i.test(facts) && /\bcoached\b/i.test(facts))
    return "I’d welcome a conversation about how you review deals with new reps and where they need the most support.";
  if (/\bdashboards?\b/i.test(facts))
    return "What decision should someone be able to make from your dashboard without opening another report?";
  if (/\b(?:no[- ]shows|missed appointments)\b/i.test(facts))
    return "I’d like to discuss which appointment reminders are worth testing and how you’d tell whether they worked.";
  if (/(?:^|[.!?] )(?:I )?trained (?:\d+ )?new receptionists?\b/i.test(facts))
    return "I’d welcome a conversation about preparing new receptionists to work independently.";
  if (/\b(?:patient|clinic|appointment)\b/i.test(facts) && /\bwait(?:ing|s)?\b/i.test(facts))
    return "I’d be glad to discuss ways to offer patients an earlier appointment.";
  if (/\b(?:pilots?|prototypes?)\b/i.test(facts) && /\b(?:AI|production)\b/i.test(facts))
    return "I’d like to discuss how you decide when a pilot is ready for production.";
  if (/\binventory\b/i.test(facts) && /\b(?:excel|trackers?|spreadsheets?)\b/i.test(facts))
    return "When a count and a spreadsheet disagree, what does your team check first?";
  if (/\b(?:machine learning|AI|evals?|regression incidents|model inference|LLM)\b/i.test(facts))
    return "I’d be glad to talk through a release decision with your team, including which test results would make me hold a model back.";
  if (/\b(?:cloud|migration|infrastructure|reliability)\b/i.test(facts))
    return "I’d like to talk through which parts of your system are worth changing first and which are best left alone.";
  if (/\brenewals?\b/i.test(facts))
    return "What’s the first sign that an account needs attention before renewal?";
  if (/\b(?:reports?|reporting|analytics)\b/i.test(facts))
    return "Which decision would your team like to make sooner with better reporting?";
  return "I’d welcome a conversation about the work and your team’s priorities.";
}

// Combine only simple actions from one clearly attributed role. A second
// sentence carrying a qualifier or a different subject stays intact.
function letterEvidence(position: string, points: string[], describe: (lines: string[]) => string) {
  const [first, second] = points.map(sentence);
  const simple = (line: string) => /^I [a-z]+ [^.,;:!?]+\.$/.test(line) && actions.has(line.split(" ")[1]);
  if (second && simple(first) && simple(second) && first.length + second.length <= 115 &&
      !/\b(?:and|after|before|with|while|under|during|if|not|never|without|only|but|in|on|since|until|from)\b/i.test(first + " " + second)) {
    return "In my role as " + position + ", " + first.slice(0, -1) + " and " + second.slice(2);
  }
  if (second && /^I (?:handled|was responsible for) /.test(second) && /^I /.test(first)) {
    return describe([points[0], second.replace(/^I (was )?/, (_, was: string) => was ? "I was also " : "I also ")]);
  }
  return describe(points);
}

// An applicant can add their own motivation to this letter. Never fold it
// into the master, the profile, ranking evidence, or a different opening.
export function personalReason(workspace: Pick<ApplicationWorkspace,"job" | "letterReason">) {
  const { job, letterReason: why } = workspace;
  return why && job.id && why.jobId === job.id && why.company === job.company && why.title === job.title
    ? text(why.text, 360) : "";
}

// A job title may rank existing examples. Only the target salutation and
// application line use posting text. No generated or tailored fields are read.
export function applicationCopy(master: MasterResume, workspace: Pick<ApplicationWorkspace,"job" | "letterField" | "letterReason" | "companyPage">) {
  const title = label(workspace.job?.title, 100);
  const company = label(workspace.job?.company, 90);
  const name = label(master.fullName, 90);
  const terms = new Set(title.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const match = (value: string) =>
    [...terms].filter((term) => value.toLowerCase().split(/[^\p{L}\p{N}]+/u).includes(term)).length;
  const needs = new Set((workspace.job?.rawText || "").slice(0,16000).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  for (const common of ["your","have","from","work","with","will","that","this","about","team","their","years","into","other","role","company"]) needs.delete(common);
  const priorities = checkedPage(workspace.job.company, workspace.companyPage)?.topics ?? [];
  const roles = (Array.isArray(master.experience) ? master.experience : []).flatMap((entry) => {
    const role = label(entry?.role, 95);
    const employer = label(entry?.company, 95);
    if (!role || !employer || !Array.isArray(entry?.bullets)) return [];
    const facts = distinctFacts(entry.bullets);
    if (!facts.length) return [];
    const words = (line: string) => new Set(line.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
    const rank = (line: string, covered?: Set<string>) => {
      const relevant = [...words(line)].filter(word => needs.has(word));
      const fit = relevant.reduce((score, word) => score + (covered?.has(word) ? -1 : 2), 0);
      const outcome = /\bfrom\b.+\bto\b|%|\b(?:cut|reduced|increased|grew|saved)\b/i.test(line);
      return match(line) * 4 + fit + Number(priorities.some(p => relatedLine(line, p))) * 2 + Number(/\d/.test(line)) + Number(outcome) * 3;
    };
    // Prefer an additional requirement over repeating the strongest example.
    const [first, ...rest] = facts.map(editLine).sort((a, b) => rank(b) - rank(a));
    const covered = words(first);
    const best = [first, ...rest.sort((a, b) => rank(b, covered) - rank(a, covered)).slice(0, 1)];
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
  const reason = personalReason(workspace);
  const opening = [title ? "I’m applying for the " + title + " position." : "", reason].filter(Boolean).join(" ");
  const example = letterEvidence(lead.position, lead.best, lead.describe);
  const followUp = discussion(lead.best.join(" "));
  const leadWithResult = !reason && /\bfrom\b.+\bto\b|%/i.test(lead.best[0]);
  const coverLetter = !letterRequirements(workspace.job.rawText, workspace.letterField).allowDraft ? "" : [
    greeting,
    leadWithResult ? example : opening,
    leadWithResult ? [opening, followUp].filter(Boolean).join(" ") : example,
    leadWithResult ? "" : followUp,
    name ? "Thank you for considering my application.\n" + name : "Thank you for considering my application.",
  ].filter(Boolean).join("\n\n");

  // A LinkedIn profile describes the person, independent of the target job.
  const profile = roles[0];
  const detail = profile.facts.filter((s) => s.length + profile.position.length + 3 <= 220)
    .sort((a, b) => Number(/\d/.test(b)) - Number(/\d/.test(a)))[0];
  const headline = detail ? profile.position + " | " + detail.replace(/\.$/, "") : profile.position;
  const about = roles.slice(0, 3).map((r) => r.describe(r.facts.slice(0, 2))).join("\n\n");
  return { coverLetter, headline, about };
}
