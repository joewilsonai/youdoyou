// The free AI runs: the daily limits hold, and a run is only counted when it worked.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "../src/lib/demo-data.ts";
import { resetDb } from "./fake-supabase.mjs";

process.env.FREE_RUNS_PER_IP_DAY = "2";
process.env.FREE_RUNS_GLOBAL_DAY = "3";
process.env.UNLIMITED_QUOTA_EMAILS = "Owner@example.com, ";
process.env.OPENROUTER_API_KEY = "hosted-key";
delete process.env.GEMINI_API_KEY;
const { consumeFreeQuota, extractClientIp, getFreeQuotaStatus, isUnlimitedQuotaUser } = await import("../src/lib/rate-limit.ts");
const { POST: evaluate } = await import("../src/app/api/evaluate/route.ts");

let day = 0;
let calls = [];
let reply;
mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
mock.method(globalThis, "fetch", async (url, init) => {
  calls.push({ url: String(url), auth: new Headers(init.headers).get("authorization"), body: JSON.parse(init.body) });
  return reply();
});
beforeEach(() => {
  // A new day, so the counts start at zero
  mock.timers.setTime(Date.UTC(2026, 0, 2 + day++));
  resetDb();
  calls = [];
  reply = () => aiSays({ evaluation: { overallScore: 9 } });
});

const aiSays = (content) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }] });
const run = async (more = {}, headers = {}) => {
  const res = await evaluate(
    new Request("https://x.test", {
      method: "POST",
      headers: { "x-forwarded-for": "1.1.1.1", ...headers },
      body: JSON.stringify({ masterResume: DEMO_MASTER_RESUME, job: DEMO_WORKSPACES[0].job, ...more }),
    })
  );
  return { status: res.status, ...(await res.json()) };
};
const used = () => getFreeQuotaStatus("1.1.1.1").ipUsed;

test("each visitor has a limit, everyone together has a limit, and both reset the next day", () => {
  assert.deepEqual(["a", "a", "a", "b", "c"].map((ip) => consumeFreeQuota(ip).ok), [true, true, false, true, false]);
  mock.timers.tick(24 * 60 * 60 * 1000);
  assert.ok(consumeFreeQuota("a").ok);
});

test("only the owner's email has no limit", async () => {
  assert.equal(await isUnlimitedQuotaUser(), false);
  resetDb({ user: { id: "1", email: "owner@example.com" } });
  assert.equal(await isUnlimitedQuotaUser(), true);
  resetDb({ user: { id: "2", email: "other@example.com" } });
  assert.equal(await isUnlimitedQuotaUser(), false);
});

test("the visitor's address is the first one forwarded", () => {
  assert.equal(extractClientIp(new Headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" })), "1.1.1.1");
  assert.equal(extractClientIp(new Headers({ "x-real-ip": "3.3.3.3" })), "3.3.3.3");
});

test("a scored job comes back complete, even when the AI leaves things out", async () => {
  const result = await run();
  assert.equal(result.status, 200);
  assert.equal(result.evaluation.overallScore, 5);
  assert.equal(result.evaluation.verdict, "strong_apply");
  assert.deepEqual(result.evaluation.blockC_gaps, []);
  assert.deepEqual(result.tailored.experience, DEMO_MASTER_RESUME.experience);
  assert.equal(used(), 1);
});

test("a run that failed is not counted", async () => {
  reply = () => new Response("not json", { status: 200 });
  assert.equal((await run()).status, 500);
  assert.equal(used(), 0);
});

test("past the limit the AI is not called", async () => {
  await run();
  await run();
  calls = [];
  assert.equal((await run()).status, 429);
  assert.deepEqual(calls, []);
});

test("your own key is the one used, and it costs no free run", async () => {
  assert.equal((await run({ provider: "openrouter" }, { "x-byok-key": "my-key" })).status, 200);
  assert.ok(calls.length > 0 && calls.every((c) => c.auth === "Bearer my-key"));
  assert.equal(used(), 0);
});

test("own-key mode without a key never falls back to the site's key", async () => {
  assert.equal((await run({ mode: "byok" })).status, 400);
  assert.deepEqual(calls, []);
});

test("a job without a description is refused", async () => {
  assert.equal((await run({ job: { ...DEMO_WORKSPACES[0].job, rawText: " " } })).status, 400);
  assert.deepEqual(calls, []);
});
