import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as handoff from "../src/lib/application-handoff.ts";
import { PREVIEW_DEMOS } from "../src/lib/preview-demos.ts";
import {
  posting, safeAnswer, saveAnswer, readAnswers, acceptedMessage, preparePacket,
  recordApproval, saveProgress, nextApplication, storedApproval,
} from "../src/lib/application-handoff.ts";
import { clearStudioStorage, openStudioStorage } from "../src/lib/storage.ts";

const { master, workspaces: [sample] } = PREVIEW_DEMOS.clinic;
const destination = "https://cdw.wd5.myworkdayjobs.com/en-US/Careers/job/Chicago/Data-Analyst_R26_00002990";
const yesterday = new Date(2026, 11, 25, 23, 30);
const today = new Date(2026, 11, 26, 0, 1);
const workspace = {
  ...sample, isDemo: false, trackerStatus: "evaluated", appliedAt: undefined,
  job: { ...sample.job, directApplyUrl: destination + "?utm_source=abc#frag", livenessStatus: "active" },
  createdAt: yesterday.toISOString(), lastRefreshedAt: undefined, statusHistory: [],
  notes: "private", aiMeta: undefined
};
const approval = { master, workspaceId: workspace.id, tailored: workspace.tailored };
function browser(t) {
  const data = new Map();
  const area = () => ({
    getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key), key: index => [...data.keys()][index], get length() { return data.size; },
  });
  globalThis.window = { localStorage: area(), sessionStorage: { length: 0 }, location: { origin: "https://studio.test" } };
  openStudioStorage("a");
  t.after(() => { clearStudioStorage(); delete globalThis.window; });
  return data;
}

test("only exact supported posting routes survive, without query strings or fragments", () => {
  for (const [url, path] of [
    [destination, "/apply/manually"],
    ["https://jobs.ashbyhq.com/tenant/abc-123", "/application"],
    ["https://job-boards.greenhouse.io/tenant/jobs/456", "/application"],
    ["https://jobs.eu.lever.co/tenant/abcd", "/apply"],
  ]) {
    assert.equal(posting(url).id, url);
    assert.deepEqual(posting(url + path + "?session=secret#token"), { id: url, url: url + path });
  }
  for (const value of [null, "http://jobs.lever.co/tenant/123", "https://jobs.lever.co.evil.com/tenant/123",
    "https://jobs.lever.co/tenant", "https://jobs.lever.co/tenant/%2F", "https://x@jobs.lever.co/tenant/abc",
    "https://jobs.lever.co:444/tenant/abc", destination + "/apply/secret/anything", "javascript:alert(1)"]) {
    assert.equal(posting(value), null, String(value));
  }
});

test("only the same window, origin, owner, source and version can pair", t => {
  browser(t);
  const data = { type: "YOUDOYOU_EXT_READY", ownerId: "a", source: "youdoyou-extension", version: "2.3.0" };
  const event = { source: window, origin: window.location.origin, data };
  const read = value => acceptedMessage(value, "a", "2.3.0");
  assert.deepEqual(read(event), data);
  for (const message of [{ ...event, source: {} }, { ...event, origin: "https://elsewhere.test" },
  ...[{ version: "2.2.0" }, { ownerId: "b" }, { source: "youdoyou-web" }, { type: "OTHER" }].map(delta => ({ ...event, data: { ...data, ...delta } }))]) {
    assert.equal(read(message), null);
  }
  openStudioStorage("b");
  assert.equal(read(event), null);
});

const saved = { source: "user", question: "Do you need visa sponsorship?", answer: "No" };
test("saved answers require an explicit source and safe question, are private, bounded and upsert by exact question", t => {
  browser(t);
  assert.equal(safeAnswer({ ...saved, source: "ai" }), null);
  for (const question of ["What is your disability status?", "PIN", "Salary and veteran status?",
    "Required salary and signature?", "I consent to processing", "Sponsorship and password",
    "Your race", "Pay and gender", "Pay and genderstatus", "Salary esignature", "Salary and Social Security number", "Terms of service", "Unknown?"]) {
    assert.equal(safeAnswer({ ...saved, question }), null, question);
  }
  for (const answer of ["Bearer secret", "password=secret", "123-45-6789", "a".repeat(2001)]) {
    assert.equal(safeAnswer({ ...saved, answer }), null);
  }
  saveAnswer("a", saved);
  saveAnswer("a", { ...saved, answer: "Yes" });
  assert.deepEqual(readAnswers("a"), [{ ...saved, answer: "Yes" }]);
  assert.deepEqual(readAnswers("b"), []);
  for (let i = 0; i < 102; i++) saveAnswer("a", { ...saved, question: "Expected salary " + i + "?" });
  assert.equal(readAnswers("a").length, 100);
  clearStudioStorage();
  assert.deepEqual(readAnswers("a"), []);
});

