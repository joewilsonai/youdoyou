import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import mammoth from "mammoth";
import { extractText, getDocumentProxy, inspectPages } from "unpdf";
import { renderAtsCvHtml } from "../src/lib/cv-renderer.ts";
import { resumeDocument } from "../src/lib/resume-documents.ts";

function example() {
  const experience = [
    ["Director of Operations", "Bell & Finch", "2023 – Present"],
    ["Regional Manager", "Northlake Clinics", "2020 – 2023"],
    ["Practice Manager", "Rivière Medical", "2017 – 2020"],
    ["Office Supervisor", "Larchwood Health", "2014 – 2017"],
    ["Office Coordinator", "Cedar Family Care", "2011 – 2014"],
  ].map(([role, company, dates], index) => ({
    id: String(index),
    role, company, dates,
    location: "Montréal, QC",
    bullets: [
      `Redesigned the intake workflow with nurses and front office staff to cut check-in time by ${24 - index}%.`,
      `Trained ${19 - index} coordinators to schedule follow-up appointments before patients left the office.`,
      `Reconciled referral reports across ${8 - index} sites and worked with team leads to resolve delayed bookings.`,
      `Reduced missed appointments by ${15 - index}% through a bilingual reminder program for patients and families.`,
    ],
  }));
  const tailored = {
    headline: "Clinic Operations Director",
    summary: "Leads patient access and scheduling across bilingual clinics. Builds practical systems for referrals, staffing and follow-up care.",
    coreCompetencies: ["Patient access", "Staff training", "Scheduling", "Process improvement", "Budgeting"],
    experience,
    projects: [{
      id: "outreach", name: "Accès aux soins", tech: ["Excel", "SQL"],
      summary: "Published a dashboard tracking referral delays and wait times < 5 days.",
      link: "https://example.org/access",
    }],
    diffs: [{ before: "PRIVATE CONTENT" }],
    integrityAudit: { fabricatedSkillsCount: 0, unverifiedTermsFlagged: [], auditNote: "PRIVATE CONTENT" },
  };
  const master = {
    fullName: "Zoë Łukasiewicz-García",
    location: "Montréal, QC", email: "zoe@example.org", phone: "+1 514 555 0132",
    linkedin: "linkedin.com/in/zoe-example", website: "example.org",
    headline: tailored.headline, summary: tailored.summary, targetRoles: [],
    coreCompetencies: [...tailored.coreCompetencies, "PRIVATE CONTENT"],
    experience: structuredClone(experience), projects: structuredClone(tailored.projects),
    education: [{ degree: "BSc in Management", school: "Université du Nord", year: "2011" }],
    certifications: ["Certified Practice Manager"],
  };
  return { master, tailored };
}

function checkText(text, master, tailored) {
  const readable = text.replace(/\s+/gu, " ");
  assert.doesNotMatch(readable, /PRIVATE CONTENT|\uFFFD/);
  let index = 0;
  for (const value of [
    master.fullName, tailored.headline, master.location, master.email, master.phone,
    master.linkedin, master.website, "Professional Summary", tailored.summary,
    "Core Competencies", ...tailored.coreCompetencies, "Work Experience",
    ...tailored.experience.flatMap(e => [e.role, e.company, e.dates, e.location, ...e.bullets]),
    "Projects", tailored.projects[0].name, "Excel", "SQL", tailored.projects[0].summary,
    "Education", "BSc in Management", "Université du Nord", "2011",
    "Certifications", "Certified Practice Manager",
  ]) {
    const position = readable.indexOf(value, index);
    assert.ok(position >= 0, `Missing or out of order: ${value}`);
    index = position + value.length;
  }
}

