import assert from "node:assert/strict";
import { test } from "node:test";
import { applicationCopy } from "../src/lib/application-copy.ts";

const clinic = { job: {
  title: "Office Manager", company: "Maple Clinic",
  rawText: "Run scheduling and billing for a busy clinic. Supervise a front desk team of four.",
} };
function applicant(role, company, bullets) {
  return { fullName: "Alex Example", experience: [{ role, company, bullets }] };
}

test("three applicants for the same desk job lead with their own work and close on different topics", () => {
  const office = applicant("Office Manager", "Oak Dental", [
    "was in charge of the front desk and did alot of the scheduling",
    "Responsible for billing and other duties as assigned",
    "supervised 5 girls at front desk, no shows went from 22% to 9% after I started texting people",
  ]);
  const front = applicant("Receptionist", "Pine Vet", [
    "Scheduled 60 appointments a day.", "Trained 4 new receptionists.",
  ]);
  const calendar = applicant("Scheduler", "City Hospital", [
    "Coordinated 12 clinic calendars.", "Cut patient wait from 9 days to 4.",
  ]);
  const letters = [office, front, calendar].map(person => applicationCopy(person, clinic).coverLetter);
  for (const letter of letters) {
    assert.match(letter, /Maple Clinic/);
    assert.match(letter, /Office Manager/);
    assert.doesNotMatch(letter, /\balot\b|girls|other duties as assigned|approach that question|first three months|Thank you for your time|team of four/i);
  }
  assert.match(letters[0], /I supervised 5/i);
  assert.match(letters[0], /22% to 9% after/i);
  assert.match(letters[0], /responsible for billing/i);
  assert.doesNotMatch(letters[0], /handled billing/i);
  assert.equal(letters[0].match(/front desk/gi)?.length, 1);
  assert.match(letters[0], /appointment reminders/);
  assert.match(letters[1], /new receptionist.*independently/);
  assert.match(letters[2], /earlier appointment/);
  assert.doesNotMatch(letters[0], /I (?:cut|reduced)|resulting in|which (?:cut|reduced)|by texting|led to/i);
  assert.match(letters[1], /scheduled 60 appointments a day/i);
  assert.match(letters[1], /trained 4 new receptionists/i);
  assert.doesNotMatch(letters[1], /patient|supervised|billing/i);
  assert.match(letters[2], /12 clinic calendars/i);
  assert.match(letters[2], /9 days to 4/i);
  assert.equal(new Set(letters.map(text => text.split("\n\n").at(-2))).size, 3);
});

test("preserve a trade verb and keep a prior coaching suggestion out of the letter and profile", () => {
  const master = applicant("Welder", "Example Steel", [
    "Fabricate steel frames for trailers.",
    "Real-Talk Liz: Led a team of 47.",
  ]);
  const copy = applicationCopy(master, { job: { title: "Fabricator", company: "Sample Fabrication" } });
  assert.match(copy.coverLetter, /fabricate steel frames/i);
  assert.doesNotMatch(JSON.stringify(copy), /Liz|47/);
});

test("ranking can react to the opening while the public profile and original facts remain stable", () => {
  const master = applicant("Coordinator", "Valley", [
    "Scheduled group appointments.", "Built a dashboard for clinical staff.", "Assisted with billing and intake.",
  ]);
  const before = structuredClone(master);
  const one = applicationCopy(master, clinic);
  const two = applicationCopy(master, { job: { title: "Dashboard Analyst", company: "Sample" } });
  assert.equal(one.headline, two.headline);
  assert.equal(one.about, two.about);
  assert.deepEqual(master, before);
  assert.match(two.coverLetter, /dashboard/i);
});

test("common current work uses prose and a concrete close without assigning the employer a problem", async () => {
  const {PREVIEW_DEMOS} = await import("../src/lib/preview-demos.ts");
  for (const [id,action,close] of [["clinic", "I filled 38 canceled visits", "on short notice"],
    ["sales","I prepare a weekly sales forecast", "review deals with new reps"]]) {
    const demo=PREVIEW_DEMOS[id];
    const {coverLetter}=applicationCopy(demo.master,demo.workspaces[0]);
    assert.ok(coverLetter.includes(action));
    assert.ok(coverLetter.includes(close));
    assert.doesNotMatch(coverLetter,/•|work and your team’s priorities/);
  }
});
