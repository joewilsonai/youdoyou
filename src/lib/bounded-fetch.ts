import { fetchPublicPage, validatePublicUrl as publicUrl } from "./public-fetch";

export class InputError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** A single deadline for all phases, including redirects and streamed bodies. */
export async function withDeadline<T>(
  timeoutMs: number,
  parent: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
  const timeout = new InputError("The request took too long. Please try again.", 408);
  const timer = setTimeout(() => controller.abort(timeout), timeoutMs);
  let onAbort: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(timeout);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    if (signal.aborted) throw timeout;
    return await Promise.race([run(signal), aborted]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort!);
  }
}

/** Content-Length is only an early rejection. Count bytes after HTTP decoding. */
export async function readLimitedBytes(
  source: Request | Response,
  maxBytes: number,
  signal: AbortSignal,
  message = "This upload is too large."
): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = new InputError(message, 413);
  if (Number(source.headers.get("content-length")) > maxBytes) {
    void source.body?.cancel().catch(() => {});
    throw tooLarge;
  }
  if (!source.body) return new Uint8Array();
  const reader = source.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    let size = 0;
    let output = new Uint8Array(0);
    for (let chunks = 0; ; chunks++) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) return output.subarray(0, size);
      const next = size + value.byteLength;
      if (next > maxBytes || chunks >= 8192) throw tooLarge;
      if (next > output.length) {
        const grown = new Uint8Array(Math.min(maxBytes, Math.max(next, output.length * 2, 4096)));
        grown.set(output);
        output = grown;
      }
      output.set(value, size);
      size = next;
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

/** Cap object/array allocation before JSON.parse, including compact feeds
 * containing many small records. Skip quoted text and its escape sequences. */
export function parseBoundedJson(text: string): unknown {
  let depth = 0, entries = 0, quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === "{" || c === "[") {
        depth++;
        entries++;
      } else if (c === ",") entries++;
      else if (c === "}" || c === "]") depth--;
      if (depth > 64 || entries > 100_000) {
        throw new InputError("This response is too complex to read.", 413);
      }
    }
  }
  return JSON.parse(text);
}

export async function readJsonObject(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const bytes = await withDeadline(5000, request.signal, signal =>
    readLimitedBytes(request, maxBytes, signal, "The request body is too large.")
  );
  try {
    const data = parseBoundedJson(new TextDecoder().decode(bytes));
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return data as Record<string, unknown>;
    }
  } catch {
    // Do not echo request fragments from JSON parser errors.
  }
  throw new InputError("Send a valid JSON object.");
}

/** Validate before choosing a native adapter. The transport also validates the
 * actual destination and every redirect when it opens each connection. */
export function validatePublicUrl(raw: string): URL {
  if (raw.length > 4096) throw new InputError("This URL is too long.");
  try {
    return publicUrl(raw.trim());
  } catch {
    throw new InputError("Use a public http:// or https:// link without credentials or a custom port.");
  }
}

type FetchOptions = {
  headers?: Record<string, string>;
  method?: "GET" | "HEAD";
  maxBytes?: number;
  maxRedirects?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
};

/** Read a public page or API result. Only send public request headers.
 * No response escapes the deadline with a live network stream. */
export async function fetchBounded(
  rawUrl: string,
  { headers, method = "GET", maxBytes = 1024 * 1024, maxRedirects = 3,
    timeoutMs = 9000, signal }: FetchOptions = {}
) {
  const url = validatePublicUrl(rawUrl);
  const requestHeaders = new Headers(headers);
  return withDeadline(timeoutMs, signal, async (deadline) => {
    try {
      const res = await fetchPublicPage(url, {
        method, maxBytes, maxRedirects, timeoutMs, signal: deadline,
        accept: requestHeaders.get("accept") ?? undefined,
        userAgent: requestHeaders.get("user-agent") ?? undefined,
      });
      const text = await res.text();
      return {
        ok: res.ok, status: res.status, headers: res.headers, url: res.url,
        text: async () => text,
        json: async () => parseBoundedJson(text),
      };
    } catch (err) {
      if (err instanceof Error && err.message === "Page too large.") {
        throw new InputError("The web page is too large. Paste the job description instead.", 413);
      }
      if (err instanceof Error && err.message === "Use a public web link without a password or custom port.") {
        throw new InputError("Use a public URL. Private or local network URLs are not allowed.");
      }
      throw err;
    }
  });
}
