import { siteOrigin } from "./site-origin";

// The route reserves $0.18 before this one attempt. These are USD per million
// tokens, so each token costs at most 2 or 10 microdollars at these rates.
// https://openrouter.ai/docs/guides/routing/provider-selection#max-price
const provider = {
  data_collection: "deny",
  allow_fallbacks: false,
  require_parameters: true,
  max_price: { prompt: 2, completion: 10, request: 0, image: 0 },
};

// One tool step plus a final response. Exa auto includes four results for
// $0.007. Cap each excerpt rather than accepting adaptive snippet sizes.
// https://openrouter.ai/docs/guides/features/server-tools/web-search
const oneSearch = {
  max_tool_calls: 1,
  parallel_tool_calls: false,
  tools: [{
    type: "openrouter:web_search",
    parameters: {
      engine: "exa",
      mode: "auto",
      max_uses: 1,
      max_results: 4,
      max_total_results: 4,
      max_characters: 1500,
    },
  }],
};

function requireValid(value: unknown): asserts value {
  if (!value) throw new Error("Hosted request outside preview limits.");
}

function hasOnly(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key));
}

// Read only the terminal provider envelope, never model-generated content.
// https://openrouter.ai/docs/cookbook/administration/usage-accounting
// Free, partial and BYOK receipts remain booked at the full reservation.
function reportedMicros(value: unknown): number | undefined {
  if (!value || typeof value !== "object") return;
  const response = value as {
    id?: string; object?: string; error?: unknown;
    choices?: { finish_reason?: string; error?: unknown }[];
    usage?: { cost?: number; is_byok?: boolean; prompt_tokens?: number;
      completion_tokens?: number; total_tokens?: number };
  };
  const usage = response.usage;
  if (response.object !== "chat.completion" || response.error ||
      typeof response.id !== "string" || !/^gen-[A-Za-z0-9_-]{6,120}$/.test(response.id) ||
      !Array.isArray(response.choices) || response.choices.length !== 1 ||
      response.choices[0]?.finish_reason !== "stop" || response.choices[0].error ||
      !usage || usage.is_byok !== false || typeof usage.cost !== "number" ||
      !Number.isFinite(usage.cost) || usage.cost <= 0) return;
  const { prompt_tokens: input, completion_tokens: output, total_tokens: total } = usage;
  if (!input || !output || !Number.isSafeInteger(input) || !Number.isSafeInteger(output) ||
      input <= 0 || output <= 0 || input + output !== total) return;
  return Math.ceil(usage.cost * 1_000_000);
}

// Only the server creates this object. One reservation funds one attempt.
// Wait for the route to accept a usable result before releasing any money.
export function hostedUsage(maxMicros: number, release: (micros: number) => Promise<void>) {
  let phase: "fresh" | "started" | "reported" | "closed" = "fresh";
  let charge: number | undefined;
  return {
    begin() {
      requireValid(phase === "fresh");
      phase = "started";
    },
    record(envelope: unknown) {
      if (phase !== "started") return;
      phase = "reported";
      charge = reportedMicros(envelope);
    },
    async settle() {
      if (phase !== "reported") return;
      phase = "closed";
      if (!charge || charge > maxMicros) return;
      try {
        await release(charge);
      } catch {
        // The full amount was already reserved. Never retry a lost response.
      }
    },
  };
}

export type HostedUsage = ReturnType<typeof hostedUsage>;

export async function sendHosted(
  apiKey: string,
  payload: Record<string, unknown>,
  search = false,
): Promise<Response> {
  requireValid(apiKey && apiKey === process.env.OPENROUTER_API_KEY?.trim());
  requireValid(hasOnly(payload, ["model", "messages", "response_format", "reasoning", "max_tokens", "plugins"]));
  const { model, max_tokens, messages, plugins, response_format, reasoning } = payload;
  requireValid(typeof model === "string" && model.length <= 128
    && [process.env.OPENROUTER_MODEL?.trim(), process.env.OPENROUTER_FAST_MODEL?.trim()].includes(model)
    && /^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*$/i.test(model)
    && !/^(openrouter|perplexity)\//i.test(model));
  requireValid(typeof max_tokens === "number" && Number.isSafeInteger(max_tokens) && max_tokens > 0);
  requireValid(Array.isArray(messages) && messages.length > 0 && messages.length <= 2);
  const plain = messages.map((message, index) => {
    const role = index === messages.length - 1 ? "user" : "system";
    requireValid(hasOnly(message, ["role", "content"]) && message.role === role
      && typeof message.content === "string" && message.content.length <= 90_000);
    return { role, content: message.content };
  });
  if (plugins !== undefined) {
    // Accept only the original direct-link request shape. Never forward it.
    requireValid(search && Array.isArray(plugins) && plugins.length === 1
      && hasOnly(plugins[0], ["id", "max_results"])
      && plugins[0].id === "web" && [4,8].includes(Number(plugins[0].max_results)));
  }
  if (response_format !== undefined) {
    requireValid(hasOnly(response_format, ["type"]) && response_format.type === "json_object");
  }
  if (reasoning !== undefined) {
    requireValid(hasOnly(reasoning, ["effort"])
      && ["minimal", "low", "medium", "high"].some((effort) => effort === reasoning.effort));
  }

  // Rebuild from plain values. Do not forward client reasoning effort, model
  // suffixes, extra completions, fallback models, plugins or arbitrary tools.
  const body = JSON.stringify({
    model,
    messages: plain,
    max_tokens: Math.min(max_tokens, search ? 1500 : 4096),
    provider,
    ...(response_format ? { response_format: { type: "json_object" } } : {}),
    ...(search ? oneSearch : {}),
  });
  // Chat: 60k input bytes + 4096 output tokens leave 19,040 micros
  // for formatting. Search: two 8k inputs, 4 x 1500 x 4 UTF-8 bytes of
  // excerpts, two 1500-token outputs and one $0.007 lookup leave $0.063
  // for tool metadata and formatting. A provider key ceiling is still needed.
  requireValid(Buffer.byteLength(body) <= (search ? 8_000 : 60_000));

  return fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(search ? 22_000 : 45_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": siteOrigin(),
      "X-Title": "YouDoYou Career Studio",
    },
    body,
  });
}
