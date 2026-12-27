// What a signed-in person has saved: it stays theirs, and it is only removed when it should be.
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as deleteAccount } from "../src/app/api/account/delete/route.ts";
import * as queue from "../src/app/api/linkedin-queue/route.ts";
import * as vault from "../src/app/api/vault/route.ts";
import { linkedInRowId } from "../src/lib/linkedin-queue.ts";
import { db, resetDb, rows } from "./fake-supabase.mjs";

const ME = { id: "me", email: "maya@example.com", user_metadata: {} };
const VERSION = "bb3da311-b5d5-4510-abaf-47c254e86ed4";
const signed = { ownerId: ME.id, version: VERSION };
const JOBS = "youdoyou_workspaces";
const VAULTS = "youdoyou_vaults";
const LINKEDIN_ROW = linkedInRowId("li:1");

const row = (id, user_id = "me", payload = { id }) => ({
  id,
  user_id,
  payload,
  updated_at: "2026-12-24T00:00:00.000Z",
});
const saved = () => ({
  [JOBS]: [
    row("ws-1"),
    row("ws-2"),
    row("__liz_memory__", "me", {
      entries: [{ id: "m1", source: "user", text: "hello", timestamp: "2026-12-24" }],
    }),
    row(LINKEDIN_ROW, "me", { linkedinJobId: "1", title: "Lead", company: "Acme", rawText: "" }),
    row("ws-1", "someone-else"),
  ],
  [VAULTS]: [
    { user_id: "me", version: VERSION, master_resume: { fullName: "Maya" }, board_cards: [], onboarding_completed: true },
    { user_id: "someone-else", master_resume: { fullName: "Sam" } },
  ],
  youdoyou_usage: [{ user_id: "me" }, { user_id: "someone-else" }],
});
const signedIn = (more = {}) => resetDb({ user: ME, tables: saved(), ...more });

const send = (method, body) =>
  new Request("https://x.test/api", { method, body: JSON.stringify(body) });
const closeAccount=(owner="me")=>deleteAccount(new Request("https://x.test/api/account/delete",{method:"POST",headers:{"X-YouDoYou-Owner":owner}}));
const idsOf = (user) =>
  rows(JOBS)
    .filter((r) => r.user_id === user)
    .map((r) => r.id)
    .sort();

test("without signing in, nothing can be read, changed or deleted", async () => {
  resetDb({ tables: saved() });
  assert.deepEqual(await (await load()).json(), { authenticated: false, user: null });
  for (const res of [
    await vault.PUT(send("PUT", { workspaces: [] })),
    await vault.DELETE(),
    await queue.GET(new Request("https://x.test/api")),
    await queue.POST(send("POST", { jobs: [{ title: "x" }] })),
    await queue.DELETE(send("DELETE", { keys: ["li:1"] })),
    await closeAccount(),
  ])
    assert.equal(res.status, 401);
  assert.deepEqual(db.tables, saved());
});

test("opening the app loads your own jobs, without the reserved rows", async () => {
  signedIn();
  const data = await (await load()).json();
  assert.deepEqual(data.workspaces.map((w) => w.id).sort(), ["ws-1", "ws-2"]);
  assert.equal(data.vault.masterResume.fullName, "Maya");
  assert.deepEqual(data.lizMemory.map((m) => m.text), ["hello"]);
});

test("saving removes a deleted job, and leaves LinkedIn jobs, Liz and other people alone", async () => {
  signedIn();
  const res = await vault.PUT(
    send("PUT", {
      ...signed,
      deletedIds: ["ws-1"],
      workspaces: [
        { id: "ws-2", notes: "new", updatedAt: "2026-12-25T00:00:00.000Z" },
        { id: "ws-3" },
        { id: "demo-1", isDemo: true },
        { id: "__liz_memory__", notes: "not a job" },
      ],
    })
  );
  assert.equal(res.status, 200);
  assert.deepEqual(idsOf("me"), [LINKEDIN_ROW, "__liz_memory__", "ws-2", "ws-3"].sort());
  assert.deepEqual(idsOf("someone-else"), ["ws-1"]);
  assert.equal(rows(JOBS).find((r) => r.id === "ws-2").payload.notes, "new");
  assert.ok(rows(JOBS).find((r) => r.id === "__liz_memory__").payload.entries);
});

