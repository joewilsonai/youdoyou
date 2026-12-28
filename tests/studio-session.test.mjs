import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as storage from "../src/lib/storage.ts";

const { version: extensionVersion } = JSON.parse(fs.readFileSync(new URL("../chrome-extension/manifest.json", import.meta.url), "utf8"));
const source = fs.readFileSync(new URL("../src/components/YouDoYouStudio.tsx", import.meta.url), "utf8");
const modules = new Map();
for (const [, name] of source.matchAll(/from "(@\/lib\/[^"]+)"/g)) {
  if (name.endsWith("/supabase/browser") || name.endsWith("/extension-version")) continue;
  modules.set(name, await import(name));
}
const script = new vm.Script(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText);

function area() {
  const entries = new Map();
  return {
    get length() { return entries.size; },
    key: (i) => [...entries.keys()][i],
    getItem: (k) => entries.get(k) ?? null,
    setItem: (k, v) => entries.set(k, v),
    removeItem: (k) => entries.delete(k),
    clear: () => entries.clear(),
  };
}

// Run the actual Studio effects and account callbacks with in-memory browser
// storage. Child components only collect their props, no DOM or network needed.
function studio(t, { enabled = true, extensionAllowed = true, search = "", status = 200, signOutError = false, authenticated = true, save } = {}) {
  const posts = [], navigations = [], requests = [];
  const document = Object.assign(new EventTarget(), { documentElement: { dataset: {} } });
  const window = Object.assign(new EventTarget(), {
    localStorage: area(), sessionStorage: area(),
    history: { replaceState() {} },
    location: { origin: "https://studio.test", search, replace: (url) => navigations.push(url) },
    postMessage: (message) => posts.push(message),
    requestAnimationFrame() {}, cancelAnimationFrame() {},
  });
  window.addEventListener("youdoyou:disconnect", () => posts.push({ type: "disconnect" }));
  globalThis.window = window;
  storage.openStudioStorage("a");
  storage.saveAiSettings({ apiKey: "fake-A" });
  window.localStorage.setItem("unrelated", "keep");
  window.sessionStorage.setItem("unrelated", "keep");

  let onAuth;
  const auth = {
    signOut: async () => ({ error: signOutError ? new Error("offline") : null }),
    onAuthStateChange(listener) {
      onAuth = listener;
      return { data: { subscription: { unsubscribe() {} } } };
    },
  };
  const slots = [], cleanups = [], effects = [], props = {};
  let i;
  const hooks = {
    useState(initial) {
      const index = i++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (v) => { slots[index] = typeof v === "function" ? v(slots[index]) : v; }];
    },
    useRef: (value) => slots[i++] ??= { current: value },
    useMemo: (fn) => fn(),
    useCallback: (fn) => slots[i++] ??= fn,
    useEffect(fn, deps) {
      const previous = slots[i];
      slots[i++] = deps;
      if (!previous || deps.some((d, j) => d !== previous[j])) effects.push(fn);
    },
  };
  const buttons = new Map();
  const capture = (type, values) => {
    props[type] = values;
    if (type === "button" && typeof values.children === "string") buttons.set(values.children, values);
  };
  const exports = {};
  script.runInNewContext({
    exports, window, document,
    Event, CustomEvent, Headers, URLSearchParams, setTimeout: () => 1, clearTimeout() {},
    require(name) {
      if (name === "react") return hooks;
      if (name === "react/jsx-runtime") return { jsx: capture, jsxs: capture };
      if (name === "@/lib/supabase/browser") return { getSupabaseBrowserClient: () => ({ auth }) };
      if (name === "@/lib/extension-version") return { EXTENSION_ENABLED: enabled, EXTENSION_VERSION: extensionVersion };
      if (name.startsWith("./") || name === "lucide-react") return new Proxy({}, { get: (_, key) => key });
      return modules.get(name);
    },
    async fetch(path, init = {}) {
      requests.push([path, init.method || "GET"]);
      if (path === "/api/vault" && !init.method) {
        if (!authenticated) return Response.json({ authenticated: false, user: null });
        return Response.json({ authenticated: true, extensionAllowed: extensionAllowed === "missing" ? undefined : extensionAllowed, user: { id: "a", name: "Account A" }, version:crypto.randomUUID(), workspaces:[], lizMemory:[], nextOffset:null, vault: {onboardingCompleted:true, boardCards:[],masterResume:null} });
      }
      if (path === "/api/linkedin-queue" || path === "/api/quota") return Response.json({ jobs: [] });
      return Response.json({ ok: status === 200,wiped:status===200 && init.method==="DELETE" }, { status });
    },
  });
  t.mock.method(globalThis,"fetch",async (path, init) => {
    if (path === "/api/vault" && init?.method === "PUT") {
      requests.push([path, init.method]);
      if (save) return save(JSON.parse(init.body));
    }
    return Response.json({ok:status===200,wiped:status===200},{status});
  });
  const render = () => {
    buttons.clear();
    i = 0;
    exports.YouDoYouStudio();
    for (const run of effects.splice(0)) cleanups.push(run());
  };
  t.after(() => {
    for (const cleanup of cleanups) cleanup?.();
    delete globalThis.window;
  });
  render();
  return {
    window, document, requests, posts, navigations, props, buttons,
    extension(data) {
      window.dispatchEvent(Object.assign(new Event("message"), {
        origin: window.location.origin, source: window,
        data: { source: "youdoyou-extension", type: "YOUDOYOU_EXT_READY", version: extensionVersion, ...data },
      }));
    },
    auth: (...args) => onAuth?.(...args),
    async ready() {
      await new Promise((resolve) => setImmediate(resolve));
      render();
      return props.AccountPrivacyModal;
    },
  };
}

