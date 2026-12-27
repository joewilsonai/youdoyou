// The Pipeline: each job's timeline, and the exports made from it.
import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "../src/lib/demo-data.ts";
import { buildTrackerMarkdownTable, exportCareerOpsKitZip } from "../src/lib/career-ops-export.ts";
import {
  appendStatusHistory,
  computeMasterFingerprint,
  getEffectiveStatusHistory,
  recordWorkspaceChange,
} from "../src/lib/workspace-utils.ts";

const base = {
  ...structuredClone(DEMO_WORKSPACES[0]),
  trackerStatus: "evaluated",
  statusHistory: undefined,
  activityLog: [],
  relationship: undefined,
  appliedAt: undefined,
  updatedAt: "2026-12-20T10:00:00.000Z",
};
const change = (prev, more) =>
  recordWorkspaceChange(prev, { ...prev, updatedAt: "2026-12-21T10:00:00.000Z", ...more });
const types = (ws) => ws.statusHistory.map((h) => h.type);

test("marking a job applied dates it and puts it on the timeline", () => {
  const next = change(base, { trackerStatus: "applied" });
  assert.equal(next.appliedAt, "2026-12-21T10:00:00.000Z");
  assert.deepEqual(types(next), ["status_change", "evaluated"]);
  assert.match(next.statusHistory[0].label, /Evaluated → Applied/);
});

test("a later status keeps the applied date", () => {
  const applied = change(base, { trackerStatus: "applied" });
  const next = change(applied, {
    trackerStatus: "interviewing",
    updatedAt: "2026-12-26T10:00:00.000Z",
  });
  assert.equal(next.appliedAt, "2026-12-21T10:00:00.000Z");
  assert.equal(next.statusHistory.length, 3);
});

test("contacts, messages, warmth and a direct link each get a line", () => {
  const next = change(base, {
    job: { ...base.job, directApplyUrl: "https://www.acme.com/jobs/1" },
    relationship: { warmth: "warm_contact", contacts: [{ id: "c1", name: "Pat Lee", role: "Recruiter" }] },
    activityLog: [{ id: "a1", date: "2026-12-21T09:00:00.000Z", channel: "email", summary: "Said hi" }],
  });
  assert.deepEqual(types(next).sort(), [
    "comms_logged",
    "contact_added",
    "direct_link_found",
    "evaluated",
    "warmth_change",
  ]);
  assert.ok(next.statusHistory.some((h) => h.label.includes("(acme.com)")));
});

test("changing only the notes adds nothing to the timeline", () =>
  assert.deepEqual(types(change(base, { notes: "call them" })), ["evaluated"]));

test("typing in the resume makes one line, not one for each key", () => {
  const edit = (prev, headline, updatedAt) =>
    change(prev, { tailored: { ...prev.tailored, headline }, updatedAt });
  let ws = edit(base, "A", "2026-12-21T10:00:00.000Z");
  ws = edit(ws, "AB", "2026-12-21T10:01:00.000Z");
  assert.equal(types(ws).filter((t) => t === "resume_edited").length, 1);
  ws = edit(ws, "ABC", "2026-12-21T11:00:00.000Z");
  assert.equal(types(ws).filter((t) => t === "resume_edited").length, 2);
});

test("a long timeline keeps the newest entries", () => {
  let list = [];
  for (let i = 0; i < 80; i++) list = appendStatusHistory(list, { type: "rescored", label: `${i}` });
  assert.equal(list[0].label, "79");
  assert.ok(list.length < 80);
});

test("a job saved before timelines existed still shows one", () => {
  const history = getEffectiveStatusHistory({ ...base, appliedAt: "2026-12-22T00:00:00.000Z", createdAt: "2026-12-20T00:00:00.000Z" });
  assert.equal(history[0].label, "Marked Applied");
  assert.equal(history.at(-1).type, "evaluated");
});

test("a job counts as out of date when the resume's facts change, not its contact details", () => {
  const print = computeMasterFingerprint;
  const master = DEMO_MASTER_RESUME;
  assert.equal(print(master, ["a"]), print(structuredClone(master), [" a ", ""]));
  assert.equal(print(master), print({ ...master, phone: "1" }));
  assert.notEqual(print(master), print({ ...master, summary: "x" }));
  assert.notEqual(print(master), print(master, ["a new win"]));
});

test("the exported tracker has one row for each job, with every column", () => {
  const lines = buildTrackerMarkdownTable(DEMO_WORKSPACES).split("\n").filter((l) => l.startsWith("|"));
  assert.equal(lines.length, 2 + DEMO_WORKSPACES.length);
  const columns = (line) => line.split("|").length;
  for (const line of lines) assert.equal(columns(line), columns(lines[0]), line);
  assert.ok(lines[2].includes(DEMO_WORKSPACES[0].job.company));
});

test("the application kit holds the resume, report, cover letter and tracker row", async () => {
  const blob = await exportCareerOpsKitZip(DEMO_MASTER_RESUME, DEMO_WORKSPACES[0], "modern");
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const names = Object.keys(zip.files);
  for (const wanted of [/^cv\.md$/, /^config\/profile\.yml$/, /evaluation-A-H\.md$/, /_Resume\.html$/, /cover-letter\.md$/, /interview-prep\.md$/, /applications-row\.md$/])
    assert.ok(names.some((n) => wanted.test(n)), String(wanted));
  assert.ok((await zip.file("cv.md").async("string")).startsWith("# Maya Chen"));
});
