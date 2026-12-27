// Exercise the real routes, access checks and provider adapters. Only the DB and HTTP are fake.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import { beforeEach, mock, test } from "node:test";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "../src/lib/demo-data.ts";
import { createSupabaseServerClient, db, resetDb } from "./fake-supabase.mjs";
import { GET as getQuota } from "../src/app/api/quota/route.ts";

const owner = "967fac57-86dc-410c-b240-89ed9b2626b5";
const member = { id: "2a711c8c-6e4d-4e10-96c0-3e69b5e0fd92", email: "owner@example.test" };
const hosted = "fixture-site-key";
const personal = "fixture-personal-key";
const router = "https://openrouter.ai/api/v1/chat/completions";
const direct = "find-direct-link";
const byok = { "x-byok-key": personal };
const sample = DEMO_WORKSPACES[0];
const evaluation = { masterResume: DEMO_MASTER_RESUME, job: sample.job };
const ai = {
  evaluate: evaluation,
  "refresh-workspace": { ...evaluation, existingEvaluation: sample.evaluation, existingTailored: sample.tailored },
  "master-resume": { rawResumeText: "Taylor Harper\nProfessional Summary\nData analyst building SQL reports for operations teams." },
  "ingest-inbox": { rawText: "Interview invitation with Ali for an analyst role." },
  "fetch-proof": { url: "https://portfolio.example.test/work" },
  "review-reason": { sentence: "I want to work on hospital scheduling.", title: "Analyst", company: "Example" },
  [direct]: { title: "Analyst", company: "Example" },
};
const inputs = {
  ...ai, "live-session": {}, "search-jobs": {}, "parse-resume": {},
  "fetch-jd": { url: "https://jobs.example.test/analyst" },
  feedback: { kind: "error", code: "YDY-PAGE-RENDER" },
  owner: { enabled: true },
};
const handlers = {};
for (const name of Object.keys(inputs)) {
  handlers[name] = (await import("../src/app/api/" + name + "/route.ts")).POST;
}

function run(name, headers = {}, extra = {}) {
  return handlers[name](new Request("https://app.example.test/api/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "192.0.2.1", ...headers },
    body: JSON.stringify({ ...inputs[name], ...extra }),
  }));
}

const events = [];
const calls = [];
const requests = [];
let reply;
mock.method(globalThis, "fetch", async (url, init = {}) => {
  const headers = new Headers(init.headers);
  const key = headers.get("authorization") || headers.get("x-goog-api-key") || headers.get("x-api-key");
  if (!key && (!init.method || init.method === "GET")) {
    events.push("board");
    return Response.json([]); // No matching public listings. Continue to the provider.
  }
  events.push("provider");
  calls.push({ url: String(url), key, body: JSON.parse(init.body), redirect: init.redirect });
  return reply();
});
for (const transport of [http, https]) {
  mock.method(transport, "get", (_url, _options, receive) => {
    events.push("page");
    const stream = Readable.from([Buffer.from("Built a task manager for planning presentations.")]);
    stream.statusCode = 200;
    stream.headers = { "content-type": "text/plain" };
    queueMicrotask(() => receive(stream));
    return new EventEmitter();
  });
}

// Emulate a single access RPC decision. Test the SQL itself separately.
let spent, blocked, budgetMicros;
const balances = new Map();
function account(id = db.user.id) {
  if (!balances.has(id)) balances.set(id, { hosted: 0, byok: 0 });
  return balances.get(id);
}
function preview(_name, args) {
  const { p_action: action, p_user: id, p_micros: cost } = args;
  events.push(action);
  requests.push(args);
  const usage = account(id);
  const limit = action === "byok" ? 30 : 3;
  let status = blocked || "active";
  if (!blocked && (action === "hosted" || action === "byok")) {
    if (usage[action] >= limit) status = "limit";
    else if (action === "hosted" && spent + cost > budgetMicros) status = "budget";
    else {
      usage[action]++;
      spent += cost;
    }
  }
  const used = action === "byok" ? usage.byok : usage.hosted;
  return { data: { status, enabled: status !== "paused", used, limit, budgetMicros, spentMicros: spent }, error: null };
}

beforeEach(() => {
  Object.assign(process.env, {
    YDY_OWNER_ID: owner, YDY_PREVIEW_OPEN: "true", OPENROUTER_API_KEY: hosted,
    OPENROUTER_MODEL: "fixture/standard", OPENROUTER_FAST_MODEL: "fixture/fast",
  });
  resetDb({ user: member });
  db.preview = preview;
  events.length = calls.length = requests.length = spent = 0;
  blocked = null;
  budgetMicros = 10_000_000;
  balances.clear();
  reply = () => {
    const content = JSON.stringify({
      evaluation: { overallScore: 4 }, items: [], index: 0, candidates: [],
      focus: "specific", quote: "hospital scheduling", option: 0,
    });
    return Response.json({ choices: [{ message: { content } }] });
  };
});

