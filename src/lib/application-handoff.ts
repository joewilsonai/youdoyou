import {inUS,loadQuestions,preferences,proposeFormAnswers,type Preferences} from "./application-questions";
import { buildResumeFilename } from "./cv-renderer";
import { navigationUrl } from "./direct-apply-utils";
import { assessResumeEvidence } from "./resume-evidence";
import { STUDIO_OWNER_KEY, studioStorage } from "./storage";
import type { ApplicationWorkspace, MasterResume, TailoredResumeResult } from "./types";

export type Review = { workspaceId: string; master: MasterResume; tailored: TailoredResumeResult };
type Answer = { source: "user"; question: string; answer: string };
type Progress = { url: string; step: string; updatedAt: string };
type Approval = { digest: string; createdAt: string; sharedAt?: string; progress?: Progress };
const steps = ["My Information", "My Experience", "Application Questions", "Resume", "Review", "Sign in", "Voluntary Disclosures"];

// Match the panel's posting identities. A different tenant on the same host is a different employer.
export function posting(value: unknown) {
  const url = navigationUrl(value);
  if (!url || /%(?:2f|5c|2e|00|25)/i.test(url.pathname)) return null;
  const path = url.pathname.replace(/\/+$/, "");
  const host = url.hostname;
  let id;
  if (/^[a-z0-9-]+(?:\.wd\d+)?\.myworkdayjobs\.com$/.test(host)) {
    id = path.match(/^(\/(?:[^/]+\/){1,3}job\/(?:[^/]+\/)*?[^/]+?)(?:\/apply(?:\/(?:manually|autofillWithResume|useMyLastApplication|autofill|applyManually))?)?$/i)?.[1];
    if (/\/apply\//i.test(id || "")) return null;
  } else if (/^(?:job-)?boards(?:\.[a-z]{2})?\.greenhouse\.io$/.test(host)) {
    id = path.match(/^(\/[^/]+\/jobs\/\d+)(?:\/application)?$/)?.[1];
  } else if (/^jobs(?:\.[a-z]{2})?\.lever\.co$/.test(host)) {
    id = path.match(/^(\/[^/]+\/[a-zA-Z0-9_-]+)(?:\/apply)?$/)?.[1];
  } else if (host === "jobs.ashbyhq.com") {
    id = path.match(/^(\/[^/]+\/[a-zA-Z0-9_-]+)(?:\/application)?$/)?.[1];
  }
  return id ? { id: url.origin + id, url: url.origin + path } : null;
}

// Application details stay out of the AI prompts, workspace exports and tracker.
// studioStorage also invalidates stale tabs and clears all youdoyou.* keys on logout.
function area(owner: string) {
  try {
    const storage = studioStorage();
    return owner && storage?.getItem(STUDIO_OWNER_KEY) === owner ? storage : null;
  } catch { return null; }
}
export function clearApplicationData() {
  try {
    const storage = studioStorage();
    if (!storage) return;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith("youdoyou.application.") || key?.startsWith("youdoyou.answers.")) storage.removeItem(key);
    }
  } catch { /* Blocked storage cannot be used by this bridge. */ }
}

function read(owner: string, key: string) {
  try { return JSON.parse(area(owner)?.getItem(key) || "null"); } catch { return null; }
}
function write(owner: string, key: string, value: unknown) {
  try {
    const storage = area(owner);
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}
const preferencesKey=(owner:string)=>"youdoyou.answers.preferences."+owner;
export function readPreferences(owner:string){return preferences(read(owner,preferencesKey(owner)))}
export function savePreferences(owner:string,prefs:Preferences){return write(owner,preferencesKey(owner),preferences(prefs))}
const answerKey = (owner: string) => "youdoyou.answers.v1." + owner;
const approvalKey = (owner: string, id: string) => "youdoyou.application.v1." + owner + "." + id;
const restricted = [
  /\b(?:pass\w*|pwd\w*|pin(?:\d+|number|field|code|input)?|otp|mfa|2fa|login|log in|sign\w*|e ?sign\w*|register|account|username|user name|credentials?|secrets?|security|verification)\b/i,
  /\b(?:one time|auth\w* code|token\w*|captcha|cvv|cvc|credit card|ssn\w*|national id|tax id|license|birth\w*|dob)\b/i,
  /\b(?:initials|consent\w*|agree\w*|certify|attest\w*|acknowledg\w*|terms|privacy|accept\w*|opt in|subscribe|marketing|declaration|waiver|authorization to (contact|release)|submit\w*)\b/i,
  /\b(?:disclos\w*|voluntary|self ident\w*|demograph\w*|equal (employment|opportunity)|eeo\w*)\b/i,
  /\b(?:gender\w*|pronouns?|sex\w*|lgbt\w*|transgender|male|female|race|racial|ethnic\w*|hispanic)\b/i,
  /\b(?:veteran\w*|military|disab\w*|health|medical|religio\w*|nationality|national origin|citizen\w*|marital|pregnan\w*|age)\b/i,
  /\b(?:criminal|convict\w*|felon\w*|accommodation\w*|diversity|protected status|bearer|api key)\b/i,
];
const workQuestion = /\b(?:right to work|work authori[zs]ation|(?:authori[sz]ed|eligible|permitted|able) to work|sponsor\w*|notice|salary|pay|compensation|start date|available to start)\b/i;

export function safeAnswer(entry: Partial<Record<keyof Answer, unknown>> | null): Answer | null {
  if (entry?.source !== "user" || typeof entry.question !== "string" || typeof entry.answer !== "string") return null;
  const question = entry.question.trim();
  const answer = entry.answer.trim();
  const all = question + " " + answer;
  if (!question || !answer || question.length > 300 || answer.length > 2000 || !workQuestion.test(question) ||
    /[\p{Cc}\p{Cf}]|\d{3}-\d{2}-\d{4}|\d{9,}|:\/\//u.test(all) ||
    /\b(?:verificationcode|securitycode|otp|password|terms)(?:number|field|input|code|confirm|status|answer|check|box|\d+)\b/i.test(all)) return null;
  const words = all.normalize("NFKC").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[^\p{L}\p{N}]+/gu, " ");
  if (restricted.some(pattern => pattern.test(words))) return null;
  return { question, answer, source: "user" };
}