test("saving one thing does not blank the others", async () => {
  signedIn();
  await vault.PUT(send("PUT", { ...signed, boardCards: [{ id: "c1" }] }));
  const mine = rows(VAULTS).find((r) => r.user_id === "me");
  assert.deepEqual(mine.board_cards, [{ id: "c1" }]);
  assert.equal(mine.master_resume.fullName, "Maya");
  assert.equal(mine.onboarding_completed, true);
  assert.deepEqual(idsOf("me"), [LINKEDIN_ROW, "__liz_memory__", "ws-1", "ws-2"].sort());
});

test("a save the database refused is reported as failed", async () => {
  for (const failing of [`${VAULTS}.upsert`, `${JOBS}.upsert`]) {
    signedIn({ failing: [failing] });
    const res = await vault.PUT(send("PUT", { ...signed, deletedIds: ["ws-2"], workspaces: [{ id: "ws-1" }] }));
    assert.equal(res.status, 500, failing);
    assert.deepEqual(db.tables, saved(), "the entire save rolled back");
  }
});

test("wiping removes your career data and preserves usage counters and other accounts", async () => {
  signedIn();
  assert.equal((await vault.DELETE(send("DELETE", signed))).status, 200);
  assert.deepEqual(rows("youdoyou_usage"), saved().youdoyou_usage);
  for (const table of [JOBS, VAULTS])
    assert.deepEqual([...new Set(rows(table).map((r) => r.user_id))], ["someone-else"], table);
});

test("deleting the account removes your data and nobody else's", async () => {
  signedIn();
  assert.equal((await closeAccount()).status, 200);
  assert.deepEqual(idsOf("me"), []);
  assert.deepEqual(idsOf("someone-else"), ["ws-1"]);
  assert.deepEqual(db.deletedLogins, ["me"]);
  assert.deepEqual(rows("youdoyou_usage"), [{ user_id: "someone-else" }]);
});

test("account closure needs the dedicated database and the currently displayed identity", async () => {
  signedIn();
  assert.equal((await closeAccount("someone-else")).status, 409);
  process.env.YDY_DEDICATED_DB="false";
  try { assert.equal((await closeAccount()).status, 503); }
  finally { process.env.YDY_DEDICATED_DB="true"; }
  db.preview=async()=>({error:{message:"unavailable"}});
  assert.equal((await closeAccount()).status, 503);
  assert.deepEqual(db.deletedLogins, []);
  assert.deepEqual(rows(JOBS), saved()[JOBS]);
  assert.deepEqual(rows(VAULTS), saved()[VAULTS]);
});

test("waiting accounts and other origins cannot open a vault or change the queue",async()=>{
  signedIn();
  const evil=new Request("https://x.test/api",{headers:{origin:"https://other.test"}});
  assert.equal((await vault.GET(evil)).status,403);
  db.preview=async()=>({data:{enabled:true,status:"waiting",limit:3,used:0,spentMicros:0}});
  for(const res of [await load(),await vault.PUT(send("PUT",signed)),await vault.DELETE(send("DELETE",signed)),await queue.GET(new Request("https://x.test/api")),await queue.POST(send("POST",{jobs:[]})),await queue.DELETE(send("DELETE",{keys:[]}))]){
    assert.equal(res.status,403);
  }
  assert.deepEqual(rows(JOBS), saved()[JOBS]);
});

test("if career data can't be deleted, the login stays and the failure is reported", async () => {
  for (const table of [JOBS, VAULTS, "youdoyou_usage"]) {
    signedIn({ failing: [`${table}.delete`] });
    assert.equal((await closeAccount()).status, 500, table);
    assert.deepEqual(db.deletedLogins, [], table);
  }
});

test("LinkedIn jobs are saved, listed and removed on their own", async () => {
  signedIn();
  const post = await queue.POST(
    send("POST", {
      jobs: [{ linkedinJobId: "2", title: "Coach", company: "Acme" }, { url: "https://nothing.test" }],
    })
  );
  assert.deepEqual((await post.json()).saved, ["li:2"]);
  const list = async () => (await (await queue.GET(new Request("https://x.test/api"))).json()).jobs.map((j) => j.title).sort();
  assert.deepEqual(await list(), ["Coach", "Lead"]);
  await queue.DELETE(send("DELETE", { keys: ["li:1"] }));
  assert.deepEqual(await list(), ["Coach"]);
  assert.ok(idsOf("me").includes("ws-1"));
});

