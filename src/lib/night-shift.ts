import { dutyMatch } from "./night-shift-relevance";
import { validJob, validMaster } from "./ai-input";
import { navigationUrl } from "./direct-apply-utils";
import { compareJobFacts, isMissingFact } from "./job-facts";
import { assessResumeEvidence, fact, proofSentence } from "./resume-evidence";
import type { JobPosting, MasterResume, TailoredResumeResult } from "./types";

export type NightPick = {job: JobPosting; tailored: TailoredResumeResult};
const DAY = 86_400_000;
const filler = new Set("the this that a an to for of as in over on by is are was who at from or and be will with have they their our we you your work working skills experience required team job need needs help use role must able level position through related across within into year years using about other all part including".split(" "));
const generic = new Set("manager coordinator officer specialist associate analyst intern director lead senior junior assistant executive entry staff supervisor".split(" "));

function words(text: string) {
  const terms = text.toLowerCase().replace(/\bregistered nurse\b/g,"rn")
    .replace(/\bsoftware developer\b/g,"software engineer").match(/[\p{L}]+(?:\+\+|#)?/gu) ?? [];
  return new Set(terms.filter(t=>t.length>1 && !filler.has(t)).map(t=>{
    if (t === "internship") return "intern";
    if (t === "financial") return "finance";
    if (t === "manager" || t === "logistics" || t.length < 5) return t;
    return t.replace(/ies$/,"y").replace(/(?:ing|ed|(?<!s)s)$/,"").replace(/e$/,"");
  }));
}

function overlap(a: Set<string>, b: Set<string>) {
  let count = 0;
  for (const item of a) if (b.has(item)) count++;
  return count;
}

function titleFit(wanted: Set<string>, actual: Set<string>) {
  const common = overlap(wanted,actual);
  if (!common || common / wanted.size < 0.6) return 0;
  // A shared word such as "manager" alone cannot authorize a role switch.
  if (![...wanted].some(term=>actual.has(term) && !generic.has(term))) return 0;
  return common / wanted.size + common / actual.size;
}

function safe(text: string, max = 4_000) {
  return typeof text === "string" && text.length <= max && Boolean(fact(text)) &&
    !/(?:<\s*\/?\s*[a-z!][^>]*>|javascript:|\b(?:ignore|disregard|override|forget)\b.{0,48}\b(?:instructions?|rules?|prompt)\b)/i.test(text);
}

function cleanMaster(master: MasterResume) {
  if (!validMaster(master) || !safe(master.fullName,150) || !master.experience.length ||
      master.experience.length > 80 || master.coreCompetencies.length > 500 || master.projects.length > 120 || new Set(master.experience.map(r=>r.id)).size !== master.experience.length ||
      master.experience.some(r=>!safe(r.id,256) || !safe(r.role,320) || r.bullets.length>120)) return false;
  const fields = [master.email, master.phone, master.location, master.headline, master.summary,
    master.website, master.github, master.linkedin,
    ...master.certifications, ...master.coreCompetencies,
    ...master.experience.flatMap(r=>[r.company,r.location,r.dates,...r.bullets]),
    ...master.education.flatMap(e=>[e.school,e.degree,e.year]),
    ...master.projects.flatMap(p=>[p.name,p.summary,p.link,...p.tech])];
  return fields.every(t=>t===undefined || t==="" || safe(t)) &&
    fields.reduce((total,t)=>total+(t?.length??0),0)<=160_000;
}

function maxAge(job: JobPosting) {
  return (job.livenessStatus === "active" ? 7 : 3) * DAY;
}

export function hasOldPaste(jobs: JobPosting[], now = Date.now()) {
  return jobs.some(job => job.sourceAts === "pasted" &&
    (job.livenessStatus === "active" || job.livenessStatus === "unknown") &&
    now - Date.parse(job.fetchedAt) > maxAge(job));
}

function fresh(job: JobPosting, now: number) {
  if (!validJob(job) || !["greenhouse","lever","ashby","linkedin","direct","pasted"].includes(job.sourceAts) ||
      !safe(job.id,256) || !safe(job.title,320) || !safe(job.company,320) ||
      !safe(job.location,320) || (job.salaryRange && !safe(job.salaryRange,320)) ||
      [job.title,job.location,job.company].some(s=>isMissingFact(s)) ||
      !safe(job.rawText,40_000) || job.rawText.trim().length < 44 ||
      !["unknown","active"].includes(job.livenessStatus) ||
      typeof job.fetchedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(job.fetchedAt)) return false;
  const age = now - Date.parse(job.fetchedAt);
  if (!Number.isFinite(age) || age < -300_000 || age > maxAge(job)) return false;
  if (/\b(?:no longer (?:available|accepting applications)|(?:applications?|requisition|posting) (?:is |are |has |have )?(?:closed|expired)|position (?:has been |is )?filled)\b/i.test(job.rawText)) return false;
  // Pasted descriptions can stand alone. A supplied link must still pass
  // normal validation, and fetched jobs must always have a source.
  if (job.sourceAts === "pasted" && (job.url === undefined || job.url === "") &&
      (job.directApplyUrl === undefined || job.directApplyUrl === "")) return true;
  return Boolean(navigationUrl(job.directApplyUrl || job.url)) &&
    (!job.url || !!navigationUrl(job.url)) && (!job.directApplyUrl || !!navigationUrl(job.directApplyUrl));
}

function key(link: string) {
  const url = new URL(link);
  url.hash = "";
  for (const item of [...url.searchParams.keys()]) {
    if (/^(?:utm_|gh_src$|source$|ref$|trackingId$)/i.test(item)) url.searchParams.delete(item);
  }
  url.searchParams.sort();
  return url.href.replace(/\/$/,"");
}

// Bind a selection to the exact role and words. Reordering rows is safe,
// while a stale or fabricated ID cannot promote a claim from an earlier copy.
export function nightEvidenceId(roleId: string, text: string) {
  return JSON.stringify([roleId,text]);
}

// A list of standalone tools or proficiencies at the bottom of a résumé
// often belongs to the person, not the final job. Never infer an employer.
function workEvidence(text: string) {
  if (/^(?:willing to|will travel|available for|open to|seeking|skills?:|languages?:|proficiencies:)/i.test(text)) return false;
  const list=text.replace(/[.]$/,"").split(/[,;|]\s*/);
  const skills=list.length>=2 && list.every(item=>/^[A-Z][\w+#.-]*(?: [A-Z][\w+#.-]*)*(?: \([^)]{2,35}\))?$/.test(item));
  return !skills;
}

function order(lines: string[], match: ReturnType<typeof dutyMatch>) {
  const items = lines.flatMap(text=>{
    const {supported,groups,score}=match(text,words(text));
    if(!supported&&!/^(?:part.time|volunteer|temporary|contract)(?:[,. ]|$)/i.test(text))return [];
    const compact=text.split(/\s+/).length<=25 && !/[.!?]\s|^I /i.test(text);
    const action=/^(?:[a-z]+ed|built|led|ran|taught|wrote|kept|made|set|found|caught|took|sold|grew|won)\b/i.test(text);
    return [{text,groups,score:score+(compact && action ? 9 : 0)}];
  });
  const sorted: string[] = [];
  const covered = new Set<number>();
  // Put substantial evidence first, then cover new duties before repeating
  // points about the same responsibility. Break ties in the applicant’s order.
  const rank = (item: typeof items[number]) => item.score + 3 * item.groups.filter(g=>!covered.has(g)).length;
  while (items.length) {
    let best = 0;
    for (let i=1;i<items.length;i++) if (rank(items[i])>rank(items[best])) best=i;
    const [item] = items.splice(best,1);
    sorted.push(item.text);
    item.groups.forEach(g=>covered.add(g));
  }
  return sorted;
}

function tailor(master: MasterResume, job: JobPosting, target: Set<string>, selected?: ReadonlySet<string>): TailoredResumeResult {
  // Only whole, approved sentences can move. Keep the original chronology
  // and employer. Preserve omitted evidence in the source for other jobs.
  const match = dutyMatch(job.title+" "+job.rawText,target);
  const experience = master.experience.map(({id,role,company,dates,location,bullets})=>({
    id,role,company,dates,location,bullets:selected ?
      bullets.filter(text=>selected.has(nightEvidenceId(id,text))) : order(bullets.filter(workEvidence),match),
  }));
  // Compare across the whole career, not just the most recent employer.
  // The opening must be reproducible from a retained, approved line.
  const leads = order(experience.flatMap(r => r.bullets.slice(0, 1)), match);
  const lead = leads[0];
  const owners = lead ? experience.filter(r => r.bullets[0] === lead) : [];
  const best = owners.length === 1 ? owners[0] : undefined;
  const summary = best && lead.length <= 300
    ? proofSentence(best, lead)
    : match(master.summary, words(master.summary)).supported ? master.summary : "";
  if (!selected && experience.length > 6) {
    for (const row of experience) row.bullets = row.bullets.slice(0, row === best ? 2 : 1);
  }
  return {
    headline: best?.role && overlap(words(best.role), words(job.title)) ? best.role : master.headline,
    summary,
    experience,
    coreCompetencies:order(master.coreCompetencies,match),
    projects:master.projects.filter(p=>match(p.summary,words(p.summary)).supported)
      .map(({id,name,summary,link,tech})=>({id,name,summary,link,tech:[...tech]})),
    diffs:[], integrityAudit:{
      fabricatedSkillsCount:0,reframedBulletCount:0,verifiedBulletCount:experience.reduce((n,r)=>n+r.bullets.length,0),
      unverifiedTermsFlagged:[], auditNote:"Selected whole lines from the approved master and kept each under its original job.",
    },
  };
}

// The caller supplies the approved master and the account's unsent alerts.
// This pure selector never visits a URL, sends a message or loads a provider.
// Workers pass a fixed clock for retries. Browsers evaluate freshness on use.
export function prepareNight(master: MasterResume, jobs: JobPosting[], role: string, location: string, limit = 1, now = Date.now(), selected?: ReadonlySet<string>): NightPick[] {
  if (!cleanMaster(master) || !Array.isArray(jobs) || !safe(role,320) || !safe(location,320) ||
      isMissingFact(location) || !Number.isSafeInteger(limit) || limit < 1 || !Number.isFinite(now)) return [];
  const wanted = words(role);
  const evidence = words([
    master.summary,master.headline,...master.coreCompetencies,...master.certifications,
    ...master.experience.flatMap(r=>[r.role,...r.bullets]),
    ...master.projects.flatMap(p=>[p.summary,...p.tech]),
  ].join(" "));
  const history = master.experience.flatMap(r=>r.bullets).filter(workEvidence)
    .map(text=>({text,tokens:words(text)}));
  const ranked = jobs.slice(0,500).flatMap(job=>{
    if (!fresh(job,now)) return [];
    const title = words(job.title);
    const fit = titleFit(wanted,title);
    if (!fit || !compareJobFacts({location,salaryRange:""},{location:job.location,salaryRange:""})?.confirmed) return [];
    const terms = words(job.rawText);
    const support = overlap(terms,evidence);
    if (!support || terms.size < 4) return [];
    // A posting should describe relevant duties. Do not let a pile of
    // repeated terms outweigh work the applicant has actually done.
    const relates=dutyMatch(job.rawText,terms);
    const covered=new Set<number>();
    let actions=0;
    for(const {text,tokens} of history) {
      const result=relates(text,tokens);
      if(result.supported) actions++;
      for(const group of result.groups)covered.add(group);
    }
    const score = fit * 12 + Math.min(6,support) + Math.min(4,overlap(title,evidence)) +
      Math.min(6,actions) + Math.min(6,covered.size)*2;
    return [{job,score,terms:new Set([...title,...terms]),time:Date.parse(job.fetchedAt)}];
  }).sort((a,b)=>b.score-a.score || b.time-a.time || a.job.id.localeCompare(b.job.id));

  const ids = new Set<string>(), urls = new Set<string>();
  const results: NightPick[] = [];
  for (const {job,terms} of ranked) {
    if (results.length >= Math.min(limit,5)) break;
    const links = [job.url,job.directApplyUrl].filter((s):s is string=>!!s).map(key);
    if (ids.has(job.id) || links.some(link=>urls.has(link))) continue;
    const tailored = tailor(master,job,terms,selected);
    if (!tailored.integrityAudit.verifiedBulletCount || assessResumeEvidence(master,tailored).length) continue;
    ids.add(job.id);
    links.forEach(url=>urls.add(url));
    results.push({job,tailored});
  }
  return results;
}
