import assert from "node:assert/strict";
import {test} from "node:test";
import {confirmationOptions, confirmFacts} from "../src/lib/confirm-facts.ts";
const role={id:"e1",company:"Maple Clinic",role:"Office Manager",dates:"2020–24",location:"",bullets:["Ran scheduling and billing for 4 doctors."]};
const original={headline:role.role,summary:"Clinic operations.",coreCompetencies:["Scheduling"],experience:[role]};
const addition="Trained 3 new hires.";
const draft={...original,coreCompetencies:["Scheduling","Payroll"],experience:[{...role,bullets:["Reduced no-shows by 38%.",addition]}]};
test("confirming a single fact adds only that item with its provenance",()=>{
 const changes=confirmationOptions(original,draft);
 assert.equal(changes.length,3);
 const selection=changes.find(c=>c.text===addition);
 assert.deepEqual(confirmFacts(original,draft,[]),original);
 const next=confirmFacts(original,draft,[selection.key]);
 assert.deepEqual(next.experience[0].bullets,[...role.bullets,addition]);
 assert.deepEqual(next.coreCompetencies,["Scheduling"]);
 assert.equal(next.confirmedFacts[0].source,"user");
 assert.equal(next.confirmedFacts[0].roleId,"e1");
 assert.deepEqual(confirmFacts(next,draft,[selection.key]),next);
 assert.equal(original.experience[0].bullets.length,1);
});
test("a confirmation cannot move to another employer, role, or later edit",()=>{
 const key=confirmationOptions(original,draft).find(c=>c.text===addition).key;
 for(const change of [{company:"Other"},{role:"COO"},{id:"e2"},{dates:"2000"},{bullets:["Changed"]}]) {
   const changed={...draft,experience:[{...draft.experience[0],...change}]};
   assert.deepEqual(confirmFacts(original,changed,[key]),original);
 }
});