for (const kind of ["guest", "expired", "anonymous"]) {
  test(kind + " sessions cannot start any gated operation, even with personal credentials", async (t) => {
    if (kind === "guest") db.user = null;
    if (kind === "anonymous") db.user = { ...member, is_anonymous: true };
    if (kind === "expired") {
      const client = await createSupabaseServerClient();
      t.mock.method(client.auth, "getUser", async () => ({ data: { user: member }, error: { message: "expired" } }));
    }
    for (const name of Object.keys(inputs)) {
      assert.equal((await run(name)).status, 401, name);
      if (name in ai || name === "live-session") {
        assert.equal((await run(name, byok, { mode: "byok" })).status, 401, name + " personal");
      }
    }
    for (const header of ["x-openrouter-key", "x-gemini-key"]) {
      assert.equal((await run(direct, { [header]: personal })).status, 401);
    }
    assert.equal((await (await getQuota()).json()).allowed, false);
    assert.deepEqual(events, []);
  });
}

for (const name of Object.keys(ai)) {
  test(name + " reserves once before network activity and makes one bounded hosted request", async () => {
    const response = await run(name, {}, { model: "other/expensive", provider: "gemini", reasoningEffort: "high" });
    const data = await response.json();
    assert.equal(response.status, 200, data.error);
    assert.equal(data.quota.remaining, 2);
    assert.equal(events[0], "hosted");
    assert.deepEqual(requests, [{ p_user: member.id, p_owner: false, p_action: "hosted", p_micros: 180_000 }]);
    assert.equal(calls.length, 1);
    const [{ url, key, body, redirect }] = calls;
    assert.equal(url, router);
    assert.equal(key, "Bearer " + hosted);
    assert.equal(redirect, "error");
    assert.equal(body.model, [direct, "ingest-inbox", "fetch-proof", "review-reason"].includes(name) ? "fixture/fast" : "fixture/standard");
    if (name === "review-reason") {
      assert.equal(body.max_tokens, 512);
      assert.deepEqual(data.review, { focus: "specific", quote: "hospital scheduling" });
    }
    assert.equal(body.provider.allow_fallbacks, false);
    assert.equal(body.max_tool_calls, name === direct ? 1 : undefined);
    assert.equal(body.reasoning, undefined);
    if (name === "evaluate") {
      assert.equal(data.evaluation.overallScore, 4);
      assert.ok(data.tailored.experience.length);
    }
    if (name === "fetch-proof") assert.equal(data.optimizedWithAi, true);
    if (name === "ingest-inbox") assert.equal(data.providerUsed, "openrouter");
  });
}

test("a last slot is shared across routes and addresses, never across accounts", async () => {
  account().hosted = 2;
  const results = await Promise.all([
    run("evaluate", { "x-forwarded-for": "192.0.2.2" }, { owner: true, userId: owner }),
    run("refresh-workspace", { "x-real-ip": "192.0.2.3" }),
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 429]);
  assert.equal(calls.length, 1);
  assert.equal((await (await getQuota()).json()).allowed, false);
  assert.equal((await run(direct)).status, 429);
  assert.equal(calls.length, 1);
  db.user = { ...member, id: "a5d820a8-7db7-4168-b03f-d36511363369" };
  assert.equal((await run("evaluate")).status, 200);
  assert.equal(calls.length, 2);
  assert.equal(spent, 360_000);
});

test("the last shared reservation is final, including on owner requests", async () => {
  spent = 10_000_000 - 180_000;
  const data = await (await run("evaluate")).json();
  assert.equal(data.quota.globalRemaining, 0);
  assert.equal(data.quota.allowed, false);
  assert.equal(spent, 10_000_000);
  db.user = { id: owner };
  for (const name of Object.keys(ai)) assert.equal((await run(name)).status, 429, name);
  assert.equal((await run("live-session")).status, 503);
  assert.ok(requests.slice(1).every(request => request.p_owner));
  assert.equal(calls.length, 1);
  assert.ok(!events.includes("page") && !events.includes("board"));
});