export function readAnswers(owner: string): Answer[] {
  const list = read(owner, answerKey(owner));
  return Array.isArray(list) ? list.slice(0, 100).map(safeAnswer).filter((x): x is Answer => !!x) : [];
}
export function saveAnswer(owner: string, entry: Parameters<typeof safeAnswer>[0]) {
  const answer = safeAnswer(entry);
  if (!answer) return false;
  const others = readAnswers(owner).filter(item => item.question !== answer.question);
  return write(owner, answerKey(owner), [answer, ...others].slice(0, 100));
}
export function removeAnswer(owner: string, question: string) {
  return write(owner, answerKey(owner), readAnswers(owner).filter(entry => entry.question !== question));
}

const messages = new Set(["YOUDOYOU_EXT_READY", "YOUDOYOU_EXT_APPLY_PACKET",
  "YOUDOYOU_EXT_SAVE_ANSWER", "YOUDOYOU_EXT_APPLICATION_PROGRESS"]);
export function acceptedMessage(event: MessageEvent, owner: string, version: string) {
  if (event.source !== window || event.origin !== window.location.origin || !area(owner)) return null;
  const msg = event.data;
  return msg?.source === "youdoyou-extension" && msg.ownerId === owner && msg.version === version &&
    messages.has(msg.type) ? msg : null;
}

export function targetFor(ws: ApplicationWorkspace) {
  if (ws.isDemo || ws.imported || ws.resumePending || ws.appliedAt ||
    !["evaluated", "shortlisted"].includes(ws.trackerStatus) || ws.job.livenessStatus === "closed") return null;
  return posting(ws.job.directApplyUrl || ws.job.url);
}

function reviewed(master: MasterResume, ws: ApplicationWorkspace, review: Review | null) {
  return review?.workspaceId === ws.id && review.master === master && review.tailored === ws.tailored &&
    !assessResumeEvidence(master, ws.tailored).length;
}

