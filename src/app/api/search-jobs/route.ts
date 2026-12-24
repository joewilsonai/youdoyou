import { NextResponse } from "next/server";
import {
  buildRoleSnippet,
  decodeHtmlEntities,
  htmlToCleanText,
} from "@/lib/html-clean";

export const maxDuration = 25;

export interface LiveJobSearchHit {
  id: string;
  title: string;
  company: string;
  location: string;
  salaryRange: string;
  url: string;
  sourceAts: "greenhouse" | "lever" | "ashby" | "direct";
  sourceName?: string;
  isRemote?: boolean;
  snippet: string;
  rawText: string;
  publishedAt: string;
  matchScoreHint: number; // normalized 0-99 keyword & skill fit hint before full A-H eval
  matchedTerms: string[];
}

const STOP_WORDS = new Set([
  "and",
  "or",
  "the",
  "for",
  "of",
  "in",
  "at",
  "to",
  "with",
  "on",
  "by",
  "from",
  "as",
  "an",
  "role",
  "job",
  "jobs",
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compiles a word-boundary-safe matcher so short tokens like "ai" match
 * "AI", "AI/ML", "(AI)", "Gen-AI" — and NEVER false-match "Training", "Detail", or "Email".
 */
function buildTermRegex(term: string): RegExp {
  const escaped = escapeRegex(term.trim());
  const startBoundary = /^[a-z0-9]/i.test(term) ? "(?<![a-z0-9])" : "";
  const endBoundary = /[a-z0-9]$/i.test(term) ? "(?![a-z0-9])" : "";
  return new RegExp(`${startBoundary}${escaped}${endBoundary}`, "i");
}

function countTermOccurrences(text: string, term: string): number {
  const escaped = escapeRegex(term.trim());
  const startBoundary = /^[a-z0-9]/i.test(term) ? "(?<![a-z0-9])" : "";
  const endBoundary = /[a-z0-9]$/i.test(term) ? "(?![a-z0-9])" : "";
  const rx = new RegExp(`${startBoundary}${escaped}${endBoundary}`, "gi");
  const matches = text.match(rx);
  return matches ? matches.length : 0;
}

function extractSalary(text: string): string {
  const m = text.match(
    /(?:US)?[\$\u20AC\u00A3]\s?\d{2,3}(?:[,.]\d{3})?(?:\s?[kK])?\s*(?:-|to|\u2013|\u2014)\s*(?:US)?[\$\u20AC\u00A3]\s?\d{2,3}(?:[,.]\d{3})?(?:\s?[kK])?(?:\s*(?:USD|CAD|GBP|EUR))?/
  );
  return m ? m[0].replace(/\s+/g, " ").trim() : "Not listed";
}

function isExplicitlyRemote(
  location: string,
  title: string,
  explicitRemote?: boolean,
  isRemoteBoard?: boolean
): boolean {
  if (explicitRemote) return true;
  if (isRemoteBoard) return true;
  if (/\b(remote|anywhere|distributed|worldwide|work from home|wfh)\b/i.test(location)) {
    return true;
  }
  if (/\bremote\b/i.test(title)) return true;
  return false;
}

const US_QUERY_RX = /^(us|usa|u\.s\.|u\.s\.a\.|united states|america)$/i;

const US_LOCATION_RX =
  /\b(united states|usa|u\.s\.a?\.|us\b|north america|americas|san francisco|new york|nyc|seattle|austin|boston|chicago|denver|los angeles|washington,?\s*d\.?c\.?|atlanta|miami|dallas|houston|bay area|palo alto|mountain view|menlo park|san jose|san diego|portland|philadelphia|raleigh|charlotte|salt lake|phoenix|minneapolis|detroit|pittsburgh|brooklyn|california|texas|massachusetts|virginia|illinois|colorado|florida|georgia|washington)\b|,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/i;

const NON_US_ONLY_RX =
  /\b(emea|apac|latam|europe|european union|eu\b|uk\b|united kingdom|england|london|manchester|dublin|ireland|paris|france|berlin|munich|germany|amsterdam|netherlands|madrid|barcelona|spain|lisbon|portugal|stockholm|sweden|zurich|switzerland|brussels|belgium|milan|italy|warsaw|poland|toronto|vancouver|montreal|ottawa|canada|malaysia|kuala lumpur|singapore|tokyo|japan|seoul|korea|india|bengaluru|bangalore|hyderabad|mumbai|sydney|melbourne|australia|brazil|sao paulo|mexico|argentina|colombia|israel|tel aviv|dubai|uae|hong kong|taiwan|philippines)\b/i;

const GLOBAL_REMOTE_RX = /\b(anywhere|worldwide|global)\b/i;

const LOCATION_ALIASES: Record<string, string[]> = {
  nyc: ["new york", "nyc", "brooklyn", "manhattan"],
  sf: ["san francisco", "bay area", "sf"],
  la: ["los angeles", "la"],
  dc: ["washington", "d.c.", "dc"],
  uk: ["united kingdom", "uk", "london", "manchester", "england"],
  eu: ["europe", "eu", "emea", "berlin", "paris", "amsterdam", "dublin", "madrid"],
};

function matchesLocationFilter(
  location: string,
  title: string,
  filterRaw: string,
  isRemote: boolean
): boolean {
  const filter = filterRaw.trim().toLowerCase();
  if (!filter) return true;

  const loc = `${location} ${title}`.toLowerCase();

  if (US_QUERY_RX.test(filter)) {
    if (US_LOCATION_RX.test(location) || US_LOCATION_RX.test(title)) return true;
    if (GLOBAL_REMOTE_RX.test(location)) return true;
    // Plain "Remote" without a foreign country/region qualifier is eligible
    if (isRemote && !NON_US_ONLY_RX.test(location) && !NON_US_ONLY_RX.test(title)) {
      return true;
    }
    return false;
  }

  // Handle comma/space-separated alias tokens like "nyc" or "sf"
  const aliasMatches = LOCATION_ALIASES[filter];
  if (aliasMatches) {
    if (aliasMatches.some((alias) => buildTermRegex(alias).test(loc))) return true;
    if (isRemote && GLOBAL_REMOTE_RX.test(location)) return true;
    return false;
  }

  if (loc.includes(filter)) return true;
  if (isRemote && GLOBAL_REMOTE_RX.test(location)) return true;
  return false;
}

async function fetchJsonSafe<T>(url: string, timeoutMs = 6500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "YouDoYouJobSearch/1.0",
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// High-signal direct Greenhouse public boards (zero login, real live employer postings)
const GREENHOUSE_BOARDS = [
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
];

const ASHBY_BOARDS = [
  { slug: "openai", company: "OpenAI" },
  { slug: "linear", company: "Linear" },
  { slug: "notion", company: "Notion" },
  { slug: "ramp", company: "Ramp" },
  { slug: "vanta", company: "Vanta" },
];

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      query?: string;
      location?: string;
      skills?: string[];
      remoteOnly?: boolean;
    };

    const query = (body.query || "").trim();
    const locationFilter = (body.location || "").trim();
    const remoteOnly = Boolean(body.remoteOnly);

    const skills = Array.from(
      new Set(
        (body.skills || [])
          .map((s) => s.trim())
          .filter((s) => s.length >= 2 && s.length <= 40)
      )
    ).slice(0, 16);

    const rawQueryTokens = query
      .split(/[\s,/|]+/)
      .map((t) => t.replace(/^[-–—:()]+|[-–—:()]+$/g, "").trim())
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t.toLowerCase()));

    const queryTokens = Array.from(
      new Map(rawQueryTokens.map((t) => [t.toLowerCase(), t])).values()
    );

    if (queryTokens.length === 0 && skills.length === 0) {
      return NextResponse.json(
        {
          error:
            "Enter a role title or keyword (e.g. Solutions Architect, Product Manager, AI Engineer).",
        },
        { status: 400 }
      );
    }

    const searchPhrase = query || skills.slice(0, 3).join(" ");
    const queryPhraseRx =
      queryTokens.length >= 2 ? buildTermRegex(queryTokens.join(" ")) : null;
    const queryMatchers = queryTokens.map((tok) => ({
      label: tok,
      lower: tok.toLowerCase(),
      rx: buildTermRegex(tok),
    }));
    const skillMatchers = skills.map((sk) => ({
      label: sk,
      lower: sk.toLowerCase(),
      rx: buildTermRegex(sk),
    }));

    // Fan out across live public job sources + direct employer ATS APIs in parallel
    const [remotiveData, jobicyData, ...atsResults] = await Promise.all([
      fetchJsonSafe<{
        jobs?: Array<{
          id: number;
          url: string;
          title: string;
          company_name: string;
          candidate_required_location?: string;
          salary?: string;
          description?: string;
          publication_date?: string;
        }>;
      }>(
        `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(
          searchPhrase
        )}&limit=24`
      ),
      fetchJsonSafe<{
        jobs?: Array<{
          id: number;
          url: string;
          jobTitle: string;
          companyName: string;
          jobGeo?: string;
          annualSalaryMin?: string;
          annualSalaryMax?: string;
          jobExcerpt?: string;
          jobDescription?: string;
          pubDate?: string;
        }>;
      }>(
        `https://jobicy.com/api/v2/remote-jobs?count=20&tag=${encodeURIComponent(
          queryTokens[0]?.toLowerCase() || "ai"
        )}`
      ),
      ...GREENHOUSE_BOARDS.map(async (b) => {
        const data = await fetchJsonSafe<{
          jobs?: Array<{
            id: number;
            title: string;
            absolute_url: string;
            location?: { name?: string };
            updated_at?: string;
            content?: string;
          }>;
        }>(
          `https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`,
          5500
        );
        return { kind: "greenhouse" as const, company: b.company, data };
      }),
      ...ASHBY_BOARDS.map(async (b) => {
        const data = await fetchJsonSafe<{
          jobs?: Array<{
            id: string;
            title: string;
            jobUrl: string;
            location?: string;
            publishedAt?: string;
            descriptionPlain?: string;
            descriptionHtml?: string;
            isRemote?: boolean;
          }>;
        }>(
          `https://api.ashbyhq.com/posting-api/job-board/${b.slug}`,
          5500
        );
        return { kind: "ashby" as const, company: b.company, data };
      }),
    ]);

    const rawHits: LiveJobSearchHit[] = [];

    const scoreCandidate = (params: {
      title: string;
      cleanText: string;
      loc: string;
      explicitRemote?: boolean;
      isRemoteBoard?: boolean;
    }): { score: number; matchedTerms: string[]; isRemote: boolean } | null => {
      const { title, cleanText, loc, explicitRemote, isRemoteBoard } = params;
      const isRemote = isExplicitlyRemote(loc, title, explicitRemote, isRemoteBoard);

      if (remoteOnly && !isRemote) return null;
      if (locationFilter && !matchesLocationFilter(loc, title, locationFilter, isRemote)) {
        return null;
      }

      const matchedTerms: string[] = [];
      const seenMatched = new Set<string>();
      const pushMatch = (label: string) => {
        const key = label.toLowerCase();
        if (!seenMatched.has(key)) {
          seenMatched.add(key);
          matchedTerms.push(label);
        }
      };

      let titleHits = 0;
      let bodyHits = 0;
      let bodyTotalOccurrences = 0;

      for (const qm of queryMatchers) {
        if (qm.rx.test(title)) {
          titleHits += 1;
          bodyHits += 1;
          pushMatch(qm.label);
        } else {
          const count = countTermOccurrences(cleanText, qm.label);
          if (count > 0) {
            bodyHits += 1;
            bodyTotalOccurrences += count;
            pushMatch(qm.label);
          }
        }
      }

      // Strict query relevance gate so unrelated roles don't leak through on generic words
      if (queryMatchers.length === 1) {
        if (titleHits === 0 && bodyTotalOccurrences < 2) return null;
      } else if (queryMatchers.length > 1) {
        const minBodyHits = Math.min(2, queryMatchers.length);
        if (titleHits === 0 && bodyHits < minBodyHits) return null;
      }

      let skillHits = 0;
      for (const sm of skillMatchers) {
        if (sm.rx.test(title) || sm.rx.test(cleanText)) {
          skillHits += 1;
          pushMatch(sm.label);
        }
      }

      if (queryMatchers.length === 0 && skillHits < 2) {
        return null;
      }

      const hasSkills = skillMatchers.length > 0;
      const queryWeight = hasSkills ? 74 : 100;
      const skillWeight = hasSkills ? 26 : 0;

      let queryScore = 0;
      if (queryMatchers.length > 0) {
        const titleRatio = titleHits / queryMatchers.length;
        const bodyRatio = bodyHits / queryMatchers.length;
        const phraseBonus = queryPhraseRx && queryPhraseRx.test(title) ? 0.14 : 0;
        const rawQueryFraction = Math.min(
          1,
          titleRatio * 0.72 + bodyRatio * 0.28 + phraseBonus
        );
        queryScore = rawQueryFraction * queryWeight;
      }

      let skillScore = 0;
      if (hasSkills) {
        const skillTarget = Math.min(6, skillMatchers.length);
        skillScore = Math.min(1, skillHits / skillTarget) * skillWeight;
      }

      const totalScore = Math.round(
        Math.max(1, Math.min(99, queryScore + skillScore))
      );

      if (totalScore < 28) return null;

      return {
        score: totalScore,
        matchedTerms: matchedTerms.slice(0, 6),
        isRemote,
      };
    };

    const queryLowerTokens = queryTokens.map((t) => t.toLowerCase());

    // 1. Remotive results
    for (const j of remotiveData?.jobs || []) {
      const title = decodeHtmlEntities(j.title || "").trim();
      const company = decodeHtmlEntities(j.company_name || "").trim();
      const loc = decodeHtmlEntities(j.candidate_required_location || "Remote").trim();
      const clean = htmlToCleanText(j.description || "");
      const scored = scoreCandidate({
        title,
        cleanText: clean,
        loc,
        isRemoteBoard: true,
      });
      if (!scored) continue;
      rawHits.push({
        id: `rem-${j.id}`,
        title,
        company,
        location: loc,
        salaryRange: j.salary?.trim() || extractSalary(clean),
        url: j.url,
        sourceAts: "direct",
        sourceName: "Remotive",
        isRemote: scored.isRemote,
        snippet: buildRoleSnippet(clean, company, queryLowerTokens),
        rawText: clean.slice(0, 16000),
        publishedAt: (j.publication_date || "").slice(0, 10),
        matchScoreHint: scored.score,
        matchedTerms: scored.matchedTerms,
      });
    }

    // 2. Jobicy results
    for (const j of jobicyData?.jobs || []) {
      const title = decodeHtmlEntities(j.jobTitle || "").trim();
      const company = decodeHtmlEntities(j.companyName || "").trim();
      const loc = decodeHtmlEntities(j.jobGeo || "Remote").trim();
      const clean = htmlToCleanText(j.jobDescription || j.jobExcerpt || "");
      const scored = scoreCandidate({
        title,
        cleanText: clean,
        loc,
        isRemoteBoard: true,
      });
      if (!scored) continue;
      const sal =
        j.annualSalaryMin && j.annualSalaryMax
          ? `$${Number(j.annualSalaryMin).toLocaleString()} - $${Number(
              j.annualSalaryMax
            ).toLocaleString()}`
          : extractSalary(clean);
      const excerptClean = htmlToCleanText(j.jobExcerpt || "");
      rawHits.push({
        id: `jobicy-${j.id}`,
        title,
        company,
        location: loc,
        salaryRange: sal,
        url: j.url,
        sourceAts: "direct",
        sourceName: "Jobicy",
        isRemote: scored.isRemote,
        snippet: buildRoleSnippet(
          clean.length >= 120 ? clean : excerptClean,
          company,
          queryLowerTokens
        ),
        rawText: clean.slice(0, 16000),
        publishedAt: (j.pubDate || "").slice(0, 10),
        matchScoreHint: scored.score,
        matchedTerms: scored.matchedTerms,
      });
    }

    // 3. Direct Employer Greenhouse & Ashby ATS Boards
    for (const board of atsResults) {
      if (board.kind === "greenhouse") {
        for (const j of board.data?.jobs || []) {
          const title = decodeHtmlEntities(j.title || "").trim();
          const loc = decodeHtmlEntities(j.location?.name || "See posting").trim();
          const clean = htmlToCleanText(j.content || j.title || "");
          const scored = scoreCandidate({
            title,
            cleanText: clean,
            loc,
          });
          if (!scored) continue;
          rawHits.push({
            id: `gh-${j.id}`,
            title,
            company: board.company,
            location: loc,
            salaryRange: extractSalary(clean),
            url: j.absolute_url,
            sourceAts: "greenhouse",
            sourceName: "Greenhouse",
            isRemote: scored.isRemote,
            snippet: buildRoleSnippet(clean, board.company, queryLowerTokens),
            rawText: clean.slice(0, 16000),
            publishedAt: (j.updated_at || "").slice(0, 10),
            matchScoreHint: scored.score,
            matchedTerms: scored.matchedTerms,
          });
        }
      } else {
        for (const j of board.data?.jobs || []) {
          const title = decodeHtmlEntities(j.title || "").trim();
          const baseLoc = decodeHtmlEntities(j.location || "").trim();
          const loc = j.isRemote
            ? baseLoc
              ? /^remote/i.test(baseLoc)
                ? baseLoc
                : `Remote (${baseLoc})`
              : "Remote"
            : baseLoc || "See posting";
          const clean = htmlToCleanText(
            j.descriptionPlain || j.descriptionHtml || j.title || ""
          );
          const scored = scoreCandidate({
            title,
            cleanText: clean,
            loc,
            explicitRemote: Boolean(j.isRemote),
          });
          if (!scored) continue;
          rawHits.push({
            id: `ashby-${j.id}`,
            title,
            company: board.company,
            location: loc,
            salaryRange: extractSalary(clean),
            url: j.jobUrl,
            sourceAts: "ashby",
            sourceName: "Ashby",
            isRemote: scored.isRemote,
            snippet: buildRoleSnippet(clean, board.company, queryLowerTokens),
            rawText: clean.slice(0, 16000),
            publishedAt: (j.publishedAt || "").slice(0, 10),
            matchScoreHint: scored.score,
            matchedTerms: scored.matchedTerms,
          });
        }
      }
    }

    // Deduplicate by company + normalized trimmed title & sort highest relevance first
    const seen = new Set<string>();
    const deduped = rawHits
      .sort((a, b) => {
        if (b.matchScoreHint !== a.matchScoreHint) {
          return b.matchScoreHint - a.matchScoreHint;
        }
        return (b.publishedAt || "").localeCompare(a.publishedAt || "");
      })
      .filter((item) => {
        const key = `${item.company.trim().toLowerCase()}::${item.title
          .trim()
          .toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 30);

    return NextResponse.json({
      query: searchPhrase,
      totalFound: deduped.length,
      sourcesChecked: GREENHOUSE_BOARDS.length + ASHBY_BOARDS.length + 2,
      jobs: deduped,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Live job search failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
