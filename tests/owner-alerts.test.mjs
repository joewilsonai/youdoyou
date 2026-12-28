import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { db, resetDb } from "./fake-supabase.mjs";
import { mockPublicWeb } from "./fake-public-web.mjs";
import * as route from "../src/app/api/owner/alerts/route.ts";

const origin = "https://app.example.test";
const endpoint = origin + "/api/owner/alerts";
const owner = "fixture-owner";
const place = "Sample Town, IL";
const tenant = "https://example.wd5.myworkdayjobs.com";
const master = {
  fullName: "Test Applicant", email: "test@example.test", phone: "", location: "",
  headline: "Analyst", summary: "I build reports.", targetRoles: ["Analyst"],
  coreCompetencies: ["SQL"], certifications: [], education: [], projects: [],
  experience: [{ id: "r1", role: "Analyst", company: "Sample Co", dates: "2024",
    location: "", bullets: ["Built SQL reports for 14 stores."] }],
};
const web = mockPublicWeb(() => Response.json({
  jobPostingInfo: { title: "Analyst", location: place, canApply: true,
    jobDescription: "Build SQL reports and dashboards for operations teams. ".repeat(5) },
  hiringOrganization: { name: "Example" },
}));
let root, actions, prompts;
const request = (headers = { origin }, options = {}) =>
  new Request(endpoint, { method: "POST", headers, ...options });
const saved = (id, user = owner, job = { id }) => ({
  id, user_id: user, updated_at: "2026-01-01",
  payload: { id, job, notes: "private notes" },
});
const send = async (req = request(), status = 200) => {
  const result = await route.POST(req);
  assert.equal(result.status, status);
  assert.match(result.headers.get("cache-control"), /no-store/);
  const data = await result.json();
  assert.doesNotMatch(JSON.stringify(data), /fixture-owner|example\.test|Sample Co|Analyst|private notes|myworkdayjobs|job-alerts-fixture/);
  return data;
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "job-alerts-fixture-"));
  await mkdir(join(root, "inbox"));
  Object.assign(process.env, {
    YDY_OWNER_ID: owner, YDY_JOB_ALERTS_ENABLED: "true", YDY_JOB_ALERTS_DIR: root,
    YDY_JOB_ALERTS_NEARBY: JSON.stringify([place]), YDY_APP_ORIGIN: origin,
    OPENROUTER_API_KEY: "test-only", OPENROUTER_MODEL: "test/fixture",
  });
  delete process.env.YDY_JOB_ALERTS_WORKDAY;
  resetDb({ user: { id: owner }, tables: {
    youdoyou_vaults: [
      { user_id: "other", master_resume: { ...master, headline: "Other profile" } },
      { user_id: owner, master_resume: master, board_cards: [
        { tag: "dealbreaker", text: "No weekend shifts.", folded: true },
        { tag: "win", text: "Old draft.", folded: true },
      ] },
    ],
  } });
  actions = [];
  prompts = [];
  let spent = 0;
  db.preview = (_name, args) => {
    actions.push(args);
    spent += args.p_micros;
    return { error: null, data: { enabled: true, status: "active", limit: 30,
      used: actions.filter(a => a.p_action === "hosted").length,
      spentMicros: spent, budgetMicros: 540_000 } };
  };
  globalThis.fetch.mock.resetCalls();
  globalThis.fetch.mock.mockImplementation(async (url, init) => {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    prompts.push(JSON.parse(JSON.parse(init.body).messages.at(-1).content));
    const content = JSON.stringify({ evaluation: { overallScore: 4.3, blockB_matches: [{ requirement: "SQL" }] } });
    return Response.json({ choices: [{ message: { content } }] });
  });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test("unset, incomplete or malformed configuration does nothing", async () => {
  for (const [name, value] of [
    ["YDY_JOB_ALERTS_ENABLED", undefined], ["YDY_JOB_ALERTS_ENABLED", "1"],
    ["YDY_OWNER_ID", ""], ["YDY_JOB_ALERTS_DIR", "relative"],
    ["YDY_JOB_ALERTS_NEARBY", undefined], ["YDY_JOB_ALERTS_NEARBY", "[]"],
    ["YDY_JOB_ALERTS_NEARBY", '["https://example.test/"]'],
    ["YDY_JOB_ALERTS_NEARBY", "{"], ["YDY_JOB_ALERTS_NEARBY", "[null]"],
    ["YDY_JOB_ALERTS_WORKDAY", "{}"], ["YDY_JOB_ALERTS_WORKDAY", "[{}]"],
    ["YDY_JOB_ALERTS_WORKDAY", '[{"company":"Example","site":"https://example.test/Jobs"}]'],
  ]) {
    const before = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    assert.equal((await send(request(), 404)).status, "disabled");
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  }
  assert.deepEqual(actions, []);
  assert.deepEqual(await readdir(root), ["inbox"]);
});

