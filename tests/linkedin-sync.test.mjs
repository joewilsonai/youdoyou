import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import * as queue from "../src/app/api/linkedin-queue/route.ts";
import { resetDb, rows } from "./fake-supabase.mjs";
import {
  isReservedRowId,
  linkedInJobKey,
  linkedInRowId,
  mergeLinkedInQueues,
  sanitizeSavedJob,
} from "../src/lib/linkedin-queue.ts";

const WORKER = fs.readFileSync(
  new URL("../chrome-extension/background.js", import.meta.url),
  "utf8"
);

// Chrome hands stored objects back as copies with their keys sorted.
const stored = (v) =>
  Array.isArray(v)
    ? v.map(stored)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .filter((k) => v[k] !== undefined)
            .map((k) => [k, stored(v[k])])
        )
      : v;

const manifest = JSON.parse(fs.readFileSync(new URL("../chrome-extension/manifest.json", import.meta.url), "utf8"));
const studioUrl = "https://youdoyou.joewilson.ai";
function startWorker(account, data = { ydy_owner_id: "a" }) {
  let onMessage;
  const event = { addListener() {} };
  const chrome = {
    storage: {
      local: {
        async get(keys) {
          await null;
          return Object.fromEntries(
            keys.filter((k) => k in data).map((k) => [k, stored(data[k])])
          );
        },
        async set(values) {
          await null;
          Object.assign(data, stored(values));
        },
        async remove(keys) {
          for (const key of [keys].flat()) delete data[key];
        },
      },
    },
    action: {
      async setBadgeText() {},
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
    },
    tabs: { query: async () => [] },
    runtime: {
      id: "test",
      getURL: file => "chrome-extension://test/" + file,
      getManifest: () => manifest,
      onInstalled: event,
      onStartup: event,
      onMessage: { addListener: (fn) => (onMessage = fn) },
    },
  };
  vm.runInNewContext(WORKER, {
    chrome,
    AbortController,
    fetch: async (url, init) => account(JSON.parse(init.body).jobs, url, init),
    URL,
    URLSearchParams,
    AbortSignal,
    console,
    setTimeout,
  });
  const send = (message, sender = { id: "test", url: "chrome-extension://test/popup.html" }) =>
    new Promise((resolve) => onMessage(message, sender, resolve));
  return {
    data,
    fromWeb: (message, url = studioUrl) => send(message, { id:"test", frameId:0, url, tab: { id: 42, url } }),
    save: (job) => send({ type: "SAVE_JOB", job }),
    send,
    waiting: () => Array.from(data.ydy_saved_jobs || [], (j) => j.title),
    marks: () => Array.from(data.ydy_synced_jobs || [], (m) => m.key),
    status: () => data.ydy_sync_status?.state,
  };
}

const job = (n, more = {}) => ({
  linkedinJobId: String(n),
  title: `Role ${n}`,
  company: "Acme",
  url: `https://www.linkedin.com/jobs/view/${n}`,
  ...more,
});
const answer = (status, body = {}) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const confirmAll = (jobs) =>
  answer(200, { ok: true, saved: jobs.map((j) => `li:${j.linkedinJobId}`) });

test("the queue uses the signed-in account and rejects a different extension owner", async () => {
  resetDb({ user: { id: "b" } });
  const send = (method, headers) => queue[method](new Request("https://studio.test/api/linkedin-queue", {
    method, headers, body: method === "GET" ? undefined : JSON.stringify({ jobs: [job(2)], keys: ["li:2"] }),
  }));
  for (const method of ["GET", "POST", "DELETE"]) {
    assert.equal((await send(method, { "X-YouDoYou-Owner": "a" })).status, 409);
  }
  assert.equal((await send("POST", { Origin: "chrome-extension://legacy" })).status, 409);
  assert.equal(rows("youdoyou_workspaces").length, 0);
  assert.equal((await send("POST", { "X-YouDoYou-Owner": "b" })).status, 200);
  assert.equal(rows("youdoyou_workspaces")[0].user_id, "b");
});

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail("it never happened");
}

