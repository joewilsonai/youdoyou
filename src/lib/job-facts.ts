import type { JobPosting } from "./types";

const CURRENCY = String.raw`(?:(?:USD|AUD|CAD|NZD|SGD|GBP|EUR)\s?[$€£]?|(?:US|AU|CA|NZ|A|C|S)?[$€£])`;
const AMOUNT = String.raw`(?:\d{1,3}(?:[,.]\d{3}){1,3}|\d{1,9})(?:\.\d{1,2})?(?!\d)(?:\s?[kK]\b)?(?:\/(?:yr|year|hr|hour))?`;
const SALARY_RANGE = new RegExp(`${CURRENCY}\\s?${AMOUNT}\\s*(?:-|to|–|—)\\s*(?:${CURRENCY}\\s?)?${AMOUNT}`, "i");

/** Preserve currency and cents. A single number isn't evidence of a range. */
export function extractSalary(text: string): string {
  const match = String(text || "").slice(0, 100_000).match(SALARY_RANGE);
  if (!match) return "";
  return match[0]
    .replace(/\.00(?!\d)/g, "")
    .replace(/USD\s?(?=\$)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isMissingFact(value?: string | null): boolean {
  return !value?.trim() || /^(?:see (?:linkedin )?posting|unknown|unspecified|n\/?a|not (?:listed|provided|specified|disclosed)(?: in (?:the )?posting)?)(?:\s*\(check linkedin\))?\.?$/i.test(
    value.trim()
  );
}

const SHINGLE_WORDS = 5;
const MIN_SHINGLES = 40;
const SAME_TEXT_SHARE = 0.5;

function shingles(text: string): Set<string> {
  const words = text.slice(0, 36_000).toLowerCase().match(/[a-z0-9]+/g) || [];
  const out = new Set<string>();
  for (let i = 0; i + SHINGLE_WORDS <= words.length; i++) {
    out.add(words.slice(i, i + SHINGLE_WORDS).join(" "));
  }
  return out;
}

/** Same description, not just the same title. Too little text to compare is a no. */
export function isSameDescription(a: string, b: string): boolean {
  const [small, large] = [shingles(a), shingles(b)].sort(
    (x, y) => x.size - y.size
  );
  if (small.size < MIN_SHINGLES) return false;
  let shared = 0;
  for (const s of small) if (large.has(s)) shared++;
  return shared / small.size >= SAME_TEXT_SHARE;
}

export type JobFacts = Pick<JobPosting, "location" | "salaryRange">;

/**
 * What a job is missing and the employer's own posting knows. A wrong city is worse
 * than none, so nothing is filled in unless both describe the same job, and all
 * postings of that job agree.
 */
export function factsToFill(
  job: JobFacts & { rawText: string },
  postings: Array<JobFacts & { rawText: string }>
): Partial<JobFacts> {
  const target = postingHints(job);
  const same = postings.filter((p) => {
    const match = compareJobFacts(target, postingHints(p));
    // A generic "Remote" work arrangement alone doesn't name a place.
    return match && (match.confirmed || /^remote$/i.test(target.location)) &&
      isSameDescription(job.rawText, p.rawText);
  });
  const facts: Partial<JobFacts> = {};
  for (const field of ["location", "salaryRange"] as const) {
    if (!isMissingFact(job[field])) continue;
    const known = new Set(same.map((p) => p[field]).filter((v) => !isMissingFact(v)));
    if (known.size === 1) facts[field] = [...known][0];
  }
  return facts;
}

type JsonLd = Record<string, unknown>;
const asObject = (v: unknown): JsonLd =>
  v && typeof v === "object" ? (v as JsonLd) : {};
const asText = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** ISO codes from a structured country field can otherwise look like a US state. */
export function countryLabel(value: unknown): string {
  const code = asText(value) || asText(asObject(value).name);
  const aliases: Record<string, string> = { CA: "Canada", DE: "Germany", IN: "India" };
  return aliases[code.toUpperCase()] || code;
}

/** Location of a schema.org JobPosting, the data block most job pages carry. */
export function locationFromJsonLd(item: JsonLd): string {
  const places = [item.jobLocation]
    .flat()
    .map((place) => {
      const address = asObject(asObject(place).address);
      const country = countryLabel(address.addressCountry);
      return [address.addressLocality, address.addressRegion, country]
        .map(asText)
        .filter(Boolean)
        .join(", ");
    })
    .filter(Boolean);
  if (/telecommute/i.test(asText(item.jobLocationType))) {
    const from = [item.applicantLocationRequirements].flat()
      .map((place) => asText(asObject(place).name)).filter(Boolean).join(", ");
    places.push(from ? `Remote (${from})` : "Remote");
  }
  return [...new Set(places)].slice(0, 3).join(" / ");
}

/** Pay range of a schema.org JobPosting. */
export function payFromJsonLd(item: JsonLd, keepCurrency = false): string {
  const base = asObject(item.baseSalary);
  const value = asObject(base.value);
  const amount = (v: unknown) => typeof v === "number" ? v :
    typeof v === "string" && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  const min = amount(value.minValue);
  const max = amount(value.maxValue);
  if (!(min > 0 && max >= min && Number.isFinite(max))) return "";
  const currency = (asText(base.currency) || asText(item.salaryCurrency)).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return "";
  const sign = { USD: "$", EUR: "€", GBP: "£" }[currency] ?? `${currency} `;
  const show = (n: number) => sign + n.toLocaleString("en-US");
  const period = /hour|day|week|month|year/i.exec(asText(value.unitText) || asText(base.unitText))?.[0].toLowerCase();
  const suffix = period && (period !== "year" || keepCurrency) ? ` per ${period}` : "";
  const label = currency === "USD" && keepCurrency ? "USD " : "";
  return `${label}${show(min)} - ${show(max)}${suffix}`;
}

/** A labelled location, not an incidental city in the company biography. */
export function postingHints(job: JobFacts & { rawText: string }): JobFacts {
  const raw = job.rawText.slice(0, 36_000);
  const location = isMissingFact(job.location)
    ? raw.match(/^(?:job )?(?:location|country)[ \t]*:[ \t]*([^\n\r]{1,160})$/im)?.[1]?.trim() || ""
    : job.location;
  // Keep explicit currency codes for matching, even when the display string
  // would omit redundant "USD". Do not pick between multiple different bands.
  const pay = isMissingFact(job.salaryRange) ? "" : job.salaryRange;
  if (pay) return { location, salaryRange: pay };
  const ranges = new Set(raw.match(new RegExp(SALARY_RANGE.source, "gi")) || []);
  return { location, salaryRange: ranges.size === 1 ? [...ranges][0] : "" };
}

// Compare whole place names. A work arrangement, a substring like "us", or a
// bare dollar sign cannot establish which country's posting this is.
const COUNTRIES: Record<string, RegExp> = {
  US: /\b(?:united states(?: of america)?|usa?|u s(?: a)?)\b/,
  AU: /\b(?:australia|aus?)\b/,
  CA: /\b(?:canada|can)\b/,
  GB: /\b(?:united kingdom|uk|u k|gb|great britain|england|scotland|wales)\b/,
  DE: /\b(?:germany|deutschland)\b/,
  FR: /\b(?:france|fr)\b/,
  IE: /\b(?:ireland|ie)\b/,
  IN: /\bindia\b/,
  JP: /\b(?:japan|jp)\b/,
  SG: /\b(?:singapore|sg)\b/,
  NZ: /\b(?:new zealand|nz)\b/,
  BR: /\b(?:brazil|br)\b/,
  MX: /\b(?:mexico|mx)\b/,
  NL: /\b(?:netherlands|nl)\b/,
};
const US_STATES = new Map(
  ("al alabama|ak alaska|az arizona|ar arkansas|ca california|co colorado|ct connecticut|de delaware|" +
    "dc district of columbia|fl florida|ga georgia|hi hawaii|id idaho|il illinois|in indiana|ia iowa|" +
    "ks kansas|ky kentucky|la louisiana|me maine|md maryland|ma massachusetts|mi michigan|mn minnesota|" +
    "ms mississippi|mo missouri|mt montana|ne nebraska|nv nevada|nh new hampshire|nj new jersey|" +
    "nm new mexico|ny new york|nc north carolina|nd north dakota|oh ohio|ok oklahoma|or oregon|" +
    "pa pennsylvania|ri rhode island|sc south carolina|sd south dakota|tn tennessee|tx texas|ut utah|" +
    "vt vermont|va virginia|wa washington|wv west virginia|wi wisconsin|wy wyoming")
    .split("|").map(pair => [pair.slice(3), pair.slice(0, 2)])
);
const STATE_CODES = new Set(US_STATES.values());
const CITY_COUNTRIES: Record<string, RegExp> = {
  US: /^(?:san francisco|seattle|new york|los angeles|boston|austin|chicago|denver|san jose|atlanta|dallas|miami|washington dc|san diego|st louis|palo alto)$/,
  AU: /^(?:sydney|melbourne|brisbane|perth|canberra)$/,
  CA: /^(?:toronto|vancouver|montreal|ottawa|calgary)$/,
  GB: /^(?:london|manchester|edinburgh)$/,
  DE: /^(?:berlin|munich)$/,
  FR: /^paris$/,
  IE: /^dublin$/,
  JP: /^tokyo$/,
};

function geography(value: string) {
  const normalized = isMissingFact(value) ? "" : value.slice(0, 300).toLowerCase()
    .replace(/\./g, "").replace(/\b(?:nyc|new york city)\b/g, "new york")
    .replace(/\bsf\b/g, "san francisco").replace(/\b(?:greater|metro(?:politan)? area|bay area)\b/g, "");
  const mode = /\b(remote|hybrid|on[- ]?site|in[- ]office)\b/.exec(normalized)?.[0];
  const clean = normalized.replace(/\b(remote|hybrid|on[- ]?site|in[- ]office|worldwide|anywhere|only)\b/g, " ")
    .replace(/\bnew south wales\b/g, "nsw").replace(/\s+/g, " ").trim();
  const countryEntry = Object.entries(COUNTRIES).find(([, rx]) => rx.test(clean));
  let country = countryEntry?.[0];
  const parts = (countryEntry ? clean.replace(countryEntry[1], "") : clean)
    .split(/[,()|;\/·]|\s+-\s+/).map(p => p.trim()).filter(Boolean);
  const last = parts.at(-1) || "";
  // "New York" can be city or state. "CA" can be a US state or Canada.
  const region = !country || country === "US"
    ? US_STATES.get(last) || (STATE_CODES.has(last) && (last !== "ca" || parts.length > 1 || country) ? last : "")
    : "";
  if (region) {
    country = "US";
    if (last !== "new york" || parts.length > 1) parts.pop();
  }
  const city = parts[0] || "";
  country ||= Object.entries(CITY_COUNTRIES).find(([, rx]) => rx.test(city))?.[0];
  return { country, region, city, mode: mode && (mode === "remote" || mode === "hybrid" ? mode : "onsite") };
}

function payEvidence(value: string) {
  const text = value.slice(0, 250).toUpperCase();
  const currency = text.match(/\b(?:USD|AUD|CAD|NZD|SGD|EUR|GBP)\b/)?.[0] ||
    (/\b(?:A|AU)\$/.test(text) ? "AUD" : /\b(?:C|CA)\$/.test(text) ? "CAD"
      : /\bUS\$/.test(text) ? "USD" : /£/.test(text) ? "GBP" : /€/.test(text) ? "EUR" : "");
  const period = /HOUR|\/HR/.test(text) ? "hour" : /MONTH/.test(text) ? "month" :
    /WEEK/.test(text) ? "week" : /DAY|DAILY/.test(text) ? "day" : /YR|YEAR|ANNUAL/.test(text) ? "year" : "";
  const amounts = text.replace(/[,.](?=\d{3}\b|\d{3}K)/g, "")
    .match(/\d+(?:\.\d+)?\s?K?/g)?.map(n => parseFloat(n) * (n.endsWith("K") ? 1000 : 1)) || [];
  const range = amounts.length === 2 && amounts[0] > 0 && amounts[0] <= amounts[1] ? amounts : null;
  return { currency, period, range, dollar: text.includes("$") };
}

/** Reject contradictions. Unknown facts cannot break a tie or confirm a requested place. */
export function compareJobFacts(job: JobFacts, posting: JobFacts): { score: number; confirmed: boolean } | null {
  const target = geography(job.location);
  const found = geography(posting.location);
  const wanted = payEvidence(job.salaryRange);
  const pay = payEvidence(posting.salaryRange);
  let score = 0;
  let confirmed = true;
  for (const key of ["country", "region", "city", "mode"] as const) {
    if (!target[key]) continue;
    if (found[key] && target[key] !== found[key]) return null;
    if (found[key]) score += key === "city" ? 5 : 2;
    else if (key !== "region" || !target.city || target.city !== found.city) confirmed = false;
  }
  if (wanted.currency && pay.currency && wanted.currency !== pay.currency) return null;
  if (wanted.period && pay.period && wanted.period !== pay.period) return null;
  if ((wanted.dollar && /^(GBP|EUR)$/.test(pay.currency)) ||
      (pay.dollar && /^(GBP|EUR)$/.test(wanted.currency))) return null;
  const hasPlace = Boolean(target.country || target.city || target.region);
  if (wanted.currency && wanted.currency === pay.currency) score += 2;
  if (wanted.range && pay.range) {
    if (wanted.range[0] > pay.range[1] || wanted.range[1] < pay.range[0]) return null;
    const exact = wanted.range[0] === pay.range[0] && wanted.range[1] === pay.range[1];
    if (!exact && !hasPlace) confirmed = false;
    score += exact ? 6 : 1;
  }
  if (wanted.range && !pay.range && !hasPlace) confirmed = false;
  return { score, confirmed };
}
