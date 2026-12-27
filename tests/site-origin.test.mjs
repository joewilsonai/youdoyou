import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { siteOrigin } from "../src/lib/site-origin.ts";
import { callStructuredJson } from "../src/lib/ai-provider.ts";
import { fetchJobFromUrl } from "../src/lib/jd-fetcher.ts";
import { mockPublicWeb } from "./fake-public-web.mjs";

const origin = "https://careers.example.test";
let userAgent;
mockPublicWeb((_, opts) => {
  userAgent = new Headers(opts.headers).get("user-agent");
  return new Response("", { status: 404 });
});

afterEach(() => {
  delete process.env.YDY_APP_ORIGIN;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_MODEL;
});

test("public links use the current site until a new origin is configured", () => {
  delete process.env.YDY_APP_ORIGIN;
  assert.equal(siteOrigin(), "https://youdoyou.joewilson.ai");
  process.env.YDY_APP_ORIGIN = "  " + origin + "  ";
  assert.equal(siteOrigin(), origin);
  assert.equal(new URL("/opengraph-image", siteOrigin()).href, origin + "/opengraph-image");
});

test("reject noncanonical site settings without echoing their values", () => {
  for (const value of [
    "missing-scheme", "http://site.test", "https://*.test", "https://user:pass@site.test",
    origin + "/path", origin + "/", origin + "?key=value", origin + "#hash", origin + "\r\nOther: text",
  ]) {
    process.env.YDY_APP_ORIGIN = value;
    assert.throws(siteOrigin, err => err.message.includes("YDY_APP_ORIGIN") && !err.message.includes(value));
  }
});

test("hosted and personal provider requests and the job fetcher identify the same site", async t => {
  process.env.YDY_APP_ORIGIN = origin;
  process.env.OPENROUTER_API_KEY = "hosted-test";
  process.env.OPENROUTER_MODEL = "test/text-model";
  const calls = t.mock.method(globalThis, "fetch", () =>
    Response.json({ choices: [{ message: { content: "{}" } }] }));
  for (const apiKey of ["hosted-test", "personal-test"]) {
    await callStructuredJson({
      provider: "openrouter", apiKey, model: "test/text-model", systemPrompt: "Fixture", userPrompt: "Test",
    });
  }
  assert.equal(calls.mock.callCount(), 2);
  for (const { arguments: [, init] } of calls.mock.calls) {
    assert.equal(new Headers(init.headers).get("http-referer"), origin);
  }
  await fetchJobFromUrl("https://boards.greenhouse.io/acme/jobs/123");
  assert.ok(userAgent?.includes("+" + origin + ")"));
});
