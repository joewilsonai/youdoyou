import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const read = file => readFileSync(new URL("../chrome-extension/" + file, import.meta.url), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const site = "https://getyoudoyou.com";
const previous = "https://youdoyou.joewilson.ai";
const selected = "li-42&jobId=other/job+#";
const open = { type: "OPEN_YOUDOYOU", evaluateJobId: selected };
const inbox = { type: "OPEN_INBOX_AGENT" };

function worker(tabs, receive = () => ({ok:true}), data = {ydy_owner_id:"owner", ydy_app_url:site}) {
  let listener, startup;
  const created = [], updates = [], messages = [], injections = [], focused = [];
  const chrome = {
    runtime: {
      id: "fixture", getURL: file => "chrome-extension://fixture/" + file,
      getManifest: () => manifest, onInstalled: { addListener() {} },
      onStartup: { addListener(fn) { startup = fn; } },
      onMessage: { addListener(fn) { listener = fn; } },
    },
    storage: { local: {
      async get(keys) { return Object.fromEntries(keys.filter(k => k in data).map(k => [k, structuredClone(data[k])])); },
      async set(values) { Object.assign(data, structuredClone(values)); },
      async remove(keys) { for (const k of [keys].flat()) delete data[k]; },
    } },
    action: { async setBadgeText() {}, async setBadgeBackgroundColor() {} },
    windows: { async update(id) { focused.push(id); } },
    scripting: { async executeScript(input) { injections.push(structuredClone(input)); } },
    tabs: {
      // Deliberately include other paths and hosts to exercise the worker's own URL checks.
      async query({ url }) {
        return url[0].includes("linkedin.com") ? [{id:91,url:"https://www.linkedin.com/jobs/"}] : structuredClone(tabs);
      },
      async get(id) {
        const tab = tabs.find(t => t.id === id);
        if (!tab) throw new Error("closed");
        return structuredClone(tab);
      },
      async update(id, change) { updates.push({id,...change}); },
      async create({url}) { created.push(url); return {id:99}; },
      async sendMessage(id, payload) {
        messages.push({id,...structuredClone(payload)});
        return receive(messages.length, tabs.find(t => t.id === id));
      },
    },
  };
  vm.runInNewContext(read("background.js"), {
    chrome, URL, URLSearchParams, AbortController, AbortSignal, setTimeout: fn => fn(),
    fetch: async () => { throw new Error("offline fixture"); },
  });
  const send = message => new Promise(resolve =>
    listener(message, {id:"fixture",url:chrome.runtime.getURL("popup.html")}, resolve));
  return {send, created, updates, messages, injections, focused, data, startup};
}

function assertImport(url, kind, jobId = null, origin = site) {
  const target = new URL(url);
  assert.equal(target.origin, origin);
  assert.equal(target.pathname, "/studio");
  assert.deepEqual(target.searchParams.getAll("import"), [kind]);
  assert.deepEqual(target.searchParams.getAll("jobId"), jobId ? [jobId] : []);
  assert.equal(target.hash, "");
}

const otherPages = () => [
  {id:1,url:site + "/",active:true},
  {id:2,url:site + "/auth/callback?next=/studio"},
  {id:3,url:site + "/studio/help"},
  {id:4,url:site + "/studio-old"},
  {id:5,url:site + "/studio/"},
  {id:6,url:previous + "/studio"},
  {id:7,url:site + "/studio",pendingUrl:site + "/help"},
  {id:8,url:site + ".example.test/studio"},
];

test("job and inbox imports leave other tabs alone and open the selected site's exact Studio path", async () => {
  const w = worker(otherPages());
  assert.equal((await w.send(open)).opened, "new");
  assert.equal((await w.send(inbox)).opened, "new");
  assertImport(w.created[0], "linkedin", selected);
  assertImport(w.created[1], "inbox");
  assert.equal(w.data.ydy_pending_evaluate_id, selected);
  assert.equal(w.data.ydy_pending_open_inbox, "1");
  assert.deepEqual([...w.updates, ...w.messages, ...w.injections, ...w.focused], []);
});

test("an acknowledged Studio tab handles saves and imports without a reload", async () => {
  const w = worker([...otherPages(), {id:9,url:site + "/studio?view=jobs#saved",windowId:7}]);
  const job = await w.send({ type:"SAVE_AND_OPEN", job:{linkedinJobId:"42", title:"Analyst", company:"Fixture"} });
  const note = await w.send({ type:"SAVE_INBOX_AND_OPEN", item:{id:"note",rawText:"Fictional message."} });
  assert.equal(job.opened, "existing");
  assert.equal(note.opened, "existing");
  assert.deepEqual(w.messages.map(m => m.type), [
    "YDY_JOBS_UPDATED", "YDY_OPEN_IMPORT_MODAL", "YDY_INBOX_UPDATED", "YDY_OPEN_INBOX_MODAL",
  ]);
  assert.ok(w.messages.every(m => m.id === 9 && m.ownerId === "owner"));
  assert.equal(w.messages[1].evaluateJobId, job.job.id);
  assert.equal(w.messages[3].inboxItems[0].id, "note");
  assert.deepEqual(w.updates, [{id:9,active:true},{id:9,active:true}]);
  assert.deepEqual(w.focused, [7,7]);
  assert.deepEqual([...w.created, ...w.injections], []);
});

test("an unavailable bridge retries only Studio and preserves the exact job ID on fallback", async () => {
  const w = worker([...otherPages(), {id:9,url:site + "/studio"}], () => { throw new Error("no listener"); });
  assert.equal((await w.send(open)).opened, "existing");
  assertImport(w.updates[1].url, "linkedin", selected);
  assert.equal((await w.send(inbox)).opened, "existing");
  assertImport(w.updates[3].url, "inbox");
  assert.ok(w.updates.every(change => change.id === 9));
  assert.deepEqual(w.injections.map(i => i.target.tabId), [9,9]);
  assert.deepEqual(w.messages.map(m => m.id), [9,9,9,9]);
  assert.deepEqual(w.created, []);
});

test("a navigated tab is neither injected nor redirected while the bridge is unavailable", async () => {
  const w = worker([{id:9,url:site + "/studio"}], (_, tab) => {
    tab.url = site + "/privacy";
    throw new Error("page changed");
  });
  assert.equal((await w.send(open)).opened, "new");
  assertImport(w.created[0], "linkedin", selected);
  assert.deepEqual(w.updates, [{id:9,active:true}]);
  assert.deepEqual(w.injections, []);
});

test("a silent bridge cannot swallow the import or switch an existing pairing to another host", async () => {
  const w = worker([{id:1,url:site + "/studio"},{id:2,url:previous + "/studio"}], () => undefined, {ydy_owner_id:"owner"});
  assert.equal((await w.send(open)).opened, "existing");
  assert.deepEqual(w.messages.map(m => m.id), [2]);
  assertImport(w.updates[1].url, "linkedin", selected, previous);
});

test("a first visit without a paired account opens Studio without passing a private job ID", async () => {
  const w = worker([], undefined, {});
  assert.equal((await w.send(open)).opened, "new");
  assertImport(w.created[0], "linkedin");
  assert.equal(w.data.ydy_pending_evaluate_id, undefined);
});

test("worker startup still connects LinkedIn and skips injection on other site paths", async () => {
  const w = worker([{id:1,url:site + "/"},{id:2,url:site + "/auth/callback"},{id:3,url:site + "/studio"}]);
  await w.startup();
  assert.deepEqual(w.injections.map(i => [i.target.tabId,...i.files]), [
    [91, "content-linkedin.js"], [3, "content-youdoyou.js"],
  ]);
});
