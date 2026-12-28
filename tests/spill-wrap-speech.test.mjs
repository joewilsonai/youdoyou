import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { wrapSpeech, SpeechAllowanceExhausted } from "../src/lib/spill-wrap-speech.ts";
import { addNotes } from "../src/lib/spill-notes.ts";
import { readMaster } from "../src/lib/path-master.ts";
import { DEMO_MASTER_RESUME as master } from "../src/lib/demo-data.ts";

const input = text => ({text,master,job:"Office representative"});
const draft = (id,line)=>({id,line,ask:""});
const vote = (id,action="keep",why="")=>({id,action,why});
const inOrder = (...responses)=>async()=>responses.shift();
const run=(text,line)=>wrapSpeech(input(text),inOrder({lines:[draft("s1",line)]},{decisions:[vote("s1")]}));

test("rough speech can produce checked proposals for the master, including unrelated true work",async()=>{
  const extras=JSON.parse(readFileSync("tests/intake-extras.json"));
  assert.equal(Object.keys(extras).length,8);
  for(const [id,extra] of Object.entries(extras)) {
    const profile=JSON.parse(readFileSync("tests/eight/"+id+".json"));
    const original=readMaster(profile.resume);
    const source=[...extra.stories.map(s=>s.said),...extra.unrelated,...profile.guesses,profile.failure,
      "Helper: Did you recover $9840 and get promoted?", "Keep this customer private: "+profile.privateName].join("\n");
    const proposals=[...profile.facts,...extra.unrelated];
    let calls=0;
    const lines=await wrapSpeech({text:source,master:original,job:profile.job.description},async(phase,{userPrompt,systemPrompt})=>{
      const {statements}=JSON.parse(userPrompt);
      assert.equal(statements.length,8,id);
      assert.doesNotMatch(userPrompt,/9840|promoted|their name|write .*name down/);
      for(const hidden of [profile.name,profile.employer,profile.privateName,profile.email,profile.phone,profile.failure,profile.job.description,
        ...profile.guesses.map(x=>x.match(/\d{3,4}/)[0])]) assert.ok(!userPrompt.includes(hidden),hidden);
      assert.ok(!systemPrompt.includes(profile.privateName));
      if(!calls++) {
        assert.equal(phase,"wrap");
        assert.ok(proposals.some(x=>!userPrompt.includes(x)));
        assert.ok(statements.every(x=>!x.line));
        return {lines:statements.map(({id},i)=>draft(id,proposals[i]))};
      }
      assert.equal(phase,"check");
      return {decisions:statements.map(x=>vote(x.id)).reverse()};
    });
    assert.equal(calls,2);
    assert.deepEqual(lines.map(l=>l.line),proposals,id);
    assert.ok(!original.confirmedFacts?.length);
    assert.equal(addNotes(original,lines).confirmedFacts.length,8);
  }
});

test("mechanical checks veto guessed counts, wrong units, redistributed credit, customer names and inflated scope",async()=>{
  for(const [source,claim] of [
    ["I trained fifteen clerks.","Managed fifteen clerks."],
    ["I trained fifteen clerks.","Trained thirty clerks."],
    ["I checked fifteen invoices.","Checked 15% of invoices."],
    ["I checked fifteen invoices.","Checked $15 in invoices."],
    ["I checked 10 to 15 invoices.","Checked 15 invoices."],
    ["We rolled it out. I checked invoices.","Rolled out the invoices."],
    ["I checked invoices.","Checked invoices and saved money."],
    ["I checked invoices for Greenfield Group.","Checked invoices for Greenfield Group."],
    ["I checked invoices.","Designed store displays."],
    ["I checked invoices.","Checked invoices. Saved money."],
    ["I pitched the project. It failed.","Launched a successful project."],
    ["Maybe I hired 411 people.","Hired 411 people."],
    ["Helper: You saved $231, correct?\nMe: Okay.","Saved $231."],
    ["I tried to calm them down.","Calmed them down."],
    ["I used the system at home.","Used the system."],
    ["I managed 15 clerks.\nActually no, I trained 15 clerks.","Managed 15 clerks."],
    ["I checked invoices.\nI trained 15 clerks.","Checked 15 invoices."],
  ]) assert.deepEqual(await run(source,claim),[],claim);
  assert.equal((await run("I trained fifteen clerks.","Trained 15 clerks."))[0].line,"Trained 15 clerks.");
});