test("only an intentional empty POST by the signed-in owner can prepare jobs", async () => {
  assert.equal(route.GET, undefined);
  await send(request({}), 403);
  await send(request({ origin: "https://outside.test", "x-ydy-prepare-alerts": "true" }), 403);
  await send(request({ origin, "sec-fetch-site": "cross-site" }), 403);
  await send(request({ origin, "x-byok-key": "test" }), 403);
  await send(request({ origin }, { body: JSON.stringify({ ownerId: owner, root, masterResume: master }) }), 400);
  await send(new Request(endpoint + "?site=https://outside.test", { method: "POST", headers: { origin } }), 400);
  db.user = null;
  await send(request(), 401);
  db.user = { id: owner, is_anonymous: true };
  await send(request(), 401);
  db.user = { id: "other", user_metadata: { owner: true } };
  await send(request(), 403);
  assert.deepEqual(actions, []);
  assert.deepEqual(await readdir(root), ["inbox"]);
  assert.equal(web.connected.length + globalThis.fetch.mock.callCount(), 0);
});

test("empty inbox is safe with a deliberate header and no optional Workday config", async () => {
  const result = await send(request({ "x-ydy-prepare-alerts": "true" }));
  assert.deepEqual(result, { status: "empty", ready: 0, reservedMicros: 0 });
  assert.equal(web.connected.length + globalThis.fetch.mock.callCount(), 0);
});

test("missing or unavailable evidence stops before any inbox access", async () => {
  db.failing.add("youdoyou_read_vault");
  await send(request(), 503);
  db.failing.clear();
  db.tables.youdoyou_vaults[1].master_resume = null;
  await send(request(), 409);
  assert.deepEqual(await readdir(root), ["inbox"]);
  assert.equal(web.connected.length + globalThis.fetch.mock.callCount(), 0);
});

test("changing vault revisions stop the scan before opening the inbox", async () => {
  const jobs = ["a", "b", "c", "d", "e"].map(id => saved(id));
  for (const row of jobs) row.payload.notes = "x".repeat(450_000);
  db.tables.youdoyou_workspaces = jobs;
  Object.defineProperty(db.tables.youdoyou_vaults[1], "version", { get: () => crypto.randomUUID() });
  await send(request(), 503);
  assert.deepEqual(await readdir(root), ["inbox"]);
  assert.equal(web.connected.length + globalThis.fetch.mock.callCount(), 0);
});

test("all pages exclude saved jobs before a mock employer read and score using current owner evidence", async () => {
  const jobs = [saved("ws-alert-101"), saved("ws-b"), saved("ws-c"), saved("ws-d"),
    saved("ws-e", owner, { id: "old", url: "https://www.linkedin.com/jobs/view/102/" })];
  // Four jobs fit under the RPC's 2 MiB page limit. The LinkedIn URL is on page two.
  for (const row of jobs) row.payload.notes = "x".repeat(450_000);
  db.tables.youdoyou_workspaces = [...jobs, saved("ws-alert-103", "other")];
  process.env.YDY_JOB_ALERTS_WORKDAY = JSON.stringify([{
    company: "Example", site: tenant + "/Careers",
    postings: [tenant + "/Careers/job/Analyst_R1"],
  }]);
  await writeFile(join(root, "inbox", "input.json"), JSON.stringify(
    [101, 102, 103].map(id => ({ linkedinJobId: id, title: "Analyst", company: "Example",
      location: place, url: "https://outside.test", rawText: "Untrusted message" }))));
  const result = await send();
  assert.deepEqual(result, { status: "ready", ready: 1, reservedMicros: 180_000 });
  assert.deepEqual(web.connected.map(c => c.url), [tenant + "/wday/cxs/example/Careers/job/Analyst_R1"]);
  assert.equal(prompts.length, 1);
  assert.match(JSON.stringify(prompts), /Built SQL reports for 14 stores/);
  assert.match(JSON.stringify(prompts), /No weekend shifts/);
  assert.doesNotMatch(JSON.stringify(prompts), /Other profile|Old draft|Untrusted message|private notes/);
  assert.ok(actions.every(a => a.p_user === owner && a.p_owner === true));
  assert.deepEqual(await send(), result);
  assert.equal(globalThis.fetch.mock.callCount(), 1);
});
