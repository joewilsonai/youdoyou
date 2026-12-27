import {readFileSync} from "node:fs";
import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreBatch} from '../src/lib/score-batch.ts';

const jobs=[{id:"a"},{id:"a"},{id:"b"},{id:"old",evaluatedWorkspaceId:"w"},{id:"c"},{id:"d"}];
test("two scores can run together, finish independently, and stop at the lower allowance",async()=>{
  let busy=0,peak=0;
  const started=[],updates=[];
  const result=await scoreBatch(jobs,3,async job=>{
    started.push(job.id);
    peak=Math.max(peak,++busy);
    await new Promise(r=>setTimeout(r,job.id==="a"?20:1));busy--;
    return true;
  },()=>true,n=>updates.push(n));
  assert.deepEqual(started,["a","b","c"]);
  assert.deepEqual(updates,[1,2,3]);
  assert.equal(peak,2);
  assert.equal(result.complete,3);
  assert.equal(result.reason,"limit");
});
test("a closed session, a refusal or a zero balance prevents launching further scores",async()=>{
  for(const [limit,active,expected] of [[4,false,0],[0,true,0],[4,true,2]]) {
    let n=0;
    const summary=await scoreBatch(jobs,limit,async()=>{n++;return false},()=>active,()=>{});
    assert.equal(summary.complete,0);
    assert.ok(n<=expected);
    if(expected===2)assert.equal(summary.reason,"refused");
  }
});

test("the studio carries the score-only decision through to the first draft",()=>{
  const studio=readFileSync(new URL("../src/components/YouDoYouStudio.tsx",import.meta.url),"utf8");
  const save=studio.slice(studio.indexOf("const scoredWs:"),studio.indexOf("const newWs = importedWs"));
  assert.match(save,/resumePending:\s*json\.resumePending/);
  assert.match(save,/randomUUID\(\)/);
});
