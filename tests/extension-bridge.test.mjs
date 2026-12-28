import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const script = fs.readFileSync(new URL("../chrome-extension/content-youdoyou.js", import.meta.url), "utf8");

function bridge(applicationProgress = null) {
  const posts = [];
  const requests = [];
  let receive;
  let fromWorker;
  let onChange;
  const origin = "https://youdoyou.joewilson.ai";
  const window = {
    location: { origin },
    addEventListener: (name, listener) => { if (name === "message") receive = listener; },
    dispatchEvent() {},
    postMessage: (msg, target) => { assert.equal(target, origin); posts.push(msg); },
  };
  const chrome = {
    runtime: {
      onMessage: { addListener(fn) { fromWorker = fn; } },
      async sendMessage(msg) {
        requests.push(msg);
        if (msg.type === "SET_APPLY_PACKET") {
          return { ok: true, applyPacket: msg.packet ? { workspaceId: msg.packet.workspaceId } : null };
        }
        return { ok: true, ownerId: msg.ownerId, jobs: [{ title: "Role A" }], applicationProgress };
      },
    },
    storage: { onChanged: { addListener(fn) { onChange = fn; } } },
  };
  const context = vm.createContext({ chrome, window, Event, document: {documentElement: {dataset: {}}} });
  const inject = () => vm.runInContext(script, context);
  inject();
  return {
    requests, posts, inject,
    send: (type, ownerId, fields = {}, event = {}) => receive({
      source: window, origin, data: { source: "youdoyou-web", type, ownerId, ...fields }, ...event,
    }),
    notify: msg => fromWorker(msg, {}, () => {}),
    push: (ownerId) => fromWorker({ type: "YDY_JOBS_UPDATED", ownerId, jobs: [ownerId] }, {}, () => {}),
    storageChange: () => onChange?.({ ydy_saved_jobs: { newValue: ["other"] } }, "local"),
  };
}

test("the extension bridge waits for an active Studio owner before releasing any data", async () => {
  const page = bridge();
  page.inject();
  page.push("a");
  page.storageChange();
  await page.send("YOUDOYOU_WEB_PING");
  assert.equal(page.requests.length, 0);
  assert.equal(page.posts.length, 0);
  await page.send("YOUDOYOU_WEB_PING", "a");
  assert.equal(page.posts.at(-1)?.ownerId, "a");
  assert.equal(page.posts.at(-1)?.jobs[0].title, "Role A");
  page.posts.length = 0;
  page.push("b");
  page.storageChange();
  assert.equal(page.posts.length, 0);
  page.push("a");
  assert.equal(page.posts.length, 1);
  await page.send("YOUDOYOU_WEB_CLEAR_ALL", "a");
  page.posts.length = 0;
  page.push("a");
  await page.send("YOUDOYOU_WEB_GET_JOBS", "a");
  assert.equal(page.posts.length, 0);
  assert.equal(page.requests.at(-1).accountWiped, true);
});

test("a disabled Studio can request cleanup without receiving any personal data", async () => {
  const page = bridge();
  await page.send("YOUDOYOU_WEB_CLEAR_ALL");
  assert.equal(page.requests.at(-1).accountWiped, true);
  assert.equal(page.posts.length, 0);
});

test("a handoff must come from the paired Studio window, origin and account", async () => {
  const page = bridge();
  const type = "YOUDOYOU_WEB_SET_APPLY_PACKET";
  const packet = { approved: true, workspaceId: "w1", email: "alex@example.test" };
  await page.send(type, "a", { packet });
  assert.equal(page.requests.length, 0);
  await page.send("YOUDOYOU_WEB_PING", "a");
  page.requests.length = page.posts.length = 0;
  await page.send(type, "a", { packet }, { origin: "https://other.test" });
  await page.send(type, "a", { packet }, { source: {} });
  await page.send(type, "a", { packet, source: "other" });
  await page.send(type, "b", { packet });
  assert.equal(page.requests.length, 0);
  assert.equal(page.posts.length, 0);

  await page.send(type, "a", { packet });
  await page.send(type, "a", { packet: null });
  assert.deepEqual(page.requests.map(m => [m.type, m.ownerId, m.packet]), [
    ["SET_APPLY_PACKET", "a", packet], ["SET_APPLY_PACKET", "a", null],
  ]);
  assert.deepEqual(page.posts.map(m => [m.type, m.ownerId, m.ok, m.applyPacket?.workspaceId ?? null]), [
    ["YOUDOYOU_EXT_APPLY_PACKET", "a", true, "w1"], ["YOUDOYOU_EXT_APPLY_PACKET", "a", true, null],
  ]);
  assert.doesNotMatch(JSON.stringify(page.posts), /alex@example.test/);
});

