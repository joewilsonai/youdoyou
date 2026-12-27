import {test,beforeEach} from "node:test";
import assert from "node:assert/strict";
import {db,resetDb} from "./fake-supabase.mjs";
import {authorizeRun, readInput, routeError, getOwnerMetrics, getAccess, getQuota, requireAccess} from "../src/lib/rate-limit.ts";

const uid="5e06416e-dac8-4df9-9d99-e56ee7ceadf1";
const user={id:uid,email:"member@example.test"};
let calls=[], state;
const req=(payload,headers={})=>new Request("https://example.test/api/evaluate",{method:"POST",headers,body:JSON.stringify(payload)});
const run=(payload={},headers={},id="evaluate")=>authorizeRun(req(payload,headers),payload,id);
const refused=(promise,status)=>assert.rejects(promise, e=>routeError(e).status===status);
beforeEach(()=>{
  resetDb({user}); calls=[];
  Object.assign(process.env,{YDY_PREVIEW_OPEN:"true",YDY_OWNER_ID:"56f24018-1e0a-41b3-b1a5-cce3233d5e41",OPENROUTER_API_KEY:"fake",OPENROUTER_MODEL:"fake/model",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:12345"});
  state={status:"active",enabled:true,owner:false,used:1,limit:3,people:2,waiting:0,runs:2,spentMicros:340000,budgetMicros:10_000_000};
  db.preview=async (name,params)=>{assert.equal(name,"ydy_access");calls.push(params);return {data:state,error:null}};
});
test("membership and ownership come from the verified user",async()=>{
  db.user=null; await refused(run(),401);assert.deepEqual(calls,[]);
  assert.equal((await getAccess()).status,"guest");
  db.user=user;assert.equal(await getOwnerMetrics(),null);
  await refused(run({},{},"live-session"),403);
  process.env.YDY_PREVIEW_OPEN="false"; await refused(run(),403);
  assert.equal((await getAccess()).status,"closed");
  process.env.YDY_OWNER_ID=uid;state.members=[];state.owner=true;
  assert.ok(await getOwnerMetrics());assert.equal(calls.at(-1).p_owner,true);
});
test("account-bound runs reject other origins and reserve before returning credentials",async()=>{
  await refused(run({},{origin:"https://another.example"}),403);
  const r=await run({model:"surprise",owner:true},{"x-forwarded-for":"1.2.3.4"});
  assert.equal(r.model,"fake/model");assert.equal(r.apiKey,"fake");
  assert.equal(calls.length,1);assert.equal(calls[0].p_user,uid);assert.equal(calls[0].p_owner,false);
  assert.equal(calls[0].p_action,"hosted");assert.ok(calls[0].p_micros>0);
  for (const [status,http] of [["waiting",403],["limit",429],["budget",429],["paused",503],["bad",503]]) {
    state.status=status;await refused(run(),http);
  }
  db.preview=async()=>({data:null,error:{message:"private detail"}});
  await refused(run(),503);
});
test("BYOK never falls back or crosses providers",async()=>{
  await refused(run({mode:"byok"}),400);
  await refused(run({},{"x-gemini-key":"g","x-openrouter-key":"o"},"find-direct-link"),400);
  const r=await run({mode:"byok",provider:"openai"},{"x-byok-key":"personal"});
  assert.equal(r.apiKey,"personal");assert.equal(calls[0].p_action,"byok");
  assert.equal(calls[0].p_micros,0);
  assert.equal((await run({},{"x-gemini-key":"g"},"find-direct-link")).provider,"gemini");
});
test("access controls distinguish search and page reads",async()=>{
  await requireAccess(req({}),"search");await requireAccess(req({}),"external");
  assert.deepEqual(calls.map(c=>c.p_action),["search","external"]);
});
test("streaming JSON rejects oversized and deeply nested input before processing",async()=>{
  await refused(readInput(req({rawText:"x".repeat(40001)})),413);
  await refused(readInput(req({rows:Array(25).fill("x".repeat(10000))})),413);
  await refused(readInput(req({rawResumeText:"🙃".repeat(40000)})),413);
  await refused(readInput(req({rows:Array(40).fill(0).reduce(v=>[v],0)})),413);
  await refused(readInput(req([])),400);
  assert.deepEqual(await readInput(req({name:"Ada"})),{name:"Ada"});
});

test("browser requests can use a matching loopback host after Next normalizes localhost",async()=>{
  const request=new Request("http://localhost:43198/api/access",{headers:{origin:"http://127.0.0.1:43198",host:"127.0.0.1:43198"}});
  assert.equal((await requireAccess(request)).userId,uid);
  await refused(requireAccess(new Request(request.url,{headers:{origin:"http://other.test:43198",host:"127.0.0.1:43198"}})),403);
});

test("a missing or invalid daily cap blocks hosted work without locking the workspace or personal keys", async () => {
  for (const cap of [0, -1, null, undefined, "10000000", 1.2, 2_147_483_648]) {
    state.budgetMicros = cap;
    const quota = await getQuota();
    assert.equal(quota.allowed, false);
    assert.equal(quota.hostedKeyAvailable, false);
    assert.equal(quota.globalRemaining, 0);
    assert.equal(quota.remaining, 0);
    await refused(run(), 503);
    assert.equal((await getAccess()).status, "active");
    assert.equal((await run({ mode: "byok" }, { "x-byok-key": "personal" })).byok, true);
  }
  process.env.YDY_OWNER_ID = uid;
  assert.equal((await getOwnerMetrics()).budgetMicros, 0);
});

test("a hosted reservation must fit the returned daily budget and include this run", async () => {
  state.budgetMicros = 12_750_000;
  state.spentMicros = 12_570_000;
  assert.equal((await getQuota()).globalRemaining, 1);
  state.spentMicros = state.budgetMicros;
  const last = await run();
  assert.equal(last.quota.allowed, false);
  assert.equal(last.quota.globalRemaining, 0);
  state.spentMicros++;
  await refused(run(), 503);
  state.spentMicros = 0;
  await refused(run(), 503);
});

test("member calls above three need both the server and the account setting", async (t) => {
  const old = process.env.YDY_MEMBER_CALLS;
  t.after(() => {
    if (old === undefined) delete process.env.YDY_MEMBER_CALLS;
    else process.env.YDY_MEMBER_CALLS = old;
  });
  state.limit = 6;
  state.used = 4;
  delete process.env.YDY_MEMBER_CALLS;
  assert.equal((await getQuota()).dailyLimit, 3);
  await refused(run(), 503);
  assert.equal(calls.at(-1).p_action, "hosted");
  process.env.YDY_MEMBER_CALLS = "6";
  state.limit = 3;
  assert.equal((await getQuota()).remaining, 0);
  assert.equal(calls.at(-1).p_action, "status6");
  await refused(run(), 503);
  state.limit = 6;
  assert.equal((await run()).quota.remaining, 2);
  assert.equal(calls.at(-1).p_action, "hosted6");
  state.used = 7;
  await refused(run(), 503);
  state.limit = 30;
  state.used = 2;
  await refused(run(), 503);
});

test("the admission and settlement functions keep separate inputs", async () => {
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile(new URL("../sql/preview.sql", import.meta.url), "utf8");
  const [access, settlement] = sql.split("create or replace function public.ydy_settle_hosted(");
  assert.ok(settlement);
  assert.equal(sql.includes(String.raw`\n`), false);
  assert.match(access, /member_calls integer not null default 3 check \(member_calls in \(3,6\)\)/);
  assert.match(access, /'status6'/);
  assert.match(access, /'hosted6'/);
  assert.match(access, /least\(member_limit, requested_limit\)/);
  assert.doesNotMatch(settlement, /\b(?:allowance|member_limit|member_calls|p_owner|p_action)\b/);
});

test("the owner cannot exceed thirty calls even with a higher reported allowance", async () => {
  process.env.YDY_OWNER_ID = uid;
  state.owner = true;
  state.limit = 50;
  assert.equal((await getQuota()).dailyLimit, 30);
  await refused(run(), 503);
  state.limit = 30;
  state.used = 30;
  assert.equal((await run()).quota.remaining, 0);
  state.used++;
  await refused(run(), 503);
});