test("personal credentials use a separate allowance after the hosted cap, then also stop", async () => {
  account().hosted = 3;
  account().byok = 29;
  spent = 10_000_000;
  const response = await run("evaluate", byok, { mode: "byok", provider: "openai" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).quota.remaining, 0);
  assert.deepEqual(calls.map(({ key, url }) => [key, url]), [
    ["Bearer " + personal, "https://api.openai.com/v1/chat/completions"],
  ]);
  assert.deepEqual(requests[0], { p_user: member.id, p_owner: false, p_action: "byok", p_micros: 0 });
  events.length = 0;
  for (const name of Object.keys(ai)) assert.equal((await run(name, byok)).status, 429, name);
  for (const header of ["x-openrouter-key", "x-gemini-key"]) {
    assert.equal((await run(direct, { [header]: personal })).status, 429);
  }
  assert.ok(events.every(event => event === "byok"));
  assert.equal(spent, 10_000_000);
  assert.equal(calls.length, 1);
});

test("failures are reserved once, never retried or refunded", async () => {
  for (const failure of [
    () => { throw new Error("connection closed"); },
    () => new Response("busy", { status: 429 }),
    () => new Response("invalid JSON"),
  ]) {
    reply = failure;
    assert.equal((await run("evaluate")).status, 503);
  }
  assert.deepEqual(events, ["hosted", "provider", "hosted", "provider", "hosted", "provider"]);
  assert.equal(spent, 540_000);
  assert.equal((await run("evaluate")).status, 429);
  assert.equal(calls.length, 3);
});

test("failed personal calls, including both direct search adapters, never try the hosted key", async () => {
  reply = () => new Response("bad credential", { status: 401 });
  for (const name of Object.keys(ai)) await run(name, byok, { mode: "byok", provider: "openrouter" });
  await run(direct, { "x-openrouter-key": personal });
  await run(direct, { "x-gemini-key": personal });
  const count = Object.keys(ai).length + 2;
  assert.equal(calls.length, count);
  assert.ok(calls.slice(0, -1).every(call => call.key === "Bearer " + personal && call.url === router));
  assert.equal(calls.at(-1).key, personal);
  assert.equal(new URL(calls.at(-1).url).hostname, "generativelanguage.googleapis.com");
  assert.equal(account().byok, count);
  assert.equal(spent, 0);
});

test("bad input and missing, conflicting or site credentials in personal mode reserve nothing", async () => {
  for (const name of Object.keys(ai)) {
    assert.equal((await run(name, {}, { mode: "byok" })).status, 400);
    assert.equal((await run(name, { "x-byok-key": hosted })).status, 400);
    assert.equal((await run(name, { ...byok, "x-gemini-key": personal })).status, 400);
  }
  assert.equal((await run("evaluate", {}, { job: { ...sample.job, rawText: " " } })).status, 400);
  assert.deepEqual(events, []);
});

test("closed access, waiting list, unavailable reservations and pause all stop hosted and personal runs", async () => {
  for (const headers of [{}, byok]) {
    process.env.YDY_PREVIEW_OPEN = "false";
    assert.equal((await run(direct, headers)).status, 403);
    process.env.YDY_PREVIEW_OPEN = "true";
    for (const [state, expected] of [["waiting", 403], ["paused", 503]]) {
      blocked = state;
      for (const name of Object.keys(ai)) assert.equal((await run(name, headers)).status, expected, name);
    }
  }
  db.preview = () => ({ data: null, error: { message: "unavailable" } });
  for (const headers of [{}, byok]) assert.equal((await run("evaluate", headers)).status, 503);
  assert.ok(events.every(event => ["hosted", "byok"].includes(event)));
  assert.equal(spent, 0);
});

for (const [name, extra] of [
  ["refresh-workspace", { scope: "resume_only" }],
  ["master-resume", {
    rawResumeText: "", brainDumpNotes: ["[WIN] Built a dashboard for monthly sales."], existingMaster: DEMO_MASTER_RESUME,
  }],
]) {
  test(name + " local editing requires admission but no key, reservation or provider", async () => {
    delete process.env.OPENROUTER_API_KEY;
    account().hosted = 3;
    db.user = null;
    assert.equal((await run(name, {}, extra)).status, 401);
    db.user = member;
    blocked = "waiting";
    assert.equal((await run(name, {}, extra)).status, 403);
    blocked = null;
    const response = await run(name, {}, extra);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).modelUsed, "local-evidence");
    assert.ok(events.length > 0 && events.every(event => event === "status"));
    assert.equal(spent, 0);
  });
}

test("an empty personal key header cannot be interpreted as a request to use hosted AI", async () => {
  for (const header of ["x-byok-key", "x-openrouter-key", "x-gemini-key"]) {
    assert.equal((await run(direct, { [header]: "  " })).status, 400, header);
  }
  assert.equal((await run("evaluate", { "x-byok-key": "" })).status, 400);
  assert.deepEqual(events, []);
});

