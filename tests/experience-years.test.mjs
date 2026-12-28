import assert from "node:assert/strict";
import { test } from "node:test";
import { experienceMonths } from "../src/lib/experience-years.ts";
import { assess, evidenceForJob } from "../src/lib/resume-tailor.ts";

const now = new Date("2025-12-15T12:00:00Z");
const long = ["2011–2017", "2019–2025"];
const requirement = "10+ years of consulting experience";

function evaluate(raw, { dates = long, role = "Architect", excerpt = raw, notes = [], degree = "", summary = "" } = {}) {
  const profile = {
    headline: role, summary, experience: dates.map((dates, i) => ({
      id: String(i), company: "Example " + i, role, dates, bullets: ["Helped plan a migration."],
    })),
    coreCompetencies: ["SQL"], certifications: [], projects: [], education: degree ? [{ degree }] : [],
  };
  const job = { title: "Consultant", company: "Example", rawText: raw };
  const ctx = evidenceForJob(profile, notes, job);
  return assess(ctx, { evaluation: {
    overallScore: 4.6, blockB_matches: excerpt ? [{ requirement: excerpt, evidenceId: "r0", severity: "high" }] : [],
  } }).evaluation;
}

test("elapsed experience counts parallel roles once, excludes gaps and handles common date formats", () => {
  const dates = ["Jan. 2015 – Dec 2019", "2017-05 — 2020-12", "01/2022 to Present"];
  assert.deepEqual(experienceMonths(dates, now), { minimum: 120, maximum: 120 });
  assert.deepEqual(experienceMonths(dates.reverse(), now), { minimum: 120, maximum: 120 });
  assert.deepEqual(experienceMonths(["2015-2024"], now), { minimum: 98, maximum: 120 });
  assert.deepEqual(experienceMonths(["Jan 2020–Present", "unknown", "2031-2032"], now), { minimum: 72, maximum: null });
  assert.deepEqual(experienceMonths(["Dec 2019 – Jan 2018", "13/2020 – 06/2021", "Marketing 2013 – June 2016"], now), { minimum: 0, maximum: null });
});

test("only nonoverlapping time in an exact role or general work history can verify a duration from dates", () => {
  for (const raw of ["10 years of experience", "10 years as an Architect", "10–12 years of experience"]) {
    const result = evaluate(raw);
    assert.equal(result.blockB_matches[0].status, "verified", raw);
    assert.match(result.blockB_matches[0].evidenceQuote, /2011–2017.*2019–2025/);
    assert.equal(result.overallScore, 4.6);
  }
  for (const dates of [["2015–2022", "2016–2022"], ["2004–2006", "2021–2023"]]) {
    const result = evaluate(requirement, { dates });
    assert.equal(result.applyThresholdMet, false);
    assert.equal(result.blockC_gaps[0].severity, "high");
  }
});

test("plausible but unproven years prompt a question and never verify a specialty", () => {
  for (const dates of [long, ["2015–2024"], ["2019–2021", "missing months"]]) {
    const result = evaluate(requirement, { dates });
    assert.equal(result.applyThresholdMet, true);
    assert.equal(result.blockB_matches[0].status, "partial");
    assert.equal(result.blockC_gaps[0].canBridge, true);
    assert.match(result.blockC_gaps[0].honestStrategy, /How many years/);
    assert.notEqual(result.verdict, "strong_apply");
  }
  assert.match(evaluate(requirement).blockC_gaps[0].honestStrategy, /at least 10 years overall/);
  assert.equal(evaluate("Java: 10 years", { summary: "12 years in sales." }).blockB_matches[0].status, "partial");
  assert.equal(evaluate("10 years of relevant experience").blockB_matches[0].status, "partial");
  assert.equal(evaluate("BS plus 8 years as an Analyst", { degree: "BA English" }).blockB_matches[0].status, "partial");
  assert.equal(evaluate("BS plus 8 years as an Analyst").applyThresholdMet, false);
});

test("a timed clarification can prove a duration but the posting, denial and unsupported yes cannot", () => {
  for (const title of ["Proof: " + requirement, "Applicant clarification"]) {
    const answer = text => evaluate(requirement, { notes: ["[WIN: " + title + "] " + text] });
    for (const text of [
      "Yes", "Not 10 years in consulting.", "I have 10 years in sales.",
      "The posting requires 10 years in consulting.", "I have nearly 10 years in consulting.",
    ]) {
      assert.notEqual(answer(text).blockB_matches[0].status, "verified", text);
    }
    const match = answer("I have 10 years in consulting.").blockB_matches[0];
    assert.equal(match.status, "verified");
    assert.equal(match.evidenceQuote, "I have 10 years in consulting.");
  }
});

test("an optional degree remains optional even with a shortened or omitted provider excerpt", () => {
  for (const raw of ["MBA or relevant advanced degree, a plus.", "MBA, preferred.", "Preferred qualifications:\nMBA"]) {
    for (const excerpt of ["MBA", "", raw.split("\n").at(-1)]) {
      const result = evaluate(raw, { excerpt });
      assert.equal(result.verdict, "review", raw);
      assert.equal(result.applyThresholdMet, false, raw);
      assert.equal(evaluate("SQL required.\n" + raw, { excerpt: "SQL" }).overallScore, 4.6, raw);
      assert.ok(result.blockC_gaps.every(g => g.severity === "low"));
    }
  }
  assert.equal(evaluate("Nursing license required, MBA preferred.", { excerpt: "MBA" }).applyThresholdMet, false);
});

test("an express degree substitute prompts review without inventing a degree or waiving a license", () => {
  const raw = "Bachelor’s degree or equivalent practical experience";
  const review = evaluate(raw, { excerpt: "Bachelor’s degree" });
  assert.equal(review.applyThresholdMet, true);
  assert.equal(review.blockB_matches[0].status, "partial");
  assert.deepEqual(review.blockC_gaps.map(g => g.gap), [raw]);
  assert.match(review.blockC_gaps[0].honestStrategy, /equivalent experience/);
  assert.equal(evaluate(raw + "\\nActive nursing license required.").applyThresholdMet, false);
});
