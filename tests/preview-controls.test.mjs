import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { Script } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { DEMO_MASTER_RESUME as master, DEMO_WORKSPACES } from "../src/lib/demo-data.ts";

// The app uses TSX; compile the components in memory with the project's compiler.
const components = new URL("../src/components/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(components.href) && specifier.startsWith("./") &&
      existsSync(new URL(specifier + ".tsx", context.parentURL))) {
      return next(specifier + ".tsx", context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      fileName: url,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
      },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const workspace = DEMO_WORKSPACES[0];
const featureCopy = /sidekick|chrome extension|linkedin clipper|\bLiz\b|voice notes|chrome:\/\/extensions|clipper\.zip/i;
const props = { open: true, master, workspace, aiSettings: { mode: "demo" } };

async function render(name, extra) {
  const loaded = await import(new URL(name + ".tsx", components));
  const markup = renderToStaticMarkup(createElement(loaded[name], { ...props, ...extra }));
  assert.equal(markup.match(featureCopy)?.[0], undefined, name + " should show preview features only");
  return markup;
}

test("saved jobs can still be imported from JSON", async () => {
  const markup = await render("LinkedInImportModal", { jobs: [] });
  assert.match(markup, /Import JSON/);
});
test("the inbox offers pasted messages and mail files", async () => {
  const markup = await render("InboxAgentModal", { workspaces: [], capturedMessages: [] });
  assert.match(markup, /\.eml/);
  assert.match(markup, /textarea/);
  assert.doesNotMatch(markup, /LinkedIn Captures|Inbox Agent|Pipeline|in-browser|prompt injection/i);
  assert.match(markup, /AI run/i);
  assert.match(markup, /Match messages/i);
});
test("work history opens first and notes remain one click away", async () => {
  const markup = await render("MasterResumeTab", { boardCards: [] });
  assert.match(markup, /aria-selected="true"[^>]*>[^]*?My résumé/i);
  assert.match(markup, /Notes board/i);
  assert.match(markup, /Work experience/i);
  assert.match(markup, /What recruiters look for/);
  assert.match(markup, /Britt Peeples/);
  assert.match(markup, /href="https:\/\/www\.aboutamazon\.com\/news\/workplace\/amazon-job-application-resume-writing-tips"/);
  assert.doesNotMatch(markup, /Jump &amp; add numbers|target: 60%/i);
  assert.doesNotMatch(markup, /Career Vault|YouDoYouCanvas|zero.fabrication|verified (history|skills|experience)|career-ops|highest.leverage/i);
  const notes = await render("BrainDumpCanvas", { cards: [] });
  assert.match(notes, /Add note/i);
  assert.doesNotMatch(notes, /auto-fetch|verified proof/i);
});
test("job tracker describes saving messages and following up without an agent", async () => {
  const markup = await render("TrackerTab", { workspaces: [], onOpenInboxAgent() {} });
  assert.match(markup, /Add messages/i);
  // An empty tracker has one empty state and no duplicate mobile/desktop lists.
  assert.doesNotMatch(markup, /<article|<table/);
  assert.match(markup, /No saved jobs/i);
  assert.doesNotMatch(markup, /Inbox Agent|in your Pipeline|Ingest recruiter/i);
});
test("account distinguishes clearing work from deleting the account", async () => {
  const markup = await render("AccountPrivacyModal", { user: { name:"Sample", email:"sample@example.test" } });
  assert.match(markup, /Download my data/i);
  assert.match(markup, /Clear saved work/i);
  assert.match(markup, /Delete account/i);
  assert.match(markup, /keep your account/i);
  assert.doesNotMatch(markup, /BYOK|Wipe|Hard-deletes|Vault|Wizard|AI Engine/i);
});
test("workspace reading copy stays at least 14px", () => {
  for (const name of ["OnboardingWizard", "MasterResumeTab", "BrainDumpCanvas", "AddJobHubModal", "JobSearchModal", "InboxAgentModal", "AccountPrivacyModal", "TrackerImportModal", "TrackerTab"]) {
    const source = readFileSync(new URL(name+".tsx", components), "utf8");
    assert.equal(source.match(/text-(?:xs\b|\[(?:\d|1[0-3])(?:\.\d+)?px\])/g)?.[0], undefined, name);
  }
});
test("application prep keeps manual controls", async () => {
  const markup = await render("ApplyPrepTab", { template: "classic" });
  assert.match(markup, /Copy/);
});
test("journal still accepts recruiter notes", async () => {
  const markup = await render("JobRelationshipJournal");
  assert.match(markup, /Log Email/);
});
test("the studio never offers to send an application packet or start a call", () => {
  const source = readFileSync(new URL("YouDoYouStudio.tsx", components), "utf8");
  // A legacy installation still needs the explicit sign-out reset.
  assert.doesNotMatch(source, /postToExtension\("YOUDOYOU_WEB_SET_APPLY_PACKET"/);
  assert.equal(source.match(/<NebulaVoiceInterview|onReviewWithLiz=|onLaunchVoice=|onSyncApplyPacket=|onSyncExtension=|LinkedIn Clipper/)?.[0], undefined);
});

test("saved job controls offer only public secure links and identify the job being deleted", async () => {
  const workspaces = [{...workspace, job: { ...workspace.job, url:"https://careers.example.com/job", directApplyUrl:"http://localhost:8080" }}];
  const results = await render("TrackerTab", { workspaces });
  assert.doesNotMatch(results, /localhost/);
  assert.match(results, /href="https:\/\/careers\.example\.com\/job"/);
  assert.match(results, /aria-label="Delete saved job /);
});

// Run event handlers with in-memory state and a fake provider, without a browser.
async function controls(name, props, requestAi) {
  const source = readFileSync(new URL(name + ".tsx", components), "utf8");
  const modules = new Map();
  for (const [, path] of source.matchAll(/from "(@\/lib\/[^"]+)"/g)) {
    modules.set(path, path.endsWith("/ai-request-client") ? { requestAi } : await import(path));
  }
  const slots = [], elements = [];
  let cursor;
  const hooks = {
    useState(init) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof init === "function" ? init() : init;
      return [slots[i], v => { slots[i] = typeof v === "function" ? v(slots[i]) : v; }];
    },
    useRef: initial => slots[cursor++] ??= { current: initial },
    useMemo: fn => fn(),
    useEffect() {},
  };
  const exports = {};
  const capture = (type, properties) => elements.push({ type, ...properties });
  new Script(ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText).runInNewContext({
    exports, window: { setTimeout() {}, clearTimeout() {}, confirm: () => false },
    require(path) {
      if (path === "react") return hooks;
      if (path === "react/jsx-runtime") return { jsx: capture, jsxs: capture };
      return modules.get(path) || {};
    },
  });
  return () => {
    cursor = 0;
    elements.length = 0;
    exports[name](props);
    return elements;
  };
}

test("saved coaching transcripts stay readable and removable on both boards, even with a project link", async () => {
  const cards = [
    { id: "prior", tag: "win", source: "voice_nebula", folded: true, text: "Coach suggested https://work.example.com" },
    { id: "voice-1730221000000", tag: "project", source: "user_note", text: "Candidate answer", linkUrl: "https://work.example.com/report" },
  ];
  const markup = await render("BrainDumpCanvas", { cards });
  assert.equal(markup.match(/Read only/g)?.length, 4);
  assert.equal(markup.match(/Coach suggested/g)?.length, 2);
  assert.equal(markup.match(/Candidate answer/g)?.length, 2);
  assert.equal(markup.match(/aria-label="Delete transcript card"/g)?.length, 4);
  assert.match(markup, /résumé or job scores/);
  assert.doesNotMatch(markup, /data-card-field|excerpt|Added ✓|New note<\/span>|>Win<\/span>/i);
  const updates = [];
  const ordinary = { id: "ordinary", tag: "win", text: "My own note", source: "user_note" };
  const board = await controls("BrainDumpCanvas", {
    cards: [...cards, ordinary],
    onChangeCards(next) { updates.push(next); },
  });
  const items = board();
  const transcripts = items.filter(item => item["aria-label"] === "Saved coaching transcript");
  assert.equal(transcripts.length, 4);
  assert.ok(transcripts.every(item => item.readOnly && !item.onChange));
  const edits = items.filter(item => item["data-card-field"] === "text");
  assert.equal(edits.length, 2);
  assert.ok(edits.every(item => item.value === ordinary.text));
  items.find(item => item["aria-label"] === "Delete transcript card").onClick();
  assert.deepEqual(updates[0], [cards[1], ordinary]);
});

test("pasting a link does not spend a run and declining the excerpt preserves the note", async () => {
  let runs = 0;
  const updates = [];
  const props = { cards: [], onChangeCards(cards) { updates.push(cards); } };
  const request = async () => { runs++; return Response.json({ ok: true, summary: "Page text" }); };
  const add = await controls("BrainDumpCanvas", props, request);
  const url = "https://work.example.com/project";
  add().find(c => c["aria-label"] === "New note").onChange({ target: { value: url } });
  add().find(c => c["aria-label"] === "New note").onKeyDown({ key: "Enter", preventDefault() {} });
  assert.equal(runs, 0);
  const edit = await controls("BrainDumpCanvas", { ...props, cards: updates[0] }, request);
  const controlsShown = edit();
  assert.equal(controlsShown.find(c => c["data-card-field"] === "link").onBlur, undefined);
  controlsShown.find(c => c.title?.includes("one AI run")).onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(runs, 1);
  assert.equal(updates.length, 1);
  assert.equal(updates[0][0].text, url);
});

test("editing a suggested line cannot move an achievement to the first or a renamed employer", async () => {
  const original = "Prepared expense reports.";
  const edited = "Prepared weekly expense reports.";
  const updates = [];
  const props = {
    master: { ...master,
      experience: ["One", "Two"].map(company => ({
        id: company, company, role: "Assistant", dates: "2023", bullets: [original],
      })),
      weakBulletTips: [{ original, role: "Assistant @ Two", question: "How often?" }],
    },
    boardCards: [],
    onChangeMaster(next) { updates.push(next); },
  };
  const render = await controls("MasterResumeTab", props);
  render().find(c => c["aria-label"] === "Updated résumé line").onChange({ target: { value: edited } });
  const save = () => render().find(c => c.type === "button" && c.children?.includes?.("Save this line")).onClick();
  props.master.experience[1].company = "Renamed";
  save();
  assert.equal(updates.length, 0);
  props.master.experience[1].company = "Two";
  save();
  assert.equal(updates.length, 1);
  assert.equal(updates[0].experience[0].bullets[0], original);
  assert.equal(updates[0].experience[1].bullets[0], edited);
});
