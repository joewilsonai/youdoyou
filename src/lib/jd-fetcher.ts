import { htmlToCleanText } from "./html-clean";
import { extractSalary, locationFromJsonLd, payFromJsonLd } from "./job-facts";
import type { JobPosting } from "./types";

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\.0\.0\.0$/,
  /^\[?::1\]?$/,
  /\.local$/i,
  /\.internal$/i,
];

function validatePublicUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Enter a valid https:// job posting URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }
  if (PRIVATE_HOST_PATTERNS.some((rx) => rx.test(parsed.hostname))) {
    throw new Error("Private or local network URLs are not allowed.");
  }
  return parsed;
}

function stripHtml(html: string): string {
  return htmlToCleanText(html);
}

function detectClosedSignals(text: string): boolean {
  return /no longer accepting applications|this job has expired|position has been filled|job posting is closed|this role is no longer open/i.test(
    text
  );
}

function extractSalaryFromText(text: string): string {
  return extractSalary(text) || "Not listed in posting";
}

async function fetchWithTimeout(url: string, timeoutMs = 10000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; YouDoYouJobFetcher/1.0; +https://youdoyou.app)",
        Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
      },
      redirect: "follow",
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Workday pages are drawn by JavaScript, but each has public data beside it. */
export function workdayApiUrl(url: URL): string | null {
  const tenant = url.hostname.match(/^([\w-]+)\.wd\d+\.myworkdayjobs\.com$/i)?.[1];
  const path = url.pathname.match(
    /^\/(?:[a-z]{2}-[A-Z]{2}\/)?([^/]+)\/job\/(.+?)(?:\/apply)?\/?$/
  );
  if (!tenant || !path) return null;
  return `https://${url.hostname}/wday/cxs/${tenant}/${path[1]}/job/${path[2]}`;
}

/**
 * Fetches live job postings cleanly with native Greenhouse, Lever, and Ashby
 * adapters plus SSRF-safe HTML extraction and career-ops liveness checking.
 */
