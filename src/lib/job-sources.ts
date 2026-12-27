import { decodeHtmlEntities } from "./html-clean";
import type { JobPosting } from "./types";

/** One opening as a source lists it, before it is scored against the search. */
export interface SourceJob {
  id: string;
  title: string;
  company: string;
  location: string;
  /** "" when the source gives no pay of its own. */
  pay: string;
  url: string;
  sourceAts: Extract<
    JobPosting["sourceAts"],
    "greenhouse" | "lever" | "ashby" | "direct"
  >;
  sourceName: string;
  /** The employer or feed says outright that the job is remote. */
  isRemote: boolean;
  publishedAt: string;
  /** Description as published: HTML or plain text. */
  description: string;
}

export interface JobSource {
  name: string;
  url: string;
  timeoutMs: number;
  parse: (data: unknown) => SourceJob[];
}

type Board = { slug: string; company: string };

// Every board added in December 2026 was seen with open jobs at its public address first.
export const GREENHOUSE_BOARDS: Board[] = [
  { slug: "anthropic", company: "Anthropic" },
  { slug: "vercel", company: "Vercel" },
  { slug: "stripe", company: "Stripe" },
  { slug: "databricks", company: "Databricks" },
  { slug: "cloudflare", company: "Cloudflare" },
  { slug: "figma", company: "Figma" },
  { slug: "scaleai", company: "Scale AI" },
  { slug: "airtable", company: "Airtable" },
  { slug: "gleanwork", company: "Glean" },
  { slug: "brex", company: "Brex" },
  { slug: "intercom", company: "Fin (Intercom)" },
  { slug: "hubspotjobs", company: "HubSpot" },
  { slug: "gitlab", company: "GitLab" },
  { slug: "datadog", company: "Datadog" },
  { slug: "mongodb", company: "MongoDB" },
  { slug: "twilio", company: "Twilio" },
  { slug: "asana", company: "Asana" },
  { slug: "duolingo", company: "Duolingo" },
  { slug: "klaviyo", company: "Klaviyo" },
  { slug: "braze", company: "Braze" },
  { slug: "gusto", company: "Gusto" },
  { slug: "togetherai", company: "Together AI" },
  { slug: "reddit", company: "Reddit" },
  { slug: "calendly", company: "Calendly" },
  { slug: "samsara", company: "Samsara" },
  { slug: "toast", company: "Toast" },
  { slug: "mixpanel", company: "Mixpanel" },
  { slug: "coinbase", company: "Coinbase" },
  { slug: "airbnb", company: "Airbnb" },
  { slug: "dropbox", company: "Dropbox" },
  { slug: "coursera", company: "Coursera" },
];

export const ASHBY_BOARDS: Board[] = [
  { slug: "openai", company: "OpenAI" },
  { slug: "linear", company: "Linear" },
  { slug: "notion", company: "Notion" },
  { slug: "ramp", company: "Ramp" },
  { slug: "vanta", company: "Vanta" },
  { slug: "perplexity", company: "Perplexity" },
  { slug: "elevenlabs", company: "ElevenLabs" },
  { slug: "cohere", company: "Cohere" },
  { slug: "harvey", company: "Harvey" },
  { slug: "decagon", company: "Decagon" },
  { slug: "sierra", company: "Sierra" },
  { slug: "langchain", company: "LangChain" },
  { slug: "supabase", company: "Supabase" },
  { slug: "replit", company: "Replit" },
  { slug: "zapier", company: "Zapier" },
  { slug: "lovable", company: "Lovable" },
  { slug: "writer", company: "Writer" },
  { slug: "synthesia", company: "Synthesia" },
  { slug: "posthog", company: "PostHog" },
  { slug: "n8n", company: "n8n" },
  { slug: "plaid", company: "Plaid" },
  { slug: "modal", company: "Modal" },
  { slug: "attio", company: "Attio" },
  { slug: "docker", company: "Docker" },
  { slug: "snowflake", company: "Snowflake" },
];

export const LEVER_BOARDS: Board[] = [
  { slug: "palantir", company: "Palantir" },
  { slug: "gohighlevel", company: "HighLevel" },
  { slug: "outreach", company: "Outreach" },
  { slug: "veeva", company: "Veeva" },
  { slug: "zoox", company: "Zoox" },
  { slug: "wealthfront", company: "Wealthfront" },
];