test("an explicit approval must match the exported resume, with no private extras or AI answers", async t => {
  browser(t);
  const build = (ws = workspace, review = approval, m = master) => preparePacket("a", m, ws, review);
  for (const delta of [{ isDemo: true }, { resumePending: true }, { trackerStatus: "applied" }, { trackerStatus: "skipped" },
  { appliedAt: today.toISOString() }, { id: "other" }, { job: { ...workspace.job, directApplyUrl: "https://bogus.test" } }]) {
    assert.equal(await build({ ...workspace, ...delta }), null);
  }
  assert.equal(await build(workspace, null), null);
  assert.equal(await build(workspace, approval, { ...master, phone: "changed" }), null);
  const tailored = { ...workspace.tailored, summary: "Invented award and $20 million in sales" };
  assert.equal(await build({ ...workspace, tailored }, { ...approval, tailored }), null);
  saveAnswer("a", saved);
  const packet = await build();
  assert.equal(packet.approved, true);
  assert.equal(packet.directApplyUrl, destination);
  assert.deepEqual(packet.savedAnswers, [saved]);
  assert.deepEqual(packet.experience.map(r => r.role), workspace.tailored.experience.map(r => r.role));
  for (const key of ["notes", "aiMeta", "evaluation", "coverNote", "applicationQuestions", "outreachMessage", "contacts", "confirmedFacts"]) {
    assert.equal(key in packet, false, key);
  }
  assert.match(packet.resumeFile.base64, /^UEsDB/);
  assert.equal(packet.resumeFile.name.endsWith(".docx"), true);
  const policy = { URL };
  vm.runInNewContext(readFileSync(new URL("../chrome-extension/forms-policy.js", import.meta.url), "utf8"), policy);
  const accepted = policy.YDYForms.approvedPacket(packet);
  assert.equal(accepted.savedAnswers[0].answer, saved.answer);
  assert.equal(accepted.experience.length, workspace.tailored.experience.length);
  const zip = await JSZip.loadAsync(accepted.resumeFile.base64, { base64: true });
  const xml = await zip.file("word/document.xml").async("string");
  assert.ok(xml.includes(master.fullName));
  assert.ok(xml.includes(workspace.tailored.experience[0].company));
  assert.equal(xml.includes(saved.question), false);
  assert.equal(await preparePacket("b", master, workspace, approval), null);
});

test("only an approved unfinished application returns the next local day, with safe, idempotent progress", async t => {
  const data = browser(t);
  const pending = (now = today, ws = workspace, m = master) => nextApplication("a", m, [ws], now);
  assert.equal(await pending(), null);
  await recordApproval("a", master, workspace, approval, yesterday);
  assert.equal(await pending(yesterday), null);
  const earlier = { ...workspace, id: "earlier", createdAt: new Date(yesterday.getTime() - 60000).toISOString() };
  await recordApproval("a", master, earlier, { ...approval, workspaceId: earlier.id }, yesterday);
  const recent = await nextApplication("a", master, [earlier,workspace], today);
  assert.equal(recent.ws.id, workspace.id);
  assert.equal((await pending()).url, destination);
  const progress = { workspaceId: workspace.id, url: destination + "/apply/manually?secret=123#account", step: "My Experience", updatedAt: yesterday.toISOString() };
  assert.equal(await saveProgress("a", master, workspace, progress, today), false);
  await recordApproval("a", master, workspace, approval, yesterday, true);
  for (const delta of [{ workspaceId: "other" }, { url: "https://jobs.lever.co/company/abc" },
  { url: destination + "123" }, { updatedAt: "invalid" }, { updatedAt: "2030-01-01T00:00:00Z" }]) {
    assert.equal(await saveProgress("a", master, workspace, { ...progress, ...delta }, today), false);
  }
  assert.equal(await saveProgress("a", master, workspace, progress, today), true);
  assert.equal(await saveProgress("a", master, workspace, progress, today), false);
  assert.equal((await pending()).url, destination + "/apply/manually");
  assert.equal(JSON.stringify([...data.values()]).includes("secret"), false);
  for (const trackerStatus of ["skipped", "applied", "interviewing", "rejected", "no_answer", "offer"]) {
    assert.equal(await pending(today, { ...workspace, trackerStatus }), null);
  }
  assert.equal(await pending(today, workspace, { ...master, phone: "changed" }), null);
  assert.equal(await pending(today, { ...workspace, job: { ...workspace.job, directApplyUrl: destination + "2" } }), null);
  assert.equal(await saveProgress("a", master, workspace, { ...progress, updatedAt: today.toISOString() }, today), true);
  assert.equal(await pending(), null);
  openStudioStorage("b");
  assert.equal(storedApproval("a", workspace.id), null);
  assert.equal(await pending(), null);
});