test("PDF has two pages of visible selectable text in reading order", async () => {
  const { master, tailored } = example();
  const blob = await resumeDocument(master, tailored, "pdf");
  assert.equal(blob.type, "application/pdf");
  assert.equal(await blob.slice(0, 5).text(), "%PDF-");
  const pdf = await getDocumentProxy(blob);
  try {
    const { totalPages, text } = await extractText(pdf);
    assert.equal(totalPages, 2);
    checkText(text.join(" "), master, tailored);
    for (const page of (await inspectPages(pdf)).pages) {
      assert.equal(page.imageCount, 0);
      assert.equal(page.invisibleTextLength, 0);
      assert.ok(page.textLength > 200);
    }
    for (const job of tailored.experience) {
      const page = text.find(t => t.includes(job.role));
      assert.ok(page.includes(job.bullets[0]), "Keep a job heading with its first accomplishment");
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
});

test("Word contains editable paragraphs, native pagination rules and literal Unicode text", async () => {
  const { master, tailored } = example();
  const blob = await resumeDocument(master, tailored, "docx");
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const buffer = Buffer.from(await blob.arrayBuffer());
  const document = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const xml = await document.file("word/document.xml").async("string");
  assert.match(xml, /<w:keepNext/);
  assert.match(xml, /<w:widowControl/);
  assert.match(xml, /<w:pgSz/);
  assert.doesNotMatch(xml, /<w:(tbl|drawing|altChunk|instrText)\b/);
  const { value } = await mammoth.extractRawText({ buffer });
  checkText(value, master, tailored);
});

for (const format of ["pdf", "docx"]) {
  test(`${format} refuses unsupported edits even when the draft's audit is clean`, async () => {
    const { master, tailored } = example();
    tailored.experience[1].bullets.push("Cleared 9,999 referrals in one day.");
    await assert.rejects(resumeDocument(master, tailored, format), /review|verify|confirm/i);
  });
}

test("a long paragraph flows to additional pages without clipping the end", async () => {
  const { master, tailored } = example();
  master.summary = tailored.summary = "Team member. ".repeat(600) + "End of summary.";
  const blob = await resumeDocument(master, tailored, "pdf");
  const { totalPages, text } = await extractText(blob, { mergePages: true });
  assert.ok(totalPages > 2);
  assert.equal(text.match(/Team member\./g)?.length, 600);
  assert.ok(text.includes("End of summary."));
  assert.ok(text.includes(master.certifications[0]));
});

test("the PDF never silently drops characters outside the embedded font", async () => {
  const { master, tailored } = example();
  master.fullName = "Zoë 李";
  const word = await resumeDocument(master, tailored, "docx");
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(await word.arrayBuffer()) });
  assert.ok(value.includes(master.fullName));
  await assert.rejects(resumeDocument(master, tailored, "pdf"), /Word|DOCX/);
});

test("long jobs can break between accomplishments without displacing the entire job", async () => {
  const { master, tailored } = example();
  const bullets = [
    "First action.",
    ...["Second", "Third", "Fourth"].map(label => label + " " + "Filled a role. ".repeat(35) + "Completed the step."),
  ];
  master.experience[2].bullets = tailored.experience[2].bullets = bullets;
  const { text } = await extractText(await resumeDocument(master, tailored, "pdf"));
  assert.match(text[0], /First action\./);
  assert.match(text[1], /Fourth/);
  checkText(text.join(" "), master, tailored);
});

test("a short work history shows the first achievement with its employer ahead of the skill list", async () => {
  const { master, tailored } = example();
  tailored.experience = tailored.experience.slice(0, 2);
  const lead = "Reduced intake time from 21 minutes to 8 minutes.";
  master.experience[0].bullets[0] = tailored.experience[0].bullets[0] = lead;
  const original = structuredClone(tailored);
  const preview = renderAtsCvHtml(master, tailored);
  const { text: pdf } = await extractText(await resumeDocument(master, tailored, "pdf"), { mergePages: true });
  const { value: word } = await mammoth.extractRawText({
    buffer: Buffer.from(await (await resumeDocument(master, tailored, "docx")).arrayBuffer()),
  });
  for (const text of [preview.replaceAll("&amp;", "&"), pdf, word]) {
    const clean = text.replace(/\s+/gu, " ");
    let index = -1;
    for (const part of [tailored.summary, "Work Experience", "Bell & Finch", "2023", lead, "Northlake Clinics", "Core Competencies", "Projects"]) {
      const next = clean.indexOf(part, index + 1);
      assert.ok(next > index, part);
      index = next;
    }
    assert.equal(clean.split(lead).length, 2);
  }
  assert.match(preview, /<strong>Reduced intake time from 21 minutes to 8 minutes\.<\/strong>/);
  assert.deepEqual(tailored, original);
});

test("a sparse or long career keeps skills near the top without promoting an empty first role", () => {
  const { master, tailored } = example();
  for (const history of [tailored.experience, [{ ...tailored.experience[0], bullets: [] }]]) {
    const html = renderAtsCvHtml(master, { ...tailored, experience: history });
    assert.ok(html.indexOf("Core Competencies") < html.indexOf("Work Experience"));
  }
});
