import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { registerHooks } from "node:module";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import https from "node:https";
import http from "node:http";
import dns from "node:dns";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "../src/lib/demo-data.ts";
import { events, fixture } from "./ai-route-fixture.mjs";
import { requestAi } from "../src/lib/ai-request-client.ts";

const fakes = new Set(["@/lib/rate-limit", "@/lib/ai-engine", "@/lib/direct-apply", "@/lib/inbox-agent"]);
const fakeModule = new URL("./ai-route-fixture.mjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    return next(fakes.has(specifier) ? fakeModule : specifier, context);
  },
});

const sample = DEMO_WORKSPACES[0];
const jobRequest = { job: sample.job, masterResume: DEMO_MASTER_RESUME };
const inputs = {
  evaluate: jobRequest,
  "refresh-workspace": {
    ...jobRequest, existingEvaluation: sample.evaluation, existingTailored: sample.tailored,
  },
  "master-resume": { rawResumeText: DEMO_MASTER_RESUME.summary },
  "ingest-inbox": { rawText: "Interview invitation with Ali for an analyst role." },
  "find-direct-link": { title: "Analyst", company: "Example" },
  "fetch-proof": { url: "https://www.example.com/work" },
  "review-reason": { sentence: "I want to work on hospital scheduling.", title: "Analyst", company: "Example" },
  "live-session": {},
};
const handlers = {};
for (const name of Object.keys(inputs)) {
  handlers[name] = (await import("../src/app/api/" + name + "/route.ts")).POST;
}
function run(name, extra = {}) {
  return handlers[name](new Request("https://example.test/api/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...inputs[name], ...extra }),
  }));
}
mock.method(globalThis, "fetch", async () => {
  events.push("unplanned fetch");
  throw new Error("No network in tests");
});
mock.method(dns, "lookup", (_host, _opts, callback) => {
  callback(null, [{ address: "93.184.216.34", family: 4 }]);
});
function respond(_url, _options, cb) {
  events.push("read page");
  const message = Readable.from([Buffer.from(fixture.page)]);
  message.headers = { "content-type": "text/html" };
  message.statusCode = fixture.httpStatus || 200;
  queueMicrotask(() => cb(message));
  return new EventEmitter();
}
mock.method(https, "get", respond);
mock.method(http, "get", respond);
beforeEach(() => {
  events.length = 0;
  Object.assign(fixture, {
    provider: "openrouter", deny: 0, tooLarge: false, owner: false,
    options: undefined, answer: { focus: "specific", quote: "hospital scheduling", option: 0 },
    providerError: false, httpStatus: 0,
    page: "<title>Example</title><p>Built a task manager for writers.</p>",
  });
});

for (const name of Object.keys(inputs)) {
  test(name + " checks the account once before any external work", async () => {
    for (const status of [401, 403, 429, 503]) {
      events.length = 0;
      fixture.deny = status;
      const result = await run(name);
      assert.equal(result.status, status);
      assert.deepEqual(events, ["read", "authorize:" + name]);
    }
  });
  test(name + " respects the request size check", async () => {
    fixture.tooLarge = true;
    assert.equal((await run(name)).status, 413);
    assert.deepEqual(events, ["read"]);
  });
  if (name === "live-session") continue;
  test(name + " uses only the authorized run and provider", async () => {
    const result = await run(name);
    assert.equal(result.status, 200);
    assert.deepEqual(events, [
      "read", "authorize:" + name, ...(name === "fetch-proof" ? ["read page"] : []), "provider",
    ]);
    if (name === "find-direct-link") {
      assert.equal(fixture.options.openRouterApiKey, "approved-only");
      assert.ok(!fixture.options.geminiApiKey);
    } else {
      assert.equal(fixture.options.apiKey, "approved-only");
      assert.equal(fixture.options.model, "test-model");
    }
    const data = await result.json();
    assert.deepEqual(data.quota, { used: 1 });
    assert.doesNotMatch(JSON.stringify(data), /approved-only/);
  });
}