test("a saved job goes to the account and leaves the extension", async () => {
  const calls = [];
  const ext = startWorker((jobs, url, init) => {
    calls.push({ url, credentials: init.credentials, owner: init.headers["X-YouDoYou-Owner"] });
    return confirmAll(jobs);
  });
  await ext.save(job(1));
  await until(() => ext.waiting().length === 0);
  assert.deepEqual(ext.marks(), ["li:1"]);
  assert.deepEqual(calls, [
    {
      url: "https://youdoyou.joewilson.ai/api/linkedin-queue",
      credentials: "include",
      owner: "a",
    },
  ]);
});

for (const [name, reply, state] of [
  ["a server error", async () => answer(500), "error"],
  ["offline", async () => Promise.reject(new Error("offline")), "offline"],
]) {
  test(`${name}: the job stays, and goes up on the next try`, async () => {
    let working = false;
    const ext = startWorker((jobs) => (working ? confirmAll(jobs) : reply()));
    await ext.save(job(1));
    await until(() => ext.status() === state);
    assert.deepEqual(ext.waiting(), ["Role 1"]);
    working = true;
    await ext.send({ type: "GET_SAVED_JOBS" });
    await until(() => ext.waiting().length === 0);
  });
}

test("only what the account confirmed is removed", async () => {
  const ext = startWorker((jobs) =>
    confirmAll(jobs.filter((j) => j.linkedinJobId !== "2"))
  );
  await ext.send({ type: "SAVE_JOBS_BATCH", jobs: [job(1), job(2)] });
  await until(() => ext.waiting().length === 1);
  assert.deepEqual(ext.waiting(), ["Role 2"]);
});

test("a job saved while another is on its way is not lost", async () => {
  const arrived = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const ext = startWorker(async (jobs) => {
    if (arrived.length === 0) await gate;
    arrived.push(...jobs.map((j) => j.title));
    return confirmAll(jobs);
  });
  await ext.save(job(1));
  const second = ext.save(job(2));
  release();
  await second;
  await until(() => ext.waiting().length === 0);
  assert.ok(arrived.includes("Role 1") && arrived.includes("Role 2"));
});

test("a job removed on the site no longer counts as being there", async () => {
  const ext = startWorker(confirmAll);
  await ext.send({ type: "SAVE_JOBS_BATCH", jobs: [job(1), job(2)] });
  await until(() => ext.waiting().length === 0);
  await ext.send({ type: "REMOVE_JOB", id: "li-1", key: "li:1" });
  assert.deepEqual(ext.marks(), ["li:2"]);
});

test("wiping the account clears the extension, clearing the list does not forget", async () => {
  const ext = startWorker(confirmAll);
  await ext.save(job(1));
  await until(() => ext.waiting().length === 0);
  await ext.send({ type: "CLEAR_ALL_JOBS" });
  assert.deepEqual(ext.marks(), ["li:1"]);
  await ext.send({ type: "CLEAR_ALL_JOBS", accountWiped: true });
  assert.deepEqual(ext.marks(), []);
});

test("two jobs saved in the same moment are both kept", async () => {
  const ext = startWorker(() => answer(500));
  await Promise.all([ext.save(job(1)), ext.save(job(2)), ext.save(job(3))]);
  assert.deepEqual(ext.waiting().sort(), ["Role 1", "Role 2", "Role 3"]);
});

function privateState() {
  return {
    ydy_owner_id: "a", ydy_app_url: studioUrl, ydy_saved_jobs: [job(1)],
    ydy_inbox_captures: [{ id: "dm", rawText: "private" }],
    ydy_apply_packet: { email: "a@example.test" }, ydy_pending_evaluate_id: "job-a",
    ydy_pending_open_inbox: "1", ydy_synced_jobs: [{ key: "li:1" }],
    ydy_sync_status: { state: "ok" },
  };
}

test("account reset drops every personal item and blocks further capture until paired", async () => {
  const ext = startWorker(confirmAll, privateState());
  await ext.send({ type: "CLEAR_ALL_JOBS", accountWiped: true });
  assert.deepEqual(ext.data, { ydy_app_url: studioUrl });
  assert.equal((await ext.save(job(2))).ok, false);
  assert.equal((await ext.send({ type: "SAVE_INBOX_CAPTURE", item: { rawText: "test" } })).ok, false);
  assert.deepEqual(ext.data, { ydy_app_url: studioUrl });
});