test("a fit decision can stop before writing, then prepare from evidence without another paid call",async()=>{
  const decision=await (await run("evaluate",{}, {scoreOnly:true})).json();
  assert.equal(decision.resumePending,true);
  assert.equal(decision.tailored.experience.length,0);
  assert.equal(decision.evaluation.blockH_application.coverNote,"");
  const n=calls.length;
  const prepared=await (await run("refresh-workspace",{}, {scope:"resume_only",existingEvaluation:decision.evaluation,existingTailored:decision.tailored})).json();
  assert.equal(prepared.modelUsed,"local-evidence");
  assert.ok(prepared.tailored.experience[0].bullets.length);
  assert.ok(prepared.evaluation.blockH_application.coverLetter?.includes("Dear"));
  assert.equal(calls.length,n);
});

test("configured budgets govern the quota endpoint and real hosted route, including after a cut", async () => {
  budgetMicros = 540_001;
  assert.equal((await (await getQuota()).json()).globalRemaining, 3);
  assert.equal((await run("evaluate")).status, 200);
  assert.equal((await (await getQuota()).json()).globalRemaining, 2);
  budgetMicros = 0;
  const quota = await (await getQuota()).json();
  assert.equal(quota.hostedKeyAvailable, false);
  assert.equal(quota.allowed, false);
  assert.equal(quota.globalRemaining, 0);
  assert.equal((await run("evaluate")).status, 503);
  assert.equal(calls.length, 1);
  assert.equal((await run("evaluate", byok)).status, 200);
  assert.equal(calls.at(-1).key, "Bearer " + personal);
  assert.equal(spent, 180_000);
});

const reservation = "fc7bbe75-66ae-450d-a32c-d3d305c2f0b7";
function trackSettlement(t, charge, overrides = {}) {
  db.preview = (...args) => {
    const record = preview(...args);
    record.data.reservationId = reservation;
    return record;
  };
  const releases = [];
  t.after(() => { db.feedback = undefined; });
  db.feedback = (name, params) => {
    releases.push([name, params]);
    spent -= 180_000 - params.p_micros;
    return { data: { spentMicros: spent, used: 1, enabled: true, budgetMicros }, error: null };
  };
  reply = () => Response.json({
    id: "gen-1234567-response", object: "chat.completion",
    usage: { is_byok: false, cost: charge, prompt_tokens: 21, completion_tokens: 6, total_tokens: 27 },
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({
      evaluation: { overallScore: 4 }, items: [], index: 0, candidates: [], usage: { cost: 0.000001 },
      focus: "specific", quote: "hospital scheduling", option: 0,
    }) } }],
    ...overrides,
  });
  return releases;
}

for (const name of Object.keys(ai)) {
  test(name + " uses the private reservation and final provider charge, excluding web search", async t => {
    budgetMicros = 220_000;
    const releases = trackSettlement(t, 0.0112203);
    const response = await run(name, {}, {
      reservationId: "client", owner: true, usage: { cost: 0.000001 }, onUsage: {},
    });
    const result = await response.json();
    assert.equal(response.status, 200);
    const web = name === direct;
    assert.deepEqual(releases, web ? [] : [["ydy_settle_hosted", {
      p_user: member.id, p_reservation: reservation, p_micros: 11221,
    }]]);
    assert.equal(result.quota.allowed, !web);
    assert.equal(result.quota.remaining, 2);
    assert.ok(!JSON.stringify(result).includes(reservation));
    assert.ok(!JSON.stringify(calls).includes(reservation));
  });
}

test("a sentence review respects the last slot and never settles or retries a fabricated quote", async t => {
  account().hosted = 2;
  const releases = trackSettlement(t, 0.001, {
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({
      focus: "specific", quote: "private invented claim", option: 0,
    }) } }],
  });
  const response = await run("review-reason");
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /private invented claim/);
  assert.equal((await run("review-reason")).status, 429);
  assert.deepEqual(events, ["hosted", "provider", "hosted"]);
  assert.deepEqual(releases, []);
  assert.equal(spent, 180_000);
});

test("neither a failed evaluation nor a personal key can release a hosted reservation", async t => {
  const releases = trackSettlement(t, 0.01, {
    choices: [{ finish_reason: "stop", message: { content: "{}" } }],
  });
  assert.ok((await run("evaluate")).status >= 400);
  await run("evaluate", byok, { mode: "byok", provider: "openrouter" });
  assert.deepEqual(releases, []);
  assert.equal(spent, 180_000);
});
