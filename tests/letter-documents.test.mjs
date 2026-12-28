import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import mammoth from "mammoth";
import { extractText, getDocumentProxy, inspectPages } from "unpdf";
import { letterDocument } from "../src/lib/resume-documents.ts";

const sample = [
  "Dear Bell & Finch team,",
  "I’m applying to lead your new patient intake team. At South Clinic, I worked with nurses and scheduling staff on a plan for same-day referrals. We tracked each request from the first call to the appointment and flagged delays for review.",
  "After listening to the afternoon shift, I changed the handoff checklist so the next coordinator could tell who had already called each patient. The team cut the share of duplicate calls to < 5% and used the time to help patients find transportation.",
  "I also trained new coordinators on how to explain the follow-up process in English and French. I would welcome a conversation about how your team handles referrals across locations.",
  "Best,\r\nRenée Martín",
].join("\r\n\r\n");

const readable = (text) => text.replace(/\s+/g, " ").trim();

test("short letter PDF is one page of visible, selectable reviewed text without extra content", async () => {
  const file = await letterDocument(sample, "pdf");
  assert.equal(file.type, "application/pdf");
  const pdf = await getDocumentProxy(file);
  try {
    const { totalPages, text } = await extractText(pdf, { mergePages: true });
    assert.equal(totalPages, 1);
    assert.equal(readable(text), readable(sample));
    const [page] = (await inspectPages(pdf)).pages;
    assert.equal(page.imageCount, 0);
    assert.equal(page.invisibleTextLength, 0);
  } finally {
    await pdf.loadingTask.destroy();
  }
});

test("Word preserves editable paragraph and signature lines and treats markup literally", async () => {
  const letter = sample.replace("5%", "5% <b>draft</b>");
  const file = await letterDocument(letter, "docx");
  assert.equal(file.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const buffer = Buffer.from(await file.arrayBuffer());
  const { value } = await mammoth.extractRawText({ buffer });
  assert.deepEqual(value.trim().split(/\n+/), letter.split(/\r\n(?:\r\n)?/));
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const xml = await zip.file("word/document.xml").async("string");
  assert.doesNotMatch(xml, /<w:(drawing|hyperlink|instrText|tbl)\b/);
  assert.match(xml, /w:before="220"/);
  assert.match(xml, /w:ascii="Arial"/);
  assert.match(xml, /w:widowControl/);
  assert.match(await zip.file("docProps/core.xml").async("string"), /Cover letter/);
});

test("a long letter flows across pages without losing text or splitting the closing", async () => {
  const letter = "Dear team,\n\n" + "I taught the team. ".repeat(500) + "Final line.\n\nBest,\nRenée Martín";
  const { totalPages, text } = await extractText(await letterDocument(letter, "pdf"));
  assert.ok(totalPages > 1);
  assert.equal(readable(text.join(" ")), readable(letter));
  assert.match(readable(text.at(-1)), /Best, Renée Martín$/);
});

test("empty letters are rejected and Word preserves names outside the PDF font", async () => {
  for (const format of ["pdf", "docx"]) {
    await assert.rejects(letterDocument("  \n\r\t\0 ", format), /add a cover letter/i);
  }
  const letter = "Best,\n李";
  await assert.rejects(letterDocument(letter, "pdf"), /Word/);
  const buffer = Buffer.from(await (await letterDocument(letter, "docx")).arrayBuffer());
  assert.equal(readable((await mammoth.extractRawText({ buffer })).value), readable(letter));
});
