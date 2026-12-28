import test from "node:test";
import assert from "node:assert/strict";
import { assess, evidenceForJob, legalMinimum } from "../src/lib/resume-tailor.ts";

// Synthetic facts only. Even a confident provider cannot supply a license,
// work authorization or tenure the applicant hasn't actually documented.
const position = (id, role, dates, bullets = []) => ({ id, company: "Example", role, dates, bullets });
function report(rawText, { certifications = [], summary = "", notes = [], rows = [], experience = [] } = {}) {
  const profile = { headline: "", summary, certifications, education: [], experience,
    projects: [], coreCompetencies: ["Safety"] };
  const context = evidenceForJob(profile, notes, { title: "Opening", rawText });
  return assess(context, { evaluation: { overallScore: 4.9, blockB_matches: rows } }, "", true).evaluation;
}
const first = (raw, input) => report(raw, input).blockB_matches[0];

test("mandatory license, clearance and work eligibility survive an omitted provider excerpt", () => {
  for (const raw of ["Valid Class A CDL required.", "Applicants must hold a current RN license.",
    "Active Top Secret security clearance", "You must be legally authorized to work in Canada."]) {
    assert.equal(legalMinimum(raw), true, raw);
    const result = report(raw);
    assert.equal(result.applyThresholdMet, false);
    assert.equal(result.blockC_gaps[0].severity, "high");
    assert.equal(result.blockB_matches[0].status, "missing");
  }
  for (const raw of ["A bachelor’s degree is required.", "MBA preferred", "PMP certification required",
    "Manage software licenses.", "Ability to obtain a security clearance.", "Hatch clearance checks."]) {
    assert.equal(legalMinimum(raw), false, raw);
  }
});

test("CDL class is material, including one-letter classes, alternatives and spelled-out credentials", () => {
  const need = "Must hold a valid Class A CDL";
  for (const candidate of ["CDL-A", "Class A CDL", "Commercial driver’s license, Class A"]) {
    const match = first(need, { certifications: [candidate] });
    assert.equal(match.status, "verified", candidate);
    assert.equal(match.evidenceQuote, candidate);
  }
  for (const candidate of ["CDL", "CDL Class B", "Class A permit", "Class A CDL expired",
    "Class A CDL valid through 2020", "Class A CDL expires 02/01/2020", "Class A CDL expires 2019-12-31",
    "Class A CDL suspended", "No Class A CDL", "Class A CDL training"]) {
    const rows = [{ requirement: need, status: "verified", evidenceId: "c0", evidenceQuote: candidate }];
    const result = report(need, { certifications: [candidate], rows });
    assert.notEqual(result.blockB_matches[0].status, "verified", candidate);
    assert.equal(result.applyThresholdMet, false, candidate);
  }
  assert.equal(first("Class A or B CDL required", { certifications: ["CDL Class B"] }).status, "verified");
  assert.notEqual(first("Class B CDL required", { certifications: ["Class A CDL"] }).status, "verified");
  assert.notEqual(first("Class A CDL with Hazmat endorsement", {
    certifications: ["Class A CDL", "Class B CDL with Hazmat endorsement"],
  }).status, "verified");
});

test("license jurisdiction and clearance level must match a current credential", () => {
  const nurse = "Current Florida RN license required";
  assert.equal(first(nurse, { certifications: ["RN, Florida license active"] }).status, "verified");
  assert.notEqual(first(nurse, { certifications: ["Georgia RN license"] }).status, "verified");
  const clearance = "Active Top Secret security clearance required";
  assert.equal(first(clearance, { certifications: ["Active TS/SCI"] }).status, "verified");
  for (const text of ["Active Secret clearance", "Top Secret clearance pending", "Top Secret clearance revoked",
    "Previously held a Top Secret clearance", "Eligible for Top Secret security clearance"]) {
    assert.notEqual(first(clearance, { certifications: [text] }).status, "verified", text);
  }
  const role = position("one", "Registered Nurse", "2010–2021", ["Checked Florida RN license renewals."]);
  assert.notEqual(first(nurse, { experience: [role] }).status, "verified");
});

test("work eligibility needs explicit applicant evidence in the right country with any required sponsorship limit", () => {
  const raw = "Must be authorized to work in the United States without visa sponsorship.";
  const answer = "I am legally authorized to work in the U.S. without sponsorship.";
  assert.equal(first(raw, { summary: answer }).status, "verified");
  assert.equal(first(raw, { summary: "Operations lead.", notes: ["[WIN: Applicant clarification] " + answer] }).status, "verified");
  for (const summary of ["I am not authorized to work in the US.", "I am authorized to work in Canada without sponsorship.",
    "I am authorized to work in the US.", "I recruit people authorized to work in the US without sponsorship.",
    "I have hired people authorized to work in the US without sponsorship.",
    "I live in the United States.", "I have a US work permit pending."]) {
    assert.notEqual(first(raw, { summary }).status, "verified", summary);
  }
});

test("a shortened citation cannot turn preferred credentials into legal barriers", () => {
  for (const rawText of ["Class A CDL preferred.", "Class A CDL is a plus.", "No Class A CDL required.",
    "Preferred qualifications:\nClass A CDL", "Optional:\nClass A CDL"]) {
    const result = report(rawText, { rows: [{ requirement: "Class A CDL", severity: "high" }] });
    assert.ok(result.blockC_gaps.every(g => g.severity === "low"), rawText);
    assert.equal(result.verdict, "review", rawText);
    assert.equal(result.applyThresholdMet, false, rawText);
    // A real core match still qualifies, regardless of a missing preference.
    const supported = report("Safety required.\n" + rawText, { rows: [
      { requirement: "Safety" }, { requirement: "Class A CDL", severity: "high" },
    ] });
    assert.equal(supported.overallScore, 4.9, rawText);
  }
  assert.equal(report("Preferred qualifications:\nMBA\nRequired:\nClass A CDL").applyThresholdMet, false);
});

test("promotions at one employer count nonoverlapping months in the same discipline only", () => {
  const experience = [
    position("lead", "Principal Consultant", "Jan 2017–Dec 2021", ["Delivered client migration reviews."]),
    position("first", "Senior Consultant", "Jan 2012–Dec 2017", ["Led consulting engagements."]),
    position("other", "Recruiter", "Jan 2005–Dec 2011", ["Hired consultants."]),
  ];
  const match = first("10 years of consulting experience", { experience });
  assert.equal(match.status, "verified");
  assert.match(match.evidenceQuote, /Principal Consultant.*2017.*Senior Consultant.*2012/);
  assert.doesNotMatch(match.evidenceQuote, /Recruiter/);
  assert.notEqual(first("11 years of consulting experience", { experience }).status, "verified");
  assert.notEqual(first("10 years as a Principal Consultant", { experience }).status, "verified");
});

test("a single assignment or tool mention cannot establish years in that specialty", () => {
  const experience = [position("one", "Senior Data Analyst", "Jan 2010–Dec 2020", ["Built SQL reports."])];
  assert.equal(first("10 years in data analysis", { experience }).status, "verified");
  assert.notEqual(first("10 years of SQL experience", { experience }).status, "verified");
  assert.notEqual(first("10 years of data analysis", {
    experience: [position("two", "Recruiter", "Jan 2010–Dec 2020", ["Hired for data analysis."])],
  }).status, "verified");
});