test("the extension is not told a job is safe when saving failed", async () => {
  for (const action of ["select", "upsert"]) {
    signedIn({ failing: [`${JOBS}.${action}`] });
    const res = await queue.POST(send("POST", { jobs: [{ linkedinJobId: "2", title: "Coach" }] }));
    assert.equal(res.status, 500, action);
    assert.equal((await res.json()).saved, undefined);
  }
});

test("a failed read is an error, not an empty account", async () => {
  for (const table of [VAULTS, JOBS]) {
    signedIn({ failing: [`${table}.select`] });
    assert.equal((await load()).status, 500, table);
  }
});

test("a wipe that failed does not say it worked", async () => {
  signedIn({ failing: [`${JOBS}.delete`] });
  assert.equal((await vault.DELETE(send("DELETE", signed))).status, 500);
});

const save = (changes) => vault.PUT(send("PUT", { ...signed, ...changes }));
const load = async (url = "/api/vault") =>
  vault.GET(new Request(new URL(url, "https://x.test")));
const jobs = (count, bytes = 37_000) =>
  Array.from({ length: count }, (_, i) => ({ id: "job-" + i, notes: "a".repeat(bytes) }));

test("parallel saves based on the same revision have one winner", async () => {
  signedIn();
  const responses = await Promise.all(
    ["first", "second"].map((id) => save({ workspaces: [{ id }] }))
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const { version } = await responses.find((r) => r.ok).json();
  assert.ok(version && version !== VERSION);
  assert.equal((await (await load()).json()).version, version);
  assert.ok(["ws-1", "ws-2"].every((id) => idsOf("me").includes(id)));
  assert.equal(idsOf("me").filter((id) => ["first", "second"].includes(id)).length, 1);
  assert.equal((await vault.DELETE(send("DELETE", signed))).status, 409);
  assert.equal((await save({ deletedIds: ["ws-1", "ws-2"] })).status, 409);
  assert.ok(idsOf("me").includes("ws-1"));
});

test("saving and wiping require the account and version the tab actually loaded", async () => {
  signedIn();
  for (const [body, status] of [
    [{ workspaces: [] }, 428],
    [{ ...signed, ownerId: "someone-else" }, 409],
  ]) {
    assert.equal((await vault.PUT(send("PUT", body))).status, status);
    assert.equal((await vault.DELETE(send("DELETE", body))).status, status);
  }
  assert.deepEqual(db.tables, saved());
});

test("only explicit job deletions apply, and reserved rows are protected", async () => {
  signedIn();
  const res = await save({ workspaces: [{ id: "new" }], deletedIds: ["__liz_memory__", LINKEDIN_ROW] });
  assert.equal(res.status, 200);
  assert.deepEqual(idsOf("me"), [LINKEDIN_ROW, "__liz_memory__", "ws-1", "ws-2", "new"].sort());
});

test("a wipe retires the old revision even if a stale tab saves into the blank vault", async () => {
  signedIn();
  assert.ok((await vault.DELETE(send("DELETE", signed))).ok);
  const fresh = await (await load()).json();
  assert.ok(fresh.version && fresh.version !== VERSION);
  assert.equal((await save({ workspaces: [{ id: "stale" }] })).status, 409);
  assert.deepEqual(idsOf("me"), []);
});

test("no partial writes or partial reads during a large save", async () => {
  signedIn();
  const batch = "55224f14-bea5-434c-a61a-104c137770b7";
  const parts = jobs(150);
  for (let part = 0; part < 3; part++) {
    const res = await save({
      batch, part, last: false,
      workspaces: parts.slice(part * 40, (part + 1) * 40),
    });
    assert.equal(res.status, 202);
    assert.equal((await res.json()).savedAt, undefined);
    assert.equal((await (await load()).json()).workspaces.length, 2);
  }
  assert.equal((await save({ batch, part: 4, last: true, workspaces: [] })).status, 409);
  const last = { batch, part: 3, last: true, workspaces: parts.slice(120), deletedIds: ["ws-1", "ws-2"] };
  db.failing.add(JOBS + ".upsert");
  assert.equal((await save(last)).status, 500);
  assert.deepEqual(rows(JOBS), saved()[JOBS]);
  db.failing.clear();
  const commit = await save(last);
  assert.equal(commit.status, 200);
  const { version } = await commit.json();
  let next = "/api/vault";
  const ids = [];
  do {
    const res = await load(next);
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.ok(Buffer.byteLength(raw) < 4_000_000);
    const page = JSON.parse(raw);
    assert.equal(page.version, version);
    ids.push(...page.workspaces.map((w) => w.id));
    next = page.nextOffset == null ? null :
      "/api/vault?version=" + page.version + "&offset=" + page.nextOffset;
  } while (next && ids.length <= 150);
  assert.deepEqual(ids.sort(), parts.map((w) => w.id).sort());
  assert.equal((await load("/api/vault?version=" + VERSION + "&offset=40")).status, 409);
});

test("storage limits count bytes across saves and leave room to delete", async () => {
  signedIn();
  assert.equal((await save({ boardCards: [{ text: "💼".repeat(550_000) }] })).status, 413);
  assert.equal((await save({ workspaces: jobs(1, 600_000) })).status, 413);
  assert.deepEqual(db.tables, saved());
  const big = jobs(16, 510_000).map((w) => row(w.id, "me", w));
  rows(JOBS).push(...big);
  assert.equal((await save({ workspaces: [{ id: "more", notes: "a".repeat(400_000) }] })).status, 413);
  assert.ok(!idsOf("me").includes("more"));
  assert.equal((await save({ deletedIds: big.map((r) => r.id) })).status, 200);
});

test("the saved LinkedIn queue shares the account budget and never confirms rejected jobs", async () => {
  signedIn();
  rows(JOBS).push(...jobs(16, 520_000).map((w) => row(w.id, "me", w)));
  const batch = jobs(10, 18_000).map(({ id, notes }) => ({ title: id, rawText: notes }));
  const result = await queue.POST(send("POST", { jobs: batch }));
  assert.equal(result.status, 413);
  assert.equal((await result.json()).saved, undefined);
  assert.equal(idsOf("me").length, 20);
  db.user = { id: "someone-else", user_metadata: {} };
  assert.ok((await queue.POST(send("POST", { jobs: batch }))).ok);
  assert.equal(idsOf("someone-else").length, 11);
});

test("the LinkedIn queue size limit applies across batches and allows replacement", async () => {
  signedIn();
  const batch = (n) => send("POST", { jobs: jobs(100, 0).map((w) => ({ title: n + w.id })) });
  assert.ok((await queue.POST(batch("a"))).ok);
  assert.ok((await queue.POST(batch("b"))).ok);
  assert.ok((await queue.POST(batch("b"))).ok);
  const full = await queue.POST(batch("c"));
  assert.equal(full.status, 413);
  assert.equal((await full.json()).saved, undefined);
  assert.equal((await (await queue.GET(new Request("https://x.test/api"))).json()).jobs.length, 201);
});

test("the browser sends only changed jobs, serializes saves and stops on conflict", async (t) => {
  const { VaultSync } = await import("../src/lib/vault-sync.ts");
  signedIn();
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "/api/vault");
    assert.ok(Buffer.byteLength(init.body) <= 2 * 1024 * 1024);
    const body = JSON.parse(init.body);
    calls.push(body);
    return vault.PUT(send("PUT", body));
  });
  const start = { workspaces: [{ id: "ws-1" }, { id: "ws-2" }] };
  const sync = new VaultSync(ME.id, VERSION, start);
  await sync.save(start);
  assert.equal(calls.length, 0);
  const large = { workspaces: jobs(150) };
  await sync.save(large);
  assert.ok(calls.length >= 3);
  const count = calls.length;
  const edit = { workspaces: [...large.workspaces] };
  edit.workspaces[5] = { id: "job-5", notes: "changed" };
  const withBoard = { ...edit, boardCards: [{ id: "card" }] };
  await Promise.all([sync.save(edit), sync.save(withBoard)]);
  assert.equal(calls.length, count + 2);
  assert.deepEqual(calls[count].workspaces.map((w) => w.id), ["job-5"]);
  assert.ok(!calls[count + 1].workspaces?.length);
  assert.notEqual(calls[count].version, calls[count + 1].version);
  assert.equal(rows(JOBS).find((r) => r.id === "job-5").payload.notes, "changed");
  const newer = await save({ version: (await (await load()).json()).version, workspaces: [{ id: "job-151" }] });
  assert.ok(newer.ok);
  await assert.rejects(sync.save(large), { status: 409 });
  await assert.rejects(sync.save(start), { status: 409 });
  assert.equal(calls.length, count + 3);
  assert.ok(idsOf("me").includes("job-151"));
});

