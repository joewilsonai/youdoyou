import {test} from "node:test";
import assert from "node:assert/strict";
import {assess, evidenceForJob} from "../src/lib/resume-tailor.ts";
import {assessResumeEvidence, canvasPatch, restoreOpening} from "../src/lib/resume-evidence.ts";
import {writingOptions} from "../src/lib/resume-writing.ts";
import {DEMO_MASTER_RESUME} from "../src/lib/demo-data.ts";

const bullets = ["was in charge of the front desk and did alot of the scheduling", "Responsible for billing and other duties as assigned",
  "supervised 5 people at front desk, no shows went from 22% to 9% after I started texting people"];
const first = { ...DEMO_MASTER_RESUME.experience[0], company:"Oak Dental", role:"Office Manager", bullets };
const master = { ...DEMO_MASTER_RESUME, headline:"Office Manager", summary:"I am a hard worker looking for a good fit.", experience:[first] };
const job = {title:"Office Manager",company:"Clinic", rawText:"Supervise a front desk team. Run scheduling and billing."};
const ctx = evidenceForJob(master, [], job);
const selection = {priority:["b0.2","b0.0","b0.1"],evaluation:{overallScore:4.4}};

test("a rough source becomes readable without inferring a cause or dropping its qualifiers", () => {
  const {tailored} = assess(ctx,selection);
  const lines = [tailored.summary,...tailored.experience[0].bullets].join(" ");
  assert.doesNotMatch(lines, /hard worker|good fit|alot|other duties as assigned|by texting/i);
  assert.match(lines, /much of the scheduling/);
  assert.match(lines, /Supervised 5 front desk staff/);
  assert.match(lines, /22% to 9% after/);
  assert.ok(tailored.diffs.some(d=>d.before===bullets[0] && d.kind==="reframed"));
  assert.deepEqual(assessResumeEvidence(master,tailored),[]);
  assert.ok(master.experience[0].bullets[0].includes("alot"));
});

test("a proof-card label or a bare yes never becomes a qualification",()=>{
  for (const line of ["[WIN: Proof: MBA required] yes", "[WIN: Applicant clarification] Yes."]) {
    assert.equal(canvasPatch(master,[line]).summaryAppend,"");
  }
  assert.equal(canvasPatch(master,["[WIN: Proof: MBA required] Studied French."]).summaryAppend,"Studied French.");
});

test("only supported edits from this exact role and current text survive a score-only refresh", async () => {
  const {runIncrementalWorkspaceRefresh} = await import("../src/lib/ai-engine.ts");
  const before = "I did the work of preparing weekly schedules for receptionists.";
  const after = "Prepared weekly schedules for receptionists.";
  const person = {...master,summary:"Scheduling.",experience:[{...first,bullets:[before,"Helped plan clinic hours."]}]};
  const edits = [{id:"b0.0",after},{id:"b0.1",after:"Led planning for 18 clinics."}];
  const scored = assess(evidenceForJob(person,[],job), {...selection,edits}, "", true);
  assert.equal(scored.evaluation.blockE_tailorPlan.edits.length,1);
  assert.equal(scored.tailored.experience.length,0);
  const refresh = masterResume => runIncrementalWorkspaceRefresh({scope:"resume_only",provider:"openrouter",apiKey:"",
    existingEvaluation: scored.evaluation, existingTailored: scored.tailored, masterResume,job});
  const {tailored} = await refresh(person);
  assert.ok(tailored.experience[0].bullets.includes(after));
  assert.ok(tailored.experience[0].bullets.includes("Helped plan clinic hours."));
  assert.deepEqual(assessResumeEvidence(person,tailored),[]);
  for (const after of ["Managed weekly schedules for receptionists.", "Prepared weekly schedules for 50 receptionists.", "Prepared weekly schedules using Excel."]) {
    const fabricated = {...tailored,experience:[{...first,bullets:[after]}]};
    assert.deepEqual(assessResumeEvidence(person,fabricated),[after]);
  }
  const changed = {...person,experience:[{...first, bullets:["Helped with reception."]}]};
  assert.ok(!(await refresh(changed)).tailored.experience[0].bullets.includes(after));
});

test("a responsibility or unfinished task cannot become a completed action", () => {
  assert.deepEqual(writingOptions(bullets[1]), ["Responsible for billing.", bullets[1]]);
  for (const line of ["I did the work of building a dashboard but the project was cancelled.",
    "I did the work of writing a policy I couldn't finish.", "I helped train 15 people, never managed them."]) {
    assert.deepEqual(writingOptions(line), [line]);
  }
});

test("restoring the original summary returns its example to the same role only", () => {
  const {tailored} = assess(ctx,selection);
  const restored = restoreOpening(master,tailored);
  assert.equal(restored.summary,master.summary);
  assert.equal(restored.experience[0].bullets.filter(b => b === bullets[2]).length,1);
  assert.deepEqual(assessResumeEvidence(master,restored),[]);
  assert.equal(restoreOpening(master,restored),undefined);
  assert.equal(restoreOpening({...master,experience:[{...first,bullets:bullets.slice(0,2)}]},tailored),undefined);
  assert.equal(restoreOpening(master,{...tailored,summary:"My own new text."}),undefined);
  assert.equal(restoreOpening(master,{...tailored,experience:[{...first,id:"different"}]}),undefined);
});
