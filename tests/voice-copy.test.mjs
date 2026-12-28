import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import ts from "typescript";
import { startCall } from "../src/lib/spill-voice-call.mjs";
import { voiceInstructions } from "../src/lib/spill-voice-server.ts";

const tick = () => new Promise(resolve => setImmediate(resolve));

// Exercise the components and their click handlers in memory. No microphone,
// network, account or browser storage is available to the test components.
function mount(t, component, mocks, locals = {}) {
  const source = readFileSync(new URL("../src/components/" + component + ".tsx", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } });
  const exports = {}, elements = [], slots = [], effects = [], cleanup = [];
  let idx;
  const hooks = {
    useState(value) {
      const i = idx++;
      if (!(i in slots)) slots[i] = value;
      return [slots[i], next => { slots[i] = typeof next === "function" ? next(slots[i]) : next; }];
    },
    useRef: current => slots[idx++] ??= { current },
    useEffect(run, deps) {
      const i = idx++, prev = slots[i];
      slots[i] = deps;
      if (!prev || deps.some((v, j) => prev[j] !== v)) effects.push(() => {
        cleanup[i]?.();
        cleanup[i] = run();
      });
    },
  };
  const capture = (type, props) => {
    elements.push({ type, ...props });
    return props.children;
  };
  new Script(compiled.outputText).runInNewContext({
    exports, AbortController, queueMicrotask, window: Object.assign(new EventTarget(), { scrollTo() {} }), ...locals,
    require(name) {
      if (name === "react") return hooks;
      if (name === "react/jsx-runtime") return { jsx: capture, jsxs: capture };
      if (name.endsWith(".css")) return { default: {} };
      return mocks[name] ?? new Proxy({}, { get: (_, key) => key });
    },
  });
  t.after(() => cleanup.forEach(stop => stop?.()));
  return (props = {}) => {
    idx = 0;
    elements.length = 0;
    const contents = exports[component](props);
    effects.splice(0).forEach(run => run());
    const text = [contents].flat(Infinity).filter(x => typeof x === "string").join(" ");
    return { text, elements, buttons: elements.filter(e => e.type === "button") };
  };
}

test("typing is the only prompt while availability is unknown, off or unreachable", async t => {
  for (const voiceOptions of [async () => null, async () => { throw Error("offline"); }]) {
    const render = mount(t, "SpillVoice", { "@/lib/spill-voice-client": { voiceOptions } });
    const first = render();
    await tick();
    for (const view of [first, render()]) {
      assert.match(view.text, /Type whatever comes to mind/);
      assert.doesNotMatch(view.text, /talk|voice|microphone|minutes|call|sample/i);
      assert.equal(view.buttons.length, 0);
    }
  }
});

test("live wording needs a working relay, and edits during a call leave the conversation intact", async t => {
  let done, canceled = 0;
  const render = mount(t, "SpillVoice", { "@/lib/spill-voice-client": {
    voiceOptions: async () => ({ mode: "paid" }),
    beginVoice(_options, input, events) {
      assert.match(input.master, /^Current résumé/);
      done = events.done;
      return { cancel() { canceled++; } };
    },
  } });
  const props = { name: "Test", master: "Current résumé", job: "", onActive() {} };
  render(props);
  await tick();
  const live = render(props);
  assert.match(live.text, /You’ve done more than you remember\. Talk for ten minutes and it comes back\./);
  assert.match(live.text, /OpenAI receives your voice and résumé\./);
  live.buttons[0].onClick();
  assert.match(render({ ...props, master: "New review" }).text, /Hang up/);
  assert.equal(canceled, 0);
  done("", "Couldn’t connect.", true);
  const offline = render(props);
  assert.equal(offline.buttons.length, 0);
  assert.match(offline.text, /Type whatever/);
  assert.doesNotMatch(offline.text, /Talk for ten/);
});

test("local playback is clearly a sample", async t => {
  const render = mount(t, "SpillVoice", { "@/lib/spill-voice-client": {
    voiceOptions: async () => ({ mode: "sample" }),
  } });
  render();
  await tick();
  const { text } = render();
  assert.match(text, /microphone stays off.*Play sample/);
  assert.doesNotMatch(text, /Talk for ten|Talk to Spill It/);
});

test("review retains original notes and offers comparison only when details were omitted", async t => {
  for (const omitted of [undefined, 0, 7]) {
    const notes = "I helped a team.\nI don’t remember the number.";
    const draft = { step: "spill", notes, lines: [], role: "A title only", before: { summary: "Stale" },
      master: { summary: "Current", experience: [{ id: "one", role: "Assistant", company: "Example" }] } };
    const lines = [{ id: "s1", roleId: "one", line: "Helped a team." }];
    let saved;
    const render = mount(t, "OnePath", {
      "@/lib/path-state": { empty: {}, openPath: async () => ({ session: {}, draft }), safeSave: (_, d) => { saved = d; } },
      "@/lib/cv-renderer": { masterResumeToMarkdown: master => master.summary },
    }, { fetch: async path => {
      assert.equal(path, "/api/spill-notes");
      return Response.json({ lines, omitted });
    } });
    render();
    await tick();
    const spill = render();
    const voice = spill.elements.find(e => e.type === "SpillVoice");
    assert.equal(voice.master, "Current");
    assert.equal(voice.job, "");
    spill.buttons.find(b => String(b.children).includes("Review my résumé")).onClick();
    await tick();
    const review = render();
    assert.equal(saved.step, "review");
    assert.equal(saved.notes, notes);
    assert.deepEqual(saved.lines, lines);
    assert.equal(review.text.includes("couldn’t verify"), !!omitted);
    assert.equal(review.text.includes(notes), !!omitted);
    assert.doesNotMatch(review.text, /7|blank to fill/);
  }
});