test("sentence review passes only its three inputs and the derived wording choices", async () => {
  fixture.answer.suggestion = "untrusted rewrite";
  const response = await run("review-reason", { masterResume: DEMO_MASTER_RESUME, rawText: "private posting" });
  assert.equal(response.status, 200);
  assert.equal(fixture.options.maxTokens, 512);
  assert.equal(fixture.options.reasoningEffort, "low");
  assert.deepEqual(JSON.parse(fixture.options.userPrompt), { ...inputs["review-reason"], options: [] });
  assert.deepEqual(await response.json(), {
    review: { focus: "specific", quote: "hospital scheduling" }, quota: { used: 1 },
  });
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("opt-in review keeps the résumé, posting and account details off the client request", async t => {
  const info = inputs["review-reason"];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.equal(path, "/api/review-reason");
    assert.equal(init.redirect, "error");
    assert.equal(init.mode, "same-origin");
    assert.equal(init.cache, "no-store");
    assert.deepEqual(JSON.parse(init.body), { ...info, mode: "free_hosted" });
    assert.equal(new Headers(init.headers).has("x-byok-key"), false);
    return handlers["review-reason"](new Request("https://example.test" + path, init));
  });
  const response = await requestAi("review-reason", { mode: "free_hosted", apiKey: "unused" }, {
    ...info, masterResume: DEMO_MASTER_RESUME, job: sample.job, email: "private@example.test",
  });
  assert.equal(response.status, 200);
  assert.deepEqual(events, ["read", "authorize:review-reason", "provider"]);
});

test("voice issues no provider credential while paused", async () => {
  for (const owner of [false, true]) {
    events.length = 0;
    fixture.owner = owner;
    assert.equal((await run("live-session")).status, owner ? 503 : 403);
    assert.deepEqual(events, ["read", "authorize:live-session"]);
  }
});

test("direct search uses only the selected Gemini credential", async () => {
  fixture.provider = "gemini";
  assert.equal((await run("find-direct-link")).status, 200);
  assert.equal(fixture.options.geminiApiKey, "approved-only");
  assert.ok(!fixture.options.openRouterApiKey);
});

test("provider diagnostics stay out of the client response", async () => {
  fixture.providerError = true;
  for (const name of Object.keys(inputs).filter(n => n !== "live-session")) {
    const result = await run(name);
    assert.doesNotMatch(await result.text(), /raw provider detail/);
  }
});

test("proof cards quote the public source, not a generated claim", async () => {
  fixture.answer = { title: "CEO", summary: "Won $1 million", tech: ["Perl"], metricHighlight: "1000%" };
  const result = await run("fetch-proof");
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.match(data.summary, /task manager/);
  assert.doesNotMatch(JSON.stringify(data), /CEO|1 million|1000%|Perl/);
});

test("a failed GitHub lookup preserves the useful private-repo hint", async () => {
  fixture.httpStatus = 404;
  const result = await run("fetch-proof", { url: "https://github.com/org/repo" });
  assert.equal(result.status, 400);
  assert.match((await result.json()).error, /private/);
  assert.ok(!events.includes("provider"));
});

for (const [name, extra] of [
  ["evaluate", { job: { ...sample.job, rawText: 1 } }],
  ["evaluate", { masterResume: { ...DEMO_MASTER_RESUME, experience: ["bad"] } }],
  ["evaluate", { liveBoardNotes: [null] }],
  ["refresh-workspace", { scope: "invalid" }],
  ["refresh-workspace", { existingEvaluation: {} }],
  ["refresh-workspace", { existingTailored: [] }],
  ["master-resume", { brainDumpNotes: [false] }],
  ["master-resume", { rawResumeText: {} }],
  ["master-resume", { interviewAnswers: { targetRoles: [] } }],
  ["ingest-inbox", { workspaces: "bad" }],
  ["find-direct-link", { title: "A".repeat(500) }],
  ["find-direct-link", { salaryRange: 12 }],
  ["fetch-proof", { url: "file:///work" }],
  ["review-reason", { sentence: "  " }],
  ["review-reason", { sentence: "a".repeat(361) }],
  ["review-reason", { sentence: ["unexpected"] }],
  ["review-reason", { title: null }],
  ["review-reason", { title: "x".repeat(321) }],
  ["review-reason", { company: {} }],
  ["review-reason", { company: "x".repeat(321) }],
  ["review-reason", { mode: "unknown" }],
  ["review-reason", { reasoningEffort: "maximum" }],
]) {
  test(name + " validates " + Object.keys(extra)[0] + " before reserving", async () => {
    assert.equal((await run(name, extra)).status, 400);
    assert.deepEqual(events, ["read"]);
  });
}

for (const [name, extra] of [
  ["refresh-workspace", { scope: "resume_only" }],
  ["master-resume", { rawResumeText: "", brainDumpNotes: ["Rebuilt the reporting dashboard."] }],
]) {
  test(name + " local editing checks admission and passes no credential to the engine", async () => {
    fixture.deny = 403;
    assert.equal((await run(name, extra)).status, 403);
    assert.deepEqual(events, ["read", "admission"]);
    events.length = 0;
    fixture.deny = 0;
    const response = await run(name, extra);
    assert.equal(response.status, 200);
    assert.deepEqual(events, ["read", "admission", "local"]);
    assert.equal(fixture.options.apiKey, "");
    assert.deepEqual((await response.json()).quota, { used: 0 });
  });
}
