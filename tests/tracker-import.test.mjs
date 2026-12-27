import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTrackerMarkdownTable } from "../src/lib/career-ops-export.ts";
import {
  findImportConflicts,
  keepTrackerRecord,
  parseApplicationsMarkdown,
  workspaceFromTrackerRow,
} from "../src/lib/tracker-import.ts";
import { formatFitScore, TRACKER_STATUS_LABELS } from "../src/lib/workspace-utils.ts";

const NOW = "2026-01-20T10:00:00.000Z";

const CAREER_OPS = `# Applications Tracker

| # | Date | Company | Via | Role | Score | Status | PDF | Report | Notes |
|---|------|---------|-----|------|-------|--------|-----|--------|-------|
| 1 | 2026-01-05 | Acme Robotics | — | Success Manager | 4.2/5 | Applied | ✅ | [001](reports/001.md) | Call Ana \\| Bo |
| 2 | 2026-01-06 | Globex | Staffly | [AI Lead](https://jobs.example.com/9) | N/A | **Interview** | ❌ | — | Round 2 | Friday |
| 3 | 2026-01-07 | Initech | — | Trainer | 2.1/5 | SKIP | ❌ | — | |
| 4 | 2026-01-08 | | — | Trainer | 2.1/5 | Applied | ❌ | — | |
`;

test("reads a career-ops table by its header", () => {
  const { rows, skipped } = parseApplicationsMarkdown(CAREER_OPS);
  assert.deepEqual(
    rows.map((r) => [r.company, r.title, r.score, r.status, r.date.slice(0, 10)]),
    [
      ["Acme Robotics", "Success Manager", 4.2, "applied", "2026-01-05"],
      ["Globex", "AI Lead", null, "interviewing", "2026-01-06"],
      ["Initech", "Trainer", 2.1, "skipped", "2026-01-07"],
    ]
  );
  assert.equal(rows[0].notes, "Call Ana | Bo");
  assert.equal(rows[1].notes, "Via Staffly · Round 2 | Friday");
  assert.equal(rows[1].url, "https://jobs.example.com/9");
  assert.deepEqual(skipped.map((s) => [s.line, s.reason]), [[8, "No company"]]);
});

test("column order, Windows line ends and missing outer pipes do not matter", () => {
  const { rows } = parseApplicationsMarkdown(
    "Status | Role | Company\r\n--- | --- | ---\r\nOffer | Coach | Hooli\r\n"
  );
  assert.equal(rows.length, 1);
  assert.deepEqual(
    [rows[0].company, rows[0].title, rows[0].status, rows[0].date, rows[0].score],
    ["Hooli", "Coach", "offer", "", null]
  );
});

const statusOf = (word) =>
  parseApplicationsMarkdown(
    `| Company | Role | Status |\n|---|---|---|\n| A | B | ${word} |`
  ).rows[0];

test("status words are matched, and unknown ones are flagged", () => {
  for (const [word, status] of [
    ["Evaluated", "evaluated"],
    ["Responded", "applied"],
    ["❌ Discarded", "skipped"],
    ["interviewing", "interviewing"],
    ["Rechazado", "rejected"],
    ["Rejected 2026-01-09", "rejected"],
    ["no answer", "no_answer"],
    ["no_answer", "no_answer"],
  ]) {
    const expected = status in TRACKER_STATUS_LABELS ? status : "skipped";
    assert.equal(statusOf(word).status, expected, word);
    assert.ok(statusOf(word).statusKnown, word);
  }
  assert.equal(statusOf("Vibing").status, "evaluated");
  assert.equal(statusOf("Vibing").statusKnown, false);
});

test("text without a job table gives nothing", () => {
  assert.equal(parseApplicationsMarkdown("# Notes\nhello").foundTable, false);
  assert.equal(
    parseApplicationsMarkdown("| Day | Mood |\n|---|---|\n| Mon | ok |").foundTable,
    false
  );
});

test("duplicates are found in the Pipeline and inside the file", () => {
  const { rows } = parseApplicationsMarkdown(CAREER_OPS);
  const existing = [workspaceFromTrackerRow({ ...rows[0], company: "ACME  robotics" }, NOW, 0)];
  assert.deepEqual(findImportConflicts([...rows, rows[2]], existing), [
    "in_pipeline",
    null,
    null,
    "repeated",
  ]);
});

test("an imported job keeps the file's date and shows no invented score", () => {
  const { rows } = parseApplicationsMarkdown(CAREER_OPS);
  const [applied, unscored, skipped] = rows.map((r, i) =>
    workspaceFromTrackerRow(r, NOW, i)
  );
  assert.equal(applied.appliedAt.slice(0, 10), "2026-01-05");
  assert.equal(applied.updatedAt.slice(0, 10), "2026-01-05");
  assert.equal(skipped.appliedAt, undefined);
  assert.equal(formatFitScore(applied), "4.2");
  assert.equal(formatFitScore(unscored), "—");
  assert.equal(new Set([applied.id, unscored.id, skipped.id]).size, 3);
});

test("the app's own export imports back the same", () => {
  const { rows } = parseApplicationsMarkdown(CAREER_OPS);
  const jobs = rows.map((r, i) => workspaceFromTrackerRow(r, NOW, i));
  jobs[0].job.title = "Success | Growth Manager";
  jobs[0].job.salaryRange = "$100K - $120K";
  jobs[0].relationship = {
    warmth: "referral_requested",
    contacts: [{ id: "c", name: "Ana Diaz", role: "", relationship: "" }],
  };
  const back = parseApplicationsMarkdown(buildTrackerMarkdownTable(jobs)).rows;
  assert.deepEqual(
    back.map((r) => [r.company, r.title, r.score, r.status, r.date]),
    jobs.map((w) => [
      w.job.company,
      w.job.title,
      w.imported.score,
      w.trackerStatus,
      w.updatedAt,
    ])
  );
  assert.equal(back[0].salaryRange, "$100K - $120K");
  assert.equal(back[0].warmth, "referral_requested");
  assert.deepEqual(back[0].contactNames, ["Ana Diaz"]);
  assert.equal(back[1].url, "https://jobs.example.com/9");
});

test("scoring an imported job keeps its status, dates and notes", () => {
  const { rows } = parseApplicationsMarkdown(CAREER_OPS);
  const imported = workspaceFromTrackerRow(rows[0], NOW, 0);
  const scored = {
    ...workspaceFromTrackerRow(rows[2], NOW, 9),
    imported: undefined,
    trackerStatus: "evaluated",
  };
  const kept = keepTrackerRecord(scored, imported);
  assert.equal(kept.id, imported.id);
  assert.equal(kept.imported, undefined);
  assert.equal(kept.trackerStatus, "applied");
  assert.equal(kept.appliedAt, imported.appliedAt);
  assert.equal(kept.notes, imported.notes);
  assert.equal(kept.evaluation.overallScore, 2.1);
});