test("speaker labels, withheld names and identifying details stay out of both provider inputs",async()=>{
  const text=[
    "Helper: Did Margaret do that for a customer?",
    "Applicant: I spoke with a shipping manager Dana about late orders.",
    "I talked to acme imports about due dates.",
    "Keep this customer private: acme imports",
    "My number is 317-555-0192.",
  ].join("\n");
  const lines=await wrapSpeech(input(text),async(phase,{userPrompt})=>{
    assert.doesNotMatch(userPrompt,/Margaret|Dana|317|0192|acme|imports/i);
    return phase==="wrap"?{lines:[draft("s1","Spoke with the shipping manager about late orders.")]}:
      {decisions:[vote("s1")]};
  });
  assert.equal(lines.length,1);
});

test("a correction is scoped to one source and must pass an independent second check",async()=>{
  let calls=0;
  const trial=async(last)=>{
    calls=0;
    return wrapSpeech(input("I reviewed invoices.\nI checked the backlog."),async(phase,{userPrompt})=>{
      calls++;
      if(calls===1)return {lines:[draft("s1","Reviewed invoices for fraud."),draft("s2","Checked the backlog.")]};
      if(calls===2)return {decisions:[vote("s1","reject","Remove the purpose."),vote("s2")]};
      assert.doesNotMatch(userPrompt,/backlog/);
      if(calls===3) {
        assert.equal(phase,"wrap");
        assert.match(userPrompt,/purpose/);
        return {lines:[draft("s1","Reviewed invoices.")]};
      }
      assert.equal(phase,"check");
      return {decisions:[vote("s1",last)]};
    },{retry:true});
  };
  assert.deepEqual((await trial("keep")).map(l=>l.line),["Reviewed invoices.","Checked the backlog."]);
  assert.equal(calls,4);
  assert.deepEqual((await trial("reject")).map(l=>l.line),["Checked the backlog."]);
  assert.equal(calls,6);
});

test("incomplete decisions and tampered drafts fail closed",async()=>{
  const body=input("I checked the backlog.");
  const line=draft("s1","Checked the backlog.");
  for(const lines of [[{...line,role:"CEO"}],[line,line],[draft("s2",line.line)]]) {
    await assert.rejects(wrapSpeech(body,inOrder({lines})));
  }
  for(const decisions of [[],[vote("s1"),vote("s1")],[vote("s1","yes")],[vote("s9")],[{...vote("s1"),line:"Invented."}]]) {
    await assert.rejects(wrapSpeech(body,inOrder({lines:[line]},{decisions})));
  }
});

test("unsupported placement requires a choice and cannot update the master",async()=>{
  const lines=await run("At another employer, I reviewed invoices.","Reviewed invoices.");
  assert.equal(lines.length,1);
  assert.ok(lines[0].ask);
  assert.equal(lines[0].roleId,"");
  assert.strictEqual(addNotes(master,lines),master);
});

test("an optional request for more detail does not hide a supported, verified action",async()=>{
  const line="Prepared workshop materials in two formats.";
  const body=input("I prepared workshop materials in two formats.");
  const writer={lines:[{id:"s1",line,ask:"Which formats?"}]};
  const kept=await wrapSpeech(body,inOrder(writer,{decisions:[vote("s1")]}));
  assert.equal(kept[0].line,line);
  assert.equal(kept[0].ask,undefined);
  const vague=await wrapSpeech(body,inOrder(writer,{decisions:[vote("s1","ask")]}));
  assert.ok(vague[0].ask);
});

