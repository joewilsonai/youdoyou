import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../src/app/api/spill-notes/route.ts";
import { DEMO_MASTER_RESUME as master } from "../src/lib/demo-data.ts";
import { db, resetDb } from "./fake-supabase.mjs";

const origin = "https://speech.example.test";
const user = { id: "00000000-0000-0000-0000-000000000001" };
const text = "I reviewed invoices.\nI checked the backlog.";
const input = { master, text, job: "Office clerk", speech: true };
const draft = (id, line) => ({ id, line, ask: "" });
const keep = id => ({ id, action: "keep", why: "" });
const reject = id => ({ id, action: "reject", why: "Narrow this claim." });
const first = { lines: [draft("s1", "Reviewed invoices for fraud."), draft("s2", "Checked the backlog.")] };
const check = { decisions: [reject("s1"), keep("s2")] };
const revise = { lines: [draft("s1", "Reviewed invoices.")] };
const rejected = { decisions: [reject("s1")] };

// The six-call member allowance requires both the server and the simulated
// reservation service to agree. The shared cap only fits two full holds.
async function run(t, answers, { limit = 6, denyAt, switchAt, body = input, budgetMicros = 410000 } = {}) {
  process.env.OPENROUTER_API_KEY = "fixture-provider";
  process.env.OPENROUTER_MODEL = "fixture/model";
  process.env.YDY_APP_ORIGIN = origin;
  process.env.YDY_MEMBER_CALLS = "6";
  resetDb({ user });
  const events = [], calls = [], holds = [], charges = [];
  let used = 0, spentMicros = 0;
  const state = () => ({ status: "active", enabled: true, limit, used, spentMicros, budgetMicros });
  db.preview = (_, args) => {
    if (args.p_action === "status6") return { data: state() };
    if (args.p_action !== "hosted6") throw new Error("Unexpected preview action");
    if (used === limit || used + 1 === denyAt || spentMicros + args.p_micros > budgetMicros) {
      return { data: { ...state(), status: "limit" } };
    }
    const reservationId = "10000000-0000-0000-0000-" + String(++used).padStart(12, "0");
    holds.push({ ...args, reservationId });
    events.push("hold " + used);
    spentMicros += args.p_micros;
    return { data: { ...state(), reservationId } };
  };
  db.feedback = async (name, args) => {
    if (name !== "ydy_settle_hosted") throw new Error("Unexpected settlement");
    await Promise.resolve();
    charges.push(args);
    events.push("settle " + charges.length);
    spentMicros -= 180000 - args.p_micros;
    return { data: state() };
  };
  t.mock.method(globalThis, "fetch", async (_, init) => {
    const payload = JSON.parse(init.body);
    const answer = answers[calls.length];
    calls.push(payload);
    events.push("call " + calls.length);
    if (switchAt === calls.length) db.user = { id: "another-account" };
    return Response.json({
      id: "gen-speech" + calls.length, object: "chat.completion",
      usage: { cost: 0.01, is_byok: false, prompt_tokens: 44, completion_tokens: 12, total_tokens: 56 },
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }],
    });
  });
  const response = await POST(new Request(origin + "/api/spill-notes", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(events, calls.flatMap((_, i) => ["hold " + (i+1), "call " + (i+1), "settle " + (i+1)]));
  for (const [i, call] of calls.entries()) {
    assert.equal(holds[i].p_user, user.id);
    assert.equal(holds[i].p_micros, 180000);
    assert.equal(charges[i].p_reservation, holds[i].reservationId);
    assert.equal(charges[i].p_user, user.id);
    assert.equal(charges[i].p_micros, 10000);
    assert.equal(call.model, "fixture/model");
    assert.equal(call.provider.allow_fallbacks, false);
    assert.equal(call.provider.data_collection, "deny");
    assert.ok(!call.tools);
  }
  return { status: response.status, result: await response.json(), calls };
}

test("speech with no doubts finishes in two paid calls without an omission field", async t => {
  const { status, result, calls } = await run(t, [
    { lines: [...revise.lines, first.lines[1]] }, { decisions: [keep("s1"), keep("s2")] },
  ]);
  assert.equal(status, 200);
  assert.equal(calls.length, 2);
  assert.deepEqual(Object.keys(result), ["lines"]);
  assert.deepEqual(result.lines.map(l => l.line), ["Reviewed invoices.", "Checked the backlog."]);
});

test("a revision is checked again and only unresolved statements go back to the provider", async t => {
  const { status, result, calls } = await run(t, [first, check, revise, { decisions: [keep("s1")] }]);
  assert.equal(status, 200);
  assert.equal(calls.length, 4);
  assert.deepEqual(result.lines.map(l => l.line), ["Reviewed invoices.", "Checked the backlog."]);
  assert.ok(!("omitted" in result));
  for (const call of calls.slice(2)) assert.doesNotMatch(call.messages[1].content, /backlog|s2/);
});

test("six independently funded calls are the limit and doubt leaves one visible omission", async t => {
  const { status, result, calls } = await run(t, [first, check, revise, rejected, rejected, rejected]);
  assert.equal(status, 200);
  assert.equal(calls.length, 6);
  assert.equal(result.omitted, 1);
  assert.deepEqual(result.lines.map(l => l.line), ["Checked the backlog."]);
  for (const call of calls.slice(2)) assert.doesNotMatch(call.messages[1].content, /backlog|s2/);
});

for (const [reason, options, expected] of [
  ["one remaining call cannot fund a new draft and its check", {limit:3}, 2],
  ["one remaining call cannot fund a pair of independent checks", {limit:5}, 4],
  ["the shared budget cannot cover the next pair", {budgetMicros:360000}, 2],
  ["another tab claims the remaining allowance during the optional check", {denyAt:4}, 3],
]) {
  test("keeps verified work when " + reason, async t => {
    const { status, result, calls } = await run(t, [first, check, revise, rejected], options);
    assert.equal(status, 200);
    assert.equal(calls.length, expected);
    assert.deepEqual(result.lines.map(l => l.line), ["Checked the backlog."]);
    assert.equal(result.omitted, 1);
  });
}

test("exhaustion before the first check is a 429 without drafts", async t => {
  const { status, result, calls } = await run(t, [first], { denyAt: 2 });
  assert.equal(status, 429);
  assert.equal(calls.length, 1);
  assert.ok(!("lines" in result));
});

test("account changes during review block further reservations and disclosure", async t => {
  const { status, result, calls } = await run(t, [first, check], { switchAt: 2 });
  assert.equal(status, 503);
  assert.equal(calls.length, 2);
  assert.ok(!("lines" in result));
});

test("typed notes keep the original two-pass bound even with extra allowance", async t => {
  const vote = action => ({ decisions: [{ id: "note-1", action }, { id: "note-2", action: "keep" }] });
  const { status, result, calls } = await run(t, [vote("keep"), vote("reject")], { body: { ...input, speech: false } });
  assert.equal(status, 200);
  assert.equal(calls.length, 2);
  assert.deepEqual(result.lines.map(l => l.line), ["Checked the backlog."]);
  assert.ok(!("omitted" in result));
});
