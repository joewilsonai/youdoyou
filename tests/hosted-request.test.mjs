import assert from "node:assert/strict";
import { test } from "node:test";
import { hostedUsage, sendHosted } from "../src/lib/hosted-request.ts";

const fakeKey = "offline-test-credential";
const model = "test/text-model";
const fast = "test/short-model";

function fake(t, reply = () => Response.json({ choices: [] })) {
  process.env.OPENROUTER_API_KEY = fakeKey;
  process.env.OPENROUTER_MODEL = model;
  process.env.OPENROUTER_FAST_MODEL = fast;
  return t.mock.method(globalThis, "fetch", reply);
}

function payload() {
  return {
    model,
    messages: [
      { role: "system", content: "Return grounded results." },
      { role: "user", content: "Sample job" },
    ],
    max_tokens: 24576,
    reasoning: { effort: "high" },
    response_format: { type: "json_object" },
  };
}

test("hosted chat applies price, size, routing and time limits in one attempt", async (t) => {
  const fetcher = fake(t, () => Response.json({ error: "unavailable" }, { status: 400 }));
  const response = await sendHosted(fakeKey, payload());
  assert.equal(response.status, 400);
  assert.equal(fetcher.mock.callCount(), 1);
  const [url, init] = fetcher.mock.calls[0].arguments;
  assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "error");
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + fakeKey);
  const sent = JSON.parse(init.body);
  assert.equal(sent.max_tokens, 4096);
  assert.deepEqual(sent.provider.max_price, { prompt: 2, completion: 10, request: 0, image: 0 });
  assert.equal(sent.provider.allow_fallbacks, false);
  assert.equal(sent.provider.require_parameters, true);
  assert.equal(sent.provider.data_collection, "deny");
  assert.deepEqual(sent.messages, payload().messages);
  assert.deepEqual(sent.response_format, payload().response_format);
  assert.equal(sent.tools, undefined);
  assert.equal(sent.plugins, undefined);
  assert.equal(sent.reasoning?.effort, undefined);
});

test("hosted search replaces the old web plugin with one bounded Exa request", async (t) => {
  const fetcher = fake(t);
  const legacy = { ...payload(), model: fast, plugins: [{ id: "web", max_results: 8 }] };
  await sendHosted(fakeKey, legacy, true);
  assert.equal(fetcher.mock.callCount(), 1);
  const sent = JSON.parse(fetcher.mock.calls[0].arguments[1].body);
  assert.equal(sent.model, fast);
  assert.equal(sent.max_tokens, 1500);
  assert.equal(sent.max_tool_calls, 1);
  assert.equal(sent.parallel_tool_calls, false);
  assert.equal(sent.plugins, undefined);
  assert.equal(sent.tools.length, 1);
  assert.equal(sent.tools[0].type, "openrouter:web_search");
  assert.deepEqual(sent.tools[0].parameters, {
    engine: "exa", mode: "auto", max_uses: 1, max_results: 4, max_total_results: 4, max_characters: 1500,
  });
  assert.equal(sent.provider.allow_fallbacks, false);
  assert.equal(sent.provider.max_price.request, 0);
});

test("only configured text models, bounded plain prompts and approved options reach the provider", async (t) => {
  const fetcher = fake(t);
  await assert.rejects(sendHosted("some-other-key", payload()));
  const legacy = [{ id: "web", max_results: 8 }];
  for (const extra of [
    { model: "another/model" }, { models: [model, fast] }, { plugins: legacy },
    { tools: [] }, { n: 2 }, { modalities: ["image"] }, { provider: {} },
    { max_tokens: 0 }, { max_tokens: -1 }, { max_tokens: 0.5 }, { max_tokens: Infinity },
    { max_completion_tokens: 120000 }, { reasoning: { max_tokens: 32000 } },
    { response_format: { type: "json_schema" } }, { user: "unexpected" },
    { messages: [] }, { messages: [{ role: "tool", content: "" }] },
    { messages: [{ role: "user", content: [{ type: "audio" }] }] },
    { messages: [{ role: "user", content: "hello", audio: {} }] },
    { messages: [{ role: "user", content: "🚀".repeat(23000) }] },
  ]) {
    await assert.rejects(sendHosted(fakeKey, { ...payload(), ...extra }));
  }
  for (const plugins of [[...legacy, ...legacy], [{ id: "web", max_results: 8, engine: "native" }], [{ id: "web", max_results: 100 }]]) {
    await assert.rejects(sendHosted(fakeKey, { ...payload(), plugins }, true));
  }
  await assert.rejects(sendHosted(fakeKey, { ...payload(), messages: [{ role: "user", content: "a".repeat(9000) }] }, true));
  for (const unsafe of ["test/model:online", "openrouter/auto", "@preset/foo", "test/model:floor", "test/model/other", "perplexity/sonar"]) {
    process.env.OPENROUTER_MODEL = unsafe;
    await assert.rejects(sendHosted(fakeKey, { ...payload(), model: unsafe }));
  }
  assert.equal(fetcher.mock.callCount(), 0);
});

test("transport errors fail without retries and smaller caller budgets stay smaller", async (t) => {
  const fetcher = fake(t, () => { throw new Error("test timeout"); });
  await assert.rejects(sendHosted(fakeKey, { ...payload(), max_tokens: 512 }), /test timeout/);
  assert.equal(fetcher.mock.callCount(), 1);
  assert.equal(JSON.parse(fetcher.mock.calls[0].arguments[1].body).max_tokens, 512);
});

const chat = {
  object: "chat.completion", id: "gen-1234567-response",
  choices: [{ finish_reason: "stop" }],
  usage: { is_byok: false, cost: 0.0041101, prompt_tokens: 20, completion_tokens: 3, total_tokens: 23 },
};

test("settlement requires an intact final chat envelope, never a cost claim from model text", async () => {
  for (const incomplete of [
    {}, { object: "chat.completion.chunk" }, { id: "" }, { error: "failed" },
    { choices: [{ finish_reason: "length" }] }, { choices: [] }, { choices: [null] },
    { choices: [{ finish_reason: "stop", error: "upstream" }] }, { usage: null },
    { usage: { ...chat.usage, is_byok: true } }, { usage: { ...chat.usage, total_tokens: 42 } },
    ...[null, 0, -1, 0.1800001, "0.01", NaN, Infinity].map(cost => ({ usage: { ...chat.usage, cost } })),
  ]) {
    const released = [];
    const usage = hostedUsage(180_000, async micros => released.push(micros));
    usage.begin();
    usage.record(Object.keys(incomplete).length ? { ...chat, ...incomplete } : { choices: [{ message: { content: JSON.stringify(chat) } }] });
    usage.record(chat); // A second receipt cannot replace an ambiguous first one.
    await usage.settle();
    assert.deepEqual(released, []);
  }
});

test("the same authorization cannot fund a second call or repeat settlement after a lost reply", async () => {
  const released = [];
  const usage = hostedUsage(180_000, async micros => {
    released.push(micros);
    throw Error("settlement reply unavailable");
  });
  usage.begin();
  assert.throws(() => usage.begin());
  usage.record(chat);
  assert.deepEqual(released, []);
  await Promise.all([usage.settle(), usage.settle()]);
  assert.deepEqual(released, [4111]);
  assert.throws(() => usage.begin());
});
