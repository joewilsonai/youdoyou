import { NextResponse } from "next/server";

export const maxDuration = 25;

export interface LiveJobSearchHit {
  id: string;
  title: string;
  company: string;
  location: string;
  salaryRange: string;
  url: string;
  sourceAts: "greenhouse" | "lever" | "ashby" | "direct";
  snippet: string;
  rawText: string;
  publishedAt: string;
  matchScoreHint: number; // quick 0-100 keyword relevance hint before full A-H eval
  matchedTerms: string[];
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractSalary(text: string): string {
  const m = text.match(
    /\$\s?\d{2,3}[,.]?\d{0,3}\s?[kK]?\s*(?:-|to|–|—)\s*\$\s?\d{2,3}[,.]?\d{0,3}\s?[kK]?/
  );
  return m ? m[0] : "Not listed";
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
    const locationFilter = (body.location || "").trim().toLowerCase();
    const remoteOnly = Boolean(body.remoteOnly);
    const skills = (body.skills || [])
      .map((s) => s.toLowerCase().trim())
      .filter((s) => s.length >= 2);

    const queryTokens = query
      .toLowerCase()
      .split(/[\s,/-]+/)
      .filter((t) => t.length >= 2);

    if (queryTokens.length === 0 && skills.length === 0) {
      return NextResponse.json(
        { error: "Enter a role title or keyword (e.g. Solutions Architect, Product Manager, AI Engineer)." },
        { status: 400 }
      );
    }

    const searchPhrase = query || skills.slice(0, 3).join(" ");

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
          queryTokens[0] || "ai"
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

    const scoreCandidate = (title: string, text: string, loc: string) => {
      const hayTitle = title.toLowerCase();
      const hayAll = `${hayTitle} ${text.toLowerCase()}`;
      const matchedTerms: string[] = [];
      let pts = 0;

      for (const tok of queryTokens) {
        if (hayTitle.includes(tok)) {
          pts += 22;
          matchedTerms.push(tok);
        } else if (hayAll.includes(tok)) {
          pts += 9;
          matchedTerms.push(tok);
        }
      }
      for (const sk of skills.slice(0, 12)) {
        if (hayAll.includes(sk)) {
          pts += 6;
          if (!matchedTerms.includes(sk)) matchedTerms.push(sk);
        }
      }
      if (remoteOnly && !/remote|anywhere|distributed/i.test(`${loc} ${hayAll}`)) {
        return { score: 0, matchedTerms: [] };
      }
      if (
        locationFilter &&
        !/remote|anywhere|united states|us/i.test(loc.toLowerCase()) &&
        !loc.toLowerCase().includes(locationFilter)
      ) {
        pts -= 18;
      }

      return {
        score: Math.max(0, Math.min(99, pts)),
        matchedTerms: matchedTerms.slice(0, 5),
      };
    };

    // 1. Remotive results
    for (const j of remotiveData?.jobs || []) {
      const clean = stripHtml(j.description || "");
      const loc = j.candidate_required_location || "Remote";
      const { score, matchedTerms } = scoreCandidate(j.title, clean, loc);
      if (score < 12) continue;
      rawHits.push({
        id: `rem-${j.id}`,
        title: j.title,
        company: j.company_name,
        location: loc,
        salaryRange: j.salary?.trim() || extractSalary(clean),
        url: j.url,
        sourceAts: "direct",
        snippet: clean.slice(0, 240),
        rawText: clean.slice(0, 14000),
        publishedAt: (j.publication_date || "").slice(0, 10),
        matchScoreHint: score,
        matchedTerms,
      });
    }

    // 2. Jobicy results
    for (const j of jobicyData?.jobs || []) {
      const clean = stripHtml(j.jobDescription || j.jobExcerpt || "");
      const loc = j.jobGeo || "Remote";
      const { score, matchedTerms } = scoreCandidate(j.jobTitle, clean, loc);
      if (score < 12) continue;
      const sal =
        j.annualSalaryMin && j.annualSalaryMax
          ? `$${Number(j.annualSalaryMin).toLocaleString()} - $${Number(
              j.annualSalaryMax
            ).toLocaleString()}`
          : extractSalary(clean);
      rawHits.push({
        id: `jobicy-${j.id}`,
        title: j.jobTitle,
        company: j.companyName,
        location: loc,
        salaryRange: sal,
        url: j.url,
        sourceAts: "direct",
        snippet: stripHtml(j.jobExcerpt || clean).slice(0, 240),
        rawText: clean.slice(0, 14000),
        publishedAt: (j.pubDate || "").slice(0, 10),
        matchScoreHint: score,
        matchedTerms,
      });
    }

    // 3. Direct Employer Greenhouse & Ashby ATS Boards
    for (const board of atsResults) {
      if (board.kind === "greenhouse") {
        for (const j of board.data?.jobs || []) {
          const loc = j.location?.name || "See posting";
          const clean = stripHtml(j.content || j.title);
          const { score, matchedTerms } = scoreCandidate(j.title, clean, loc);
          if (score < 22) continue;
          rawHits.push({
            id: `gh-${j.id}`,
            title: j.title,
            company: board.company,
            location: loc,
            salaryRange: extractSalary(clean),
            url: j.absolute_url,
            sourceAts: "greenhouse",
            snippet: clean.slice(0, 240),
            rawText: clean.slice(0, 14000),
            publishedAt: (j.updated_at || "").slice(0, 10),
            matchScoreHint: score,
            matchedTerms,
          });
        }
      } else {
        for (const j of board.data?.jobs || []) {
          const loc = j.isRemote
            ? `Remote (${j.location || "US"})`
            : j.location || "See posting";
          const clean = stripHtml(j.descriptionPlain || j.descriptionHtml || j.title);
          const { score, matchedTerms } = scoreCandidate(j.title, clean, loc);
          if (score < 22) continue;
          rawHits.push({
            id: `ashby-${j.id}`,
            title: j.title,
            company: board.company,
            location: loc,
            salaryRange: extractSalary(clean),
            url: j.jobUrl,
            sourceAts: "ashby",
            snippet: clean.slice(0, 240),
            rawText: clean.slice(0, 14000),
            publishedAt: (j.publishedAt || "").slice(0, 10),
            matchScoreHint: score,
            matchedTerms,
          });
        }
      }
    }

    // Deduplicate by company + normalized trimmed title & sort highest relevance first
    const seen = new Set<string>();
    const deduped = rawHits
      .sort((a, b) => b.matchScoreHint - a.matchScoreHint)
      .filter((item) => {
        const key = `${item.company.trim().toLowerCase()}::${item.title.trim().toLowerCase()}`;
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
