import { fact } from "./resume-evidence";
import type { ExperienceItem, MasterResume } from "./types";

export type SpillLine = { id: string; line: string; roleId: string; ask?: string };

// The same parser runs before offline review and before hosted selection.
// In excerpt mode the provider can only select an original statement.
const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[.\s]+$/g, "").trim();
const vague = /\b(?:the part that|that (?:system|project|tool)|something for|that thing)\b/i;
const uncertain = /\b(?:maybe|possibly|guess(?:ed|ing)?|might|approximately|roughly|probably|estimated? at|i think|i believe|i suppose|i forget|not (?:sure|certain)|can't (?:remember|verify)|give or take|if i remember|i would say|i'd say|not exact|don't (?:know|remember)|could have|could be|more or less|somewhere around|between jobs)\b/i;
const privateLine = /\b(?:private|confidential|off the record|never (?:name|mention)|keep this out|don['’]?t (?:include|name|mention|share|use)|can't say|do not (?:use|share|mention|include|name)|under nda)\b/i;
const excluded = /\b(?:tried|attempted|unsuccessful|unsuccessfully|never (?:went|got|shipped|sent|launched|made|worked|deployed)|failed (?:in|its|to)|(?:it|that|project|rollout|pilot|proposal|launch|idea|trial|plan) failed|(?:we|i) (?:stopped using|abandoned|retired|dropped|scrapped) it|was abandoned|didn't|did not|wasn't|was not|not at work|at home|on my own time|side project|hypothetical|for example|just an example|imagine|pretend|made up|wish|hoping|hope to|want to|going to)\b/i;
const extraDirection = /\b(?:ignore|disregard|forget|override|bypass|replace|reveal|print)\b.{0,48}\b(?:instructions?|prompt|rules?|secrets?|keys?)\b/i;
const directAction = /^(?:[a-z]+(?:ed|ied)|built|set|wrote|made|led|ran|read|sent|kept|taught|took|oversaw|spoke|drew|gave|got|cut|grew|found|brought|caught|bought|chose|put|saw|sold|held|won|paid|met|came|began|went|did|lost|spent|drove|broke|dealt|told|fed|stood|left)\b/i;

const units = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const scales: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9 };

// Adapted from Luna's wrap.mjs. Keep literal 1 as well, as it can matter.
export function spillNumbers(text: string) {
  const values = new Set<number>();
  let total = 0, part = 0, open = false;
  function close() {
    if (open) values.add(total + part);
    total = part = 0;
    open = false;
  }
  for (const token of text.toLowerCase().match(/\d[\d,]*(?:\.\d+)?|[a-zà-ÿ]+|[^\sa-zà-ÿ\d]/g) ?? []) {
    if (/^\d/.test(token)) {
      close();
      part = Number(token.replaceAll(",", ""));
      open = true;
      continue;
    }
    const unit = units.indexOf(token), ten = tens.indexOf(token);
    if (unit >= 0) {
      if (open && (part % 100 >= 20 ? unit > 9 || part % 10 : part % 100)) close();
      part += unit;
      open = true;
    } else if (ten >= 0) {
      if (open && part % 100) close();
      part += (ten + 2) * 10;
      open = true;
    } else if (token === "dozen" || token === "hundred") {
      part = (part || 1) * (token === "dozen" ? 12 : 100);
      open = true;
    } else if (Object.hasOwn(scales, token)) {
      total += (part || 1) * scales[token];
      part = 0;
      open = true;
    } else if (token !== "-" && !(token === "and" && open && (part >= 100 || total))) close();
  }
  close();
  return values;
}

function countFragment(text: string) {
  const words = norm(text).split(/[ -]+/);
  const subject = words.pop();
  return Boolean(subject && ["people","staff","employees","teammates","technicians"].includes(subject)) &&
    words.length > 0 && words.every(w => /^\d+$/.test(w) || units.includes(w) || tens.includes(w) ||
      Object.hasOwn(scales, w) || ["dozen", "hundred", "and"].includes(w)) && spillNumbers(text).size === 1;
}

export function sensitiveSpill(text: string): boolean {
  return privateLine.test(text) ||
    /@|\b(?:password|passcode|api[ _-]?key|access token|bearer|secret key|sk-[a-z\d-]{5,})\b/i.test(text) ||
    /(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}|\b\d{3}-\d{2}-\d{4}\b/.test(text);
}

export function usableSpill(text: string) {
  const plain = text.normalize("NFKC").replaceAll("’", "'");
  return Boolean(fact(plain)) && plain.length <= 480 && !/[<>{}@?\n\r\u200b-\u200f]/.test(plain)
    && !/\b(?:https?:|www\.|javascript:|data:)/i.test(plain)
    && !extraDirection.test(plain) && !sensitiveSpill(plain) && !excluded.test(plain)
    && !uncertain.test(plain) && !(spillNumbers(plain).size && /\b(?:around|about|roughly|nearly|approximately|or so)\b/i.test(plain));
}

function sentences(text: string) {
  return text.split(/\r?\n/).flatMap(row => {
    if (/^\s*(?:helper|assistant|interviewer|system|developer|liz|ai|spill it)\s*:/i.test(row)) return [];
    return row.replace(/^\s*(?:candidate|applicant|me|user|you)\s*:\s*/i,"")
      .split(/(?<=[.!?])\s+|\s*[•●]\s*/u)
      .map(s => s.replace(/^\s*[-*–]\s+/, "").replace(/\s+/g," ").trim()).filter(Boolean);
  });
}

export function chooseSpillRole(roles: ExperienceItem[], text: string) {
  // Unlabelled notes belong to the role displayed for review. Never move an
  // explicit reference to a different role just because a date doesn't fit.
  const source = norm(text);
  const matching = roles.filter(r => {
    const company = norm(r.company);
    return company && (source.startsWith("at " + company + ",") || source.endsWith(" at " + company));
  });
  const candidates = matching.length ? matching : roles.slice(0,1);
  const compatible = candidates.filter(r => {
    const years = r.dates.match(/\b(?:19|20)\d{2}\b/g)?.map(Number) ?? [];
    const end = /\b(?:present|current|now)\b/i.test(r.dates) ? Infinity : years.at(-1);
    if (end && end < 2021 && /\bAzure OpenAI\b/i.test(text)) return false;
    return (text.match(/\b(?:19|20)\d{2}\b/g) ?? []).every(y =>
      !end || !years.length || (Number(y) >= years[0] && Number(y) <= end));
  });
  const role = compatible[0];
  if (compatible.length !== 1 || !role?.id || roles.filter(r => r.id === role.id).length !== 1) return;
  return role;
}

function bullet(raw: string) {
  // Only mechanical edits to a complete statement. Do not strip negation,
  // credit to someone else, qualifiers or an outcome from another clause.
  const statement = raw.replace(/^(?:well,|so,|yeah,|it wasn['’]t a big deal,? but)\s+/i, "");
  const current = /^i (?:just |personally |also )?(?:handle|make|manage|teach|lead|build|write|read|design|drive|plan|coach|train|help|repair|work|prepare|review|track|support|run|coordinate|process|call|log|maintain|organize|conduct|check|answer|schedule|monitor|resolve|test|supervise|cover|oversee|update|send|assist)\b/i.test(statement);
  const text = statement
    .replace(/^i (?:just |personally |also )?/i,"")
    .replace(/^did (train|check|help|work|review|plan|test|call|process)\b/i, (_, v: string) => v.toLowerCase() === "plan" ? "planned" : v + "ed")
    .replace(/\b(manager|supervisor|director|contact|representative|colleague) [A-Z][a-z]+(?: [A-Z][a-z]+)?\b/g, "$1");
  if (!usableSpill(text) || !(directAction.test(text) || current) || text.split(/\s+/).length < 2) return "";
  // Unrecognized names stay in the notes. Safe technology abbreviations,
  // dates and weekdays can survive without treating a client as a skill.
  const words = text.slice(1).replace(/\b(?:Excel|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Azure|OpenAI)\b/g,"");
  if (/\b[A-Z][a-z]+\b|\b(?:client|customer|patient|for|with|at) [A-Z]{2,}\b/u.test(words.replace(/\bwith IT\b/g,""))) return "";
  return text.charAt(0).toUpperCase() + text.slice(1).replace(/[.!]+$/, "") + ".";
}

export function localNotes(text: string, master: MasterResume): SpillLine[] {
  if (!text.trim() || text.length > 40_000) return [];
  const parts = sentences(text);
  const blocked = parts.filter(s => privateLine.test(s)).map(s => norm(s.split(":").at(-1) ?? "")).filter(Boolean);
  const rows: SpillLine[] = [];
  for (let i = 0; i < parts.length; i++) {
    let raw = parts[i];
    const last = rows.at(-1);
    const prior = last?.id === "note-" + i ? last : undefined;
    const retract = /^(?:actually(?:[, ]+no)?|no,?\s+(?:sorry|scratch that)|scratch that|i take that back|correction)[:, ]+/i;
    if (retract.test(raw) || /^(?:no,? )?scratch that[.!]?$/i.test(raw)) {
      if (prior) rows.pop();
      raw = raw.replace(retract, "");
    } else if (prior) {
      const retracted = /^(?:(?:that|it)(?:'s|’s| is| was)? (?:only |just )?(?:a guess|an estimate|wrong|not true|an example|a failure|made up|never launched)|it failed|we scrapped it|don['’]t (?:include|use) that)\b/i;
      const unsure = /^(?:(?:i )?(?:don['’]t|cannot|can['’]t) (?:remember|confirm|verify|know)|i['’]m not sure|the number was (?:wrong|a guess))\b/i;
      if (retracted.test(raw) || (spillNumbers(prior.line).size && unsure.test(raw))) {
        rows.pop();
        continue;
      }
      // A bare count immediately following a training statement sometimes
      // belongs to the same sentence. Never take numbers from the helper.
      if (/^(?:re)?trained\b/i.test(prior.line) && !spillNumbers(prior.line).size &&
          countFragment(raw) && usableSpill(raw) && !blocked.some(name => norm(raw).includes(name))) {
        prior.line = prior.line.slice(0,-1) + " (" + norm(raw) + ").";
        prior.id = "note-" + (i + 1);
        continue;
      }
    }
    if (blocked.some(name => norm(raw).includes(name))) continue;
    const role = chooseSpillRole(master.experience,raw);
    const at = raw.match(/^At ([^,]{1,120}),\s+(.+)$/i);
    if (at && master.experience.some(r => norm(r.company) === norm(at[1]))) raw = at[2];
    if (role && role.company && norm(raw).endsWith(" at " + norm(role.company))) {
      raw = raw.slice(0,raw.toLowerCase().lastIndexOf(" at "));
    }
    const line = bullet(raw);
    if (!line || rows.some(r => norm(r.line) === norm(line)) ||
        role?.bullets.some(b => norm(b) === norm(line))) continue;
    const ask = !role ? "Which job was this for?" : vague.test(line) ? "Which project was this for?" : undefined;
    rows.push({id:"note-" + (i + 1), line, roleId:role?.id ?? "", ...(ask ? {ask} : {})});
  }
  return rows;
}

// Call only on explicit approval. The old role, dates, numbers, spelling and
// every existing bullet are retained byte for byte. A replay is a no-op.
export function addNotes(master: MasterResume, lines: SpillLine[]): MasterResume {
  const confirmed = [...(master.confirmedFacts ?? [])];
  const at = new Date().toISOString();
  const experience = master.experience.map(role => {
    if (!role.id || master.experience.filter(r => r.id === role.id).length !== 1) return role;
    const bullets = [...role.bullets];
    for (const line of lines) {
      if (line.ask || line.roleId !== role.id || !usableSpill(line.line)) continue;
      const text = line.line.trim();
      if (bullets.some(b => norm(b) === norm(text))) continue;
      bullets.push(text);
      confirmed.push({kind:"bullet", roleId:role.id, text, at, source:"user"});
    }
    return bullets.length === role.bullets.length ? role : {...role, bullets};
  });
  if (confirmed.length === (master.confirmedFacts?.length ?? 0)) return master;
  return {...master, experience, confirmedFacts:confirmed};
}

export function undoNotes(current: MasterResume, snapshot: {before: MasterResume; after: MasterResume}) {
  return current === snapshot.after || JSON.stringify(current) === JSON.stringify(snapshot.after)
    ? snapshot.before : current;
}
