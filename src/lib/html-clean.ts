const MAX_HTML_CHARS = 1024 * 1024;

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
  let out = input.slice(0, MAX_HTML_CHARS);
  for (let i = 0; i < Math.min(2, passes); i++) {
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
        return typeof mapped === "string" ? mapped : full;
      });
    if (next === out) break;
    out = next;
  }
  return out;
}

// Move forward once, including on incomplete tags and raw-text sections.
// Limit attributes retained for metadata separately from the input byte cap.
function* htmlParts(html: string) {
  const open = /<!--|<!doctype\b|<\/?([a-z][\w:-]*)/gi;
  const rawEnds = new Map([
    ["script", /<\/script\s*>/gi],
    ["style", /<\/style\s*>/gi],
    ["noscript", /<\/noscript\s*>/gi],
    ["title", /<\/title\s*>/gi],
  ]);
  let pos = 0;
  let tags = 0;
  for (;;) {
    open.lastIndex = pos;
    const match = open.exec(html);
    if (!match) {
      if (pos < html.length) yield html.slice(pos);
      return;
    }
    if (match.index > pos) yield html.slice(pos, match.index);
    if (++tags > 32_768) return;
    if (match[0] === "<!--") {
      const end = html.indexOf("-->", open.lastIndex);
      if (end < 0) return;
      pos = end + 3;
      yield " ";
      continue;
    }

    let quote = "";
    let end = open.lastIndex;
    for (; end < html.length; end++) {
      const c = html[end];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === "'" || c === '"') quote = c;
      else if (c === ">") break;
    }
    if (end === html.length) return;
    const attrs = html.slice(open.lastIndex, Math.min(end, open.lastIndex + 4096));
    const name = (match[1] || "").toLowerCase();
    const closing = match[0].startsWith("</");
    pos = end + 1;
    let body = "";
    const close = rawEnds.get(name);
    if (close && !closing) {
      close.lastIndex = pos;
      const found = close.exec(html);
      if (!found) return;
      body = html.slice(pos, found.index);
      pos = close.lastIndex;
    }
    yield { name, closing, attrs, body };
  }
}

/** Metadata and visible text share the same bounded tokenizer. */
export function readHtmlMetadata(input: string) {
  let title = "", ogTitle = "", ogDescription = "";
  const jsonLd: string[] = [];
  for (const tag of htmlParts(input.slice(0, MAX_HTML_CHARS))) {
    if (typeof tag === "string" || tag.closing) continue;
    if (tag.name === "title" && !title) title = tag.body.slice(0, 512);
    if (tag.name !== "meta" && tag.name !== "script") continue;
    const attrs = new Map<string, string>();
    for (const m of tag.attrs.matchAll(/\b(property|name|content|type)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/gi)) {
      attrs.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4]);
    }
    if (tag.name === "script") {
      if (attrs.get("type")?.toLowerCase() === "application/ld+json" &&
          jsonLd.length < 16 && tag.body.length <= 128 * 1024) jsonLd.push(tag.body);
    } else {
      const key = (attrs.get("property") || attrs.get("name"))?.toLowerCase();
      const value = attrs.get("content") || "";
      if (key === "og:title" && !ogTitle) ogTitle = value.slice(0, 512);
      if ((key === "og:description" || key === "description") && !ogDescription) ogDescription = value;
    }
  }
  return { title, ogTitle, ogDescription, jsonLd };
}

/** Clean literal and entity-encoded markup while preserving paragraph breaks. */
export function htmlToCleanText(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  const parts: string[] = [];
  for (const tag of htmlParts(decodeHtmlEntities(raw))) {
    if (typeof tag === "string") parts.push(tag);
    else if (tag.name === "title") parts.push(" ", tag.body, " ");
    else if (tag.closing && /^(p|div|section|article|h[1-6]|li|tr|ul|ol|blockquote)$/.test(tag.name)) parts.push("\n");
    else if (!tag.closing && /^(br|hr|h[1-6])$/.test(tag.name)) parts.push("\n");
    else if (!tag.closing && tag.name === "li") parts.push("\n- ");
    else parts.push(" ");
  }
  return decodeHtmlEntities(parts.join(""), 1)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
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

  const lines = cleanText.slice(0, 32_000)
    .split(/\n+/, 512)
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);

  if (lines.length === 0) return "";

  const escapedCompany = company.slice(0, 256)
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