export async function fetchJobFromUrl(rawUrl: string): Promise<JobPosting> {
  const url = validatePublicUrl(rawUrl);
  const now = new Date().toISOString();

  // 1. Greenhouse native API: boards.greenhouse.io/{board}/jobs/{id} or job-boards.greenhouse.io/{board}/jobs/{id}
  const ghMatch = url.href.match(
    /(?:job-)?boards\.greenhouse\.io\/([^/]+)\/jobs\/(\d+)/i
  );
  if (ghMatch) {
    const [, board, jobId] = ghMatch;
    const apiRes = await fetchWithTimeout(
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${encodeURIComponent(jobId)}`
    );
    if (apiRes.status === 404 || apiRes.status === 410) {
      return {
        id: `job-${Date.now()}`,
        title: "Closed Posting",
        company: board,
        location: "Unknown",
        salaryRange: "Unknown",
        url: url.href,
        sourceAts: "greenhouse",
        rawText: "",
        fetchedAt: now,
        livenessStatus: "closed",
      };
    }
    if (apiRes.ok) {
      const data = (await apiRes.json()) as {
        title?: string;
        location?: { name?: string };
        content?: string;
        company_name?: string;
      };
      const cleanText = stripHtml(data.content || "");
      return {
        id: `job-${Date.now()}`,
        title: data.title || "Open Role",
        company: data.company_name || board.replace(/[-_]/g, " "),
        location: data.location?.name || "See posting",
        salaryRange: extractSalaryFromText(cleanText),
        url: url.href,
        sourceAts: "greenhouse",
        rawText: cleanText.slice(0, 18000),
        fetchedAt: now,
        livenessStatus: detectClosedSignals(cleanText) ? "closed" : "active",
      };
    }
  }

  // 2. Lever native API: jobs.lever.co/{company}/{postingId}
  const leverMatch = url.href.match(/jobs\.lever\.co\/([^/]+)\/([a-zA-Z0-9-]+)/i);
  if (leverMatch) {
    const [, company, postingId] = leverMatch;
    const apiRes = await fetchWithTimeout(
      `https://api.lever.co/v0/postings/${encodeURIComponent(company)}/${encodeURIComponent(postingId)}?mode=json`
    );
    if (apiRes.status === 404 || apiRes.status === 410) {
      return {
        id: `job-${Date.now()}`,
        title: "Closed Posting",
        company,
        location: "Unknown",
        salaryRange: "Unknown",
        url: url.href,
        sourceAts: "lever",
        rawText: "",
        fetchedAt: now,
        livenessStatus: "closed",
      };
    }
    if (apiRes.ok) {
      const data = (await apiRes.json()) as {
        text?: string;
        categories?: { location?: string; team?: string };
        descriptionPlain?: string;
        additionalPlain?: string;
        lists?: Array<{ text?: string; content?: string }>;
      };
      const parts = [
        data.descriptionPlain || "",
        ...(data.lists || []).map(
          (l) => `${l.text || ""}\n${stripHtml(l.content || "")}`
        ),
        data.additionalPlain || "",
      ].filter(Boolean);
      const rawText = parts.join("\n\n").slice(0, 18000);
      return {
        id: `job-${Date.now()}`,
        title: data.text || "Open Role",
        company: company.replace(/[-_]/g, " "),
        location: data.categories?.location || "See posting",
        salaryRange: extractSalaryFromText(rawText),
        url: url.href,
        sourceAts: "lever",
        rawText,
        fetchedAt: now,
        livenessStatus: detectClosedSignals(rawText) ? "closed" : "active",
      };
    }
  }

  // 3. Workday public data
  const workdayApi = workdayApiUrl(url);
  if (workdayApi) {
    const apiRes = await fetchWithTimeout(workdayApi);
    if (apiRes.ok) {
      const info = ((await apiRes.json()) as {
        jobPostingInfo?: {
          title?: string;
          jobDescription?: string;
          location?: string;
          additionalLocations?: string[];
          canApply?: boolean;
        };
        hiringOrganization?: { name?: string };
      });
      const posting = info.jobPostingInfo;
      if (posting?.jobDescription) {
        const rawText = stripHtml(posting.jobDescription).slice(0, 18000);
        return {
          id: `job-${Date.now()}`,
          title: posting.title || "Open Role",
          company: info.hiringOrganization?.name || url.hostname.split(".")[0],
          location:
            [posting.location, ...(posting.additionalLocations || [])]
              .filter(Boolean)
              .slice(0, 6)
              .join(" / ") || "See posting",
          salaryRange: extractSalaryFromText(rawText),
          url: url.href,
          sourceAts: "direct",
          rawText,
          fetchedAt: now,
          livenessStatus:
            posting.canApply === false || detectClosedSignals(rawText)
              ? "closed"
              : "active",
        };
      }
    }
  }

  // 4. Ashby or Generic public URL fallback
  const isAshby = /jobs\.ashbyhq\.com/i.test(url.hostname);
  const res = await fetchWithTimeout(url.href);
  if (res.status === 404 || res.status === 410) {
    return {
      id: `job-${Date.now()}`,
      title: "Closed Posting",
      company: url.hostname.replace(/^www\./, ""),
      location: "Unknown",
      salaryRange: "Unknown",
      url: url.href,
      sourceAts: isAshby ? "ashby" : "direct",
      rawText: "",
      fetchedAt: now,
      livenessStatus: "closed",
    };
  }
  if (!res.ok) {
    throw new Error(
      `Could not fetch posting (HTTP ${res.status}). Copy and paste the job description text directly instead.`
    );
  }

  const html = await res.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitle = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  );
  const rawTitle = stripHtml(ogTitle?.[1] || titleMatch?.[1] || "Fetched Role");

  // Try JSON-LD JobPosting schema if present (works cleanly on Ashby, Workday public pages, company boards)
  let jsonLdText = "";
  let jsonLdCompany = "";
  let jsonLdTitle = "";
  let jsonLdLocation = "";
  let jsonLdPay = "";
  const ldMatches = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item?.["@type"] === "JobPosting") {
          jsonLdTitle = item.title || "";
          jsonLdCompany =
            typeof item.hiringOrganization === "string"
              ? item.hiringOrganization
              : item.hiringOrganization?.name || "";
          jsonLdLocation = locationFromJsonLd(item);
          jsonLdPay = payFromJsonLd(item);
          if (item.description) {
            jsonLdText = stripHtml(String(item.description));
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  const bodyText = (jsonLdText || stripHtml(html)).slice(0, 18000);
  if (bodyText.length < 180) {
    throw new Error(
      "This site renders its job description behind JavaScript or login (common on LinkedIn/Workday). Paste the job description text directly to evaluate it."
    );
  }

  const titleParts = rawTitle.split(/\s+[-|@]\s+/);
  return {
    id: `job-${Date.now()}`,
    title: jsonLdTitle || titleParts[0] || "Fetched Role",
    company:
      jsonLdCompany ||
      titleParts[1] ||
      url.hostname.replace(/^www\./, "").split(".")[0],
    location: jsonLdLocation || "See posting",
    salaryRange: jsonLdPay || extractSalaryFromText(bodyText),
    url: url.href,
    sourceAts: isAshby ? "ashby" : "direct",
    rawText: bodyText,
    fetchedAt: now,
    livenessStatus: detectClosedSignals(bodyText) ? "closed" : "active",
  };
}
