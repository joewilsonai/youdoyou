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
