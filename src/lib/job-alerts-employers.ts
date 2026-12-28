import { isRecord } from "./ai-input";
import { parseBoundedJson } from "./bounded-fetch";
import { navigationUrl } from "./direct-apply-utils";
import { htmlToCleanText } from "./html-clean";
import { workdayApiUrl } from "./jd-fetcher";
import { compareJobFacts, countryLabel, extractSalary, isMissingFact } from "./job-facts";
import { ASHBY_BOARDS, GREENHOUSE_BOARDS, LEVER_BOARDS, jobSources, type SourceJob } from "./job-sources";
import { fact, instructionLike } from "./resume-evidence";
import type { JobPosting } from "./types";

export type WorkdayBoard = {
  company: string;
  /** A trusted employer tenant and board, e.g. https://example.wd5.myworkdayjobs.com/Careers. */
  site: string;
  /** Optional known posting URLs instead of the board's sitemap. Never sourced from mail. */
  postings?: string[];
};
type Alert = Pick<JobPosting, "title" | "company" | "location" | "salaryRange" | "id">;
type ReadEmployer = (url: string) => Promise<string>;

const field = (v: unknown, max = 160) =>
  typeof v === "string" && v.length <= max && !/[\p{Cc}\p{Cf}<>]|https?:/iu.test(v) ? fact(v) : "";
