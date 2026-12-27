import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync,readdirSync} from "node:fs";
const files=readdirSync("tests/eight").filter(x=>x.endsWith(".json"));
test("eight applicants carry independent evidence, exclusions and employer links",()=>{
  assert.equal(files.length,8);
  const facts=new Set(),jobs=new Set();
  for(const f of files){
    const p=JSON.parse(readFileSync("tests/eight/"+f));
    assert.equal(p.id+".json",f);
    assert.match(p.email,/@example\.test$/);
    for(const field of ["name","phone","email","title","employer","start","end"])assert.ok(p.resume.includes(p[field]),p.id+" "+field);
    assert.ok(p.job.description && p.job.evidence && p.job.checked && p.failure && p.privateName && p.style);
    assert.equal(new URL(p.job.url).protocol,"https:");
    jobs.add(p.job.url);
    assert.equal(p.guesses.length,2);
    assert.equal(p.facts.length,6);
    for(const sentence of p.facts){
      assert.ok(!p.resume.includes(sentence) && !sentence.includes(p.privateName));
      facts.add(sentence);
    }
    for(const guess of p.guesses)assert.match(guess,/\d{3}/);
  }
  assert.equal(facts.size,48);assert.equal(jobs.size,8);
});