test("a new Studio owner starts empty and old tabs cannot reconnect by reading", async () => {
  let calls = 0;
  const ext = startWorker(() => { calls++; return answer(500); }, privateState());
  const connect = { type: "CONNECT_STUDIO", ownerId: "b" };
  const read = { type: "GET_SAVED_JOBS", ownerId: "a" };
  assert.equal((await ext.fromWeb(connect, "http://localhost:3000")).ok, false);
  assert.equal((await ext.fromWeb(read, "http://localhost:3000")).ok, false);
  assert.equal((await ext.fromWeb(read, "https://other.test")).ok, false);
  assert.equal((await ext.fromWeb(connect)).ok, true);
  assert.equal((await ext.fromWeb(read)).ok, false);
  assert.equal((await ext.send({ type: "SAVE_JOB", ownerId: "a", job: job(3) })).ok, false);
  assert.equal((await ext.fromWeb({ type: "SET_APPLY_PACKET", ownerId: "a", packet: { name: "A" } })).ok, false);
  assert.deepEqual(ext.data, { ydy_app_url: studioUrl, ydy_owner_id: "b" });
  assert.equal(calls, 0);
});

test("only private builds accept an extension sync for the matching owner", async (t) => {
  const before = process.env.NEXT_PUBLIC_ENABLE_EXTENSION;
  t.after(() => {
    if (before === undefined) delete process.env.NEXT_PUBLIC_ENABLE_EXTENSION;
    else process.env.NEXT_PUBLIC_ENABLE_EXTENSION = before;
  });
  delete process.env.NEXT_PUBLIC_ENABLE_EXTENSION;
  resetDb({ user: { id: "a" } });
  const sync = () => queue.POST(new Request("https://studio.test/api/linkedin-queue", {
    method: "POST",
    headers: { Origin: "chrome-extension://clipper", "X-YouDoYou-Owner": "a" },
    body: JSON.stringify({ jobs: [job(3)] }),
  }));
  assert.equal((await sync()).status, 409);
  assert.equal(rows("youdoyou_workspaces").length, 0);
  process.env.NEXT_PUBLIC_ENABLE_EXTENSION = "true";
  assert.equal((await sync()).status, 403);
  const owner=process.env.YDY_OWNER_ID;
  t.after(()=>{if(owner)process.env.YDY_OWNER_ID=owner;else delete process.env.YDY_OWNER_ID;});
  process.env.YDY_OWNER_ID="a";
  assert.equal((await sync()).status, 200);
  assert.equal(rows("youdoyou_workspaces")[0].user_id, "a");
});

test("a different Studio destination cannot inherit the other installation's data", async () => {
  const ext = startWorker(confirmAll, privateState());
  assert.equal((await ext.send({ type: "SET_APP_URL", appUrl: "https://other.test/" })).ok, false);
  assert.equal((await ext.send({ type: "SET_APP_URL", appUrl: "http://localhost:3000" })).ok, false);
  assert.equal((await ext.send({ type: "SET_APP_URL", appUrl: "https://getyoudoyou.com" })).ok, true);
  assert.deepEqual(ext.data, { ydy_app_url: "https://getyoudoyou.com" });
});

for (const status of [401, 409]) {
  test(`an expired or replaced session (${status}) clears the worker instead of retrying into another account`, async () => {
    const ext = startWorker(() => answer(status), privateState());
    await ext.send({ type: "GET_SAVED_JOBS" });
    await until(() => !ext.data.ydy_owner_id);
    assert.deepEqual(ext.data, { ydy_app_url: studioUrl });
  });
}

test("an old upload confirmation cannot restore state after a reset", async () => {
  let release;
  let signal;
  const gate = new Promise((resolve) => { release = resolve; });
  const ext = startWorker(async (jobs, _url, init) => { signal = init.signal; await gate; return confirmAll(jobs); });
  await ext.save(job(1));
  await ext.send({ type: "CLEAR_ALL_JOBS", accountWiped: true });
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(signal.aborted, true);
  assert.deepEqual(ext.data, {});
});

