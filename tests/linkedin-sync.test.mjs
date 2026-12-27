import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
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

function startWorker(account) {
  const data = {};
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
        async remove(key) {
          delete data[key];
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
      onInstalled: event,
      onStartup: event,
      onMessage: { addListener: (fn) => (onMessage = fn) },
    },
  };
  vm.runInNewContext(WORKER, {
    chrome,
    fetch: async (url, init) => account(JSON.parse(init.body).jobs, url, init),
    URL,
    URLSearchParams,
    AbortSignal,
    console,
    setTimeout,
  });
  const send = (message) =>
    new Promise((resolve) => onMessage(message, {}, resolve));
  return {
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
    calls.push({ url, credentials: init.credentials });
    return confirmAll(jobs);
  });
  await ext.save(job(1));
  await until(() => ext.waiting().length === 0);
  assert.deepEqual(ext.marks(), ["li:1"]);
  assert.deepEqual(calls, [
    {
      url: "https://youdoyou.joewilson.ai/api/linkedin-queue",
      credentials: "include",
    },
  ]);
});

for (const [name, reply, state] of [
  ["not signed in", async () => answer(401), "signed_out"],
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
  const ext = startWorker(() => answer(401));
  await Promise.all([ext.save(job(1)), ext.save(job(2)), ext.save(job(3))]);
  assert.deepEqual(ext.waiting().sort(), ["Role 1", "Role 2", "Role 3"]);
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
