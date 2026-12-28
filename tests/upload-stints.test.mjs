import test from "node:test";
import assert from "node:assert/strict";
import { applyMasterFoldPatch } from "../src/lib/ai-engine.ts";
import { editUpload } from "../src/lib/path-writing.ts";
import { readMaster } from "../src/lib/path-master.ts";

test("an undated return and a transfer are distinct, including on a reversed re-upload", () => {
  const job = { role: "Teller", company: "Loon Bank", location: "Stowe", dates: "" };
  const roles = [
    { ...job, bullets: ["Balanced the cash drawer."] },
    { ...job, location: "York", bullets: ["Handled currency exchange."] },
    { ...job, bullets: ["Opened accounts."] },
  ];
  const { masterResume } = applyMasterFoldPatch({}, { newRoles: roles });
  assert.deepEqual(masterResume.experience.map(({ role, company, location, dates, bullets }) => ({ role, company, location, dates, bullets })), roles);
  assert.equal(new Set(masterResume.experience.map(r => r.id)).size, 3);
  const again = applyMasterFoldPatch(masterResume, { newRoles: roles.toReversed() });
  assert.deepEqual(again.masterResume.experience, masterResume.experience);
});

test("a reviewer cannot approve a rewrite that strips a job of all its duties", async () => {
  const raw = "Fay Lopez\nExperience\nSupervisor | Red Mill | 2020 - Present\n- Trained cashiers.";
  const original = readMaster(raw);
  assert.equal(original.experience[0].bullets.length, 1);
  const result = await editUpload(raw, async stage => stage === "edit"
    ? { jobs: [{ at: 3, note: "", bullets: [] }], skills: [], education: [], summary: "", breaks: [], ask: [] }
    : { added: [], lost: [] });
  assert.deepEqual(result.master, original);
  assert.ok(result.checks.length);
});