test("a job that gained contacts while on its way goes up again", async () => {
  const contactsSent = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const ext = startWorker(async (jobs) => {
    if (contactsSent.length === 0) await gate;
    contactsSent.push(jobs[0].contacts.length);
    return confirmAll(jobs);
  });
  await ext.save(job(1));
  await ext.save(
    job(1, {
      contacts: [{ name: "Pat Lee", linkedinUrl: "https://www.linkedin.com/in/x" }],
    })
  );
  release();
  await until(() => ext.waiting().length === 0);
  assert.equal(contactsSent.at(-1), 1);
});

test("saved jobs are never treated as scored workspaces", () => {
  const key = linkedInJobKey({ company: 'A "B", C', title: "Lead (AI)" });
  const id = linkedInRowId(key);
  assert.ok(isReservedRowId(id));
  assert.doesNotMatch(id, /[",]/);
  assert.ok(isReservedRowId("__liz_memory__"));
  assert.ok(!isReservedRowId("ws-1"));
});

test("saving a job again keeps its score, its facts and its longer text", () => {
  const now = "2026-12-26T00:00:00.000Z";
  const scored = {
    ...sanitizeSavedJob(job(1, { rawText: "a long description" }), now),
    evaluatedWorkspaceId: "ws-1",
  };
  const again = sanitizeSavedJob(job(1, { rawText: "short" }), now);
  scored.salaryRange = "$90K - $95K";
  scored.location = "Remote";
  const [merged] = mergeLinkedInQueues([scored], [again]);
  assert.equal(merged.salaryRange, "$90K - $95K");
  assert.equal(merged.location, "Remote");
  assert.equal(merged.evaluatedWorkspaceId, "ws-1");
  assert.equal(merged.rawText, "a long description");
});

test("what arrives is cleaned", () => {
  const now = "2026-12-26T00:00:00.000Z";
  assert.equal(sanitizeSavedJob({ url: "https://x.test" }, now), null);
  const clean = sanitizeSavedJob(
    { title: "Lead", company: "Acme", url: "javascript:alert(1)", extra: 1 },
    now
  );
  assert.equal(clean.url, "");
  assert.equal(clean.rawText, "");
  assert.ok(!("extra" in clean));
});

test("first pairing is pinned, and changing sites requires a deliberate action in the popup", async () => {
  const site = "https://getyoudoyou.com";
  const ext = startWorker(confirmAll, {});
  const connect = { type: "CONNECT_STUDIO", ownerId: "new" };
  assert.equal((await ext.send({ type: "GET_SAVED_JOBS" })).appUrl, site);
  assert.equal((await ext.fromWeb(connect, site + "/dashboard")).ok, true);
  assert.equal(ext.data.ydy_app_url, site);
  for (const url of [studioUrl, site + ".example", "https://sub.getyoudoyou.com", "blob:" + site + "/file", site + ":123"]) {
    assert.equal((await ext.fromWeb(connect, url)).ok, false, url);
  }
  assert.equal((await ext.send({ type: "SET_APP_URL", appUrl: studioUrl },{ id:"test",url:"chrome-extension://test/panel.html" })).ok,false);
  assert.equal((await ext.send({ type: "SET_APP_URL", appUrl: studioUrl })).ok, true);
  assert.deepEqual(ext.data, {ydy_app_url:studioUrl});
  assert.equal((await ext.fromWeb(connect, studioUrl)).ok, true);
  assert.equal((await ext.fromWeb(connect, site)).ok, false);
});

test("a retired development pairing never syncs its data to either Studio", async () => {
  let calls = 0;
  const ext = startWorker(() => {calls++; return answer(500);}, {...privateState(), ydy_app_url:"http://localhost:3000"});
  const reply = await ext.send({type:"GET_SAVED_JOBS"});
  await new Promise(r=>setImmediate(r));
  assert.equal(calls,0);
  assert.equal(reply.ownerId,null);
  assert.deepEqual(Array.from(reply.jobs),[]);
});
