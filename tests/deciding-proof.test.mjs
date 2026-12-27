import { test } from "node:test";
import assert from "node:assert/strict";
import { assess, evidenceForJob } from "../src/lib/resume-tailor.ts";
import { assessResumeEvidence, restoreOpening } from "../src/lib/resume-evidence.ts";
import { runIncrementalWorkspaceRefresh } from "../src/lib/ai-engine.ts";

// Entirely synthetic. The biggest dollar figure and the newest role are
// deliberate distractions. The applicant only assisted with the second win.
const quota = "Carried a $2M annual sales quota and finished at 117%.";
const renewals = "Helped the account team recover 25 renewals.";
const reporting = "Built SQL checks for 40 regional reports.";
const noise = "Managed a $60M budget for regional sales events and renewals workshops.";
const master = {
  headline: "OtherVendor Cloud | Product enthusiast", summary: "I work in regional sales.",
  coreCompetencies: ["OtherVendor Cloud", "SQL", "Sales"], projects: [], education: [], certifications: [],
  experience: [
    { id: "new", company: "Green", role: "Account Coordinator", location: "", dates: "2021–Present",
      bullets: [noise, renewals] },
    { id: "old", company: "Red", role: "Sales Representative", location: "", dates: "2018–2021",
      bullets: [noise, reporting, quota] },
  ],
};
const needs = ["Carry an annual sales quota.", "Recover renewals.", "SQL", "Current pilot license required."];
const job = { title: "Enterprise Sales Director", company: "Blue", rawText: needs.join("\n") };
const matches = needs.map((requirement, i) => ({ requirement, evidenceId: ["b1.2", "b0.1", "b1.1", ""][i] }));
const assessment = { priority: ["b0.0", "b1.0"], evaluation: { overallScore: 4, blockB_matches: matches } };
const context = evidenceForJob(master, [], job);
const refresh = (report, masterResume = master, posting = job) => runIncrementalWorkspaceRefresh({
  scope: "resume_only", provider: "openrouter", apiKey: "", masterResume, job: posting,
  existingEvaluation: report.evaluation, existingTailored: report.tailored,
});

test("three pivotal examples lead the opening and their original roles without turning help into ownership", () => {
  const { evaluation, tailored } = assess(context, assessment);
  assert.equal(tailored.headline, "Sales Representative");
  assert.equal(tailored.summary, "At Red, I carried a $2M annual sales quota and finished at 117%. " +
    "At Green, I helped the account team recover 25 renewals. At Red, I built SQL checks for 40 regional reports.");
  assert.equal(tailored.experience[0].bullets[0], renewals);
  assert.deepEqual(tailored.experience[1].bullets.slice(0, 2), [quota, reporting]);
  assert.deepEqual(evaluation.blockE_tailorPlan.bulletsToLeadWith, [quota, renewals, reporting]);
  assert.ok(evaluation.blockC_gaps.some(g => g.gap === needs[3] && g.severity === "high"));
  assert.doesNotMatch(JSON.stringify(tailored.experience) + tailored.summary, /pilot license/);
  assert.deepEqual(assessResumeEvidence(master, tailored), []);
  const restored = restoreOpening(master, tailored);
  assert.equal(restored.summary, master.summary);
  assert.deepEqual(restored.experience, tailored.experience);
});

test("the export guard independently checks complete proof sentences and held titles", () => {
  const { tailored } = assess(context, assessment);
  assert.deepEqual(assessResumeEvidence(master, { ...tailored, diffs: [] }), []);
  for (const [before, after] of [["117%", "170%"], ["At Red", "At Green"], ["helped the account team recover", "recovered"]]) {
    const summary = tailored.summary.replace(before, after);
    assert.deepEqual(assessResumeEvidence(master, { ...tailored, summary }), [summary]);
  }
  assert.deepEqual(assessResumeEvidence(master, { ...tailored, headline: job.title }), [job.title]);
  const withoutProof = structuredClone(tailored);
  withoutProof.experience[1].bullets.shift();
  assert.deepEqual(assessResumeEvidence(master, withoutProof), [tailored.summary]);
});