// Exercise the actual component's event handlers and effect cleanup in a tiny, offline hook harness.
function bridge(t, overrides = {}) {
  browser(t);
  const events = new EventTarget();
  window.addEventListener = events.addEventListener.bind(events);
  window.removeEventListener = events.removeEventListener.bind(events);
  const slots = [], posts = [], effects = [];
  const props = {
    owner: "a", version: "2.3.0", master, active: workspace, review: approval,
    workspaces: [workspace], post: (type, payload) => posts.push({ type, ...payload }), notify() { }
  };
  let i;
  const effect = (run, deps) => {
    const index = i++;
    const previous = slots[index];
    if (!previous || deps.some((d, k) => previous.deps[k] !== d)) {
      effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: run() }; });
    }
  };
  const hooks = {
    useState(value) {
      const index = i++;
      if (!(index in slots)) slots[index] = typeof value === "function" ? value() : value;
      return [slots[index], x => { slots[index] = typeof x === "function" ? x(slots[index]) : x; }];
    },
    useRef(value) { return slots[i++] ??= { current: value }; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const jsx = (type, props) => ({ type, props });
  const source = readFileSync(new URL("../src/components/ApplicationBridge.tsx", import.meta.url), "utf8");
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports, window, AbortController, URL, clearTimeout, setTimeout,
    require(name) {
      if (name === "react") return hooks;
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx };
      if (name === "@/lib/application-handoff") return { ...handoff, ...overrides };
      throw new Error(name);
    },
  });
  const render = delta => {
    i = 0;
    const tree = exports.ApplicationBridge(Object.assign(props, delta));
    for (const run of effects.splice(0)) run();
    return tree;
  };
  function find(node, type) {
    if (Array.isArray(node)) return node.map(child => find(child, type)).find(Boolean);
    if (!node?.props) return;
    return node.type === type ? node.props : find(node.props.children, type);
  }
  t.after(() => { for (const slot of slots) slot?.cleanup?.(); });
  return {
    render, posts, button: () => find(render(), "button"),
    send(type, body = {}) {
      events.dispatchEvent(Object.assign(new Event("message"), {
        source: window, origin: window.location.origin,
        data: { source: "youdoyou-extension", ownerId: "a", version: "2.3.0", type, ...body },
      }));
    },
  };
}
const ready = "YOUDOYOU_EXT_READY";
const ack = "YOUDOYOU_EXT_APPLY_PACKET";
const answer = "YOUDOYOU_EXT_SAVE_ANSWER";
const incoming = { workspaceId: workspace.id, question: saved.question, answer: saved.answer, answerSource: "user" };
const tick = () => new Promise(resolve => setImmediate(resolve));
async function waitFor(predicate) {
  for (let n = 0; n < 100 && !predicate(); n++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(predicate());
}

test("the side panel needs the owner's exact version, review and a click, with a matching acknowledgement", async t => {
  const ui = bridge(t);
  assert.equal(ui.render(), null);
  ui.send(ready, { version: "2.2.0" });
  assert.equal(ui.render(), null);
  ui.send(ready);
  assert.equal(ui.button().children, "Share with side panel");
  ui.send(answer, incoming);
  assert.deepEqual(readAnswers("a"), []);
  assert.equal(ui.posts.length, 0);
  ui.button().onClick();
  await waitFor(() => ui.posts.length);
  assert.equal(ui.posts.length, 1);
  assert.equal(ui.posts[0].packet.workspaceId, workspace.id);
  assert.equal(ui.posts[0].type, "YOUDOYOU_WEB_SET_APPLY_PACKET");
  ui.send(ack, { ok: true, applyPacket: { workspaceId: "other" } });
  assert.equal(ui.button().children, "Connecting…");
  ui.send(answer, incoming);
  assert.deepEqual(readAnswers("a"), []);
  ui.send(ack, { ok: true, applyPacket: { workspaceId: workspace.id } });
  assert.equal(ui.button().children, "Stop sharing");
  for (const invalid of [{ answerSource: "ai" }, { workspaceId: "other" }, { ownerId: "b" }]) ui.send(answer, { ...incoming, ...invalid });
  assert.deepEqual(readAnswers("a"), []);
  ui.send(answer, incoming);
  assert.deepEqual(readAnswers("a"), [saved]);
  ui.render({ active: { ...workspace, trackerStatus: "applied" } });
  assert.equal(ui.posts.at(-1).packet, null);
  assert.equal(ui.render(), null);
});

test("editing or leaving while the file is being generated cancels the handoff", async t => {
  const file = Promise.withResolvers();
  const ui = bridge(t, { preparePacket: () => file.promise });
  ui.render();
  ui.send(ready);
  ui.button().onClick();
  ui.render({ master: { ...master, fullName: "Changed" } });
  file.resolve({ approved: true });
  await tick();
  assert.equal(ui.posts.length, 0);
});

test("READY can restore a closed tab's progress but cannot republish a file", async t => {
  const ui = bridge(t);
  const prior = new Date(Date.now() - 86400000);
  await recordApproval("a", master, workspace, approval, prior, true);
  ui.render({ review: null });
  const applicationProgress = {
    workspaceId: workspace.id, url: destination + "/apply?token=hidden", step: "My Information",
    updatedAt: new Date().toISOString()
  };
  ui.send(ready, { applyPacket: { workspaceId: workspace.id }, applicationProgress });
  await waitFor(() => storedApproval("a", workspace.id)?.progress);
  assert.equal(storedApproval("a", workspace.id).progress.url, destination + "/apply");
  assert.equal(ui.posts.length, 1);
  assert.equal(ui.posts[0].packet, null);
});
