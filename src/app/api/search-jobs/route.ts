import { requireAccess, routeError } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { InputError, readJsonObject } from "@/lib/bounded-fetch";
import { buildRoleSnippet, htmlToCleanText } from "@/lib/html-clean";
import { jobSources, readJobSources, type SourceJob } from "@/lib/job-sources";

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
function buildTermRegex(term: string, flags = "i"): RegExp {
  const escaped = escapeRegex(term.trim());
  const startBoundary = /^[a-z0-9]/i.test(term) ? "(?<![a-z0-9])" : "";
  const endBoundary = /[a-z0-9]$/i.test(term) ? "(?![a-z0-9])" : "";
  return new RegExp(`${startBoundary}${escaped}${endBoundary}`, flags);
}

// Scoring only needs zero, one or at least two occurrences.
function countTermOccurrences(text: string, matcher: RegExp): number {
  matcher.lastIndex = 0;
  return !matcher.test(text) ? 0 : matcher.test(text) ? 2 : 1;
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
  explicitRemote?: boolean
): boolean {
  if (explicitRemote) return true;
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
  const aliasMatches = Object.hasOwn(LOCATION_ALIASES, filter) ? LOCATION_ALIASES[filter] : undefined;
  if (aliasMatches) {
    if (aliasMatches.some((alias) => buildTermRegex(alias).test(loc))) return true;
    if (isRemote && GLOBAL_REMOTE_RX.test(location)) return true;
    return false;
  }

  if (loc.includes(filter)) return true;
  if (isRemote && GLOBAL_REMOTE_RX.test(location)) return true;
  return false;
}

export async function POST(request: Request) {
  try { await requireAccess(request, "search"); }
  catch(error) { return routeError(error); }
  try {
    const body = await readJsonObject(request, 16 * 1024);
    const { query: rawQuery = "", location = "", remoteOnly = false, skills: rawSkills = [] } = body;
    if (typeof rawQuery !== "string" || rawQuery.length > 160 ||
        typeof location !== "string" || location.length > 120 ||
        typeof remoteOnly !== "boolean" || !Array.isArray(rawSkills) ||
        rawSkills.length > 64 || rawSkills.some(s => typeof s !== "string" || s.length > 160)) {
      throw new InputError("Check your search filters or shorten the keywords.");
    }
    const query = rawQuery.trim();
    const locationFilter = location.trim();
    const skills = Array.from(
      new Set<string>(rawSkills.map(s => s.trim()).filter(s => s.length >= 2 && s.length <= 40))
    ).slice(0, 16);

    const rawQueryTokens = query
      .split(/[\s,/|]+/)
      .map((t) => t.replace(/^[-–—:()]+|[-–—:()]+$/g, "").trim())
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t.toLowerCase()));

    if (rawQueryTokens.length > 12 || rawQueryTokens.some(t => t.length > 64)) {
      throw new InputError("Search using up to 12 short keywords.");
    }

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
      occurrences: buildTermRegex(tok, "gi"),
      rx: buildTermRegex(tok),
    }));
    const skillMatchers = skills.map((sk) => ({
      label: sk,
      rx: buildTermRegex(sk),
    }));

    const rawHits: LiveJobSearchHit[] = [];

    // Cleaning a description is the slow part, so jobs that cannot match skip it.
    const plainQuery = queryTokens.every((t) => /^[a-z0-9]+$/i.test(t));
    const mentionsQuery = (job: SourceJob) =>
      queryMatchers.length === 0 ||
      !plainQuery ||
      queryMatchers.some((qm) => qm.rx.test(job.title) || qm.rx.test(job.description));

    const scoreCandidate = (
      job: SourceJob
    ): {
      score: number;
      matchedTerms: string[];
      isRemote: boolean;
      cleanText: string;
    } | null => {
      const { title, location: loc } = job;
      const isRemote = isExplicitlyRemote(loc, title, job.isRemote);

      if (remoteOnly && !isRemote) return null;
      if (locationFilter && !matchesLocationFilter(loc, title, locationFilter, isRemote)) {
        return null;
      }
      if (!mentionsQuery(job)) return null;
      const cleanText = htmlToCleanText(job.description);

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
          const count = countTermOccurrences(cleanText, qm.occurrences);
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
        cleanText,
      };
    };

    const queryLowerTokens = queryTokens.map((t) => t.toLowerCase());

    const endsAt = Date.now() + 12_000;
    const sourcesChecked = await readJobSources(
      jobSources(searchPhrase, queryLowerTokens[0] || "ai"),
      (jobs) => {
        for (const job of jobs) {
          if (Date.now() >= endsAt || request.signal.aborted) break;
          const scored = scoreCandidate(job);
          if (!scored) continue;
          rawHits.push({
            id: job.id,
            title: job.title,
            company: job.company,
            location: job.location,
            salaryRange: job.pay || extractSalary(scored.cleanText),
            url: job.url,
            sourceAts: job.sourceAts,
            sourceName: job.sourceName,
            isRemote: scored.isRemote,
            snippet: buildRoleSnippet(
              scored.cleanText,
              job.company,
              queryLowerTokens
            ),
            rawText: scored.cleanText.slice(0, 16000),
            publishedAt: job.publishedAt,
            matchScoreHint: scored.score,
            matchedTerms: scored.matchedTerms,
          });
        }
      },
      { signal: request.signal }
    );

    // One row per company and title. The employer's own posting wins over a feed's
    // copy, then the better match, then the newer one.
    const isFeed = (hit: LiveJobSearchHit) => hit.sourceAts === "direct";
    const bestFirst = (a: LiveJobSearchHit, b: LiveJobSearchHit) =>
      b.matchScoreHint - a.matchScoreHint ||
      b.publishedAt.localeCompare(a.publishedAt);
    const best = new Map<string, LiveJobSearchHit>();
    for (const hit of rawHits) {
      const key = `${hit.company.toLowerCase()}::${hit.title.toLowerCase()}`;
      const kept = best.get(key);
      const order = kept
        ? Number(isFeed(hit)) - Number(isFeed(kept)) || bestFirst(hit, kept)
        : -1;
      if (order < 0) best.set(key, hit);
    }
    const deduped = Array.from(best.values())
      .sort(bestFirst)
      .slice(0, 50);

    return NextResponse.json({
      query: searchPhrase,
      totalFound: deduped.length,
      sourcesChecked,
      jobs: deduped,
    });
  } catch (err) {
    if (err instanceof InputError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Live job search failed." }, { status: 500 });
  }
}