test("the greeting offers one choice and the prompt accepts corrections without promising blanks or drafts", async () => {
  const instructions = await voiceInstructions("Test", "Helped 12 coworkers.", "");
  assert.match(instructions, /Solid, a guess, or a blank/);
  assert.match(instructions, /one gentle nudge.*Then wait/);
  assert.match(instructions, /check the current résumé.*Never argue/);
  assert.match(instructions, /No posting selected/);
  assert.doesNotMatch(instructions, /finished résumé bullets|bullets are coming up|you get a blank/i);
  for (const hasJob of [false, true]) {
    const messages = [];
    const socket = () => Object.assign(new EventEmitter(), { readyState: 1, send() {}, close() {}, terminate() {} });
    const upstream = socket();
    upstream.send = data => messages.push(JSON.parse(data));
    const event = type => upstream.emit("message", JSON.stringify({ type }));
    startCall({ client: socket(), connect: () => upstream, instructions, hasJob, finalize() {} });
    upstream.emit("open");
    event("session.started");
    const greeting = messages.at(-1).content;
    event("session.closed");
    assert.match(greeting, /I’m an AI.*talking brings it back.*review your notes/);
    assert.equal(greeting.match(/\?/g).length, 1);
    assert.equal(greeting.includes("what this job asks for"), hasJob);
    assert.doesNotMatch(greeting, /blank|saved|become bullets|I see.*gaps/i);
  }
});

for (const omitted of [0, 1]) test(`replacement Undo restores saved roles and typed notes (${omitted} omissions)`, async t => {
  const typedNotes = omitted ? "Repaired pumps. Count uncertain." : "Repaired pumps.";
  const prior = { fullName: "Taylor", headline: "Engineer", location: "Dover",
    experience: [{ id: "one", role: "Lead", company: "Harbor", bullets: ["Managed repairs."] },
      { id: "two", role: "Engineer", company: "Mill", bullets: ["Built tools."] }] };
  const upload = { ...prior, experience: [{ id: "one", role: "Assistant", company: "Depot", bullets: [] }] };
  const session = { approvedMaster: prior, board: [], jobs: [] };
  const draft = { step: "spill", notes: "", lines: [], master: prior };
  const saved = [];
  let latest;
  const prompts = [];
  const render = mount(t, "OnePath", {
    "@/lib/path-state": {
      empty: { lines: [], notes: "" }, openPath: async () => ({ session, draft }),
      safeSave: (_, d) => { latest = d; },
      saveApproved: async (s, master, text, undo, pending, replacement) => {
        saved.push({ master, text, undo, pending, replacement });
        s.approvedMaster = master;
      },
    },
    "@/lib/ai-input": { validMaster: () => true },
    "@/lib/cv-renderer": { masterResumeToMarkdown: m => m.headline },
    "@/lib/path-master": { readMaster: () => upload },
    "@/lib/spill-notes": {
      addNotes: (master, lines) => ({ ...master, confirmedFacts: lines }),
      undoNotes: (_, { before }) => before,
    },
  }, {
    AbortSignal,
    window: Object.assign(new EventTarget(), { scrollTo() {}, confirm(text) { prompts.push(text); return prompts.length > 1; } }),
    document: { getElementById: () => ({ value: "Another résumé" }) },
    fetch: async path => {
      if (path === "/api/edit-upload") return Response.json({ master: upload, ask: [], checks: [], unplaced: [] });
      assert.equal(path, "/api/spill-notes");
      return Response.json({ lines: [{ id: "n", roleId: "one", line: "Repaired pumps." }], omitted });
    },
  });
  async function click(label) {
    const button = render().buttons.find(b => String(b.children).includes(label));
    assert.ok(button, label);
    button.onClick();
    await tick();
  }
  async function replace() {
    await click("Change file");
    await click("Use this text");
    render().elements.find(e => e.id === "notes").onChange({ target: { value: typedNotes } });
    await click("Review my résumé");
    const review = render();
    assert.match(review.text, /Replace your saved résumé/);
    assert.doesNotMatch(review.text, /All good/);
  }
  render();
  await tick();
  await replace();
  await click("Keep saved résumé");
  render();
  assert.deepEqual(latest.master, prior);
  assert.equal(saved.length, 0);
  await replace();
  await click("Replace saved résumé");
  render();
  assert.equal(latest.original, prior);
  assert.equal(saved[0].master.experience[0].company, "Depot");
  assert.equal(saved[0].pending, omitted ? typedNotes : "");
  assert.equal(latest.undoNotesText, typedNotes);
  assert.equal(saved[0].replacement.step, "review");
  assert.equal(saved[0].replacement.notes, typedNotes);
  render().buttons.find(b => b.children === "Update résumé").onClick({currentTarget: {closest: () => ({})}});
  assert.match(prompts[0], /removes Undo/);
  assert.equal(latest.original,prior);
  await click("Undo");
  render();
  assert.equal(saved[1].undo, true);
  assert.equal(saved[1].master, prior);
  assert.equal(latest.master, prior);
  assert.equal(latest.lines.length, 0);
  assert.equal(render().elements.find(e => e.id === "notes").value, typedNotes);
  assert.equal(latest.undoNotesText, undefined);
  await replace();
  await click("Replace saved résumé");
  render().buttons.find(b => b.children === "Update résumé").onClick({currentTarget: {closest: () => ({})}});
  render();
  assert.equal(prompts.length,2);
  assert.equal(latest.step,"spill");
  assert.equal(latest.original,undefined);
  assert.equal(latest.replaced,undefined);
  assert.equal(latest.master.experience[0].company,"Depot");
});
