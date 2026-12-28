import { defaultModel, PROVIDER_MODELS } from "./provider-models";
import { importLines } from "./resume-import";
import type { StoredAiSettings } from "./storage";
import type { ByokProvider } from "./types";

export const AI_USAGE_CHANGED = "youdoyou:usage-changed";
type Operation = "evaluate" | "master-resume" | "refresh-workspace" | "find-direct-link" | "ingest-inbox" | "fetch-proof" | "review-reason";

export function changeProvider(settings: StoredAiSettings, provider: ByokProvider): StoredAiSettings {
  if (provider === settings.provider) return settings;
  return { ...settings, provider, model: defaultModel(provider), apiKey: "" };
}

// A missing personal credential never changes who pays for a request.
export async function requestAi(
  operation: Operation,
  settings: StoredAiSettings,
  input: Record<string, unknown>,
): Promise<Response> {
  const { mode, provider } = settings;
  if (mode !== "byok" && mode !== "free_hosted") throw new Error("Choose an AI mode in Account → AI Settings.");
  const local = (operation === "refresh-workspace" && input.scope === "resume_only") ||
    (operation === "master-resume" && !importLines(String(input.rawResumeText ?? "")).length);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  // A sentence review never needs the applicant's workspace or full letter.
  const payload = operation === "review-reason"
    ? { sentence: input.sentence, title: input.title, company: input.company }
    : input;
  const body: Record<string, unknown> = {
    ...payload, mode, apiKey: undefined, provider: undefined, model: undefined, reasoningEffort: undefined,
  };
  if (mode === "byok" && !local) {
    const key = typeof settings.apiKey === "string" ? settings.apiKey.trim() : "";
    if (!Object.hasOwn(PROVIDER_MODELS, provider) || !key || /[^!-~]/.test(key) || key.length > 512) {
      throw new Error("Enter your provider’s API key in Account → AI Settings or choose hosted AI.");
    }
    if (operation === "find-direct-link") {
      if (provider !== "gemini" && provider !== "openrouter") {
        throw new Error("Direct search needs your OpenRouter or Gemini key. You can also paste an application link.");
      }
      headers["x-" + provider + "-key"] = key;
    } else {
      headers["x-byok-key"] = key;
    }
    body.provider = provider;
    body.model = settings.model.trim() || defaultModel(provider);
    if (provider === "openrouter" && (operation === "evaluate" || operation === "refresh-workspace")) {
      body.reasoningEffort = settings.reasoningEffort || "low";
    }
  }
  try {
    return await fetch("/api/" + operation, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
    });
  } finally {
    // The server may already have reserved a run when a response is lost.
    if (!local && typeof window !== "undefined") window.dispatchEvent(new Event(AI_USAGE_CHANGED));
  }
}
