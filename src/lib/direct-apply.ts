import { GoogleGenAI } from "@google/genai";
import {
  inEnglish,
  isAggregatorOrSocialUrl,
  needsDirectApplyLookup,
  titleCloseness,
  type DirectApplyCandidate,
  type DirectApplySearchResult,
} from "./direct-apply-utils";
import { htmlToCleanText } from "./html-clean";

export { isAggregatorOrSocialUrl, needsDirectApplyLookup };
export type { DirectApplyCandidate, DirectApplySearchResult };

const DIRECT_ATS_HOSTS = [
  /greenhouse\.io$/i,
  /lever\.co$/i,
  /ashbyhq\.com$/i,
  /myworkdayjobs\.com$/i,
  /myworkdaysite\.com$/i,
  /icims\.com$/i,
  /smartrecruiters\.com$/i,
  /bamboohr\.com$/i,
  /workable\.com$/i,
  /jobvite\.com$/i,
  /ultipro\.com$/i,
  /dayforcehcm\.com$/i,
  /paylocity\.com$/i,
  /paycomonline\.net$/i,
  /rippling\.com$/i,
  /breezy\.hr$/i,
  /recruitee\.com$/i,
  /applytojob\.com$/i,
  /jazzhr\.com$/i,
  /taleo\.net$/i,
  /successfactors\.(com|eu)$/i,
  /oraclecloud\.com$/i,
  /brassring\.com$/i,
  /phenompeople\.com$/i,
  /eightfold\.ai$/i,
  /bullhornstaffing\.com$/i,
  /bullhorn\.com$/i,
];

const NON_APPLY_PATH_PATTERNS = [
  /\/eeoc(\/|$)/i,
  /\/privacy(\/|-|$)/i,
  /\/terms(\/|-|$)/i,
  /\/cookie/i,
  /\/accessibility/i,
  /\/legal(\/|$)/i,
  /\/benefits(\/|$)/i,
  /\/about(-us)?(\/|$)/i,
  /\/contact(-us)?(\/|$)/i,
  /\/blog(\/|$)/i,
  /\/press(\/|$)/i,
  /\/news(\/|$)/i,
];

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

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "inc",
  "llc",
  "corp",
  "ltd",
  "group",
  "solutions",
  "technologies",
  "technology",
  "services",
  "staffing",
  "recruiting",
  "company",
  "global",
  "remote",
  "hybrid",
  "onsite",
  "full",
  "time",
  "part",
  "contract",
  "hire",
  "senior",
  "lead",
  "staff",
  "principal",
]);

export function isDirectAtsHost(hostname: string): boolean {
  return DIRECT_ATS_HOSTS.some((rx) => rx.test(hostname));
}

function isSafePublicUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (PRIVATE_HOST_PATTERNS.some((rx) => rx.test(parsed.hostname))) return null;
    return parsed;
  } catch {
    return null;
  }
}

function cleanHostname(hostname: string): string {
  return hostname.replace(/^www\./i, "").toLowerCase();
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function extractDomainHintsFromJd(rawText: string): {
  directLinks: string[];
  domainHints: string[];
} {
  const directLinks: string[] = [];
  const domains = new Set<string>();

  const urlRegex = /(?:https?:\/\/|www\.)[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>)"',;]*)?/gi;
  const matches = rawText.match(urlRegex) || [];

  for (const raw of matches) {
    const normalized = raw.replace(/[.)\],;:!?]+$/, "");
    const withProto = normalized.startsWith("http")
      ? normalized
      : `https://${normalized}`;
    const parsed = isSafePublicUrl(withProto);
    if (!parsed) continue;
    if (isAggregatorOrSocialUrl(parsed.href)) {
      continue;
    }

    const host = cleanHostname(parsed.hostname);
    // Extract registrable domain hint (e.g. jobs.beaconhillstaffing.com -> beaconhillstaffing.com)
    const parts = host.split(".");
    if (parts.length >= 2) {
      domains.add(parts.slice(-2).join("."));
    }
    domains.add(host);

    const path = parsed.pathname || "/";
    if (NON_APPLY_PATH_PATTERNS.some((rx) => rx.test(path))) {
      continue;
    }

    const looksLikeJobPath =
      isDirectAtsHost(parsed.hostname) ||
      /\/(jobs?|careers?|apply|positions?|openings?|requisitions?|opportunities)\/[^/]+/i.test(
        path
      );
    if (looksLikeJobPath) {
      directLinks.push(parsed.href);
    }
  }

  return {
    directLinks: Array.from(new Set(directLinks)),
    domainHints: Array.from(domains),
  };
}

