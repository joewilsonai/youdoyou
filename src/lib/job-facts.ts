import type { JobPosting } from "./types";

const AMOUNT = String.raw`(?:USD\s?)?(?:US)?[$€£]\s?\d{1,3}(?:[,.]\d{3})*(?:\.\d{1,2})?(?!\d)(?:\s?[kK]\b)?(?:\/(?:yr|year|hr|hour))?`;
const SALARY_RANGE = new RegExp(`${AMOUNT}\\s*(?:-|to|–|—)\\s*${AMOUNT}`);

/** The first pay range in a text, without ".00" and "USD", or "" when there is none. */
export function extractSalary(text: string): string {
  const match = String(text || "").match(SALARY_RANGE);
  if (!match) return "";
  return match[0]
    .replace(/\.\d{1,2}(?!\d)/g, "")
    .replace(/USD\s?/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** True for an empty value and for the words the app shows when it does not know. */
export function isMissingFact(value?: string | null): boolean {
  return /^(see (linkedin )?posting|unknown|not listed( in posting)?)?$/i.test(
    (value || "").trim()
  );
}

const SHINGLE_WORDS = 5;
const MIN_SHINGLES = 40;
const SAME_TEXT_SHARE = 0.5;

function shingles(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) || [];
  const out = new Set<string>();
  for (let i = 0; i + SHINGLE_WORDS <= words.length; i++) {
    out.add(words.slice(i, i + SHINGLE_WORDS).join(" "));
  }
  return out;
}

/** Same description, not just the same title. Too little text to compare is a no. */
function isSameDescription(a: string, b: string): boolean {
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
  const same = postings.filter((p) => isSameDescription(job.rawText, p.rawText));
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

/** Location of a schema.org JobPosting, the data block most job pages carry. */
export function locationFromJsonLd(item: JsonLd): string {
  const places = [item.jobLocation]
    .flat()
    .map((place) => {
      const address = asObject(asObject(place).address);
      return [address.addressLocality, address.addressRegion]
        .map(asText)
        .filter(Boolean)
        .join(", ");
    })
    .filter(Boolean);
  if (/telecommute/i.test(asText(item.jobLocationType))) {
    const from = asText(asObject([item.applicantLocationRequirements].flat()[0]).name);
    places.push(from ? `Remote (${from})` : "Remote");
  }
  return [...new Set(places)].slice(0, 3).join(" / ");
}

/** Pay range of a schema.org JobPosting. */
export function payFromJsonLd(item: JsonLd): string {
  const base = asObject(item.baseSalary);
  const value = asObject(base.value);
  const min = Number(value.minValue);
  const max = Number(value.maxValue);
  if (!(min > 0) || !(max > 0)) return "";
  const currency = asText(base.currency) || "USD";
  const sign = { USD: "$", EUR: "€", GBP: "£" }[currency] ?? `${currency} `;
  const show = (n: number) => sign + n.toLocaleString("en-US");
  const hourly = /hour/i.test(asText(value.unitText) || asText(base.unitText));
  return `${show(min)} - ${show(max)}${hourly ? " per hour" : ""}`;
}