const MAX_ROWS_PER_SOURCE = 300;
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const MAX_CONCURRENT = 4;
const MAX_SEARCH_MS = 12_000;

const text = (value: unknown) =>
  typeof value === "string" ? decodeHtmlEntities(value.slice(0, 512)).trim().slice(0, 256) : "";

/** YYYY-MM-DD from an ISO date, or a Unix time in seconds or milliseconds. */
function day(value: unknown): string {
  if (typeof value === "string") return value.slice(0, 10);
  if (typeof value !== "number" || !(value > 0)) return "";
  const date = new Date(value < 1e11 ? value * 1000 : value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

const SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£" };

/** "$90,000 - $120,000", "$15 - $16 per hour", "PHP 30,000 - PHP 35,000 per month". */
export function formatPay(
  min: unknown,
  max: unknown,
  currency?: string | null,
  period?: string | null
): string {
  const [low, high] = [Number(min), Number(max)];
  if (!(low > 0) || !(high > 0)) return "";
  const code = (text(currency) || "USD").slice(0, 8).toUpperCase();
  const amount = (n: number) =>
    `${SYMBOLS[code] ?? `${code} `}${n.toLocaleString("en-US")}`;
  const per = /hour|day|week|month/i.exec(text(period).replace(/dai/i, "day"));
  return `${amount(low)} - ${amount(high)}${per ? ` per ${per[0].toLowerCase()}` : ""}`;
}

function withRemote(location: string, remote: boolean): string {
  if (!remote) return location || "See posting";
  if (!location) return "Remote";
  return /^remote/i.test(location) ? location : `Remote (${location})`;
}

function rows<T>(data: unknown, key?: string): T[] {
  const list = key ? (data as Record<string, unknown> | null)?.[key] : data;
  return Array.isArray(list)
    ? list.slice(0, MAX_ROWS_PER_SOURCE).filter((row) => row && typeof row === "object")
    : [];
}

function greenhouse({ slug, company }: Board): JobSource {
  return {
    name: company,
    url: `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`,
    timeoutMs: 8000,
    parse: (data) =>
      rows<{
        id: number;
        title?: string;
        absolute_url: string;
        location?: { name?: string };
        updated_at?: string;
        content?: string;
      }>(data, "jobs").map((j) => ({
        id: `gh-${j.id}`,
        title: text(j.title),
        company,
        location: text(j.location?.name) || "See posting",
        pay: "",
        url: j.absolute_url,
        sourceAts: "greenhouse",
        sourceName: "Greenhouse",
        isRemote: false,
        publishedAt: day(j.updated_at),
        description: j.content || j.title || "",
      })),
  };
}

function ashby({ slug, company }: Board): JobSource {
  return {
    name: company,
    url: `https://api.ashbyhq.com/posting-api/job-board/${slug}`,
    timeoutMs: 8000,
    parse: (data) =>
      rows<{
        id: string;
        title?: string;
        jobUrl: string;
        location?: string;
        publishedAt?: string;
        descriptionPlain?: string;
        descriptionHtml?: string;
        isRemote?: boolean;
      }>(data, "jobs").map((j) => ({
        id: `ashby-${j.id}`,
        title: text(j.title),
        company,
        location: withRemote(text(j.location), Boolean(j.isRemote)),
        pay: "",
        url: j.jobUrl,
        sourceAts: "ashby",
        sourceName: "Ashby",
        isRemote: Boolean(j.isRemote),
        publishedAt: day(j.publishedAt),
        description: j.descriptionPlain || j.descriptionHtml || j.title || "",
      })),
  };
}

function lever({ slug, company }: Board): JobSource {
  return {
    name: company,
    url: `https://api.lever.co/v0/postings/${slug}?mode=json`,
    timeoutMs: 8000,
    parse: (data) =>
      rows<{
        id: string;
        text?: string;
        hostedUrl: string;
        createdAt?: number;
        workplaceType?: string;
        categories?: { location?: string; allLocations?: string[] };
        descriptionPlain?: string;
        lists?: Array<{ text?: string; content?: string }>;
        additionalPlain?: string;
        salaryRange?: {
          min?: number;
          max?: number;
          currency?: string;
          interval?: string;
        };
      }>(data).map((j) => {
        const isRemote = j.workplaceType === "remote";
        const places = j.categories?.allLocations?.length
          ? j.categories.allLocations.slice(0, 12).join(" / ")
          : j.categories?.location;
        const pay = j.salaryRange;
        return {
          id: `lever-${j.id}`,
          title: text(j.text),
          company,
          location: withRemote(text(places), isRemote),
          pay: formatPay(pay?.min, pay?.max, pay?.currency, pay?.interval),
          url: j.hostedUrl,
          sourceAts: "lever",
          sourceName: "Lever",
          isRemote,
          publishedAt: day(j.createdAt),
          description: [
            j.descriptionPlain,
            ...(j.lists || []).slice(0, 32).map((l) => `${l.text || ""}\n${l.content || ""}`),
            j.additionalPlain,
          ]
            .filter(Boolean)
            .join("\n\n"),
        };
      }),
  };
}

const FEED = { sourceAts: "direct", isRemote: true } as const;

function remotive(phrase: string): JobSource {
  return {
    name: "Remotive",
    url: `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(phrase)}&limit=24`,
    timeoutMs: 6500,
    parse: (data) =>
      rows<{
        id: number;
        url: string;
        title?: string;
        company_name?: string;
        candidate_required_location?: string;
        salary?: string;
        description?: string;
        publication_date?: string;
      }>(data, "jobs").map((j) => ({
        ...FEED,
        id: `rem-${j.id}`,
        title: text(j.title),
        company: text(j.company_name),
        location: text(j.candidate_required_location) || "Remote",
        pay: text(j.salary),
        url: j.url,
        sourceName: "Remotive",
        publishedAt: day(j.publication_date),
        description: j.description || "",
      })),
  };
}

function jobicy(tag: string): JobSource {
  return {
    name: "Jobicy",
    url: `https://jobicy.com/api/v2/remote-jobs?count=20&tag=${encodeURIComponent(tag)}`,
    timeoutMs: 6500,
    parse: (data) =>
      rows<{
        id: number;
        url: string;
        jobTitle?: string;
        companyName?: string;
        jobGeo?: string;
        salaryMin?: number;
        salaryMax?: number;
        salaryCurrency?: string;
        salaryPeriod?: string;
        jobExcerpt?: string;
        jobDescription?: string;
        pubDate?: string;
      }>(data, "jobs").map((j) => ({
        ...FEED,
        id: `jobicy-${j.id}`,
        title: text(j.jobTitle),
        company: text(j.companyName),
        location: text(j.jobGeo) || "Remote",
        pay: formatPay(j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod),
        url: j.url,
        sourceName: "Jobicy",
        publishedAt: day(j.pubDate),
        description: j.jobDescription || j.jobExcerpt || "",
      })),
  };
}

/** Terms: credit Himalayas, and send people to `applicationLink` to apply. */
function himalayas(phrase: string): JobSource {
  return {
    name: "Himalayas",
    url: `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(phrase)}`,
    timeoutMs: 6500,
    parse: (data) =>
      rows<{
        guid: string;
        title?: string;
        companyName?: string;
        applicationLink: string;
        // Names in some answers, objects in others.
        locationRestrictions?: Array<string | { name?: string }>;
        minSalary?: number | null;
        maxSalary?: number | null;
        currency?: string | null;
        salaryPeriod?: string | null;
        pubDate?: number;
        description?: string;
        excerpt?: string;
      }>(data, "jobs").map((j) => ({
        ...FEED,
        id: `himalayas-${j.guid}`,
        title: text(j.title),
        company: text(j.companyName),
        location:
          (j.locationRestrictions || []).slice(0, 12)
            .map((l) => text(typeof l === "string" ? l : l?.name))
            .filter(Boolean)
            .join(", ") || "Worldwide",
        pay: formatPay(j.minSalary, j.maxSalary, j.currency, j.salaryPeriod),
        url: j.applicationLink,
        sourceName: "Himalayas",
        publishedAt: day(j.pubDate),
        description: j.description || j.excerpt || "",
      })),
  };
}

/** Terms: name Remote OK as the source and link to the job's page there. */
const REMOTE_OK: JobSource = {
  name: "Remote OK",
  url: "https://remoteok.com/api",
  timeoutMs: 6500,
  parse: (data) =>
    rows<{
      id?: string;
      url: string;
      position?: string;
      company?: string;
      location?: string;
      salary_min?: number;
      salary_max?: number;
      date?: string;
      description?: string;
    }>(data)
      .filter((j) => j.id && j.position) // the first row is their legal notice
      .map((j) => ({
        ...FEED,
        id: `remoteok-${j.id}`,
        title: text(j.position),
        company: text(j.company),
        location: text(j.location) || "Remote",
        pay: formatPay(j.salary_min, j.salary_max),
        url: j.url,
        sourceName: "Remote OK",
        publishedAt: day(j.date),
        description: j.description || "",
      })),
};

// These counts are also displayed in the UI. Each search gets four feeds and
// a mix of employer boards, with any employer named in the query first.
export const COMPANY_COUNT = 12;
export const SOURCE_COUNT = COMPANY_COUNT + 4;

const CORE_BOARDS = new Set([
  "Anthropic", "GitLab", "Reddit", "Vercel", "OpenAI", "Linear", "Palantir", "Outreach",
]);

export function jobSources(phrase: string, tag: string): JobSource[] {
  const employers = [
    ...GREENHOUSE_BOARDS.map(greenhouse),
    ...ASHBY_BOARDS.map(ashby),
    ...LEVER_BOARDS.map(lever),
  ];
  const query = phrase.toLowerCase();
  const named = employers.filter(s => query.includes(s.name.toLowerCase()));
  const core = employers.filter(s => CORE_BOARDS.has(s.name));
  const others = employers.filter(s => !CORE_BOARDS.has(s.name));
  // Vary the remaining boards by query, keeping repeated searches consistent.
  let start = 0;
  for (const char of query) start = (start * 31 + char.charCodeAt(0)) % others.length;
  const selected = new Set([...named, ...core, ...others.slice(start), ...others.slice(0, start)]);
  return [
    remotive(phrase),
    jobicy(tag),
    himalayas(phrase),
    REMOTE_OK,
    ...Array.from(selected).slice(0, COMPANY_COUNT),
  ];
}

function boundedRows(jobs: SourceJob[]): SourceJob[] {
  return jobs.slice(0, MAX_ROWS_PER_SOURCE).filter(job =>
    job.title && typeof job.url === "string" && job.url.length <= 4096 &&
    typeof job.description === "string" && job.id.length <= 256
  ).map(job => ({
    ...job,
    location: job.location.slice(0, 256),
    description: job.description.slice(0, 32_000),
  }));
}

/** Each source gets one request. Skip unavailable or oversized feeds and keep
 * successful answers. Even callers supplying their own queue can't raise caps. */
export async function readJobSources(
  sources: JobSource[],
  onJobs: (jobs: SourceJob[]) => void,
  { atOnce = MAX_CONCURRENT, deadlineMs = MAX_SEARCH_MS, signal }: {
    atOnce?: number;
    deadlineMs?: number;
    signal?: AbortSignal;
  } = {}
): Promise<number> {
  // The browser imports the board counts. Keep Node's DNS and HTTP modules
  // on the server side of that shared module boundary.
  const endsAt = Date.now() + Math.min(deadlineMs, MAX_SEARCH_MS);
  const server = typeof window === "undefined" ? await import("./bounded-fetch") : null;
  if (!server) throw new Error("Job feeds require a server.");
  const { fetchBounded } = server;
  const queue = sources.slice(0, SOURCE_COUNT);
  let answered = 0;

  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const left = Math.min(s.timeoutMs, 5000, endsAt - Date.now());
      if (left <= 0 || signal?.aborted) return;
      try {
        const res = await fetchBounded(s.url, {
          signal,
          timeoutMs: left,
          maxBytes: MAX_SOURCE_BYTES,
          maxRedirects: 0,
          headers: {
            "User-Agent": "YouDoYouJobSearch/1.0",
            Accept: "application/json",
          },
        });
        if (!res.ok) continue;
        if (Date.now() >= endsAt || signal?.aborted) return;
        const jobs = boundedRows(s.parse(await res.json()));
        if (Date.now() >= endsAt || signal?.aborted) return;
        onJobs(jobs);
        answered += 1;
      } catch {
        // Skipped: the other sources still answer.
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(atOnce, MAX_CONCURRENT, queue.length) }, worker));
  return answered;
}
