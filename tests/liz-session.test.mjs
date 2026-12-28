import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import ts from "typescript";
import * as company from "../src/lib/company-brief.ts";
import * as recruiter from "../src/lib/recruiter-guidance.ts";
import * as interview from "../src/lib/liz-session.ts";

const start = (id, source) => ({ event_type: "output.transcript.start", transcript_id: id, source });
const delta = (id, text, transcription_type = "final") => ({
  event_type: "output.transcript.delta", transcript_id: id, text, transcription_type,
});
const stop = id => ({ event_type: "output.transcript.stop", transcript_id: id });
const example = [
  start("1", "user"), start("2", "model"), delta("1", "Managed 50.", "interim"),
  delta("2", "Did you manage fifty?"), stop("2"), delta("1", "I trained "),
  delta("1", "15."), stop("1"), stop("1"), delta("1", "and managed them."), stop("1"),
];

test("speech fragments follow their speaker and only complete answers reach review", () => {
  const turns = example.map(interview.createSpeechReader()).filter(Boolean);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].source, "model");
  assert.deepEqual(interview.answersForReview(turns).map(t => t.text), ["I trained 15."]);
});

test("a stopped guess, ambiguous speaker, missing ID or interrupted turn supplies no answer", () => {
  const read = interview.createSpeechReader();
  for (const events of [
    [start("a", "user"), delta("a", "50", "interim"), stop("a")],
    [start("b", "other"), delta("b", "50"), stop("b")],
    [start("c", "user"), { ...delta("c", "50"), source: "model" }, stop("c")],
    [start("", "user"), delta("", "50"), stop("")],
    [start("d", "user"), delta("d", "50")],
    [start("e", "user"), delta("e", "50", "unknown"), stop("e")],
    [delta("f", "50"), stop("f")],
    [start("g", "user"), start("g", "model"), delta("g", "50"), stop("g")],
    [start("h", "user"), delta("h", "50"), delta("h", "Actually, 15", "interim"), stop("h")],
  ]) assert.deepEqual(events.map(read).filter(Boolean), []);
});

test("an aborted permission request always releases all microphone tracks", async () => {
  for (const late of [true, false]) {
    const call = new AbortController();
    let stops = 0;
    const tracks = [1, 2].map(() => ({ stop() { stops++; } }));
    const stream = { getTracks: () => tracks };
    const result = interview.openMicrophone(call.signal, async () => stream);
    if (late) call.abort();
    assert.equal(await result, late ? undefined : stream);
    call.abort();
    assert.equal(stops, 2);
    await interview.openMicrophone(call.signal, () => assert.fail("already closed"));
  }
});

test("a closed transport is detached if cancellation fails", async () => {
  let detached = 0;
  interview.disconnectVoice({ async cancel() { throw Error(); }, detach() { detached++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(detached, 1);
});

// Run the component's click handlers in isolation. No browser, mic or server.
test("end and review keeps only answers from this call and releases audio immediately", async () => {
  const source = readFileSync(new URL("../src/components/NebulaVoiceInterview.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } });
  const slots = [], elements = [], requests = [], sent = [];
  let cursor, stopped = 0, cancelled = 0;
  const hooks = {
    useRef: initial => slots[cursor++] ??= { current: initial },
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useEffect() {},
    useState(init) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = init;
      return [slots[i], v => { slots[i] = typeof v === "function" ? v(slots[i]) : v; }];
    },
  };
  let finish;
  const hold = new Promise(resolve => { finish = resolve; });
  const session = {
    async send(payload) { sent.push(payload); },
    async cancel() { cancelled++; finish(); },
    async *receive() { yield* example; await hold; yield* example; },
  };
  const provider = {
    GoogleGenAI: class { interactions = { connect: async () => session }; },
    InteractionWebRTCTransport: class {},
  };
  const exports = {};
  function capture(type, props) {
    if (typeof type === "function") return type(props);
    elements.push({ type, ...props });
  }
  new Script(outputText).runInNewContext({
    exports, AbortController,
    navigator: { mediaDevices: { getUserMedia: async () => ({
      getTracks: () => [{ stop() { stopped++; } }],
    }) } },
    window: { clearTimeout, AudioContext: class {
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return {}; }
      async close() {}
    } },
    fetch: async (_, { body }) => {
      requests.push(JSON.parse(body));
      return { ok: true, json: async () => ({ interactionId: "demo", authToken: "demo" }) };
    },
    require(path) {
      if (path === "react") return hooks;
      if (path === "react/jsx-runtime") return { jsx: capture, jsxs: capture };
      if (path === "lucide-react") return {};
      if (path === "@google/genai") return provider;
      if (path === "@/lib/company-brief") return company;
      if (path === "@/lib/recruiter-guidance") return recruiter;
      if (path === "@/lib/liz-session") return interview;
      assert.fail(path);
    },
  });
  function render() {
    cursor = elements.length = 0;
    exports.NebulaVoiceInterview({
      open: true, aiSettings: { mode: "demo" }, activeRoom: "board",
      activeScreenLabel: "Resume", activeScreenContext: "", rawResumeText: "",
      memory: [{ source: "user", text: "private prior conversation" }],
      onCompleteTranscript: assert.fail, onAppendMemory: assert.fail,
    });
  }
  render();
  elements.find(el => el.className?.startsWith("group flex")).onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].recentHistory, undefined);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].content[0].text.startsWith(recruiter.coachingBrief("board")));
  assert.doesNotMatch(JSON.stringify(requests), /Coaching guidance|ukg\.com|recruiter-guidance/);
  render();
  elements.find(el => el.onClick?.name === "reviewAnswers").onClick();
  assert.equal(stopped, 1);
  assert.equal(cancelled, 1);
  await new Promise(resolve => setImmediate(resolve));
  render();
  assert.deepEqual(elements.filter(el => el.type === "textarea").map(el => el.defaultValue), ["I trained 15."]);
});