export async function preparePacket(owner: string, master: MasterResume, ws: ApplicationWorkspace, review: Review | null) {
  const target = targetFor(ws);
  if (!target || !area(owner) || !reviewed(master, ws, review)) return null;
  const strings = (values: unknown[]) => values.every(v => typeof v === "string");
  if (!strings([ws.id, ws.job.title, ws.job.company, ...ws.tailored.coreCompetencies]) ||
    ws.tailored.experience.some(e => !strings([e.role, e.company, e.location, e.dates, ...e.bullets])) ||
    master.education.some(e => !strings([e.school, e.degree, e.year]))) return null;
  const { tailored, job } = ws;
  const { fullName, email, phone, location, linkedin, website, github } = master;
  const links = [linkedin, website, github, ...tailored.projects.map(p => p.link)];
  if (links.some(link => link && /:\/\/[^/]*@|[?&#](?:token|code|secret|password|api[_-]?key|access_token)=/i.test(link))) return null;
  // Use the same evidence gate and file generator as the manual Word download.
  const { resumeDocument } = await import("./resume-documents");
  const blob = await resumeDocument(master, tailored, "docx");
  if (!blob.size || blob.size > 3 * 1024 * 1024) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  if (!area(owner)) return null;
  const prefs=readPreferences(owner);
  const {authorized,sponsorship,start,...profile}=prefs;
  const form=(authorized||sponsorship||start)?await loadQuestions(target.url):undefined;
  if(!area(owner)||JSON.stringify(prefs)!==JSON.stringify(readPreferences(owner)))return null;
  const formAnswers=form?proposeFormAnswers(form,prefs,tailored.experience.flatMap(r=>r.bullets)):[];
  const savedAnswers = readAnswers(owner);
  const current = tailored.experience.filter(e => /\b(?:present|current|now)\b/i.test(e.dates));
  const names = fullName.trim().split(/\s+/);
  const fields = {
    fullName, email, phone, location, linkedin, website, github, summary: tailored.summary,
    ...(names.length === 2 && { firstName: names[0], lastName: names[1] }),
    ...(current.length === 1 && { currentRole: current[0].role, currentCompany: current[0].company })
  };
  return {
    approved: true, workspaceId: ws.id, title: job.title, company: job.company, directApplyUrl: target.url,
    ...Object.fromEntries(Object.entries(fields).filter(([, v]) => typeof v === "string" && v)),
    experience: tailored.experience.map(({ role, company, location, dates, bullets }) => ({ role, company, location, dates, bullets })),
    education: master.education.map(({ school, degree, year }) => ({ school, degree, year })),
    coreCompetencies: tailored.coreCompetencies,
    ...profile,
    ...(form&&inUS(form.location)&&{workCountry:"US"}),
    ...(formAnswers.length&&{formAnswers}),
    ...(savedAnswers.length && { savedAnswers }),
    resumeFile: {
      name: buildResumeFilename(fullName, job) + ".docx",
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", base64: btoa(binary)
    },
  };
}

// Keep only a digest of the approved document and posting, never a second copy of the file.
async function digest(master: MasterResume, ws: ApplicationWorkspace) {
  const { fullName, headline, email, phone, location, linkedin, github, website, education, certifications } = master;
  // Arrays keep the digest stable when database JSON reorders object keys.
  const { tailored } = ws;
  const text = JSON.stringify([
    ws.id, ws.job.title, ws.job.company, targetFor(ws)?.id, tailored.headline, tailored.summary,
    tailored.coreCompetencies, tailored.experience.map(e => [e.role, e.company, e.dates, e.location, e.bullets]),
    tailored.projects.map(p => [p.name, p.summary, p.link, p.tech]),
    fullName, headline, email, phone, location, linkedin, github, website,
    education.map(e => [e.school, e.degree, e.year]), certifications,
  ]);
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}
export function storedApproval(owner: string, id: string): Approval | null {
  const value = read(owner, approvalKey(owner, id));
  return typeof value?.digest === "string" && Number.isFinite(Date.parse(value.createdAt)) ? value : null;
}
export async function recordApproval(owner: string, master: MasterResume, ws: ApplicationWorkspace, review: Review | null,
  now = new Date(), shared = false) {
  if (!area(owner) || !targetFor(ws) || !reviewed(master, ws, review)) return false;
  const hash = await digest(master, ws);
  const previous = storedApproval(owner, ws.id);
  const createdAt = ws.statusHistory?.find(e => e.type === "resume_rewritten")?.timestamp || ws.lastRefreshedAt || ws.createdAt;
  const record = previous?.digest === hash ? previous : {
    digest: hash, createdAt: createdAt && Date.parse(createdAt) <= now.getTime() ? createdAt : now.toISOString(),
  };
  return write(owner, approvalKey(owner, ws.id), shared ? { ...record, sharedAt: now.toISOString() } : record);
}

function progressFor(ws: ApplicationWorkspace, value: Partial<Progress> | undefined, now: Date): Progress | null {
  const target = targetFor(ws);
  const dest = posting(value?.url);
  const updatedAt = value?.updatedAt;
  if (!target || !dest || dest.id !== target.id || typeof updatedAt !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(updatedAt) ||
    !Number.isFinite(Date.parse(updatedAt)) || Date.parse(updatedAt) > now.getTime()) return null;
  return { url: dest.url, updatedAt, step: value?.step && steps.includes(value.step) ? value.step : "Application" };
}

export async function saveProgress(owner: string, master: MasterResume, ws: ApplicationWorkspace,
  data: Partial<Progress> & { workspaceId?: string }, now = new Date()) {
  const progress = progressFor(ws, data, now);
  if (!progress || data.workspaceId !== ws.id || assessResumeEvidence(master, ws.tailored).length) return false;
  const hash = await digest(master, ws);
  const record = storedApproval(owner, ws.id);
  if (!record?.sharedAt || record.digest !== hash || Date.parse(progress.updatedAt) < Date.parse(record.sharedAt) ||
    (record.progress && Date.parse(record.progress.updatedAt) >= Date.parse(progress.updatedAt))) return false;
  return write(owner, approvalKey(owner, ws.id), { ...record, progress });
}

export async function nextApplication(owner: string, master: MasterResume, workspaces: ApplicationWorkspace[], now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const candidates = await Promise.all(workspaces.map(async ws => {
    const record = storedApproval(owner, ws.id);
    const target = targetFor(ws);
    if (!record || !target) return null;
    const progress = record.sharedAt && progressFor(ws, record.progress, now) || null;
    const time = Date.parse(progress?.updatedAt || record.createdAt);
    if (time >= midnight || record.digest !== await digest(master, ws) || assessResumeEvidence(master, ws.tailored).length) return null;
    return { ws, time, url: progress?.url || target.url, step: progress?.step };
  }));
  return candidates.filter(c => c !== null).sort((a, b) => b.time - a.time).at(0) ?? null;
}
