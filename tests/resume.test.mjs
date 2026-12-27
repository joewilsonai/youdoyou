// The resume: nothing invented, nothing lost, and safe to open.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyMasterFoldPatch } from "../src/lib/ai-engine.ts";
import { runAtsLint } from "../src/lib/ats-lint.ts";
import {
  layoutNonOverlappingBoard,
  markCanvasNotesFolded,
  masterResumeToBoardCards,
  serializeCardsForMasterFold,
  serializeLiveBoardNotes,
} from "../src/lib/board-sync.ts";
import { buildResumeFilename, renderAtsCvHtml } from "../src/lib/cv-renderer.ts";
import { DEMO_MASTER_RESUME as MASTER } from "../src/lib/demo-data.ts";
import { bulletHasMetric } from "../src/lib/master-coach.ts";

const tailored = (more = {}) => ({
  headline: MASTER.headline,
  summary: MASTER.summary,
  coreCompetencies: MASTER.coreCompetencies,
  experience: MASTER.experience,
  projects: MASTER.projects,
  diffs: [],
  integrityAudit: { fabricatedSkillsCount: 0, unverifiedTermsFlagged: [] },
  ...more,
});
const lint = (t, notes) => runAtsLint(MASTER, t, renderAtsCvHtml(MASTER, t), notes);
const finding = (result, id) => result.findings.find((f) => f.id === id).status;

test("every resume template passes the resume checks", () => {
  for (const template of ["modern", "executive", "compact"]) {
    const result = runAtsLint(MASTER, tailored(), renderAtsCvHtml(MASTER, tailored(), template));
    assert.deepEqual(result.findings.filter((f) => f.status !== "pass"), [], template);
    assert.equal(result.score, 100);
  }
});

test("a skill you never listed is flagged, with where it is", () => {
  const result = lint(tailored({ coreCompetencies: ["AWS & Kubernetes", "Salesforce Apex"] }));
  assert.equal(finding(result, "zero-fabrication-audit"), "warn");
  assert.deepEqual(result.flaggedItems.map((f) => f.term), ["Salesforce Apex"]);
  assert.equal(result.flaggedItems[0].locations[0].section, "competency");
});

test("a skill from your canvas notes is not flagged", () => {
  const result = lint(tailored({ coreCompetencies: ["Salesforce Apex"] }), ["Two years of Salesforce Apex"]);
  assert.equal(finding(result, "zero-fabrication-audit"), "pass");
});

test("text in a resume cannot run as code", () => {
  const evil = "<script>alert(1)</script>";
  const html = renderAtsCvHtml(
    { ...MASTER, fullName: evil, location: evil, certifications: [evil] },
    tailored({ headline: evil, summary: evil, coreCompetencies: [evil] }),
    "modern",
    { title: evil, company: evil },
    { highlightTerms: ["script"] }
  );
  assert.doesNotMatch(html, /<script/i);
});

test("the resume file is named for the person, role and company", () => {
  assert.equal(
    buildResumeFilename("joe wilson", { title: "AI Engineer - Remote", company: "Beacon Hill, Inc." }),
    "Joe_Wilson_AI_Engineer_Beacon_Hill_Resume"
  );
  assert.equal(buildResumeFilename(), "Tailored_Resume");
});

test("adding to the resume keeps everything already there", () => {
  const before = structuredClone(MASTER);
  const { masterResume: after, addedStats } = applyMasterFoldPatch(MASTER, {
    bulletsToAppend: [{ company: "Halcyon Data Partners", bullets: ["Won 68% of trials", MASTER.experience[2].bullets[0]] }],
    skillsToAdd: ["Salesforce", MASTER.coreCompetencies[0].toUpperCase()],
    newRoles: [{ company: "Acme", role: "Advisor", bullets: ["Advised the CEO"] }],
    summaryAppend: "Also advises startups.",
  });
  assert.deepEqual(MASTER, before);
  assert.equal(addedStats.bullets, 2);
  assert.equal(addedStats.skills, 1);
  assert.equal(addedStats.roles, 1);
  assert.deepEqual(after.experience[2].bullets, [...before.experience[2].bullets, "Won 68% of trials"]);
  assert.deepEqual(after.coreCompetencies, [...before.coreCompetencies, "Salesforce"]);
  assert.ok(after.summary.startsWith(before.summary));
  assert.equal(new Set(after.experience.map((e) => e.id)).size, 4);
});

test("an empty or broken answer from the AI changes nothing", () => {
  for (const patch of [{}, null, { newRoles: [null], bulletsToAppend: [{}], skillsToAdd: [""] }]) {
    const { masterResume, addedStats } = applyMasterFoldPatch(MASTER, patch);
    assert.deepEqual(masterResume.experience, MASTER.experience);
    assert.deepEqual(Object.values(addedStats), [0, 0, 0, 0, 0]);
  }
});

const card = (id, more = {}) => ({ id, tag: "win", text: `note ${id}`, x: 0, y: 0, z: 1, createdAt: "", source: "user_note", ...more });

test("a note folded into the resume is not used twice, but a dealbreaker always counts", () => {
  const cards = [card("a"), card("b"), card("no", { tag: "dealbreaker" }), card("blank", { text: " " }), card("cv", { source: "master_sync" })];
  assert.equal(serializeCardsForMasterFold(cards).length, 2);
  const after = markCanvasNotesFolded(cards, ["a", "no"]);
  assert.deepEqual(serializeCardsForMasterFold(after), ["[WIN] note b"]);
  assert.deepEqual(serializeLiveBoardNotes(after), ["[WIN] note b", "[DEALBREAKER] note no"]);
});

test("rebuilding the canvas keeps your notes, and tidying loses no card", () => {
  const cards = masterResumeToBoardCards(MASTER, [card("a"), card("old", { source: "master_sync" })], undefined, { preserveUserPositions: true });
  assert.ok(cards.some((c) => c.id === "a"));
  assert.ok(!cards.some((c) => c.id === "old"));
  assert.equal(layoutNonOverlappingBoard(cards).length, cards.length);
});

test("a real result counts as proof, a year or a version does not", () => {
  for (const b of ["Cut costs by 48%", "Closed $18.4M in new revenue", "Served 42,000 users", "Made it 3x faster"])
    assert.ok(bulletHasMetric(b), b);
  for (const b of ["", "Joined in 2021", "Passed SOC 2 Type II", "Moved to Python 3.12", "Sold to Fortune 500 firms"])
    assert.ok(!bulletHasMetric(b), b);
});
