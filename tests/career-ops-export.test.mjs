import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import {
  buildCareerOpsTrackerRow,
  buildEvaluationReportMarkdown,
  buildTrackerMarkdownTable,
  exportCareerOpsKitZip,
} from "../src/lib/career-ops-export.ts";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "../src/lib/demo-data.ts";

test("a strong application without interview examples gets no invented rejection reason", () => {
  const workspace = structuredClone(DEMO_WORKSPACES[0]);
  assert.equal(workspace.evaluation.verdict, "strong_apply");
  workspace.evaluation.blockF_interview.starStories = [];
  const report = buildEvaluationReportMarkdown(workspace);
  assert.doesNotMatch(report, /below.*threshold/i);
  assert.match(report, /No interview examples/i);
});

test("the tracker, applications row and kit index name the actual evaluation in the archive", async () => {
  const workspace = DEMO_WORKSPACES[0];
  const blob = await exportCareerOpsKitZip(DEMO_MASTER_RESUME, workspace, "modern");
  const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
  const reports = zip.file(/^reports\/.*-evaluation-A-H\.md$/);
  assert.equal(reports.length, 1);
  assert.equal(await reports[0].async("string"), buildEvaluationReportMarkdown(workspace));
  for (const text of [
    buildCareerOpsTrackerRow(workspace),
    buildTrackerMarkdownTable([workspace]),
    await zip.file("data/applications-row.md").async("string"),
    await zip.file("README-CAREER-OPS.txt").async("string"),
  ]) {
    assert.ok(text.includes(reports[0].name), "Missing " + reports[0].name);
  }
});
