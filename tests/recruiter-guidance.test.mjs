import assert from "node:assert/strict";
import { test } from "node:test";
import { guidance, coachingBrief } from "../src/lib/recruiter-guidance.ts";
import { analyzeMasterResumeHealth, hasOutcomeDetail, suggestMetricPrompt } from "../src/lib/master-coach.ts";
import { DEMO_MASTER_RESUME } from "../src/lib/demo-data.ts";
import { assessResumeEvidence } from "../src/lib/resume-evidence.ts";
import { evidenceForJob } from "../src/lib/resume-tailor.ts";

test("reviewed coaching material stays narrow and separate from the candidate record", () => {
  const all = Object.values(guidance);
  assert.ok(all.length >= 8);
  assert.equal(new Set(all.map(item => item.url)).size, all.length);
  for (const item of all) {
    assert.equal(new URL(item.url).protocol, "https:");
    assert.match(item.date, /^(?:Undated|\d{4}-\d{2}-\d{2})$/);
    assert.ok(item.by && item.question.endsWith("?"));
  }
  for (const topic of ["board", "scorecard", "tailor", "apply", "pipeline"]) {
    const brief = coachingBrief(topic);
    assert.ok(brief.length < 1100);
    assert.match(brief, /Never use this as applicant evidence/);
    assert.doesNotMatch(brief, /https:|Britt Peeples|Todd P\./);
  }
  assert.match(coachingBrief("apply"), /employer’s instructions/);
  const { source } = evidenceForJob(DEMO_MASTER_RESUME, [], {});
  for (const item of all) assert.ok(!JSON.stringify(source).includes(item.advice));
  const invented = { ...DEMO_MASTER_RESUME, summary: guidance.ukg.advice };
  assert.ok(assessResumeEvidence(DEMO_MASTER_RESUME, invented).includes(invented.summary));
});

test("coaching respects missing numbers, career stage and actual project scope", () => {
  assert.match(suggestMetricPrompt("I managed a support team, but I don’t know the numbers."), /without sharing numbers/);
  assert.equal(suggestMetricPrompt("Worked on an AI prototype."), guidance.wtw.question);
  assert.equal(suggestMetricPrompt("AI capstone project"), guidance.fidelity.question);
  assert.equal(suggestMetricPrompt("Led a team"), guidance.ukg.question);
  assert.doesNotMatch(suggestMetricPrompt("I trained 15 coworkers."), /manag|report/i);
});

test("descriptive outcomes contribute to the checklist without being counted as numbers", () => {
  const health = line => analyzeMasterResumeHealth({ ...DEMO_MASTER_RESUME,
    experience: [{ ...DEMO_MASTER_RESUME.experience[0], bullets: [line] }] });
  const change = health("Replaced manual routing with a shared intake queue.");
  const generic = health("Responsible for the intake queue.");
  assert.equal(change.quantifiedBullets, 0);
  assert.equal(change.bulletChecks[0].suggestion, "");
  assert.ok(change.overallScore > generic.overallScore);
  assert.equal(hasOutcomeDetail("Never deployed the new version."), false);
});
