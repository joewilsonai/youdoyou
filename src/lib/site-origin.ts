import manifest from "../../chrome-extension/manifest.json" with { type: "json" };

const defaultSite = manifest.content_scripts.find(script =>
  script.js.includes("content-youdoyou.js"))?.matches[0]?.replace(/\/\*$/, "");

// Used in public metadata and outgoing request headers. Match the exact origin
// configured for same-origin checks, never derive it from a request header.
export function siteOrigin(): string {
  const value = process.env.YDY_APP_ORIGIN?.trim() || defaultSite || "";

  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== "https:" || url.origin !== value ||
      !url.hostname.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error("Set YDY_APP_ORIGIN to one canonical HTTPS origin without a trailing slash.");
  }
  return url.origin;
}
