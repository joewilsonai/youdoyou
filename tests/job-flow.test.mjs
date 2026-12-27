import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { PREVIEW_DEMOS } from "../src/lib/preview-demos.ts";
import { confirmFacts } from "../src/lib/confirm-facts.ts";
import { reviewResumeClaims } from "../src/lib/resume-evidence.ts";

// Exercise the real screens without a dev server or any account.
const components = new URL("../src/components/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/components/")) specifier = new URL(specifier.slice(13), components).href;
    if (context.parentURL?.startsWith(components.href) && /^(?:\.|file:)/.test(specifier) &&
        existsSync(new URL(specifier + ".tsx", context.parentURL))) {
      return next(specifier + ".tsx", context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith("/JobFlow.css")) return { format: "module", source: "", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      fileName: url,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { master, workspaces: [sample] } = PREVIEW_DEMOS.clinic;
const workspace = { ...sample, isDemo: false, job: { ...sample.job, url: "https://careers.example.org/jobs/111" } };
async function render(name, job = workspace, extra = {}) {
  const mod = await import(new URL(name + ".tsx", components));
  return renderToStaticMarkup(createElement(mod[name], {
    workspace: job, master, template: "modern", onSaveLiveEditToMaster() {}, onUpdateTailored() {}, ...extra,
  }));
}

test("the opening question keeps supporting detail and all the job evidence behind the explanation", async () => {
  const html = await render("ScorecardTab", { ...workspace, resumePending: true });
  const opening = html.split('id="score-detail"')[0];
  for (const phrase of ["Should I apply?", "Strong fit.", "Make my resume", "Skip it", "Show me why"]) {
    assert.ok(opening.includes(phrase), phrase);
  }
  assert.ok(opening.includes(workspace.evaluation.blockC_gaps[0].gap));
  assert.match(html, /aria-expanded="false" aria-controls="score-detail"/);
  assert.doesNotMatch(opening, /Block [A-H]|Delta Rescore|Verified|Send it/);
  const details = html.slice(opening.length);
  for (const axis of workspace.evaluation.axes) assert.ok(details.includes(axis.note), axis.label);
  for (const match of workspace.evaluation.blockB_matches) assert.ok(details.includes(match.evidenceQuote));
  assert.ok(details.includes(workspace.job.salaryRange));
});

test("job fit uses a verdict and evidence, including prior scores and the extra drafts gate", async () => {
  const lower = {
    ...workspace, previousOverallScore: 4.8,
    evaluation: { ...workspace.evaluation, overallScore: 2.9, verdict: "stretch", applyThresholdMet: false },
  };
  const html = await render("ScorecardTab", lower);
  const visible = html.replace(/<[^>]*>/g, " ");
  assert.match(visible, /It’s a stretch/);
  assert.doesNotMatch(html, /<meter|Previous score|out of 5|\d\s*\/\s*5\b/);
  assert.doesNotMatch(visible, /2\.9|4\.8/);
  const prep = (await render("ApplyPrepTab", lower)).replace(/<[^>]*>/g, " ");
  assert.match(prep, /Show drafts anyway/);
  assert.doesNotMatch(prep, /2\.9|3\.3|out of 5/);
  const closed = { ...workspace, job: { ...workspace.job, livenessStatus: "closed" } };
  assert.match(await render("ScorecardTab", closed), /Likely closed/);
  const risk = { ...workspace.evaluation.blockG_legitimacy, trustLevel: "high_risk" };
  assert.match(await render("ScorecardTab", {
    ...workspace, evaluation: { ...workspace.evaluation, blockG_legitimacy: risk },
  }), /Check the employer first/);
});

test("the tracker hides fit numbers in its average, badges, imports and old activity labels", async () => {
  const old = {
    ...workspace, trackerStatus: "applied",
    statusHistory: [{ id: "legacy", type: "rescored", timestamp: workspace.updatedAt,
      label: "Updated score 2.9 → 4.5/5 (+1.6)", detail: "The new fit estimate is 4.5 out of 5." }],
  };
  const imported = { ...workspace, id: "import", imported: { score: null, statusText: "New" } };
  const html = await render("TrackerTab", workspace, { workspaces: [old, imported] });
  const text = html.replace(/<[^>]*>/g, " ");
  assert.match(text, /Average fit\s+Strong fit/);
  assert.match(text, /Updated job fit/);
  assert.match(text, /Unscored/);
  assert.doesNotMatch(text, /4\.5|2\.9|out of 5|\d\s*\/\s*5\b/);
  assert.match(await render("ImportedJobPanel", imported), /Unscored/);
  const journal = (await render("JobRelationshipJournal", old)).replace(/<[^>]*>/g, " ");
  assert.match(journal, /Updated job fit/);
  assert.doesNotMatch(journal, /4\.5|2\.9|out of 5/);
  assert.equal(old.statusHistory[0].label, "Updated score 2.9 → 4.5/5 (+1.6)");
});

test("the reader contains all source sections and original wording, with no export before review", async () => {
  const { master: tech, workspaces: [job] } = PREVIEW_DEMOS.tech;
  const review = await render("TailorDiffTab", job, { master: tech });
  for (const text of ["Is this all true?", "Yes, it", "Add something you forgot", "Edit resume", "Original",
    "Why", tech.fullName, tech.email, tech.education[0].school, tech.certifications[0], tech.projects[0].name]) {
    assert.ok(review.includes(text), text);
  }
  assert.ok(review.includes(job.tailored.diffs[0].reason));
  assert.doesNotMatch(review, /Download Word|Download PDF|Open the application/);
});

test("unsupported text shows an inline choice and keeps every file and application action out of reach", async () => {
  const tailored = { ...sample.tailored, summary: "Advised Fortune 500 executives." };
  const job = { ...workspace, tailored };
  const review = await render("TailorDiffTab", job);
  assert.match(review, /<mark[^>]*>Advised Fortune 500 executives\.<\/mark>/);
  assert.match(review, /true, keep it/);
  assert.match(review, /Take it out/);
  assert.match(review, /<button[^>]*disabled[^>]*>Yes, it/);
  for (const unsafe of [job, { ...workspace, resumePending: true }]) {
    const send = await render("ApplyPrepTab", unsafe);
    assert.doesNotMatch(send, /Download|Open the application|Cover letter|careers\.example/);
  }
});

test("send is manual, links to the right host and exposes both downloads and the full letter", async () => {
  const send = await render("ApplyPrepTab");
  for (const text of ["Send it.", "You press submit", "Word", "PDF", "Cover letter", "Copy", "Open the application",
    workspace.job.url, "LinkedIn", "application checklist", "Interview", "Download .zip"]) {
    assert.ok(send.includes(text), text);
  }
  const bad = await render("ApplyPrepTab", { ...workspace, job: {
    ...workspace.job, url: "javascript:alert(1)", directApplyUrl: "https://redirect.example.org/redirect/to",
  } });
  assert.doesNotMatch(bad, /href="(?:javascript:|https:\/\/redirect\.example\.org)/);
  const demo = await render("ApplyPrepTab", sample);
  assert.doesNotMatch(demo, /Open the application/);
  assert.match(demo, /practice|fictional/);
});

test("adding a forgotten fact is tied to exactly the selected role, never the other edits", async () => {
  const { forgottenFact } = await import("../src/components/resume-review.ts");
  const draft = { ...workspace.tailored, summary: "Other unconfirmed edits" };
  const role = draft.experience[1];
  const text = "Built a triage checklist for the evening team.";
  const addition = forgottenFact(master, draft, role.id, text);
  assert.ok(addition && !addition.error);
  assert.equal(addition.option.roleId, role.id);
  const next = confirmFacts(master, addition.draft, [addition.option.key]);
  assert.equal(next.summary, master.summary);
  assert.deepEqual(next.experience[0], master.experience[0]);
  assert.equal(next.experience[1].bullets.at(-1), text);
  assert.equal(next.confirmedFacts.at(-1).source, "user");
  assert.deepEqual(reviewResumeClaims(next, addition.draft).map(x => x.term), [draft.summary]);
  assert.ok(forgottenFact(next, addition.draft, role.id, text).error);
  assert.ok(forgottenFact(master, draft, "stale", text).error);
  assert.ok(forgottenFact(master, draft, role.id, "  ").error);
});

test("only the truth check advances, and changing jobs always resets the step", () => {
  const source = readFileSync(new URL("YouDoYouStudio.tsx", components), "utf8");
  assert.equal(source.match(/setJobStage\("apply"\)/g)?.length, 1);
  assert.match(source, /onGoTailor=\{\(\) => void makeResume\(activeWorkspace\)\}/);
  assert.match(source, /activeFlaggedCount === 0 && !activeWorkspace\.resumePending/);
  assert.doesNotMatch(source, /setJobStage\(st\.id\)|onClick=\{\(\) => setActiveId\(ws\.id\)\}/);
});

// Render each function with React's own hook dispatcher and retain its elements
// so the callbacks can be exercised with no browser or network dependencies.
function output(Component, props) {
  let tree;
  function Probe() {
    tree = Component(props);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return tree;
}

function elements(element) {
  if (Array.isArray(element)) return element.flatMap(elements);
  return element?.props ? [element, ...elements(element.props.children)] : [];
}

test("inline review handles the same unconfirmed sentence independently under two employers", async () => {
  const { TailorDiffTab } = await import("../src/components/TailorDiffTab.tsx");
  const { ResumeReader } = await import("../src/components/ResumeReader.tsx");
  const text = "Coordinated Monday scheduling.";
  const draft = { ...workspace.tailored, experience: workspace.tailored.experience.map(role => ({
    ...role, bullets: [...role.bullets, text],
  })) };
  const sent = [];
  const updated = [];
  let advanced = false;
  const screen = output(TailorDiffTab, {
    workspace: { ...workspace, tailored: draft }, master, template: "modern",
    onUpdateTailored: next => updated.push(next), onSaveLiveEditToMaster: payload => sent.push(payload),
    onGoApply() { advanced = true; },
  });
  const reader = elements(screen).find(el => el.type === ResumeReader);
  const questions = elements(output(ResumeReader, reader.props)).filter(el => el.props.entry?.text === text);
  assert.equal(questions.length, 2);
  const button = (node, label) => elements(node).find(el => el.type === "button" && el.props.children === label);
  const choices = questions.map(q => output(q.type, q.props));
  button(choices[1], "It’s true, keep it").props.onClick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].expId, draft.experience[1].id);
  assert.equal(sent[0].role, draft.experience[1].role);
  assert.equal(sent[0].company, draft.experience[1].company);
  assert.equal(sent[0].text, text);
  assert.equal(sent[0].tailored, draft);
  button(choices[0], "Take it out").props.onClick();
  assert.equal(updated.length, 1);
  assert.equal(updated[0].experience[0].bullets.includes(text), false);
  assert.equal(updated[0].experience[1].bullets.includes(text), true);
  const next = elements(screen).find(el => el.props["aria-describedby"] === "review-status");
  assert.equal(next.props.disabled, true);
  next.props.onClick();
  assert.equal(advanced, false);
});

test("role and school changes cannot be saved as skills or opened for submission", async () => {
  const tailored = structuredClone(sample.tailored);
  tailored.experience[0].company = "New employer";
  tailored.education = [{ degree: "New degree", school: "New school", year: "2002" }];
  const job = { ...workspace, tailored };
  const html = await render("TailorDiffTab", job);
  assert.match(html, /Restore original role/);
  assert.match(html, /Use master details/);
  assert.doesNotMatch(html, /true, keep it/);
  assert.doesNotMatch(await render("ApplyPrepTab", job), /Download|Open the application/);
});

test("a low score already marked skipped still offers a way to move on", async () => {
  const html = await render("ScorecardTab", {
    ...workspace, trackerStatus: "skipped", resumePending: true,
    evaluation: { ...workspace.evaluation, overallScore: 2, verdict: "skip" },
  });
  assert.match(html, /<button(?![^>]*disabled)[^>]*>Skip it<\/button>/);
});

// Let React rerender each time a control updates the form's local state.
function interact(Component, props, ...steps) {
  let last;
  function Probe() {
    last = elements(Component(props));
    steps.shift()?.(last);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  assert.equal(steps.length, 0);
  return last;
}

test("the walkthrough’s fit step shows the job evidence without a numeric rating", async () => {
  const { ExtensionTour } = await import("../src/components/ExtensionTour.tsx");
  const nodes = interact(ExtensionTour, {}, first => {
    first.find(n => n.type === "button" && n.props.children.includes("Check fit")).props.onClick();
  });
  const sampleStep = nodes.find(n => n.props.demoId === "clinic");
  const text = renderToStaticMarkup(sampleStep).replace(/<[^>]*>/g, " ");
  assert.match(text, /Strong fit/);
  assert.match(text, /What fits/);
  assert.doesNotMatch(text, /4\.5|\/ 5\.0/);
});

test("Add it restores a missing master line in place, with no second confirmation or duplicate", async () => {
  const { TailorDiffTab } = await import("../src/components/TailorDiffTab.tsx");
  const draft = structuredClone(sample.tailored);
  const text = draft.experience[0].bullets.pop();
  const updates = [];
  const props = {
    master, workspace: { ...workspace, tailored: draft }, template: "modern",
    onUpdateTailored: d => updates.push(d), onEditMaster: () => assert.fail("left the review"),
    onSaveLiveEditToMaster: () => assert.fail("already in master"),
  };
  function submit(value, props) {
    return interact(TailorDiffTab, props,
      nodes => nodes.find(n => n.props.id === "forgot").props.onChange({ target: { value } }),
      nodes => nodes.find(n => n.props.className === "flow-forgot").props.onSubmit({ preventDefault() {} }),
    );
  }
  const restored = submit(text.toUpperCase(), props);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].experience[0].bullets.at(-1), text);
  assert.deepEqual(reviewResumeClaims(master, updates[0]), []);
  assert.equal(restored.find(n => n.props.id === "forgot").props.value, "");
  const duplicate = submit(text, { ...props, workspace: { ...workspace, tailored: updates[0] } });
  assert.equal(updates.length, 1);
  assert.equal(duplicate.find(n => n.props.id === "forgot").props.value, "");
  assert.equal(duplicate.find(n => n.props.className === "flow-primary").props.disabled, false);
});

test("canceling an addition leaves both resumes and any unrelated checks untouched", async () => {
  const { TailorDiffTab } = await import("../src/components/TailorDiffTab.tsx");
  for (const flagged of [false, true]) {
    const draft = structuredClone(sample.tailored);
    if (flagged) draft.summary = "An open question.";
    const before = structuredClone(draft);
    const nodes = interact(TailorDiffTab, {
      master, workspace: { ...workspace, tailored: draft }, template: "modern",
      onUpdateTailored: () => assert.fail("changed the draft"),
      onSaveLiveEditToMaster: () => assert.fail("changed master"),
    },
    list => list.find(n => n.props.id === "forgot").props.onChange({ target: { value: "Unfinished example" } }),
    list => {
      assert.ok(list.find(n => n.props.className === "flow-primary").props.disabled);
      list.find(n => n.props.children === "Cancel addition").props.onClick();
    });
    assert.equal(nodes.find(n => n.props.id === "forgot").props.value, "");
    assert.equal(nodes.find(n => n.props.className === "flow-primary").props.disabled, flagged);
    assert.deepEqual(draft, before);
  }
});

test("Add bullet opens an empty editor without saving empty evidence or showing a mismatch", async () => {
  const { ResumeReader } = await import("../src/components/ResumeReader.tsx");
  const updates = [];
  const draft = sample.tailored;
  const props = { master, draft, pending: [], flags: [], editing: true, update: d => updates.push(d) };
  const list = interact(ResumeReader, props,
    nodes => nodes.find(n => n.type === "button" && n.props.children?.includes?.(" Add bullet")).props.onClick(),
  );
  assert.equal(updates.length, 0);
  const row = list.find(n => n.type === "textarea" && n.props.value === "");
  assert.ok(row);
  assert.equal(row.props["aria-invalid"], false);
  row.props.onChange({ target: { value: "Completed triage training." } });
  assert.equal(updates.length, 1);
  const html = await render("TailorDiffTab", { ...workspace, tailored: updates[0] });
  assert.match(html, /true, keep it/);
  assert.match(html, /<button[^>]*disabled[^>]*>Yes, it/);
});

test("clearing an existing row offers cleanup and cannot bypass an unrelated review", async () => {
  const { TailorDiffTab } = await import("../src/components/TailorDiffTab.tsx");
  const draft = structuredClone(sample.tailored);
  draft.experience[0].bullets.push("  ");
  draft.summary = "Another claim to review.";
  const html = await render("TailorDiffTab", { ...workspace, tailored: draft });
  assert.doesNotMatch(html, /This doesn’t match your master resume/);
  assert.match(html, /Remove empty bullets/);
  const updated = [];
  const screen = output(TailorDiffTab, {
    master, workspace: { ...workspace, tailored: draft }, template: "modern",
    onUpdateTailored: d => updated.push(d),
    onSaveLiveEditToMaster: () => assert.fail("unexpected confirmation"),
  });
  elements(screen).find(n => n.props.children === "Remove empty bullets").props.onClick();
  assert.deepEqual(updated[0].experience, sample.tailored.experience);
  assert.deepEqual(reviewResumeClaims(master, updated[0]).map(item => item.term), [draft.summary]);
});

test("Fit distinguishes an existing draft from a resume that still needs making", async () => {
  const created = await render("ScorecardTab", { ...workspace, resumePending: false });
  assert.match(created, /Open my resume/);
  assert.doesNotMatch(created, /Make my resume/);
  assert.match(await render("ScorecardTab", { ...workspace, resumePending: true }), /Make my resume/);
});

test("the current role includes dates in a wrapping label alongside the native picker", async () => {
  const html = await render("TailorDiffTab");
  const exp = workspace.tailored.experience[0];
  const label = html.match(/class="flow-selection"[^>]*>([^<]+)/)?.[1] ?? "";
  for (const text of [exp.role, exp.company, exp.dates, exp.location]) assert.ok(label.includes(text), text);
  assert.match(html, /<select[^>]*aria-label="Where to save this fact"/);
});

test("adding a posting is distinct from work history and success messages stay in the page", () => {
  const source = readFileSync(new URL("YouDoYouStudio.tsx", components), "utf8");
  assert.match(source, /Add posting/);
  assert.match(source, /role="status" className="flow-success"/);
  assert.match(source, /toast\?\.kind === "error" && !signOutStep/);
  assert.match(source, /className="flow-selection"[^]*?activeWorkspace\.job\.title/);
});

test("a required letter has separate file and text options, and the no-letter choice removes them", async () => {
  const form = await render("ApplyPrepTab",{...sample,letterField:"upload"});
  for (const text of ["Upload required", "Download cover letter as Word", "Download cover letter as PDF","Copy cover letter", "characters"]) assert.ok(form.includes(text),text);
  const skip = await render("ApplyPrepTab",{...sample,letterField:"none"});
  assert.doesNotMatch(skip,/Download cover letter|Copy cover letter|Read letter/);
  assert.match(skip,/Download Word/);
});

test("company sources are attributed and separate from applicant material through the three steps", async () => {
  const excerpt="We provide safety training to everyone in the clinic.";
  const job = {...workspace,companyPage:{company:workspace.job.company,url:"https://sample.example.com/about",
    checkedAt:"2026-12-26T02:30:00Z",excerpts:[excerpt]}};
  const entry = await render("ScorecardTab",job,{onCompanyPage(){}});
  assert.match(entry,/Read company page/);
  assert.match(entry,/sample\.example\.com/);
  assert.ok(entry.includes(excerpt));
  const review = await render("TailorDiffTab",job);
  assert.match(review,/Compare your experience/);
  const ready = await render("ApplyPrepTab",job);
  assert.ok(ready.includes(excerpt));
  assert.match(ready,/Ask the team/);
  assert.doesNotMatch(await render("ScorecardTab",sample),/Read company page/);
});

test("letter review is an explicit action with cost and scope visible, and samples stay local", async () => {
  const hosted = {mode:"free_hosted",provider:"openrouter"};
  const screen = await render("ApplyPrepTab",workspace,{aiSettings:hosted});
  assert.match(screen,/Review my sentence with AI/);
  assert.match(screen,/Uses one AI run/);
  assert.match(screen,/your sentence, job title and company/);
  const own = await render("ApplyPrepTab",workspace,{aiSettings:{mode:"byok",provider:"openai"}});
  assert.match(own,/Uses your API key/);
  assert.doesNotMatch(own,/Uses one AI run/);
  const example = await render("ApplyPrepTab",sample,{aiSettings:hosted});
  assert.match(example,/This sample uses no AI/);
  assert.doesNotMatch(example,/Review my sentence with AI/);
  const withheld = await render("ApplyPrepTab",{...workspace,letterField:"own"},{aiSettings:hosted});
  assert.doesNotMatch(withheld,/Review my sentence with AI|Check wording|Download cover letter|letter-reason/);
});
