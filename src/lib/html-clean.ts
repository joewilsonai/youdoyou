const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201D",
  ldquo: "\u201C",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  bull: "\u2022",
  middot: "\u00B7",
  copy: "\u00A9",
  reg: "\u00AE",
  trade: "\u2122",
  euro: "\u20AC",
  pound: "\u00A3",
  times: "\u00D7",
  plusmn: "\u00B1",
};

/**
 * Decodes HTML entities (named, decimal, hex) up to two passes so double-encoded
 * payloads from Greenhouse (`&lt;h2&gt;...&lt;/h2&gt;` or `&amp;rsquo;`) become clean markup/text.
 */
export function decodeHtmlEntities(input: string, passes = 2): string {
  let out = input;
  for (let i = 0; i < passes; i++) {
    const next = out
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
        const cp = Number.parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : "";
      })
      .replace(/&#(\d+);/g, (_, dec: string) => {
        const cp = Number.parseInt(dec, 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : "";
      })
      .replace(/&([a-z]+);/gi, (full, name: string) => {
        const mapped = NAMED_ENTITIES[name.toLowerCase()];
        return mapped !== undefined ? mapped : full;
      });
    if (next === out) break;
    out = next;
  }
  return out;
}

/**
 * Converts raw or HTML-entity-encoded job descriptions (Greenhouse, Ashby, Lever,
 * Remotive, Jobicy, etc.) into crisp, readable plain text with preserved paragraphs.
 */
export function htmlToCleanText(raw: string): string {
  if (!raw) return "";

  // Decode BEFORE stripping tags so Greenhouse's `&lt;h2&gt;Who we are&lt;/h2&gt;`
  // turns into real `<h2>` tags and gets cleanly stripped.
  const decoded = decodeHtmlEntities(raw, 2);

  const stripped = decoded
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(br|hr)\b[^>]*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|h[1-6]|li|tr|ul|ol|blockquote)>/gi, "\n")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ");

  // Decode once more in case text nodes contained `&amp;amp;` or similar.
  return decodeHtmlEntities(stripped, 1)
    .replace(/\u00A0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const ROLE_HEADING_RX =
  /^(about the role|the role|about this role|what you['’]?ll do|what you will do|role overview|position summary|responsibilities|key responsibilities|in this role|your impact|the opportunity|about the opportunity|what we['’]?re looking for|who you are|job description|overview)$/i;

const TEAM_HEADING_RX = /^(about the team|the team|our team)$/i;

const BOILERPLATE_HEADING_RX =
  /^(who we are|about us|about [a-z0-9 .&-]{2,32}|company overview|our mission|our values|equal opportunity|eeo|benefits|perks|compensation|pay transparency)$/i;

const BOILERPLATE_SENTENCE_RX =
  /^(?:who we are|about\s+[a-z0-9 .&-]{2,28}\b|[a-z0-9 .&-]{2,28}\s+is\s+(?:a|an|the)\s+(?:leading|global|financial|ai|cloud|developer|modern|enterprise|software|technology|fast-growing)|at\s+[a-z0-9 .&-]{2,28},?\s+(?:we|our\s+mission)|we\s+are\s+an?\s+equal\s+opportunity)/i;

function truncateAtWord(text: string, maxLen: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= maxLen) return flat;
  const slice = flat.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > maxLen * 0.65 ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,;:\-\u2013\u2014]+$/, "").trim()}\u2026`;
}

/**
 * Extracts a concise, role-specific snippet instead of repeating generic company
 * boilerplate ("Who we are / About Stripe / Stripe is a financial infrastructure platform...").
 */
export function buildRoleSnippet(
  cleanText: string,
  company: string,
  queryTokens: string[] = [],
  maxLen = 220
): string {
  if (!cleanText) return "";

  const lines = cleanText
    .split(/\n+/)
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);

  if (lines.length === 0) return "";

  const escapedCompany = company
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const companyIntroRx = escapedCompany
    ? new RegExp(`^(?:about\\s+)?${escapedCompany}\\s+(?:is|builds|helps|powers|provides|enables)\\b`, "i")
    : null;

  const isBoilerplateLine = (line: string): boolean => {
    if (BOILERPLATE_HEADING_RX.test(line)) return true;
    if (BOILERPLATE_SENTENCE_RX.test(line)) return true;
    if (companyIntroRx && companyIntroRx.test(line)) return true;
    return false;
  };

  // 1. Prefer the content immediately following a role-specific section heading
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/:$/, "").trim();
    if (ROLE_HEADING_RX.test(line)) {
      const bodyParts: string[] = [];
      for (let j = i + 1; j < lines.length && bodyParts.join(" ").length < maxLen + 40; j++) {
        const candidate = lines[j];
        if (candidate.length < 3) continue;
        // Stop if we hit another short heading
        if (candidate.length < 40 && !/[.!?]$/.test(candidate) && bodyParts.length > 0) {
          break;
        }
        if (isBoilerplateLine(candidate) && bodyParts.length === 0) continue;
        bodyParts.push(candidate);
      }
      if (bodyParts.length > 0) {
        return truncateAtWord(bodyParts.join(" "), maxLen);
      }
    }
  }

  // 2. Otherwise check for an "About the team" section
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/:$/, "").trim();
    if (TEAM_HEADING_RX.test(line)) {
      const next = lines.slice(i + 1, i + 3).filter((l) => l.length >= 25);
      if (next.length > 0) {
        return truncateAtWord(next.join(" "), maxLen);
      }
    }
  }

  // 3. Otherwise pick the first non-boilerplate substantive paragraph that mentions a query term
  const substantive = lines.filter((l) => l.length >= 55 && !isBoilerplateLine(l));
  if (queryTokens.length > 0 && substantive.length > 0) {
    const matched = substantive.find((l) => {
      const lower = l.toLowerCase();
      return queryTokens.some((tok) => lower.includes(tok));
    });
    if (matched) return truncateAtWord(matched, maxLen);
  }

  if (substantive.length > 0) {
    return truncateAtWord(substantive[0], maxLen);
  }

  // 4. Clean fallback to the opening text
  return truncateAtWord(lines.join(" "), maxLen);
}