function buildCompanySlugs(company: string, domainHints: string[]): string[] {
  const slugs = new Set<string>();
  const cleaned = company
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|co|group|solutions|technologies|staffing|holdings)\b\.?/gi, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .trim();

  if (cleaned) {
    const joined = cleaned.replace(/\s+/g, "");
    const hyphen = cleaned.replace(/\s+/g, "-");
    if (joined.length >= 2) slugs.add(joined);
    if (hyphen.length >= 2) slugs.add(hyphen);
    const firstWord = cleaned.split(/\s+/)[0];
    if (firstWord && firstWord.length >= 3) slugs.add(firstWord);
  }

  for (const domain of domainHints) {
    const base = domain.split(".")[0];
    if (base && base.length >= 2 && !["jobs", "careers", "apply", "www"].includes(base)) {
      slugs.add(base);
    }
  }

  return Array.from(slugs).slice(0, 4);
}

function titleSimilarityScore(targetTitle: string, candidateTitle: string): number {
  const targetTokens = new Set(tokenize(targetTitle));
  const candTokens = new Set(tokenize(candidateTitle));
  if (targetTokens.size === 0 || candTokens.size === 0) return 0;

  let overlap = 0;
  for (const tok of targetTokens) {
    if (candTokens.has(tok)) overlap++;
  }
  const recall = overlap / targetTokens.size;
  const precision = overlap / candTokens.size;
  return recall * 0.7 + precision * 0.3;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 5000,
  method: "GET" | "HEAD" = "GET"
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method,
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; YouDoYouDirectApplyFinder/1.0; +https://youdoyou.joewilson.ai)",
        Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function probeDirectAtsBoards(
  company: string,
  title: string,
  location: string,
  domainHints: string[]
): Promise<DirectApplyCandidate[]> {
  const slugs = buildCompanySlugs(company, domainHints);
  if (slugs.length === 0) return [];

  const locTokens = tokenize(location);
  const found: DirectApplyCandidate[] = [];

  const probes = slugs.flatMap((slug) => [
    // Greenhouse
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`,
          3500
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          jobs?: Array<{
            title?: string;
            absolute_url?: string;
            location?: { name?: string };
          }>;
        };
        for (const item of json.jobs || []) {
          if (!item.title || !item.absolute_url) continue;
          const sim = titleSimilarityScore(title, item.title);
          if (sim >= 0.55) {
            const locBonus =
              locTokens.length > 0 &&
              locTokens.some((t) =>
                (item.location?.name || "").toLowerCase().includes(t)
              );
            found.push({
              url: item.absolute_url,
              title: `${item.title} (${item.location?.name || "Greenhouse"})`,
              domain: cleanHostname(new URL(item.absolute_url).hostname),
              kind: "ats_board",
              verifiedLive: true,
              confidence: sim >= 0.78 || locBonus ? "high" : "medium",
              reason: "Matched live role directly on employer's Greenhouse ATS board",
            });
          }
        }
      } catch {
        // ignore board misses
      }
    })(),
    // Lever
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
          3500
        );
        if (!res.ok) return;
        const list = (await res.json()) as Array<{
          text?: string;
          hostedUrl?: string;
          applyUrl?: string;
          categories?: { location?: string };
        }>;
        if (!Array.isArray(list)) return;
        for (const item of list) {
          const url = item.hostedUrl || item.applyUrl;
          if (!item.text || !url) continue;
          const sim = titleSimilarityScore(title, item.text);
          if (sim >= 0.55) {
            found.push({
              url,
              title: `${item.text} (${item.categories?.location || "Lever"})`,
              domain: cleanHostname(new URL(url).hostname),
              kind: "ats_board",
              verifiedLive: true,
              confidence: sim >= 0.78 ? "high" : "medium",
              reason: "Matched live role directly on employer's Lever ATS board",
            });
          }
        }
      } catch {
        // ignore board misses
      }
    })(),
    // Ashby
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
          3500
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          jobs?: Array<{
            title?: string;
            jobUrl?: string;
            location?: string;
          }>;
        };
        for (const item of json.jobs || []) {
          if (!item.title || !item.jobUrl) continue;
          const sim = titleSimilarityScore(title, item.title);
          if (sim >= 0.55) {
            found.push({
              url: item.jobUrl,
              title: `${item.title} (${item.location || "Ashby"})`,
              domain: cleanHostname(new URL(item.jobUrl).hostname),
              kind: "ats_board",
              verifiedLive: true,
              confidence: sim >= 0.78 ? "high" : "medium",
              reason: "Matched live role directly on employer's Ashby ATS board",
            });
          }
        }
      } catch {
        // ignore board misses
      }
    })(),
  ]);

  await Promise.allSettled(probes);
  // The exact title first, or a big company's board crowds it out
  return found
    .sort((a, b) => titleCloseness(title, b.title) - titleCloseness(title, a.title))
    .slice(0, 4);
}

interface RawSearchHit {
  url: string;
  title?: string;
  reason?: string;
}

function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>)"'\]]+/gi) || [];
  return matches.map((u) => u.replace(/[.,;)\]]+$/, ""));
}

async function searchWithGeminiGrounding(params: {
  apiKey: string;
  title: string;
  company: string;
  location: string;
  salaryRange: string;
  domainHints: string[];
  rawSnippet: string;
}): Promise<RawSearchHit[]> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });

  const hintLine =
    params.domainHints.length > 0
      ? `Company website/domain hints found in the posting: ${params.domainHints.join(", ")}`
      : "";

  const prompt = `Find the DIRECT employer website or ATS application page URL for this exact job posting so the candidate can apply directly on the company's own site instead of LinkedIn.

Job Title: ${params.title}
Company: ${params.company}
Location: ${params.location}
Pay/Type hint: ${params.salaryRange}
${hintLine}
Posting excerpt:
${params.rawSnippet.slice(0, 700)}

RULES:
- Use Google Search to locate the exact live posting on the employer's own domain (or their direct ATS such as Greenhouse, Lever, Ashby, Workday, iCIMS, SmartRecruiters, BambooHR, Bullhorn, Taleo, etc.).
- NEVER return LinkedIn, Indeed, Glassdoor, ZipRecruiter, Dice, Lensa, SimplyHired, Monster, or generic job aggregator URLs.
- NEVER return EEOC forms, privacy pages, or general homepage URLs if a specific job posting or careers job-search page exists.
- Return ONLY a JSON object with this exact shape:
{
  "candidates": [
    { "url": "https://...", "title": "Exact page title", "reason": "Short reason why this matches" }
  ]
}`;

  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    store: false,
    input: prompt,
    tools: [{ type: "google_search" }],
    generation_config: { thinking_level: "minimal" },
  });

  const hits: RawSearchHit[] = [];
  const seen = new Set<string>();
  const addHit = (url: string, title?: string, reason?: string) => {
    const trimmed = url.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    hits.push({ url: trimmed, title, reason });
  };

  // 1. Parse model JSON output if present
  const outText = interaction.output_text || "";
  if (outText) {
    try {
      const fenced = outText.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const body = fenced ? fenced[1].trim() : outText.trim();
      const first = body.indexOf("{");
      const last = body.lastIndexOf("}");
      if (first !== -1 && last > first) {
        const parsed = JSON.parse(body.slice(first, last + 1)) as {
          candidates?: Array<{ url?: string; title?: string; reason?: string }>;
        };
        for (const c of parsed.candidates || []) {
          if (typeof c?.url === "string" && c.url.startsWith("http")) {
            addHit(c.url, c.title, c.reason);
          }
        }
      }
    } catch {
      for (const u of extractUrlsFromText(outText)) {
        addHit(u, undefined, "Found via Google Search grounding");
      }
    }
  }

  // 2. Harvest grounded URL citations directly from Interaction steps (guaranteed real search URLs)
  const steps = (interaction.steps || []) as Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{
        type?: string;
        url?: string;
        source?: string;
        title?: string;
      }>;
    }>;
  }>;

  for (const step of steps) {
    if (step.type !== "model_output" || !Array.isArray(step.content)) continue;
    for (const part of step.content) {
      if (!Array.isArray(part.annotations)) continue;
      for (const ann of part.annotations) {
        const url = ann.url || ann.source;
        if (typeof url === "string" && url.startsWith("http")) {
          addHit(
            url,
            ann.title,
            "Verified citation from Google Search grounding"
          );
        }
      }
    }
  }

  return hits;
}

async function searchWithOpenRouterWeb(params: {
  apiKey: string;
  title: string;
  company: string;
  location: string;
  salaryRange: string;
  domainHints: string[];
  rawSnippet: string;
}): Promise<RawSearchHit[]> {
  const hintLine =
    params.domainHints.length > 0
      ? `Company website/domain hints: ${params.domainHints.join(", ")}`
      : "";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 22000);
  try {
    const apiRes = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.apiKey}`,
        "HTTP-Referer": "https://youdoyou.joewilson.ai",
        "X-Title": "YouDoYou Direct Apply Finder",
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_FAST_MODEL?.trim() || "google/gemini-helium",
        plugins: [{ id: "web", max_results: 8 }],
        max_tokens: 1500,
        messages: [
          {
            role: "system",
            content:
              "You find the direct employer website or direct ATS job application URL for a role. Never return LinkedIn, Indeed, Glassdoor, ZipRecruiter, or job aggregator links. Return strict JSON: {\"candidates\": [{\"url\": \"https://...\", \"title\": \"...\", \"reason\": \"...\"}]}.",
          },
          {
            role: "user",
            content: `Find the direct employer careers/ATS posting URL for:\nTitle: ${params.title}\nCompany: ${params.company}\nLocation: ${params.location}\nPay: ${params.salaryRange}\n${hintLine}\nExcerpt: ${params.rawSnippet.slice(0, 600)}`,
          },
        ],
      }),
    });

    if (!apiRes.ok) return [];
    const json = (await apiRes.json()) as {
      choices?: Array<{
        message?: {
          content?: string;
          annotations?: Array<{
            type?: string;
            url_citation?: { url?: string; title?: string };
          }>;
        };
      }>;
    };

    const msg = json.choices?.[0]?.message;
    const hits: RawSearchHit[] = [];
    const seen = new Set<string>();
    const addHit = (url: string, title?: string, reason?: string) => {
      const trimmed = url.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      hits.push({ url: trimmed, title, reason });
    };

    if (typeof msg?.content === "string" && msg.content.trim()) {
      try {
        const fenced = msg.content.match(/```(?:json)?\s*([\s\S]*?)```/i);
        const body = fenced ? fenced[1].trim() : msg.content.trim();
        const first = body.indexOf("{");
        const last = body.lastIndexOf("}");
        if (first !== -1 && last > first) {
          const parsed = JSON.parse(body.slice(first, last + 1)) as {
            candidates?: Array<{ url?: string; title?: string; reason?: string }>;
          };
          for (const c of parsed.candidates || []) {
            if (typeof c?.url === "string" && c.url.startsWith("http")) {
              addHit(c.url, c.title, c.reason);
            }
          }
        }
      } catch {
        for (const u of extractUrlsFromText(msg.content)) {
          addHit(u, undefined, "Found via live web search");
        }
      }
    }

    for (const ann of msg?.annotations || []) {
      const url = ann.url_citation?.url;
      if (typeof url === "string" && url.startsWith("http")) {
        addHit(url, ann.url_citation?.title, "Verified citation from web search");
      }
    }

    return hits;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function resolveAndVerifyCandidate(
  hit: RawSearchHit,
  company: string,
  title: string,
  domainHints: string[]
): Promise<DirectApplyCandidate | null> {
  const initialParsed = isSafePublicUrl(hit.url);
  if (!initialParsed) return null;

  let finalUrl = initialParsed.href;
  let pageTitle = hit.title || "";
  let pageText = "";
  let verifiedLive = false;
  let looksClosed = false;

  // Resolve Google grounding redirects or verify live page (SSRF-safe)
  const isGroundingRedirect = /vertexaisearch\.cloud\.google\.com/i.test(
    initialParsed.hostname
  );

  try {
    const res = await fetchWithTimeout(finalUrl, 6000, "GET");
    if (res.url) {
      const resolvedParsed = isSafePublicUrl(res.url);
      if (!resolvedParsed) return null;
      finalUrl = resolvedParsed.href;
    }
    if (res.status >= 200 && res.status < 400) {
      verifiedLive = true;
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("text/html")) {
        const html = (await res.text()).slice(0, 60000);
        const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        if (titleMatch?.[1]) {
          pageTitle = htmlToCleanText(titleMatch[1]).slice(0, 140) || pageTitle;
        }
        pageText = htmlToCleanText(html).slice(0, 6000);
        if (
          /no longer accepting applications|this job has expired|position has been filled|job posting is closed|page not found|404 not found/i.test(
            pageText
          )
        ) {
          looksClosed = true;
        }
      }
    } else if (res.status === 404 || res.status === 410) {
      return null;
    }
  } catch {
    // Some corporate sites (e.g. Cloudflare / Workday) block server-side HEAD/GET even when real for users
    if (isGroundingRedirect) return null;
  }

  const finalParsed = isSafePublicUrl(finalUrl);
  if (!finalParsed) return null;

  // Reject aggregators, social sites, and Google grounding URLs that failed to redirect
  if (
    isAggregatorOrSocialUrl(finalParsed.href) ||
    /vertexaisearch\.cloud\.google\.com/i.test(finalParsed.hostname)
  ) {
    return null;
  }

  if (NON_APPLY_PATH_PATTERNS.some((rx) => rx.test(finalParsed.pathname))) {
    return null;
  }

  if (looksClosed) return null;

  const domain = cleanHostname(finalParsed.hostname);
  const path = finalParsed.pathname || "/";
  const isAts = isDirectAtsHost(finalParsed.hostname);

  const companyTokens = Array.from(new Set(tokenize(company)));
  const titleTokens = Array.from(new Set(tokenize(title)));
  const titleAndUrlText = `${pageTitle} ${finalUrl}`.toLowerCase();
  const combinedPageText = `${titleAndUrlText} ${pageText}`.toLowerCase();

  const matchesDomainHint = domainHints.some(
    (h) => domain === h || domain.endsWith(`.${h}`)
  );
  const matchesCompany =
    matchesDomainHint ||
    companyTokens.some(
      (tok) => domain.includes(tok) || combinedPageText.includes(tok)
    );

  const titleOverlapCount = titleTokens.filter((tok) =>
    combinedPageText.includes(tok)
  ).length;
  const titleMatchRatio =
    titleTokens.length > 0 ? titleOverlapCount / titleTokens.length : 0;

  const titleInHeadlineOrUrl =
    titleTokens.length > 0 &&
    titleTokens.filter((tok) => titleAndUrlText.includes(tok)).length /
      titleTokens.length >=
      0.5;

  const isSearchOrListingPath =
    /\/(job-search|search|all-jobs|open-roles|openings|careers|opportunities|browse|listings|locations|departments|teams)\/?$/i.test(
      path
    );

  const isSpecificJobPath =
    !isSearchOrListingPath &&
    (isAts ||
      /\/(job|jobs|position|positions|posting|postings|opening|openings|requisition|role|vacancy|apply)\/[^/]+/i.test(
        path
      ) ||
      /[?&](job|jobid|jid|gh_jid|req|requisition|id)=/i.test(
        finalParsed.search
      ));

  const isCareersPortal =
    isSearchOrListingPath ||
    /\/(jobs?|careers?|job-search|open-roles|opportunities|search)(\/|$)/i.test(
      path
    ) ||
    /^jobs\.|^careers\./i.test(domain);

  let kind: DirectApplyCandidate["kind"] = "careers_page";
  if (isAts) {
    kind = "ats_board";
  } else if (isSpecificJobPath) {
    kind = "direct_posting";
  } else if (isCareersPortal) {
    kind = "careers_page";
  } else if (!matchesCompany) {
    return null;
  }

  // Drop clearly unrelated job pages (e.g. wrong role on a third-party listing site)
  if (
    kind === "direct_posting" &&
    titleTokens.length > 0 &&
    !titleInHeadlineOrUrl &&
    titleMatchRatio < 0.34
  ) {
    return null;
  }

  let confidence: DirectApplyCandidate["confidence"] = "low";
  if (
    (isAts || isSpecificJobPath) &&
    matchesCompany &&
    (titleInHeadlineOrUrl || titleMatchRatio >= 0.5 || !pageText)
  ) {
    confidence = "high";
  } else if (
    (isSpecificJobPath && titleInHeadlineOrUrl) ||
    ((isSpecificJobPath || isCareersPortal) && matchesCompany)
  ) {
    confidence = "medium";
  }

  return {
    url: inEnglish(finalUrl),
    title: pageTitle || `${title} — ${company}`,
    domain,
    kind,
    verifiedLive,
    confidence,
    reason:
      hit.reason ||
      (isAts
        ? `Direct employer ATS (${domain})`
        : isSpecificJobPath
        ? `Direct job posting on ${domain}`
        : `Employer careers portal on ${domain}`),
  };
}

