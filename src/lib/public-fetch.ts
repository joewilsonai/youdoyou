// For server-side public documents only. Never forward credentials or cookies.
import dns from "node:dns";
import http, { type IncomingMessage, type RequestOptions } from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

const privateNetworks = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) privateNetworks.addSubnet(address, prefix, "ipv4");

const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [address, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) privateNetworks.addSubnet(address, prefix, "ipv6");

function isPublic({ address, family }: dns.LookupAddress) {
  if (isIP(address) !== family) return false;
  if (family === 4) return !privateNetworks.check(address, "ipv4");
  return family === 6 && globalV6.check(address, "ipv6") && !privateNetworks.check(address, "ipv6");
}

export function validatePublicUrl(raw: string | URL) {
  const url = new URL(raw);
  const host = url.hostname.replace(/\.$/, "");
  if (url.href.length > 4096 || !["http:", "https:"].includes(url.protocol) ||
      url.port || url.username || url.password || !host.includes(".") ||
      host.startsWith("[") || isIP(host) || /\.(localhost|local|internal|lan|home|arpa)$/.test(host)) {
    throw new Error("Use a public web link without a password or custom port.");
  }
  return url;
}

// Check and connect in the same lookup. The URL hostname stays intact for TLS.
const publicLookup: NonNullable<RequestOptions["lookup"]> = (hostname, _options, done) => {
  dns.lookup(hostname, { all: true }, (error, answers) => {
    if (error || !answers.length || !answers.every(isPublic)) {
      done(new Error("Could not reach a public address."), "", 4);
      return;
    }
    const selected = answers.find(entry => entry.family === 4) ?? answers[0];
    done(null, selected.address, selected.family);
  });
};

type PublicPageOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  accept?: string;
  userAgent?: string;
  maxRedirects?: number;
  signal?: AbortSignal;
  method?: "GET" | "HEAD";
};

/** One deadline covers name resolution, redirects, connection and streaming the body. */
export async function fetchPublicPage(raw: string | URL, {
  timeoutMs = 8_000,
  maxBytes = 512 * 1024,
  accept = "text/html, text/plain;q=0.9, application/json;q=0.8",
  userAgent = "YouDoYou/1.0",
  maxRedirects = 3,
  signal: parent,
  method = "GET",
}: PublicPageOptions = {}): Promise<Response> {
  let url = validatePublicUrl(raw);
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = parent ? AbortSignal.any([parent, deadline]) : deadline;
  for (let hop = 0; ; hop++) {
    signal.throwIfAborted();
    const transport = url.protocol === "https:" ? https : http;
    const stream = await new Promise<IncomingMessage>((resolve, reject) => {
      const options: RequestOptions & { autoSelectFamily: boolean } = {
        method, agent: false, autoSelectFamily: false, lookup: publicLookup, signal,
        headers: { "User-Agent": userAgent, Accept: accept, "Accept-Encoding": "identity" },
      };
      transport.get(url, options, resolve).on("error", reject);
    });
    try {
      const status = stream.statusCode ?? 502;
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = stream.headers.location;
        if (hop >= maxRedirects || !location) throw new Error("Too many redirects.");
        const next = validatePublicUrl(new URL(location, url));
        if (url.protocol === "https:" && next.protocol !== "https:") {
          throw new Error("A secure page redirected to an insecure address.");
        }
        url = next;
        continue;
      }

      const headers = new Headers();
      const type = stream.headers["content-type"];
      if (type) headers.set("content-type", type);
      let body: Uint8Array<ArrayBuffer> | null = null;
      if (method === "GET" && status >= 200 && status < 300 && status !== 204 && status !== 205) {
        const encoding = stream.headers["content-encoding"];
        if (encoding && encoding.toLowerCase() !== "identity") throw new Error("Unsupported encoding.");
        if (Number(stream.headers["content-length"]) > maxBytes) throw new Error("Page too large.");
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of stream) {
          signal.throwIfAborted();
          size += chunk.length;
          if (size > maxBytes || chunks.length >= 8192) throw new Error("Page too large.");
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks, size);
      }
      const response = new Response(body, { status, headers });
      Object.defineProperty(response, "url", { value: url.href });
      return response;
    } finally {
      stream.destroy();
    }
  }
}
