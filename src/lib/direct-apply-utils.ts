export interface DirectApplyCandidate {
  url: string;
  title: string;
  domain: string;
  kind: "direct_posting" | "ats_board" | "careers_page";
  verifiedLive: boolean;
  confidence: "high" | "medium" | "low";
  reason: string;
}

export interface DirectApplySearchResult {
  bestMatch: DirectApplyCandidate | null;
  candidates: DirectApplyCandidate[];
  searchedVia: string[];
  googleFallbackUrl: string;
  note: string;
  /** Missing location or pay, read from the employer's posting of the same job. */
  facts?: { location?: string; salaryRange?: string };
}

/** Search often returns a Workday page in another language, e.g. /zh-TW/. */
export function inEnglish(url: string): string {
  return url.replace(
    /^(https:\/\/[\w-]+\.wd\d+\.myworkdayjobs\.com)\/[a-z]{2}-[A-Z]{2}\//,
    "$1/en-US/"
  );
}

/** 1 for the same title, less the more words differ. A "(City)" at the end is ignored. */
export function titleCloseness(wanted: string, found: string): number {
  const words = (title: string) =>
    new Set(
      title
        .replace(/\s*\([^()]*\)\s*$/, "")
        .toLowerCase()
        .match(/[a-z0-9]+/g) || []
    );
  const a = words(wanted);
  const b = words(found);
  const all = new Set([...a, ...b]).size;
  return all === 0 ? 0 : [...a].filter((w) => b.has(w)).length / all;
}

const AGGREGATOR_HOST_PATTERNS = [
  /(^|\.)linkedin\.com$/i,
  /(^|\.)indeed\.com$/i,
  /(^|\.)glassdoor\.com$/i,
  /(^|\.)ziprecruiter\.com$/i,
  /(^|\.)simplyhired\.com$/i,
  /(^|\.)monster\.com$/i,
  /(^|\.)dice\.com$/i,
  /(^|\.)lensa\.com$/i,
  /(^|\.)jooble\.org$/i,
  /(^|\.)talent\.com$/i,
  /(^|\.)salary\.com$/i,
  /(^|\.)careerbuilder\.com$/i,
  /(^|\.)builtin\.com$/i,
  /(^|\.)jobgether\.com$/i,
  /(^|\.)remotive\.com$/i,
  /(^|\.)jobicy\.com$/i,
  /(^|\.)wellfound\.com$/i,
  /(^|\.)flexjobs\.com$/i,
  /(^|\.)snagajob\.com$/i,
  /(^|\.)adzuna\.com$/i,
  /(^|\.)stemhunter\.com$/i,
  /(^|\.)vaia\.com$/i,
  /(^|\.)appcast\.io$/i,
  /(^|\.)clickcast\.io$/i,
  /(^|\.)google\.com$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)twitter\.com$/i,
  /(^|\.)x\.com$/i,
  /(^|\.)youtube\.com$/i,
  /(^|\.)tiktok\.com$/i,
  /(^|\.)reddit\.com$/i,
  /(^|\.)wikipedia\.org$/i,
];

export function isAggregatorOrSocialUrl(rawUrl?: string): boolean {
  if (!rawUrl?.trim()) return true;
  try {
    const parsed = new URL(rawUrl.trim());
    return AGGREGATOR_HOST_PATTERNS.some((rx) => rx.test(parsed.hostname));
  } catch {
    return true;
  }
}

export function needsDirectApplyLookup(rawUrl?: string): boolean {
  return !rawUrl?.trim() || isAggregatorOrSocialUrl(rawUrl);
}

export function getDisplayDomain(rawUrl?: string): string {
  if (!rawUrl?.trim()) return "";
  try {
    return new URL(rawUrl.trim()).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}
