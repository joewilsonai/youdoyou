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

/**
 * For navigation only. Network requests need their own allowlist or a guard at
 * connection time. URL canonicalizes non-decimal IP spellings before this check.
 */
export function navigationUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  const value = raw.trim();
  if (!/^https:\/\/[^/]/i.test(value) || /^https:\/\/[^/?#]*@/i.test(value) ||
      /[\s\\<>"\p{Cc}\p{Cf}]|%0[ad]|%5c/iu.test(value)) return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    if (url.username || url.password || url.port || host.length > 253) return null;
    if (!/\.[a-z]{2,63}$/.test(host) || /\.(?:localhost|local|internal|home|lan|invalid|onion|arpa)$/.test(host)) return null;
    if (host.split(".").some(part => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return null;
    if (/\/(?:redirect|outbound|external-link)(?:\/|$)/i.test(url.pathname)) return null;
    for (const [key, target] of url.searchParams) {
      if (/^(?:url|to|next|continue|return(?:_?to|_?url)?|dest(?:ination)?|redirect(?:_?uri|_?url)?)$/i.test(key) &&
          /^(?:[a-z][\w+.-]*:|[\\/]{2})/i.test(target.trim())) return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function isAggregatorOrSocialUrl(rawUrl?: string): boolean {
  const url = navigationUrl(rawUrl);
  return !url || AGGREGATOR_HOST_PATTERNS.some((rx) => rx.test(url.hostname));
}

export function needsDirectApplyLookup(rawUrl?: string): boolean {
  return isAggregatorOrSocialUrl(rawUrl);
}

export function getDisplayDomain(rawUrl?: string): string {
  return navigationUrl(rawUrl)?.hostname.replace(/^www\./i, "") || "";
}