const titleKey = (s: string) => s.toLowerCase().replace(/[\s,–—-]+/g, " ").trim();
const companyKey = (s: string) => titleKey(s).replace(/\s+(inc|llc|ltd|corp|corporation)\.?$/, "");
const placeKey = (s: string) => s.toLowerCase().replace(/[.'’]/g, "")
  .replace(/\bsaint\b/g, "st").replace(/\bmissouri\b/g, "mo")
  .replace(/\b(?:united states(?: of america)?|usa?|remote|hybrid|on[- ]?site|in[- ]office|fully|worldwide|anywhere|only)\b/g, "")
  .replace(/[^a-z0-9]+/g, " ").trim();

// An arrangement alone cannot make a far-away hybrid or restricted role eligible.
// The private nearby list specifies complete places, including the state.
function eligible(place: string, remote: boolean | undefined, nearby: string[], fromMail = false) {
  const local = nearby.map(placeKey);
  for (const part of place.split(/\s+\/\s+/).slice(0, 8)) {
    const city = placeKey(part);
    const isRemote = (remote ?? /\bremote\b/i.test(part)) && !/\b(hybrid|on[- ]?site|in[- ]office|not remote)\b/i.test(part);
    // A city in an alert can be the employer's office. Only the employer
    // itself can confirm an opening is available from the applicant's state.
    const office = fromMail && isRemote && compareJobFacts(
      { location: "US", salaryRange: "" }, { location: part, salaryRange: "" },
    )?.confirmed;
    if (isRemote && (office || !city || local.includes(city) ||
        (city.length === 2 && local.some(v => v.endsWith(" " + city))))) {
      return "Remote, US";
    }
    if (city && local.includes(city)) return city;
  }
  return "";
}

export function parseAlert(value: unknown, nearby: string[]): Alert | null {
  if (!isRecord(value)) return null;
  const number = value.linkedinJobId ?? value.jobId ?? value.id;
  const id = Number.isSafeInteger(number) ? String(number) : field(number, 20);
  const title = field(value.title);
  const company = field(value.company);
  const place = field(value.location ?? value.city);
  const mode = field(value.workplaceType, 30);
  const remote = value.remote ?? value.isRemote;
  if (!/^\d{1,20}$/.test(id) || !title || !company ||
      (remote !== undefined && typeof remote !== "boolean") ||
      ((value.location || value.city) && !place)) return null;
  const location = eligible([place, mode].join(" "), remote, nearby, true);
  const salaryRange = field(value.salaryRange ?? value.pay);
  if (!location || ((value.salaryRange || value.pay) && !salaryRange)) return null;
  return { id, title, company, location, salaryRange };
}

const boards = [...GREENHOUSE_BOARDS, ...LEVER_BOARDS, ...ASHBY_BOARDS];
const boardHosts = new Set(["boards-api.greenhouse.io", "api.lever.co", "api.ashbyhq.com"]);

function confirmedLink(job: SourceJob, slug: string) {
  const url = navigationUrl(job.url);
  const id = job.id.replace(/^(gh|lever|ashby)-/, "");
  if (!url || !/^[\w-]{1,128}$/.test(id)) return "";
  const greenhouse = job.sourceAts === "greenhouse";
  const host = greenhouse ? /^(?:job-)?boards\.greenhouse\.io$/ :
    job.sourceAts === "lever" ? /^jobs\.lever\.co$/ : /^jobs\.ashbyhq\.com$/;
  const path = "/" + slug + (greenhouse ? "/jobs/" : "/") + id;
  if (!host.test(url.hostname) || url.pathname.replace(/\/$/, "") !== path) return "";
  return url.origin + path;
}

function active(row: Record<string, unknown>, company: string) {
  const name = row.company_name ?? (isRecord(row.company) ? row.company.name : row.company);
  const address = isRecord(row.address) && isRecord(row.address.postalAddress) ? row.address.postalAddress : {};
  for (const code of [address.addressCountry, row.country, row.countryCode]) {
    if (code && !/^(?:usa?|united states(?: of america)?)$/i.test(countryLabel(code).replace(/\./g, ""))) return false;
  }
  return (!name || companyKey(field(name)) === companyKey(company)) && row.isListed !== false &&
    row.canApply !== false && row.active !== false && row.closed !== true &&
    !/^(?:closed|expired|inactive|unlisted)$/i.test(field(row.status)) &&
    (!row.validThrough || Date.parse(field(row.validThrough)) > Date.now());
}

async function boardJobs(board: typeof boards[number], read: ReadEmployer): Promise<SourceJob[]> {
  // Reuse only the named employer's adapter. The app's search feeds never run here.
  const source = jobSources(board.company, "").find(s =>
    s.name === board.company && boardHosts.has(new URL(s.url).hostname));
  if (!source) return [];
  const text = await read(source.url);
  if (!text) return [];
  try {
    const data = parseBoundedJson(text);
    const rows = Array.isArray(data) ? data : isRecord(data) ? data.jobs : null;
    if (!Array.isArray(rows) || rows.length > 3000) return [];
    const live = rows.filter(r => isRecord(r) && active(r, board.company) &&
      (typeof r.id === "string" || Number.isSafeInteger(r.id)) &&
      (r.isRemote === undefined || typeof r.isRemote === "boolean"));
    const result: SourceJob[] = [];
    for (let i = 0; i < live.length; i += 300) {
      const batch = live.slice(i, i + 300);
      for (const job of source.parse(Array.isArray(data) ? batch : { jobs: batch })) {
        const url = confirmedLink(job, board.slug);
        if (url) result.push({ ...job, url });
      }
    }
    return result;
  } catch { return []; }
}

async function workdayJobs(board: WorkdayBoard, alert: Alert, read: ReadEmployer): Promise<SourceJob[]> {
  const site = navigationUrl(board.site);
  const tenant = site?.hostname.match(/^([\w-]+)\.wd\d+\.myworkdayjobs\.com$/)?.[1];
  if (!site || !tenant || !/^\/[\w-]+\/?$/.test(site.pathname) || site.search || site.hash) return [];
  const name = site.pathname.split("/")[1];
  const root = site.origin + "/" + name;
  const candidates = board.postings ?? Array.from(
    (await read(root + "/siteMap.xml")).matchAll(/<loc>\s*([^<\s]{1,2048})\s*<\/loc>/gi), m => m[1]);
  const urls = new Map<string, string>();
  const prefix = "/wday/cxs/" + tenant + "/" + name + "/job/";
  for (const raw of candidates) {
    const url = navigationUrl(raw);
    if (!url || url.origin !== site.origin || url.search || url.hash) continue;
    const path = url.pathname.replace(/^\/[a-z]{2}-[a-z]{2}\//i, "/");
    const suffix = path.startsWith(prefix) ? path.slice(prefix.length)
      : path.startsWith("/" + name + "/job/") ? path.slice(name.length + 6) : "";
    if (!/^[\w.~-]+(?:\/[\w.~-]+){0,4}$/.test(suffix)) continue;
    const slug = suffix.split("/").at(-1)!.split("_")[0];
    const simplify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!board.postings && simplify(slug) !== simplify(alert.title)) continue;
    const page = site.origin + "/en-US/" + name + "/job/" + suffix;
    const api = workdayApiUrl(new URL(page));
    if (api) urls.set(api, page);
    if (urls.size > 6) return [];
  }
  const result: SourceJob[] = [];
  for (const [api, url] of urls) {
    const text = await read(api);
    if (!text) return []; // A missing contender cannot resolve an ambiguous posting.
    let data;
    try { data = parseBoundedJson(text); } catch { return []; }
    if (!isRecord(data) || !isRecord(data.jobPostingInfo)) return [];
    const info = data.jobPostingInfo;
    const company = isRecord(data.hiringOrganization) ? field(data.hiringOrganization.name) : "";
    if ((company && companyKey(company) !== companyKey(board.company)) || !active(info, board.company)) continue;
    const locations = Array.isArray(info.additionalLocations) ? info.additionalLocations.slice(0, 6) : [];
    result.push({
      id: api, company: board.company, title: field(info.title), url,
      location: [info.location, ...locations].map(v => field(v)).filter(Boolean).join(" / "),
      description: typeof info.jobDescription === "string" ? info.jobDescription : "",
      isRemote: info.isRemote === true || /^remote$/i.test(field(info.remoteType)),
      pay: "", sourceAts: "direct", sourceName: "Workday", publishedAt: "",
    });
  }
  return result;
}

export function employerSearch(nearby: string[], workday: WorkdayBoard[], read: ReadEmployer) {
  const cache = new Map<string, SourceJob[]>();
  return async (alert: Alert): Promise<JobPosting | null> => {
    const sameCompany = (b: { company: string }) => companyKey(b.company) === companyKey(alert.company);
    const tenant = workday.find(sameCompany);
    const board = boards.find(sameCompany);
    let jobs: SourceJob[];
    if (tenant) jobs = await workdayJobs(tenant, alert, read);
    else if (board) {
      jobs = cache.get(board.company) ?? await boardJobs(board, read);
      cache.set(board.company, jobs);
    } else return null;
    const matches = new Map<string, { job: JobPosting; score: number }>();
    for (const row of jobs) {
      if (!field(row.title) || titleKey(row.title) !== titleKey(alert.title)) continue;
      const location = field(row.location, 500);
      const region = eligible(location, row.isRemote || undefined, nearby);
      if (!region || isMissingFact(location)) continue;
      const rawText = htmlToCleanText(row.description).slice(0, 18_000);
      if (rawText.length < 180 || instructionLike(rawText) ||
          /no longer accepting applications|this job has expired|position has been filled|job posting is closed|this role is no longer open/i.test(rawText)) continue;
      const salaryRange = field(row.pay) || extractSalary(rawText);
      const evidence = compareJobFacts(alert, { location: region, salaryRange });
      if (!evidence?.confirmed) continue;
      const now = new Date().toISOString();
      matches.set(row.url, {
        score: evidence.score,
        job: {
          id: "alert-" + alert.id, title: row.title, company: row.company, location,
          salaryRange: salaryRange || "Not listed in posting", rawText,
          sourceAts: row.sourceAts, url: row.url, directApplyUrl: row.url,
          directApplySource: row.sourceName, directApplyCheckedAt: now,
          fetchedAt: now, livenessStatus: "active",
        },
      });
    }
    const [best, second] = [...matches.values()].sort((a, b) => b.score - a.score);
    return best && best.score !== second?.score ? best.job : null;
  };
}
