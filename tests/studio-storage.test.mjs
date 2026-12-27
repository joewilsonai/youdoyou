import assert from "node:assert/strict";
import { test } from "node:test";
import * as storage from "../src/lib/storage.ts";

class BrowserStorage {
  entries = new Map();
  get length() { return this.entries.size; }
  key(i) { return [...this.entries.keys()][i] ?? null; }
  getItem(key) { return this.entries.get(key) ?? null; }
  setItem(key, value) { this.entries.set(key, String(value)); }
  removeItem(key) { this.entries.delete(key); }
}

function browser(t) {
  const localStorage = new BrowserStorage();
  const sessionStorage = new BrowserStorage();
  globalThis.window = { localStorage, sessionStorage };
  t.after(() => { delete globalThis.window; });
  return { localStorage, sessionStorage };
}

function savePrivateData() {
  storage.saveMasterResume({ fullName: "Account A" });
  storage.saveWorkspaces([{ id: "A" }]);
  storage.saveAiSettings({ apiKey: "fake-A" });
  storage.saveLinkedInQueue([{ title: "Role A" }]);
  storage.saveInboxCaptures([{ id: "note-A" }]);
  storage.saveLizMemory([{ id: "a", text: "note A" }], "a");
  storage.saveLizMemory([{ id: "b", text: "note B" }], "b");
  storage.saveLizMemory([{ id: "d", text: "demo" }]);
}

function assertFresh() {
  assert.equal(storage.loadMasterResume(null), null);
  assert.deepEqual(storage.loadWorkspaces([]), []);
  assert.equal(storage.loadAiSettings().apiKey, "");
  assert.deepEqual(storage.loadLinkedInQueue(), []);
  assert.deepEqual(storage.loadInboxCaptures(), []);
  assert.deepEqual(storage.loadLizMemory("a"), []);
  assert.deepEqual(storage.loadLizMemory("b"), []);
  assert.deepEqual(storage.loadLizMemory(null), []);
}

test("ending a Studio session removes its browser data and stops late writes", (t) => {
  const { localStorage, sessionStorage } = browser(t);
  storage.openStudioStorage("a");
  savePrivateData();
  localStorage.setItem("youdoyou.canvas.v3", "board A");
  localStorage.setItem("other-app", "keep");
  sessionStorage.setItem("other-session", "keep");
  sessionStorage.setItem("youdoyou.demoBypass.v1", "1");
  sessionStorage.setItem("youdoyou.pendingLinkedInImport.v1", "job A");
  sessionStorage.setItem("youdoyou.pendingInboxImport.v1", "1");
  storage.clearStudioStorage();
  savePrivateData();
  assert.deepEqual([...localStorage.entries], [["other-app", "keep"]]);
  assert.deepEqual([...sessionStorage.entries], [["other-session", "keep"]]);
  storage.openStudioStorage(null);
  assertFresh();
});

test("private state is available only after identity is known, and only to that account", (t) => {
  const { localStorage } = browser(t);
  localStorage.setItem("youdoyou.aiSettings.v1", JSON.stringify({ apiKey: "unknown" }));
  localStorage.setItem("youdoyou.linkedinQueue.v1", '[{"title":"unknown"}]');
  storage.openStudioStorage("a");
  assertFresh();
  savePrivateData();
  storage.openStudioStorage("a");
  assert.equal(storage.loadAiSettings().apiKey, "fake-A");
  assert.equal(storage.loadLinkedInQueue()[0].title, "Role A");
  storage.openStudioStorage("b");
  assertFresh();
  savePrivateData();
  storage.openStudioStorage(null);
  assertFresh();
  assert.equal(localStorage.length, 0);
});

test("demo data is tab-local and never becomes a signed-in queue", (t) => {
  const { localStorage, sessionStorage } = browser(t);
  storage.openStudioStorage(null);
  savePrivateData();
  assert.equal(localStorage.length, 0);
  assert.ok(sessionStorage.length > 0);
  storage.openStudioStorage("a");
  assertFresh();
  assert.equal(sessionStorage.length, 0);
});

test("a stale tab cannot read, overwrite or clear a different account", async (t) => {
  const { localStorage } = browser(t);
  const other = await import("../src/lib/storage.ts?otherTab");
  storage.openStudioStorage("a");
  savePrivateData();
  other.openStudioStorage("b");
  other.saveInboxCaptures([{ id: "note-B" }]);
  assertFresh();
  savePrivateData();
  storage.clearStudioStorage();
  assert.equal(other.loadInboxCaptures()[0].id, "note-B");
  assert.doesNotMatch(JSON.stringify([...localStorage.entries]), /fake-A|note-A/);
});

test("blocked local storage does not stop session cleanup or enable stale reads", (t) => {
  const { sessionStorage } = browser(t);
  sessionStorage.setItem("youdoyou.demoBypass.v1", "1");
  Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  storage.openStudioStorage("a");
  savePrivateData();
  storage.clearStudioStorage();
  assertFresh();
  assert.equal(sessionStorage.length, 0);
});