test("a partial load never combines data from two versions or two accounts", async (t) => {
  const { loadVaultJobs } = await import("../src/lib/vault-sync.ts");
  signedIn();
  rows(JOBS).push(...jobs(150).map((w) => row(w.id, "me", w)));
  const first = await (await load()).json();
  let replacement;
  t.mock.method(globalThis, "fetch", async (url) =>
    replacement ? Response.json(replacement) : load(url));
  assert.equal((await loadVaultJobs(first)).length, 152);
  for (const changed of [
    { user: { id: "someone-else" } }, { version: crypto.randomUUID() },
    { workspaces: [] }, { nextOffset: 0 }, { authenticated: false, user: null },
  ]) {
    replacement = { ...first, nextOffset: null, ...changed };
    await assert.rejects(loadVaultJobs(first));
  }
});

test("a changed tab warns before leaving until its edits are acknowledged", async () => {
  const { VaultSync } = await import("../src/lib/vault-sync.ts");
  const current = { workspaces: [] };
  const sync = new VaultSync("me", VERSION, current);
  assert.equal(sync.hasChanges(current), false);
  assert.equal(sync.hasChanges({ workspaces: [{ id: "changed" }] }), true);
});

test("bulk saves keep imported job timestamps and reject malformed patches", async () => {
  signedIn();
  for (const bad of [
    { workspaces: [null] }, { workspaces: [{ id: "x" }, { id: "x" }] },
    { workspaces: [{ id: "x", updatedAt: "bad date" }] },
    { workspaces: [{ id: "x" }], deletedIds: ["x"] },
    { batch: crypto.randomUUID(), part: 8, last: false, workspaces: [{ id: "x" }] },
    { lizMemory: "bad" }, { deletedIds: [""] },
  ]) {
    assert.equal((await save(bad)).status, 400);
    assert.deepEqual(db.tables, saved());
  }
  assert.ok((await save({ workspaces: [
    { id: "a", updatedAt: "2026-12-01T00:00:00.000Z" },
    { id: "z", updatedAt: "2026-12-31T00:00:00.000Z" },
  ] })).ok);
  const { workspaces } = await (await load()).json();
  assert.deepEqual(workspaces.map((w) => w.id), ["z", "ws-1", "ws-2", "a"]);
});

