import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTrackerMarkdownTable } from "../src/lib/career-ops-export.ts";
import { DEMO_WORKSPACES } from "../src/lib/demo-data.ts";
import { fallbackParseInboxLocally } from "../src/lib/inbox-agent.ts";
import { recordWorkspaceChange } from "../src/lib/workspace-utils.ts";

const applied = {
  ...DEMO_WORKSPACES[0],
  trackerStatus: "applied",
  appliedAt: "2026-12-01T10:00:00.000Z",
};

for (const [status, label] of [
  ["rejected", "Rejected"],
  ["no_answer", "No answer"],
]) {
  test(`moving to ${status} is logged and keeps the applied date`, () => {
    const next = recordWorkspaceChange(applied, {
      ...applied,
      trackerStatus: status,
      updatedAt: "2026-12-20T10:00:00.000Z",
    });
    assert.equal(next.statusHistory[0].label, `Status: Applied → ${label}`);
    assert.equal(next.appliedAt, applied.appliedAt);
  });
}

test("applications.md writes the statuses in plain words", () => {
  const md = buildTrackerMarkdownTable([
    { ...applied, trackerStatus: "no_answer" },
    { ...applied, trackerStatus: "rejected" },
  ]);
  assert.match(md, /\| no answer \|/);
  assert.match(md, /\| rejected \|/);
});

test("a rejection email suggests Rejected, a scam still suggests Skipped", () => {
  const suggested = (text) => fallbackParseInboxLocally(text, [])[0].suggestedStatus;
  assert.equal(
    suggested("Thank you for your time. We will not be moving forward with your application."),
    "rejected"
  );
  assert.equal(
    suggested("You are hired! Send a wire transfer for equipment and message us on WhatsApp."),
    "skipped"
  );
});