test("a score-only pass restores proofs locally after reordering, including a skill-only scorecard quote", async () => {
  const scored = assess(context, assessment, "", true);
  assert.equal(scored.tailored.summary, "");
  assert.equal(scored.evaluation.blockB_matches[2].evidenceQuote, "SQL");
  const reordered = structuredClone(master);
  reordered.experience.reverse();
  reordered.experience[0].bullets.reverse();
  const { tailored } = await refresh(scored, reordered);
  assert.equal(tailored.summary, assess(context, assessment).tailored.summary);
  assert.deepEqual(tailored.experience[0].bullets.slice(0, 2), [quota, reporting]);
  assert.deepEqual(assessResumeEvidence(reordered, tailored), []);
  const legacy = structuredClone(scored);
  delete legacy.evaluation.blockE_tailorPlan.proof;
  assert.match((await refresh(legacy)).tailored.summary, /117%.*25 renewals/);
});

test("stale and reassigned proof cannot be replayed against another role or posting", async () => {
  const scored = assess(context, assessment, "", true);
  const changed = structuredClone(master);
  changed.experience[1].bullets = [noise];
  changed.experience[0].bullets.push(quota);
  const stale = await refresh(scored, changed);
  assert.doesNotMatch(stale.tailored.summary, /117%|SQL/);
  assert.deepEqual(stale.evaluation.blockE_tailorPlan.proof.map(p => p.quote), [renewals]);
  const renamed = structuredClone(master);
  renamed.experience[1].company = "New employer";
  assert.doesNotMatch((await refresh(scored, renamed)).tailored.summary, /117%|SQL/);
  const other = await refresh(scored, master, { ...job, rawText: "Prepare order forms." });
  assert.deepEqual(other.evaluation.blockE_tailorPlan.proof, []);
  assert.equal(other.tailored.summary, master.summary);
});

test("different wording needs both exact references and a confident match, including after local refresh", async () => {
  const requirement = "Must own a revenue goal.";
  const posting = { ...job, rawText: requirement };
  const ctx = evidenceForJob(master, [], posting);
  const match = { requirement, status: "verified", evidenceId: "b1.2", evidenceQuote: quota };
  const score = (entry) => assess(ctx, { evaluation: { blockB_matches: [entry] } }, "", true);
  for (const change of [{ status: "partial" }, { evidenceQuote: "" }, { evidenceId: "" }, { evidenceQuote: noise }]) {
    assert.deepEqual(score({ ...match, ...change }).evaluation.blockE_tailorPlan.proof, []);
  }
  const report = score(match);
  assert.deepEqual(report.evaluation.blockE_tailorPlan.proof.map(p => p.quote), [quota]);
  const { tailored } = await refresh(report, master, posting);
  assert.match(tailored.summary, /117%/);
  assert.equal(tailored.experience[1].bullets[0], quota);
  assert.deepEqual(assessResumeEvidence(master, tailored), []);
});

test("wrong ID, conflicting quote, unrelated excerpt, negation and optional criteria cannot supply proof", () => {
  const profile = structuredClone(master);
  profile.experience[1].bullets.push("I never carried a sales quota.");
  for (const link of [
    { evidenceId: "b1.404", evidenceQuote: quota }, { evidenceId: "b1.2", evidenceQuote: noise },
    { evidenceId: "b1.2", requirement: "sales quotas at national scale" },
    { evidenceId: "b1.2", sourceRole: "Account Coordinator @ Green" },
    { evidenceId: "b1.3" }, { evidenceId: "b1.2", severity: "low" },
  ]) {
    const entry = { ...matches[0], ...link };
    const report = assess(evidenceForJob(profile, [], job), { evaluation: { blockB_matches: [entry] } });
    assert.deepEqual(report.evaluation.blockE_tailorPlan.proof, []);
    assert.equal(report.tailored.summary, master.summary);
  }
});

test("the oldest job can carry the best example while a long career keeps its complete timeline", () => {
  const experience = Array.from({ length: 11 }, (_, i) => ({
    ...master.experience[0], company: "Group " + i, id: "g" + i,
    bullets: Array.from({ length: 8 }, (_, j) => "Managed regional sales events for " + (100 + j) + " guests."),
  }));
  experience.at(-1).bullets.push(quota);
  const profile = { ...master, experience };
  const { tailored } = assess(evidenceForJob(profile, [], job), { evaluationDelta: { blockB_matches: [
    { requirement: needs[0], evidenceId: "b10.8" }, { requirement: needs[3], evidenceId: "" },
  ] } });
  assert.match(tailored.summary, /^At Group 10, .*117%/);
  assert.equal(tailored.experience.at(-1).bullets[0], quota);
  assert.deepEqual(tailored.experience.map(r => r.id), experience.map(r => r.id));
  assert.ok(tailored.experience.every(r => r.bullets.length));
  assert.ok(tailored.experience.flatMap(r => r.bullets).length <= 18);
  assert.deepEqual(assessResumeEvidence(profile, tailored), []);
});