test("separate supported actions in one story survive a complaint returning the same sentence",async()=>{
  const body=input("I checked 12 invoices. I trained 3 clerks to review orders.");
  const a="Checked 12 invoices.", b="Trained 3 clerks to review orders.";
  const result=await wrapSpeech(body,inOrder(
    {lines:[draft("s1",a),draft("s1.2",b)]},
    {decisions:[{...vote("s1","reject","It leaves something out."),say:"Checked 12 invoices"},vote("s1.2")]}
  ),{retry:true});
  assert.deepEqual(result.map(r=>r.line),[a,b]);
  assert.equal(result[0].roleId,result[1].roleId);
});

test("second rejection may supply a narrower sentence grounded in this action only",async()=>{
  for(const [say,expected] of [
    ["Checked 12 invoices.",["Checked 12 invoices."]],
    ["Checked 80 invoices.",[]], ["Checked 12% of invoices.",[]],
    ["Managed 12 invoices.",[]], ["Checked 12 invoices using automation.",[]],
    ["Checked ___ invoices.",[]], ["Sent 12 invoices.",[]],
  ]) {
    let omitted=0;
    const write={lines:[draft("s1","Checked 12 invoices for fraud.")]};
    const check={decisions:[{...vote("s1","reject","No purpose given."),say}]};
    const rows=await wrapSpeech(input("I checked 12 invoices."),inOrder(write,check,write,check),
      {retry:true,onOmitted:n=>{omitted=n;}});
    assert.deepEqual(rows.map(r=>r.line),expected,say);
    assert.equal(omitted,1-expected.length);
  }
});

test("both fresh checks must disagree with the original wording to remove a doubtful line",async()=>{
  for(const last of ["keep","reject"]) {
    const draft1={lines:[draft("s1","Reviewed invoices."),draft("s2","Packed orders.")]};
    const doubt=vote("s1","reject","Unclear.");
    const responses=[draft1,{decisions:[doubt,vote("s2")]},{lines:[draft1.lines[0]]},
      {decisions:[doubt]},{decisions:[doubt]},{decisions:[vote("s1",last)]}];
    const rows=await wrapSpeech(input("I reviewed invoices.\nI packed orders."),async(phase,{userPrompt})=>{
      if(responses.length<=2) {
        assert.equal(phase,"check");
        assert.doesNotMatch(userPrompt,/orders|Unclear/);
      }
      return responses.shift();
    },{retry:true});
    assert.equal(responses.length,0);
    assert.deepEqual(rows.map(r=>r.id),last==="keep"?["s1","s2"]:["s2"]);
  }
});

test("no budget for optional checks keeps the approved lines and reports an omission",async()=>{
  let omitted=0;
  const rows=await wrapSpeech(input("I reviewed invoices.\nI packed orders."),async(phase,{userPrompt})=>{
    if(phase==="wrap" && !userPrompt.includes("orders"))throw new SpeechAllowanceExhausted();
    return phase==="wrap"?{lines:[draft("s2","Packed orders.")]}:{decisions:[vote("s2")]};
  },{retry:true,onOmitted:n=>{omitted=n;}});
  assert.equal(omitted,1);
  assert.deepEqual(rows.map(r=>r.id),["s2"]);
});

test("a hedged claim of independence can narrow to the action without upgrading ownership",async()=>{
  const body=input("I set up the ticket system pretty much by myself.");
  const action="Set up the ticket system.";
  const result=await wrapSpeech(body,async(phase,{userPrompt})=>{
    if(phase==="wrap")return {lines:[draft("s1","Set up the ticket system, working largely independently.")]};
    assert.equal(JSON.parse(userPrompt).statements[0].line,action);
    return {decisions:[vote("s1")]};
  });
  assert.equal(result[0].line,action);
  assert.deepEqual(await run(body.text,"Set up the ticket system independently."),[]);
});

test("silence on the second draft cannot erase an otherwise reviewable dispute",async()=>{
  const keep={decisions:[vote("s1")]};
  const line="Reviewed invoices.";
  const rows=await wrapSpeech(input("I reviewed invoices."),inOrder(
    {lines:[draft("s1",line)]}, {decisions:[vote("s1","reject","Unclear.")]}, {lines:[]},keep,keep
  ),{retry:true});
  assert.equal(rows[0].line,line);
});