function candidateRank(c: DirectApplyCandidate): number {
  let score = 0;
  if (c.kind === "direct_posting") score += 40;
  else if (c.kind === "ats_board") score += 38;
  else score += 12;

  if (c.confidence === "high") score += 30;
  else if (c.confidence === "medium") score += 15;

  if (c.verifiedLive) score += 15;
  return score;
}

export async function findDirectApplyLinks(params: {
  title: string;
  company: string;
  location?: string;
  salaryRange?: string;
  rawText?: string;
  existingUrl?: string;
  geminiApiKey?: string;
  openRouterApiKey?: string;
}): Promise<DirectApplySearchResult> {
  const title = params.title.trim();
  const company = params.company.trim();
  const location = (params.location || "").trim();
  const salaryRange = (params.salaryRange || "").trim();
  const rawText = (params.rawText || "").trim();

  const googleQuery = `"${title}" "${company}" ${
    location && !/see posting|unknown/i.test(location) ? location.split("(")[0].trim() : ""
  } apply -site:linkedin.com -site:indeed.com -site:glassdoor.com`.trim();
  const googleFallbackUrl = `https://www.google.com/search?q=${encodeURIComponent(
    googleQuery
  )}`;

  const searchedVia: string[] = [];
  const { directLinks, domainHints } = extractDomainHintsFromJd(rawText);
  const rawHits: RawSearchHit[] = directLinks.map((url) => ({
    url,
    reason: "Direct application link found inside job description",
  }));

  // 1. Fast direct ATS probe (Greenhouse / Lever / Ashby)
  const atsMatches = await probeDirectAtsBoards(
    company,
    title,
    location,
    domainHints
  );
  if (atsMatches.length > 0) {
    searchedVia.push("Direct ATS APIs (Greenhouse / Lever / Ashby)");
  }

  // 2. Live Web Search Grounding (if ATS didn't already yield a high-confidence match)
  const hasHighAts = atsMatches.some((m) => m.confidence === "high");

  if (!hasHighAts) {
    if (params.geminiApiKey?.trim()) {
      try {
        const geminiHits = await searchWithGeminiGrounding({
          apiKey: params.geminiApiKey.trim(),
          title,
          company,
          location,
          salaryRange,
          domainHints,
          rawSnippet: rawText,
        });
        if (geminiHits.length > 0) {
          searchedVia.push("Google Search Grounding");
          rawHits.push(...geminiHits);
        }
      } catch {
        // Fall through to OpenRouter web search
      }
    }

    if (rawHits.length === 0 && params.openRouterApiKey?.trim()) {
      const orHits = await searchWithOpenRouterWeb({
        apiKey: params.openRouterApiKey.trim(),
        title,
        company,
        location,
        salaryRange,
        domainHints,
        rawSnippet: rawText,
      });
      if (orHits.length > 0) {
        searchedVia.push("OpenRouter Live Web Search");
        rawHits.push(...orHits);
      }
    }
  }

  // 3. Dedupe raw hits & verify/resolve redirects in parallel
  const uniqueRawHits: RawSearchHit[] = [];
  const seenRaw = new Set<string>();
  for (const h of rawHits) {
    if (!seenRaw.has(h.url)) {
      seenRaw.add(h.url);
      uniqueRawHits.push(h);
    }
  }

  const verifiedResults = await Promise.all(
    uniqueRawHits
      .slice(0, 8)
      .map((h) => resolveAndVerifyCandidate(h, company, title, domainHints))
  );

  // Merge ATS matches + verified web hits, deduping by final resolved URL
  const byFinalUrl = new Map<string, DirectApplyCandidate>();
  for (const item of [...atsMatches, ...verifiedResults]) {
    if (!item) continue;
    const key = item.url.replace(/\/+$/, "").toLowerCase();
    const prev = byFinalUrl.get(key);
    if (!prev || candidateRank(item) > candidateRank(prev)) {
      byFinalUrl.set(key, item);
    }
  }

  const rank = (c: DirectApplyCandidate) =>
    candidateRank(c) + 10 * titleCloseness(title, c.title);
  const candidates = Array.from(byFinalUrl.values())
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, 5);

  const bestMatch = candidates[0] || null;

  let note = "";
  if (bestMatch && (bestMatch.kind === "direct_posting" || bestMatch.kind === "ats_board")) {
    note = `Found a direct employer application page on ${bestMatch.domain} — apply there to skip LinkedIn's crowded pile.`;
  } else if (bestMatch) {
    note = `Found ${company}'s careers portal on ${bestMatch.domain}. Search for "${title}" there to apply directly.`;
  } else {
    note = `No public direct posting was indexed for "${title}" at ${company} (it may be confidential or LinkedIn-only). Use the Google search shortcut below or check ${company}'s careers site directly.`;
  }

  return {
    bestMatch,
    candidates,
    searchedVia: searchedVia.length > 0 ? searchedVia : ["ATS & Posting Scan"],
    googleFallbackUrl,
    note,
  };
}