test("a switched session cannot submit a pending vault save or wipe to another account", async (t) => {
  const { VaultSync } = await import("../src/lib/vault-sync.ts");
  signedIn();
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const request = send(init.method, JSON.parse(init.body));
    return vault[init.method](request);
  });
  db.user = { id: "someone-else", user_metadata: {} };
  const stale = () => new VaultSync(ME.id, VERSION, { workspaces: [] });
  await assert.rejects(stale().save({ workspaces: [{ id: "private" }] }), { status: 409 });
  await assert.rejects(stale().wipe(), { status: 409 });
  assert.deepEqual(db.tables, saved());
});

test("private application tools are exclusive to the configured owner and build", async (t) => {
  signedIn();
  const keys = ["NEXT_PUBLIC_ENABLE_EXTENSION", "YDY_OWNER_ID", "YDY_JOB_ALERTS_ENABLED", "YDY_JOB_ALERTS_DIR"];
  const before = keys.map(k => process.env[k]);
  t.after(() => keys.forEach((k,i) => {
    if (before[i] === undefined) delete process.env[k];
    else process.env[k] = before[i];
  }));
  process.env.NEXT_PUBLIC_ENABLE_EXTENSION = "true";
  process.env.YDY_OWNER_ID = "another-account";
  process.env.YDY_JOB_ALERTS_ENABLED = "true";
  process.env.YDY_JOB_ALERTS_DIR = "invalid-relative-path";
  const member = await (await load()).json();
  assert.equal(member.extensionAllowed,false);
  assert.equal(member.morning,undefined);
  process.env.YDY_OWNER_ID = ME.id;
  const owner = await (await load()).json();
  assert.equal(owner.extensionAllowed,true);
  assert.equal(owner.morning.unavailable,true);
  assert.equal(owner.vault.masterResume.fullName,"Maya");
  process.env.NEXT_PUBLIC_ENABLE_EXTENSION = "false";
  process.env.YDY_JOB_ALERTS_ENABLED = "false";
  const disabled = await (await load()).json();
  assert.equal(disabled.extensionAllowed,false);
  assert.equal(disabled.morning,undefined);
});
