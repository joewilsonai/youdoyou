// Used in public metadata and outgoing request headers. Match the exact origin
// configured for same-origin checks, never derive it from a request header.
export function siteOrigin(): string {
  const value = process.env.YDY_APP_ORIGIN?.trim();
  if (!value) return "https://youdoyou.joewilson.ai";

  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== "https:" || url.origin !== value ||
      !url.hostname.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error("Set YDY_APP_ORIGIN to one canonical HTTPS origin without a trailing slash.");
  }
  return url.origin;
}
