import assert from "node:assert/strict";
import { test } from "node:test";
import { openStudioStorage, loadAiSettings, saveAiSettings } from "../src/lib/storage.ts";

const defaults = {
  openrouter: "openai/gpt-6.2-sol",
  anthropic: "claude-sonnet-5-6",
  openai: "gpt-6-luna",
  gemini: "gemini-3.8-flash",
};

function fakeStorage(t) {
  const items = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => items.set(key, value),
    },
  };
  openStudioStorage("member");
  t.after(() => { delete globalThis.window; });
}

test("fresh settings pick the OpenRouter default, with or without browser storage", (t) => {
  assert.equal(loadAiSettings().model, defaults.openrouter);
  fakeStorage(t);
  assert.equal(loadAiSettings().model, defaults.openrouter);
});

test("a missing or blank saved model uses the saved provider's default", (t) => {
  fakeStorage(t);
  for (const [provider, expected] of Object.entries(defaults)) {
    for (const model of [undefined, "", "   ", null]) {
      saveAiSettings({ ...loadAiSettings(), mode: "byok", provider, model });
      const saved = loadAiSettings();
      assert.equal(saved.provider, provider);
      assert.equal(saved.model, expected);
    }
  }
});

test("a custom ID survives reloading even when it is absent from the presets", (t) => {
  fakeStorage(t);
  for (const provider of Object.keys(defaults)) {
    const model = provider === "openrouter" ? "example/model-v3:free" : "example-Custom-2027";
    saveAiSettings({ ...loadAiSettings(), mode: "byok", provider, model });
    assert.equal(loadAiSettings().model, model);
  }
});

test("each provider offers its default first and uses its own ID format", async () => {
  const { defaultModel, PROVIDER_MODELS } = await import("../src/lib/provider-models.ts");
  for (const [provider, expected] of Object.entries(defaults)) {
    const presets = PROVIDER_MODELS[provider];
    assert.equal(defaultModel(provider), expected);
    assert.equal(presets[0].id, expected);
    assert.equal(new Set(presets.map(({ id }) => id)).size, presets.length);
    for (const { id, label } of presets) {
      assert.ok(label.trim());
      assert.match(id, provider === "openrouter" ? /^[^/\s]+\/[^/\s]+$/ : /^[^/\s]+$/);
    }
  }
});

test("unrecognized stored providers cannot select another provider's model list", (t) => {
  fakeStorage(t);
  for (const provider of ["unsupported", "constructor"]) {
    saveAiSettings({ ...loadAiSettings(), provider, model: "other-model" });
    const saved = loadAiSettings();
    assert.equal(saved.provider, "openrouter");
    assert.equal(saved.model, defaults.openrouter);
  }
});