for (const action of ["onSignOut", "onDeleteAccount", "onWipeData", "SIGNED_OUT", "SIGNED_IN"]) {
  test(action + " ends the old Studio session before another save can run", async (t) => {
    const app = studio(t);
    const modal = await app.ready();
    app.posts.length = 0;
    if (action.startsWith("on")) await modal[action]();
    else app.auth(action, action === "SIGNED_IN" ? { user: { id: "b" } } : null);
    app.window.dispatchEvent(new Event("pagehide"));
    assert.deepEqual(app.navigations, ["/"]);
    assert.ok(app.posts.some((m) => m.type === "disconnect"));
    assert.equal(app.window.localStorage.length, 1);
    assert.equal(app.window.localStorage.getItem("unrelated"), "keep");
    assert.equal(app.window.sessionStorage.getItem("unrelated"), "keep");
    assert.equal(app.requests.some(([, method]) => method === "PUT"), false);
  });
}

test("the preview and auth loading state cannot request extension data", async (t) => {
  const app = studio(t, { enabled: false });
  await app.ready();
  assert.equal(app.posts.some((m) => m.type === "YOUDOYOU_WEB_PING"), false);
  assert.ok(app.posts.some((m) => m.type === "disconnect"));
});

test("a late legacy clipper gets cleanup commands even with the bridge off", async (t) => {
  const app = studio(t, { enabled: false });
  await app.ready();
  app.document.documentElement.dataset.youdoyouExtension = "2.1.2";
  app.extension({ inboxItems: [{ id: "note-A" }] });
  assert.ok(app.posts.some((m) => m.type === "YOUDOYOU_WEB_CLEAR_INBOX"));
  assert.ok(app.posts.some((m) => m.type === "YOUDOYOU_WEB_SET_APPLY_PACKET" && m.packet === null));
  assert.deepEqual(storage.loadInboxCaptures(), []);
});

test("a guest boot clears stale account data before showing the gate", async (t) => {
  const app = studio(t, { authenticated: false });
  await app.ready();
  app.auth("INITIAL_SESSION", { user: { id: "a" } });
  assert.deepEqual(app.navigations, []);
  assert.equal(app.window.localStorage.length, 1);
  assert.equal(storage.loadAiSettings().apiKey, "");
  assert.equal(app.posts.some((m) => m.type === "YOUDOYOU_WEB_PING"), false);
});

test("only an active owner's messages enter Studio", async (t) => {
  const app = studio(t);
  const inboxItems = [{ id: "a" }];
  app.extension({ ownerId: "a", inboxItems });
  const modal = await app.ready();
  assert.deepEqual(storage.loadInboxCaptures(), []);
  assert.equal(app.props.ApplicationBridge.owner, "a");
  assert.ok(app.posts.some(m => m.type === "YOUDOYOU_WEB_PING" && m.ownerId === "a"));
  app.extension({ ownerId: "b", inboxItems });
  app.extension({ ownerId: "a", version: "2.1.2", inboxItems });
  app.extension({ ownerId: "a", version: undefined, inboxItems });
  assert.deepEqual(storage.loadInboxCaptures(), []);
  app.extension({ ownerId: "a", inboxItems });
  assert.deepEqual(storage.loadInboxCaptures(), inboxItems);
  await modal.onSignOut();
  app.extension({ ownerId: "a", inboxItems });
  assert.equal(app.window.localStorage.length, 1);
});

test("delete distinguishes auth loss from a temporary server failure", async (t) => {
  const app = studio(t, { status: 401 });
  await (await app.ready()).onDeleteAccount();
  assert.deepEqual(app.navigations, ["/"]);
});

test("a failed delete keeps the active owner's local data", async (t) => {
  const app = studio(t, { status: 500 });
  await (await app.ready()).onDeleteAccount();
  assert.deepEqual(app.navigations, []);
  assert.equal(storage.loadAiSettings().apiKey, "fake-A");
});

test("a failed remote sign-out clears this device without reloading an active cookie", async (t) => {
  const app = studio(t, { signOutError: true });
  await (await app.ready()).onSignOut();
  assert.deepEqual(app.navigations, []);
  assert.equal(app.window.localStorage.length, 1);
});