test("only the paired Studio gets progress and the panel's saved answers", async () => {
  const progress = {
    workspaceId: "w1", url: "https://jobs.lever.co/example/123/apply",
    updatedAt: "2026-12-27T08:00:00Z", step: "Application questions",
  };
  const page = bridge(progress);
  const notify = ownerId => {
    page.notify({ type: "YDY_APPLICATION_PROGRESS", ownerId, progress });
    page.notify({ type: "YDY_SAVE_ANSWER", ownerId, workspaceId: "w1",
      question: "Notice period?", answer: "Two weeks" });
  };
  notify("a");
  assert.equal(page.posts.length, 0);
  await page.send("YOUDOYOU_WEB_PING", "a");
  assert.deepEqual(page.posts.at(-1).applicationProgress, progress);
  page.posts.length = 0;
  notify("b");
  assert.equal(page.posts.length, 0);
  notify("a");
  const manifest = JSON.parse(fs.readFileSync(new URL("../chrome-extension/manifest.json", import.meta.url), "utf8"));
  const header = { source: "youdoyou-extension", ownerId: "a", version: manifest.version };
  assert.deepEqual(page.posts.map(m => ({ ...m })), [
    { ...header, type: "YOUDOYOU_EXT_APPLICATION_PROGRESS", ...progress },
    { ...header, type: "YOUDOYOU_EXT_SAVE_ANSWER", workspaceId: "w1",
      question: "Notice period?", answer: "Two weeks", answerSource: "user" },
  ]);
  page.posts.length = 0;
  await page.send("YOUDOYOU_WEB_CLEAR_ALL", "a");
  notify("a");
  assert.equal(page.posts.length, 0);
});

test("injecting the application helper never reads storage, scans or handles legacy fills", async () => {
  const ats = ["forms-policy.js", "content-ats.js"].map(name =>
    fs.readFileSync(new URL("../chrome-extension/" + name, import.meta.url), "utf8")
  ).join("\n");
  for (const owner of [null, "a"]) {
    const reads = [], scans = [], replies = [];
    const listeners = [];
    let changed;
    const read = async () => {
      reads.push(owner);
      return { ydy_owner_id: owner, ydy_apply_packet: { email: "a@example.test" } };
    };
    const scan = (selector) => { scans.push(selector); return []; };
    const location = new URL("https://jobs.lever.co/example/123/apply");
    const document = { getElementById: scan, querySelectorAll: scan, querySelector: scan,
      addEventListener(type) { assert.equal(type, "visibilitychange"); } };
    const runtime = {
      id: "sidekick", getURL: path => "chrome-extension://sidekick/" + path,
      onMessage: { addListener(fn) { listeners.push(fn); } },
    };
    vm.runInNewContext(ats, {
      window: { location, document, addEventListener(type) { assert.equal(type, "pagehide"); } }, location, document, URL,
      chrome: {
        runtime,
        storage: {
          local: { get: read }, session: { get: read }, sync: { get: read },
          onChanged: { addListener(fn) { changed = fn; } },
        },
      },
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reads, []);
    assert.deepEqual(scans, []);
    changed?.({ ydy_owner_id: { oldValue: owner }, ydy_apply_packet: {} }, "local");
    for (const listener of listeners) {
      listener({ type: "YDY_RUN_ATS_AUTOFILL" },
        { id: runtime.id, url: runtime.getURL("background.js") }, reply => replies.push(reply));
    }
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(reads, []);
    assert.deepEqual(scans, []);
    assert.deepEqual(replies, []);
    assert.equal(listeners.length, 0);
    assert.equal(changed, undefined);
  }
});

test("the unpaired popup does not read the current tab", async () => {
  const popup = fs.readFileSync(new URL("../chrome-extension/popup.js", import.meta.url), "utf8");
  const element = {
    addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll: () => [],
  };
  let reads = 0;
  vm.runInNewContext(popup, {
    document: { getElementById: () => element, querySelectorAll: () => [] },
    chrome: {
      tabs: { query: async () => { reads++; return []; } },
      runtime: { sendMessage: async () => ({ ok: true, jobs: [], inboxItems: [] }) },
      storage: { onChanged: { addListener() {} } },
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reads, 0);
});

test("a trusted popup click opens only the panel, without copying or filling", async () => {
  const popup = fs.readFileSync(new URL("../chrome-extension/popup.js", import.meta.url), "utf8");
  const opens = [], requests = [], writes = [];
  let click;
  const review = { isConnected: true, addEventListener(type, fn) { if (type === "click") click = fn; } };
  const element = {
    addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll: () => [],
    set innerHTML(html) { writes.push(html); },
  };
  vm.runInNewContext(popup, {
    window: { close() {} }, URL,
    document: { getElementById: id => id === "review-application" ? review : element, querySelectorAll: () => [] },
    navigator: { clipboard: { writeText: async text => writes.push(text) } },
    chrome: {
      tabs: {
        query: async () => [{ id: 3, url: "https://jobs.lever.co/example/123/apply" }],
        sendMessage: async (...args) => requests.push(args),
      },
      runtime: { sendMessage: async msg => {
        requests.push(msg.type);
        return { ok: true, ownerId: "a", applyPacket: { email: "private@example.test" } };
      } },
      sidePanel: { open: async ({ tabId }) => opens.push(tabId) },
      storage: { onChanged: { addListener() {} } },
    },
  });
  await new Promise(resolve => setImmediate(resolve));
  click({ isTrusted: false, currentTarget: review });
  click({ isTrusted: true, currentTarget: { isConnected: false } });
  assert.deepEqual(opens, []);
  click({ isTrusted: true, currentTarget: review });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(opens, [3]);
  assert.deepEqual(requests, ["GET_SAVED_JOBS"]);
  assert.doesNotMatch(writes.join(""), /private@example.test/);
});
