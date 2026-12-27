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
