import {test} from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import {letterRequirements as requirements} from "../src/lib/letter-requirements.ts";
import {applicationCopy} from "../src/lib/application-copy.ts";
import {exportCareerOpsKitZip} from "../src/lib/career-ops-export.ts";
import {DEMO_MASTER_RESUME as master, DEMO_WORKSPACES} from "../src/lib/demo-data.ts";

test("the form can require an upload or text even if the job description is silent or optional", () => {
  for (const text of ["", "Clinic role", "Cover letter optional.", "No cover letter required.", "We do not require a cover letter.", "Cover letter not mandatory"]) {
    assert.equal(requirements(text).requested,false);
    assert.equal(requirements(text).allowDraft,true);
    for (const field of ["upload", "paste"]) {
      const rule = requirements(text,field);
      assert.equal(rule.required,true);
      assert.equal(rule.allowDraft,true);
      assert.match(rule.message, field === "paste" ? /Text required/ : /Upload required/);
    }
  }
  assert.match(requirements("A cover letter is required.", "optional").message,/posting requests/);
  assert.equal(requirements("Please include a cover letter.", "none").conflict,true);
});

test("a ban, a conflict or an own-writing policy keeps the generated letter out of the application folder", async () => {
  for (const rawText of ["Do not include a cover letter.", "Instead of a cover letter, answer the questions.",
    "Please do not use AI to write your cover letter."]) {
    const ws = {...DEMO_WORKSPACES[0],letterField:"upload",job:{...DEMO_WORKSPACES[0].job,rawText}};
    const copy = applicationCopy(master,ws);
    assert.ok(copy.headline);
    assert.equal(copy.coverLetter,"");
    const zip = await JSZip.loadAsync(await (await exportCareerOpsKitZip(master,ws,"modern")).arrayBuffer());
    assert.equal(zip.file(/cover-letter/).length,0);
  }
  assert.equal(requirements("Do not provide a cover letter.","paste").conflict,true);
  assert.equal(requirements("", "own").allowDraft,false);
  assert.equal(requirements("", "none").allowDraft,false);
});

test("an applicant's own reason stays with the correct opening, including the exported letter",async()=>{
  const ws=DEMO_WORKSPACES[0];
  const text="I want to join a team that treats accessibility as part of design.";
  const letterReason={jobId:ws.job.id,company:ws.job.company,title:ws.job.title,text};
  const next={...ws,letterReason,letterField:"optional"};
  const drafted=applicationCopy(master,next);
  assert.ok(drafted.coverLetter.includes(text));
  assert.ok(!drafted.about.includes(text));
  for(const job of [{...ws.job,id:"other"},{...ws.job,company:"Different"},{...ws.job,title:"Other"}]){
    assert.ok(!applicationCopy(master,{...next,job}).coverLetter.includes(text));
  }
  const zip=await JSZip.loadAsync(await (await exportCareerOpsKitZip(master,next,"modern")).arrayBuffer());
  assert.ok((await zip.file(/cover-letter/)[0].async("string")).includes(text));
  assert.ok(!(await zip.file("cv.md").async("string")).includes(text));
});
