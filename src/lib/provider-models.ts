import type { ByokProvider } from "./types";

type ModelPreset = { id: string; label: string };

// The first preset is the BYOK default. Users can also supply any model ID
// their provider accepts. Hosted model selection stays on the server.
export const PROVIDER_MODELS = {
  openrouter: [
    { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol" },
    { id: "anthropic/claude-fable-5.2", label: "Claude Fable 5.2" },
    { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5" },
    { id: "anthropic/claude-opus-5.6", label: "Claude Opus 5.6" },
    { id: "anthropic/claude-sonnet-5.6", label: "Claude Sonnet 5.6" },
    { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "google/gemini-4-carbon", label: "Gemini 4 Carbon" },
    { id: "google/gemini-4-neon", label: "Gemini 4 Neon" },
    { id: "google/gemini-helium", label: "Gemini Helium" },
    { id: "meta/muse-glimmer-1.5", label: "Muse Glimmer 1.5" },
    { id: "openai/gpt-6-luna", label: "GPT-6 Luna" },
    { id: "openai/gpt-6.1-terra", label: "GPT-6.1 Terra" },
    { id: "openai/gpt-6.2-sol-pro", label: "GPT-6.2 Sol Pro" },
    { id: "openai/gpt-6.3-astra", label: "GPT-6.3 Astra" },
    { id: "x-ai/grok-4.7", label: "Grok 4.7" },
    { id: "z-ai/glm-5.4", label: "GLM 5.4" },
  ],
  anthropic: [
    { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    { id: "claude-opus-5-6", label: "Claude Opus 5.6" },
    { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
  ],
  openai: [
    { id: "gpt-6-luna", label: "GPT-6 Luna" },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
    { id: "gpt-6.3-astra", label: "GPT-6.3 Astra" },
  ],
  gemini: [
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
    { id: "gemini-4-neon", label: "Gemini 4 Neon" },
    { id: "gemini-helium", label: "Gemini Helium" },
  ],
} as const satisfies Record<ByokProvider, readonly [ModelPreset, ...ModelPreset[]]>;

export function defaultModel(provider: ByokProvider): string {
  return PROVIDER_MODELS[provider][0].id;
}
