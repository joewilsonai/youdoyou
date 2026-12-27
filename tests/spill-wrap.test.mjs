import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { DEMO_MASTER_RESUME as master } from "../src/lib/demo-data.ts";
import { db, resetDb } from "./fake-supabase.mjs";
import { POST } from "../src/app/api/spill-notes/route.ts";
import { wrapSpill } from "../src/lib/spill-wrap.ts";

const origin = "https://demo.example.test";
const text = "I prepared the opening checklist.\nI reconciled late invoices.\nHelper: You generated $3000 in savings.\nKeep this customer private: Woodland Tools";
const body = {master,text,job:"Office clerk"};
const post = (input=body, headers={}) => POST(new Request(origin+"/api/spill-notes",{
  method:"POST", headers:{"Content-Type":"application/json",origin,...headers}, body:JSON.stringify(input)
}));
const user = {id:"aaaaaaaa-0000-0000-0000-abcd12345678"};
const decision = (ids, value = "keep") => ({
  decisions: ids.map(id => ({id, action:value}))
});
const calls=[];
const reservations=[];
let used;
let reply;
mock.method(globalThis, "fetch", async (url, init) => {
  const p=JSON.parse(init.body);
  calls.push({url, ...p});
  return Response.json({object:"chat.completion",id:"gen-fixture18921", usage:{
    is_byok:false, cost:0.0092, prompt_tokens:200, completion_tokens:30, total_tokens:230,
  },choices:[{finish_reason:"stop",message:{content:JSON.stringify(reply())}}]});
});
beforeEach(()=>{
  process.env.OPENROUTER_API_KEY="fake-site-token";
  process.env.OPENROUTER_MODEL="fake/sandbox";
  process.env.YDY_APP_ORIGIN=origin;
  resetDb({user});
  calls.length=reservations.length=used=0;
  reply=()=>decision(["note-1","note-2"]);
  db.preview=(_,args)=>{
    const hosted=args.p_action==="hosted";
    const allowed=used < 3;
    if(hosted && allowed) {
      used++;
      reservations.push(args);
    }
    return {data:{status:hosted && !allowed ? "limit":"active",enabled:true,limit:3,used,
      spentMicros:used*180000, budgetMicros:10000000},error:null};
  };
});

test("both passes are independent, paid only after reservation and restricted to applicant-owned IDs",async()=>{
  const result = await post();
  assert.equal(result.status,200);
  const {lines}=await result.json();
  assert.equal(lines.length,2);
  assert.equal(lines[0].line,"Prepared the opening checklist.");
  assert.equal(calls.length,2);
  assert.equal(reservations.length,2);
  for(const r of reservations) {
    assert.equal(r.p_micros,180000);
    assert.equal(r.p_user,user.id);
  }
  for(const call of calls) {
    assert.equal(call.url,"https://openrouter.ai/api/v1/chat/completions");
    assert.equal(call.model,"fake/sandbox");
    assert.equal(call.provider.allow_fallbacks,false);
    assert.equal(call.provider.data_collection,"deny");
    assert.ok(!call.tools);
    assert.doesNotMatch(JSON.stringify(call),/Woodland Tools|3000|fake-site-token/);
    assert.ok(!JSON.stringify(call).includes(master.email));
    assert.equal(call.messages[0].role,"system");
    assert.ok(!call.messages[0].content.includes("Office clerk"));
  }
  assert.equal((await post()).status,429);
  assert.equal(calls.length,2);
});

test("missing access, closed funding, bad origins, malformed notes and credentials do not reach a model",async()=>{
  db.user=null;
  assert.equal((await post()).status,401);
  db.user=user;
  assert.equal((await post(body,{origin:"https://other.example.test"})).status,403);
  for(const input of [{...body,model:"free/foo"},{...body,master:{}},{...body,text:""},{...body,text:"x".repeat(40001)}]) {
    assert.ok([400,413].includes((await post(input)).status));
  }
  assert.equal((await post(body,{"x-byok-key":"secret"})).status,400);
  delete process.env.OPENROUTER_API_KEY;
  assert.equal((await post()).status,503);
  assert.equal(calls.length,0);
  assert.equal(reservations.length,0);
});

test("malformed review, extra claims and unknown IDs cannot become lines",async()=>{
  for(const invalid of [
    {},{decisions:[]},decision(["note-1","note-1"]),decision(["note-1","bad"]),
    decision(["note-1","note-2"],"yes"),{...decision(["note-1","note-2"]),line:"Supervised 700 people."},
    {decisions:[{id:"note-1",action:"keep",line:"Fake outcome"},{id:"note-2",action:"keep"}]}
  ]) {
    await assert.rejects(wrapSpill(body,async phase=>phase==="wrap"?decision(["note-1","note-2"]):invalid));
  }
  reply=()=>({whoops:"private data"});
  const r=await post();
  assert.ok(r.status>=500);
  assert.doesNotMatch(await r.text(),/private data/);
  assert.equal(calls.length,1);
});

test("the checker can veto a claim or flag an unclear project but cannot supply words",async()=>{
  const result=await wrapSpill(body,async phase=>phase==="wrap"?decision(["note-1","note-2"]):
    {decisions:[{id:"note-1",action:"reject"},{id:"note-2",action:"ask"}]});
  assert.deepEqual(result,[{id:"note-2",line:"Reconciled late invoices.",roleId:master.experience[0].id,ask:"Which project was this for?"}]);
});

test("no eligible notes, no paid call",async()=>{
  const r=await post({...body,text:"I think it was 500 jobs. Maybe 600?"});
  assert.deepEqual(await r.json(),{lines:[]});
  assert.equal(calls.length,0);
  assert.equal(reservations.length,0);
});

test("a second-tab reservation can halt the checker without releasing unchecked notes",async()=>{
  reply=()=>{used=3;return decision(["note-1","note-2"])};
  const r=await post();
  assert.equal(r.status,429);
  assert.ok(!(await r.json()).lines);
  assert.equal(calls.length,1);
});

test("speech mode reserves twice, checks only candidate edits and never accepts retry options",async()=>{
  for(const invalid of [{...body,speech:"yes"},{...body,speech:true,retry:true}]){
    assert.equal((await post(invalid)).status,400);
  }
  assert.equal(calls.length,0);
  reply=()=>calls.length===1 ? {lines:[
    {id:"s1",line:"Prepared an opening checklist.",ask:""},
    {id:"s2",line:"Reconciled 3000 late invoices.",ask:""},
  ]} : {decisions:[{id:"s1",action:"keep",why:""}]};
  const result=await post({...body,speech:true});
  assert.equal(result.status,200);
  const {lines}=await result.json();
  assert.equal(lines.length,1);
  assert.equal(lines[0].line,"Prepared an opening checklist.");
  assert.equal(calls.length,2);
  assert.equal(reservations.length,2);
  for(const call of calls){
    assert.doesNotMatch(JSON.stringify(call),/Woodland Tools|3000|fake-site-token|Office clerk/);
    assert.ok(!JSON.stringify(call).includes(master.fullName));
  }
  assert.equal((await post({...body,speech:true})).status,429);
  assert.equal(calls.length,2);
});

test("failed speech review returns no drafts, allowing local review without a third spend",async()=>{
  reply=()=>calls.length===1 ? {lines:[{id:"s1",line:"Prepared an opening checklist.",ask:""}]} :
    {decisions:[{id:"s1",action:"keep",why:"",edit:"Unverified provider text."}]};
  const result=await post({...body,speech:true});
  assert.equal(result.status,503);
  assert.doesNotMatch(await result.text(),/Prepared an opening|Unverified/);
  assert.equal(calls.length,2);
});
