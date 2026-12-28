import { InputError, readJsonObject, validatePublicUrl } from "@/lib/bounded-fetch";
import { htmlToCleanText } from "@/lib/html-clean";
import { fetchPublicPage } from "@/lib/public-fetch";
import { requireAccess, routeError } from "@/lib/rate-limit";

export const maxDuration = 20;

const headers = { "Cache-Control": "private, no-store" };
const linkHint = "Use a direct HTTPS link to the company’s homepage, About or Careers page without tracking details.";
const pageHint = "Couldn’t read that page. Try the final homepage or About link from your browser.";

// Only public company sections, never arbitrary profile, application or token paths.
// Check the original spelling before URL parsing can normalize path segments.
const sections = new Set([
  "home", "index", "about", "about-us", "about-company", "company", "our-company", "overview",
  "who-we-are", "what-we-do", "our-story", "story", "history", "our-history", "discover",
  "values", "our-values", "principles", "leadership", "leadership-principles", "mission",
  "our-mission", "vision", "purpose", "culture", "our-culture", "people", "our-people",
  "life", "life-at", "work-with-us", "join-us", "careers", "jobs", "how-we-hire",
  "products", "services", "solutions", "impact", "sustainability", "investors", "newsroom",
]);

function companyPage(value: unknown): URL {
  const link = typeof value === "string" ? value.trim() : "";
  const parts = /^https:\/\/([a-z0-9.-]+)(?::443)?(?:\/([a-z.-]+(?:\/[a-z.-]+){0,4}))?\/?$/i.exec(link);
  if (!parts || parts[1].split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) ||
      /^(?:accounts?|auth|login|profiles?|users?|signin|sso)\./i.test(parts[1])) {
    throw new InputError(linkHint);
  }
  if (parts[2]) {
    const path = parts[2].toLowerCase().replace(/\.(?:html?|aspx)$/, "").split("/");
    if (/^(?:me|my)$/.test(path[0])) throw new InputError(linkHint);
    if (/^[a-z]{2}(?:-[a-z]{2})?$/.test(path[0])) path.shift();
    if (!path.every(segment => sections.has(segment))) throw new InputError(linkHint);
  }
  return validatePublicUrl(link);
}

export async function POST(request: Request) {
  try { await requireAccess(request, "external"); }
  catch (error) { return routeError(error); }

  let url: URL;
  try {
    const body = await readJsonObject(request, 8192);
    if (Object.keys(body).length !== 1) throw new InputError(linkHint);
    url = companyPage(body.url);
  } catch (error) {
    const status = error instanceof InputError ? error.status : 400;
    return Response.json({ error: error instanceof InputError ? error.message : linkHint }, { status, headers });
  }

  try {
    // The shared transport pins public DNS answers and enforces one deadline.
    // It cannot enforce company paths on redirects, so require a direct link.
    const page = await fetchPublicPage(url, {
      signal: request.signal, timeoutMs: 8_000, maxBytes: 512 * 1024, maxRedirects: 0,
      accept: "text/html, text/plain;q=0.9",
    });
    const type = page.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!page.ok || (page.url && page.url !== url.href) || (type !== "text/html" && type !== "text/plain")) {
      throw new Error();
    }
    const text = htmlToCleanText(await page.text())
      .replace(/[^\P{Cc}\n]|\p{Cf}/gu, " ").slice(0, 24_000).trim();
    if (!text) throw new Error();
    return Response.json({ url: url.href, text, checkedAt: new Date().toISOString() }, { headers });
  } catch {
    return Response.json({ error: pageHint }, { status: 400, headers });
  }
}
