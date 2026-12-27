import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {readMaster} from "../src/lib/path-master.ts";
for(const f of readdirSync("tests/eight")){
 const a=JSON.parse(readFileSync("tests/eight/"+f));
 test(a.id+" imports contact, employer, role, dates and both jobs",()=>{
   const m=readMaster(a.resume);
   assert.equal(m.fullName,a.name);assert.equal(m.email,a.email);assert.equal(m.location,a.city);
   assert.equal(m.phone.replace(/\D/g,""),a.phone);
   assert.equal(m.experience[0]?.company,a.employer);
   assert.equal(m.experience[0].role,a.title);
   assert.ok(m.experience[0].dates.includes(a.start)&&m.experience[0].dates.includes(a.end));
   assert.equal(m.experience.length,2);assert.equal(new Set(m.experience.map(x=>x.id)).size,2);
   assert.ok(m.experience.every(r=>r.bullets.length));
 });
}
test("a free-standing list of tools after a job is not work done at that employer",()=>{
 const m=readMaster(JSON.parse(readFileSync("tests/eight/graduate.json")).resume);
 assert.ok(m.coreCompetencies.includes("Google Sheets"));
 assert.ok(!m.experience.some(x=>x.bullets.join(" ").includes("Google Sheets")));
});
test("a diploma and active license survive import separately from employment",()=>{
 const m=readMaster(JSON.parse(readFileSync("tests/eight/nurse.json")).resume);
 assert.ok(JSON.stringify(m.education).includes("Nursing diploma"));
 assert.ok(m.certifications.some(x=>x.includes("BLS")));
});