test("an account switch during a pending save cannot sign out the next account", async (t) => {
  const pending = Promise.withResolvers();
  const app = studio(t, { save: () => pending.promise });
  await app.ready();
  const editor = app.props.MasterResumeTab;
  editor.onChangeMaster({ ...editor.master, headline: "Account A only" });
  const leaving = (await app.ready()).onSignOut();
  await app.ready();
  assert.ok(app.requests.some(([, method]) => method === "PUT"));
  app.auth("SIGNED_IN", { user: { id: "b" } });
  assert.deepEqual(app.navigations, ["/"]);
  assert.equal(app.window.localStorage.length, 1);
  pending.resolve(Response.json({ ok: true, version: crypto.randomUUID(), savedAt: new Date().toISOString() }));
  await leaving;
  assert.deepEqual(app.navigations, ["/"]);
});

test("manual sign-out waits for the most recent edit before clearing the device", async (t) => {
  const pending = Promise.withResolvers();
  let write;
  const app = studio(t, { save: body => { write = body; return pending.promise; } });
  await app.ready();
  const editor = app.props.MasterResumeTab;
  editor.onChangeMaster({ ...editor.master, headline: "Last edit before logout" });
  const modal = await app.ready();
  const leaving = modal.onSignOut();
  await app.ready();
  assert.equal(write?.ownerId, "a");
  assert.equal(write.masterResume.headline, "Last edit before logout");
  assert.deepEqual(app.navigations, []);
  assert.equal(storage.loadAiSettings().apiKey, "fake-A");
  pending.resolve(Response.json({ ok: true, version: crypto.randomUUID(), savedAt: new Date().toISOString() }));
  await leaving;
  assert.deepEqual(app.navigations, ["/"]);
  assert.equal(app.window.localStorage.length, 1);
});

for (const status of [409, 503]) {
  test(`a ${status} on sign-out lets the user cancel or explicitly discard unsaved edits`, async (t) => {
    const app = studio(t, { save: () => Response.json({}, { status }) });
    await app.ready();
    const editor = app.props.MasterResumeTab;
    editor.onChangeMaster({ ...editor.master, headline: "Preserve this" });
    await (await app.ready()).onSignOut();
    await app.ready();
    assert.deepEqual(app.navigations, []);
    assert.ok(app.buttons.has("Download this tab’s data"));
    app.buttons.get("Cancel sign-out").onClick();
    const modal = await app.ready();
    assert.equal(app.buttons.has("Discard edits and sign out"), false);
    assert.equal(app.props.MasterResumeTab.master.headline, "Preserve this");
    assert.equal(storage.loadAiSettings().apiKey, "fake-A");
    await modal.onSignOut();
    await app.ready();
    assert.deepEqual(app.navigations, []);
    await app.buttons.get("Discard edits and sign out").onClick();
    assert.deepEqual(app.navigations, ["/"]);
    assert.equal(app.window.localStorage.length, 1);
  });
}

for (const extensionAllowed of [false, "missing", "true"]) {
  test("an enabled build without a site-owner grant (" + JSON.stringify(extensionAllowed) + ") clears extension data and keeps the account queue", async t => {
    const app = studio(t, { enabled: true, extensionAllowed, search: "?import=inbox" });
    storage.saveInboxCaptures([{id:"old-inbox"}]);
    app.window.localStorage.setItem("youdoyou.answers.v1.a", "old answers");
    app.window.localStorage.setItem("youdoyou.application.v1.a.job", "old progress");
    app.document.documentElement.dataset.youdoyouExtension = "2.1.2";
    assert.ok(await app.ready());
    assert.equal(app.props.ApplicationBridge, undefined);
    assert.equal(app.props.AddJobHubModal.extensionConnected, false);
    assert.equal(app.props.InboxAgentModal.open, false);
    assert.equal(app.props.InboxAgentModal.capturedMessages.length, 0);
    assert.ok(app.requests.some(([path, method]) => path === "/api/linkedin-queue" && method === "GET"));
    assert.equal(app.window.localStorage.getItem("youdoyou.answers.v1.a"), null);
    assert.equal(app.window.localStorage.getItem("youdoyou.application.v1.a.job"), null);
    assert.ok(app.posts.some(m => m.type === "disconnect"));
    assert.ok(app.posts.some(m => m.type === "YOUDOYOU_WEB_CLEAR_ALL"));
    app.posts.length = 0;
    app.extension({ ownerId: "a", inboxItems: [{ id: "new" }], jobs: [{id:"job",title:"New"}] });
    app.extension({ ownerId: "a", type:"YOUDOYOU_EXT_OPEN_IMPORT" });
    app.extension({ ownerId: "a", type:"YOUDOYOU_EXT_OPEN_INBOX" });
    app.window.dispatchEvent(new Event("youdoyou:available"));
    await app.ready();
    assert.deepEqual(storage.loadInboxCaptures(), []);
    assert.equal(app.props.LinkedInImportModal.open, false);
    assert.equal(app.props.InboxAgentModal.open, false);
    assert.equal(app.posts.some(m => m.type === "YOUDOYOU_WEB_PING"), false);
    assert.ok(app.posts.some(m => m.type === "YOUDOYOU_WEB_SET_APPLY_PACKET" && m.packet === null));
    assert.equal(app.requests.some(([path, method]) => path === "/api/linkedin-queue" && method === "POST"), false);
  });
}
