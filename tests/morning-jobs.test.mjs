import assert from "node:assert/strict";
import { test } from "node:test";
import { DEMO_WORKSPACES } from "../src/lib/demo-data.ts";
import { newAlertJobs } from "../src/lib/morning-jobs.ts";

function sample(id) {
  const ws = structuredClone(DEMO_WORKSPACES[0]);
  delete ws.isDemo;
  ws.id = id;
  ws.job.url = ws.job.directApplyUrl = "https://jobs.example.org/" + id;
  ws.checklist.verifiedZeroFabrications = true;
  return ws;
}

test("morning jobs exclude deleted, duplicate and edited jobs and never start approved", () => {
  const edited = sample("saved");
  edited.notes = "mine";
  const fresh = sample("new");
  const same = sample("saved");
  const next = newAlertJobs([edited], [sample("deleted"), same, {...same,id:"another"},fresh,fresh], ["deleted"]);
  assert.deepEqual(next.map(w=>w.id), ["new"]);
  assert.ok(Object.values(next[0].checklist).every(x=>x===false));
  assert.equal(next[0].trackerStatus, "evaluated");
  assert.equal(edited.notes, "mine");
  assert.equal(fresh.checklist.verifiedZeroFabrications, true);
});
test("bad or missing morning feeds do not disturb saved jobs or exceed the board limit", () => {
  assert.deepEqual(newAlertJobs([],null), []);
  assert.deepEqual(newAlertJobs([], [null,{}, {...sample("demo"),isDemo:true}]), []);
  const ready = Array.from({length:8},(_,i)=>sample("x"+i));
  assert.equal(newAlertJobs([],ready).length,5);
  assert.equal(newAlertJobs(Array.from({length:499},(_,i)=>sample(String(i))),ready).length,1);
});

test("morning handoff rejects closed, submitted, unready and obsolete scored drafts", () => {
  const item = sample("fresh");
  for (const blocked of [
    ...["sent", "applied", "interviewing", "rejected", "offer", "no_answer", "skipped"].map(trackerStatus => ({...item,trackerStatus})),
    { ...item, job: { ...item.job, livenessStatus: "closed" } },
    { ...item, appliedAt: "2025-01-01" },
    { ...item, resumePending: true },
    { ...item, evaluatedMasterHash: "old-hash" },
    { ...item, evaluation: { ...item.evaluation, applyThresholdMet: false } },
    { ...item, evaluation: { ...item.evaluation, overallScore: 2.9 } },
    { ...item, evaluation: { ...item.evaluation, fitModel: { version: 1, estimate: 5 }, blockB_matches: [] } },
    { ...item, evaluation: { ...item.evaluation, blockG_legitimacy: { trustLevel: "high_risk" } } },
  ]) assert.deepEqual(newAlertJobs([], [blocked]), []);
});

test("renaming a saved alert or tracking its link cannot revive it", () => {
  const previous = sample("previous");
  previous.trackerStatus = "rejected";
  previous.job.url = "https://www.linkedin.com/jobs/view/123456/?from=saved";
  const ready = sample("ws-alert-123456");
  assert.deepEqual(newAlertJobs([previous], [ready]), []);
  previous.job.url = ready.job.url + "?utm_source=mail";
  assert.deepEqual(newAlertJobs([previous], [ready]), []);
});
