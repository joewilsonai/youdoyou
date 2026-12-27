import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { readMaster } from "../src/lib/path-master.ts";
import { localNotes,addNotes } from "../src/lib/spill-notes.ts";
import { localNightQueue,runNightStep,scheduleNight } from "../src/lib/night-shift-worker.ts";

const profiles=readdirSync("tests/eight").filter(f=>f.endsWith(".json")).map(f=>JSON.parse(readFileSync("tests/eight/"+f)));
const due=Date.parse("2026-12-27T05:45:00Z"); // 11:45 pm Central, local date Dec 26
const ready=due+3_600_000; // still the same night across midnight
function account(p=profiles[0]) {
  const base=readMaster(p.resume);
  const master=addNotes(base,localNotes(p.facts.join("\n"),base));
  const alerts=[...profiles.map(other=>other.job),
    {...p.job,location:"Honolulu, HI",url:"https://example.test/far"},
    {...p.job,title:"Office assistant",url:"https://example.test/office"}];
  return {ownerId:p.id,version:"version-a",enabled:true,master,role:p.role,location:p.city,
    jobs:alerts.map((job,i)=>({
      id:"alert-"+i,title:job.title,company:job.company,location:job.location,
      url:job.url,rawText:job.description,salaryRange:"",sourceAts:"direct",
      fetchedAt:new Date(due-5000).toISOString(),livenessStatus:"unknown",
    }))};
}

test("eight scheduled accounts, 80 alerts, a restart, and eight distinct expected winners",async()=>{
  let ledger=[];
  const users=profiles.map(account);
  const restart=()=>{
    ledger=JSON.parse(JSON.stringify(ledger));
    return localNightQueue(ledger,id=>users.find(u=>u.ownerId===id)??null);
  };
  let queue=restart();
  for (const user of users) {
    assert.equal(await scheduleNight(queue,user,due),true);
    assert.equal(await scheduleNight(queue,user,ready),false);
  }
  assert.doesNotMatch(JSON.stringify(ledger),/resume|email|phone|bullets|example\.test/);
  assert.equal(await runNightStep(queue,due-1),"idle");
  for(let i=0;i<users.length;i++) {
    if(i===4)queue=restart();
    assert.equal(await runNightStep(queue,ready),"ready");
  }
  assert.equal(await runNightStep(restart(),ready),"idle");
  for(const profile of profiles){
    const row=ledger.find(r=>r.task.ownerId===profile.id);
    assert.equal(row.task.night,"2026-12-26");
    assert.equal(row.task.attempts,1);
    assert.equal(row.picks.length,1);
    assert.equal(row.picks[0].job.url,profile.job.url);
    assert.ok(profile.facts.every(t=>row.picks[0].tailored.experience[0].bullets.includes(t)));
  }
  assert.equal(await scheduleNight(queue,users[0],due+86_400_000),true);
});

test("concurrent ticks do not result in two writes",async()=>{
  const user=account(),ledger=[],queue=localNightQueue(ledger,()=>user);
  await scheduleNight(queue,user,due);
  const outcomes=await Promise.all([runNightStep(queue,ready),runNightStep(queue,ready)]);
  assert.deepEqual(outcomes.sort(),["conflict","ready"]);
  assert.equal(ledger[0].picks.length,1);
  assert.equal(ledger[0].task.attempts,1);
});

test("opt-out, cross-account and stale version changes never publish a result",async()=>{
  for(const update of [null,{enabled:false},{ownerId:"wrong"},{version:"edited"}]) {
    const user=account(),ledger=[];
    const queue=localNightQueue(ledger,()=>update?{...user,...update}:null);
    assert.equal(await scheduleNight(queue,{...user,enabled:false},due),false);
    await scheduleNight(queue,user,due);
    assert.equal(await runNightStep(queue,ready),"cancelled");
    assert.deepEqual(ledger[0].picks,[]);
  }
  const user=account(),ledger=[];
  let current=user;
  const queue=localNightQueue(ledger,()=>current);
  const commit=queue.commit;
  queue.commit=(...args)=>{current={...user,enabled:false};return commit(...args);};
  await scheduleNight(queue,user,due);
  assert.equal(await runNightStep(queue,ready),"conflict");
  assert.equal(await runNightStep(queue,ready),"cancelled");
  assert.deepEqual(ledger[0].picks,[]);
});

test("bound read retries, resume after an interrupted commit and expire old tasks",async()=>{
  const user=account(),ledger=[],queue=localNightQueue(ledger,()=>user);
  await scheduleNight(queue,user,due);
  queue.readApproved=async()=>{throw Error("timeout");};
  assert.equal(await runNightStep(queue,ready),"pending");
  assert.equal(await runNightStep(queue,ready),"idle");
  assert.equal(await runNightStep(queue,ready+60_000),"pending");
  assert.equal(await runNightStep(queue,ready+180_000),"failed");
  assert.deepEqual(ledger[0].picks,[]);
  const second=localNightQueue(ledger,()=>user);
  const tomorrow=ready+86_400_000;
  await scheduleNight(second,user,tomorrow);
  const interrupted={...second,commit:async()=>{throw Error("interrupted");}};
  await assert.rejects(runNightStep(interrupted,tomorrow));
  assert.equal(await runNightStep(second,tomorrow),"ready");
  await scheduleNight(second,user,tomorrow+86_400_000);
  assert.equal(await runNightStep(second,tomorrow+2*86_400_000),"cancelled");
});

test("default one, configurable up to five, zero eligible means no draft",async()=>{
  for(const [limit,n,result] of [[undefined,1,"ready"],[5,5,"ready"],[0,0,"failed"],[6,0,"failed"],[null,0,"empty"]]){
    const user=account(),ledger=[],queue=localNightQueue(ledger,()=>user);
    const job=user.jobs[0];
    user.jobs=limit===null?[]:Array.from({length:7},(_,i)=>({...job,url:"https://example.test/"+i,id:"job-"+i}));
    user.limit=limit??undefined;
    await scheduleNight(queue,user,due);
    assert.equal(await runNightStep(queue,ready),result);
    assert.equal(ledger[0].picks.length,n);
  }
});
