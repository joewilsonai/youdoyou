import assert from "node:assert/strict";
import test from "node:test";
import { extractText } from "unpdf";
import mammoth from "mammoth";
import { resumeDocument } from "../src/lib/resume-documents.ts";
import { assess, evidenceForJob } from "../src/lib/resume-tailor.ts";

test("an older decisive achievement makes page one with a dozen jobs still on the page list", async () => {
  const experience = Array.from({ length: 12 }, (_, i) => ({
    id: "shift-" + i, role: "Warehouse Supervisor", company: "Northwoods Distribution Warehouse " + (100 + i),
    location: "Fish Creek, WI", dates: (2024 - 2 * i) + " – " + (2026 - 2 * i),
    bullets: Array.from({ length: i < 5 ? 7 : 6 }, (_, j) =>
      `Trained ${4 + j + i} new warehouse staff on receiving, packing, returns and recording incoming shipments accurately during a busy period.`),
  }));
  const proof = "Reduced shipping losses by 42% by inspecting outgoing freight before sealing the trailers.";
  experience[10].bullets[4] = proof;
  const master = {
    fullName: "Dale Heron", location: "Fish Creek, WI", email: "dale@example.test", phone: "",
    headline: "Warehouse Supervisor", summary: "Most recently led receiving at a regional distribution center.",
    experience, certifications: ["Forklift operator", "First aid", "Cold storage", "Inbound logistics",
      "Dispatch", "Fleet operations", "Export documentation", "Pallet safety", "Receiving", "Freight inspection"], projects: [], targetRoles: [],
    education: [{ school: "New River College", degree: "BA", year: "2001" }],
    coreCompetencies: ["Receiving", "Training", "Packing", "Shipping", "Freight inspections"],
  };
  const requirement = "Experience reducing shipping losses";
  const job = { title: "Warehouse Supervisor", company: "Vector", location: "Fish Creek, WI", salaryRange: "",
    rawText: requirement + ". Train warehouse staff on packing and receiving." };
  const { tailored } = assess(evidenceForJob(master, [], job), {
    priority: ["b10.4"], evaluation: { overallScore: 4, blockB_matches: [
      { requirement, status: "verified", evidenceId: "b10.4", evidenceQuote: proof, severity: "high" },
    ] },
  });
  assert.equal(master.experience.flatMap(role => role.bullets).length, 77);
  assert.match(tailored.summary, /42%/);
  assert.equal(tailored.experience[10].bullets[0], proof);
  const pdf = await resumeDocument(master, tailored, "pdf");
  const { text, totalPages } = await extractText(new Uint8Array(await pdf.arrayBuffer()));
  assert.match(text[0], /42%/);
  assert.ok(totalPages <= 2, `PDF occupied ${totalPages} pages`);
  const word = await resumeDocument(master, tailored, "docx");
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(await word.arrayBuffer()) });
  for (const role of experience) {
    assert.ok(text.join(" ").includes(role.company));
    assert.ok(value.includes(role.company));
  }
});
