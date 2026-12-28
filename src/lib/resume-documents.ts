import type { Content } from "pdfmake/interfaces";
import { experienceLayout } from "./resume-layout";
import { assessResumeEvidence } from "./resume-evidence";
import type { MasterResume, TailoredResumeResult } from "./types";

// Points on US Letter. Both formats use the same reading order and hierarchy.
const resumePage = { margin: 48, title: "Résumé" };
const letterPage = { margin: 64, title: "Cover letter" };
const indent = 12;
const rule = "B7CFD1";
const styles = {
  name:     { size: 26,   before: 0,  color: "142B42", bold: true },
  headline: { size: 13,   before: 1,  color: "096965", bold: true },
  contact:  { size: 9.5,  before: 3,  color: "41566A", bold: false },
  section:  { size: 12,   before: 14, color: "096965", bold: true },
  title:    { size: 11.5, before: 10, color: "142B42", bold: true },
  detail:   { size: 9.5,  before: 1,  color: "41566A", bold: false },
  body:     { size: 10.5, before: 6,  color: "203449", bold: false },
  lead:     { size: 10.5, before: 3,  color: "203449", bold: true },
  bullet:   { size: 10.5, before: 3,  color: "203449", bold: false },
  letter:   { size: 11.5, before: 11, color: "203449", bold: false },
  line:     { size: 11.5, before: 0,  color: "203449", bold: false },
};

type Row = { kind: keyof typeof styles; text: string };
type Group = Row[];

// Convert only strings to text, never treat a source value as a formatting
// instruction, link target, or markup. XML cannot represent these controls.
function clean(value?: string): string {
  return typeof value === "string"
    ? value.normalize("NFC").replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF\s]+/gu, " ").trim()
    : "";
}

function join(values: (string | undefined)[], separator = "  ·  ") {
  return values.map(clean).filter(Boolean).join(separator);
}

function row(kind: Row["kind"], text: string): Row {
  return { kind, text };
}

function paragraphs(master: MasterResume, tailored: TailoredResumeResult): Group[] {
  const groups: Group[] = [];
  function section(title: string, entries: Group[]) {
    const [first, ...rest] = entries
      .map(group => group.filter(r => r.text))
      .filter(group => group.length);
    if (first) groups.push([row("section", title), ...first], ...rest);
  }

  const header = [
    row("name", clean(master.fullName)),
    row("headline", clean(tailored.headline) || clean(master.headline)),
    row("contact", join([master.location, master.email, master.phone])),
    row("contact", join([master.linkedin, master.github, master.website])),
  ].filter(r => r.text);
  if (header.length) groups.push(header);

  section("Professional Summary", [[row("body", clean(tailored.summary))]]);
  const { workFirst, emphasizeLead } = experienceLayout(tailored);
  const longHistory = tailored.experience.length >= 8;
  const skills = () => section("Core Competencies", [[row("body", join(tailored.coreCompetencies))]]);
  if (!workFirst) skills();
  section("Work Experience", tailored.experience.flatMap((job, i) => {
    const bullets = job.bullets.map(clean).filter(Boolean).map((text, j) =>
      row(emphasizeLead && i === 0 && j === 0 ? "lead" : "bullet", "•   " + text));
    // Keep short roles together. Let longer ones flow between accomplishments.
    const keep = bullets.length <= 4 && bullets.reduce((n, item) => n + item.text.length, 0) <= 600 ? bullets.length : 1;
    const title = join([job.role, job.company], "  |  ");
    const detail = join([job.dates, job.location]);
    // Use a single heading when it fits. Keep long role names intact and
    // never abbreviate employers, dates or locations to make them fit.
    const compact = longHistory && title.length + detail.length <= 82;
    return [[
      row("title", compact ? join([title, detail]) : title),
      ...(compact ? [] : [row("detail", detail)]),
      ...bullets.slice(0, keep),
    ], ...bullets.slice(keep).map(bullet => [bullet])];
  }));
  if (workFirst) skills();
  section("Projects", tailored.projects.map(project => [
    row("title", clean(project.name)),
    row("detail", join([join(project.tech, ", "), project.link])),
    row("body", clean(project.summary)),
  ]));
  section("Education", master.education.map(ed => [
    row("body", join([ed.degree, ed.school, ed.year])),
  ]));
  const credentials: Group[] = [];
  for (const cert of master.certifications.map(clean).filter(Boolean)) {
    const previous = credentials.at(-1)?.[0];
    if (longHistory && previous && previous.text.length + cert.length < 150) {
      previous.text = join([previous.text, cert]);
    } else credentials.push([row("body", cert)]);
  }
  section("Certifications", credentials);
  return groups;
}

// Keep a short address or signature together. Longer blocks of pasted text
// should flow across pages instead of pushing the entire block to a new page.
function keepTogether(group: Group) {
  if (group[0]?.kind !== "letter" && group[0]?.kind !== "line") return true;
  return group.length <= 8 && group.reduce((sum, item) => sum + item.text.length, 0) <= 1200;
}

async function wordDocument(groups: Group[], { title, margin } = resumePage) {
  const { BorderStyle, Document, HeadingLevel, LineRuleType, Packer, Paragraph, TextRun } = await import("docx");
  const children = groups.flatMap(group => group.map(({ kind, text }, index) => {
    const { size, before, bold, color } = styles[kind];
    const section = kind === "section";
    return new Paragraph({
      heading: section ? HeadingLevel.HEADING_1 : undefined,
      border: section ? { bottom: { style: BorderStyle.SINGLE, size: 5, space: 2, color: rule } } : undefined,
      spacing: { before: before * 20, after: 0, line: Math.round(size * 27), lineRule: LineRuleType.AT_LEAST },
      indent: kind === "bullet" || kind === "lead" ? { left: indent * 20, hanging: indent * 20 } : undefined,
      keepNext: index < group.length - 1 && keepTogether(group),
      keepLines: keepTogether(group),
      widowControl: true,
      children: [new TextRun({ text, font: "Arial", size: size * 2, bold, color })],
    });
  }));
  const edge = margin * 20;
  return Packer.toBlob(new Document({
    creator: "",
    title,
    sections: [{
      properties: {
        page: {
          size: { width: 612 * 20, height: 792 * 20 },
          margin: { top: edge, bottom: edge, left: edge, right: edge },
        },
      },
      children,
    }],
  }));
}

function pdfParagraph({ kind, text }: Row): Content {
  const { size, before, bold, color } = styles[kind];
  const left = kind === "bullet" || kind === "lead" ? indent : 0;
  const paragraph: Content = {
    text, fontSize: size, bold, color: "#" + color,
    margin: [left, before, 0, 0], leadingIndent: -left,
  };
  if (kind !== "section") return paragraph;
  return [
    paragraph,
    { canvas: [{ type: "line", x1: 0, y1: 2, x2: 612 - resumePage.margin * 2, y2: 2, lineWidth: 0.6, lineColor: "#" + rule }] },
  ];
}

async function pdfDocument(groups: Group[], { title, margin } = resumePage) {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
    import("pdfmake/build/pdfmake.js"),
    import("pdfmake/build/vfs_fonts.js"),
  ]);
  pdfMake.addVirtualFileSystem(fonts);
  pdfMake.setUrlAccessPolicy(() => false);
  const pdf = pdfMake.createPdf({
    info: { title },
    pageSize: "LETTER",
    pageMargins: margin,
    defaultStyle: {
      font: "Roboto", lineHeight: 1.35, lineHeightMode: "css",
      // PDFKit accepts a feature map to disable default ligatures.
      // @ts-expect-error pdfmake's declaration only lists the array form.
      fontFeatures: { liga: false, clig: false },
    },
    content: groups.map(group => ({ stack: group.map(pdfParagraph), unbreakable: keepTogether(group) })),
  });

  // The browser build embeds Roboto. Check its actual glyph map before
  // returning a file so an unsupported name never turns into blank boxes.
  const stream = await pdf.getStream() as PDFKit.PDFDocument & {
    provideFont(name: string, bold: boolean): { font: { hasGlyphForCodePoint(code: number): boolean } };
  };
  for (const group of groups) {
    for (const { kind, text } of group) {
      const { font } = stream.provideFont("Roboto", styles[kind].bold);
      for (const ch of text) {
        if (!font.hasGlyphForCodePoint(ch.codePointAt(0)!)) {
          throw new Error("The PDF font cannot display all characters. Download the Word document to preserve them.");
        }
      }
    }
  }
  return pdf.getBlob();
}

export async function resumeDocument(
  master: MasterResume,
  tailored: TailoredResumeResult,
  format: "pdf" | "docx",
): Promise<Blob> {
  if (assessResumeEvidence(master, tailored).length !== 0) {
    throw new Error("Review and confirm unsupported résumé details before downloading.");
  }
  // Snapshot the checked text before awaiting either lazy-loaded library.
  const groups = paragraphs(master, tailored);
  if (!groups.length) throw new Error("Add résumé details before downloading.");
  return format === "pdf" ? pdfDocument(groups) : wordDocument(groups);
}

export async function letterDocument(text: string, format: "pdf" | "docx"): Promise<Blob> {
  // A blank line separates paragraphs. A single newline preserves a line
  // break within the same block, including any sign-off the author supplied.
  const groups: Group[] = [];
  let block: Group = [];
  for (const raw of text.replace(/\u2029/g, "\n\n").split(/\r\n?|[\n\u2028]/)) {
    const line = clean(raw);
    if (!line) {
      block = [];
      continue;
    }
    const newParagraph = groups.length > 0 && !block.length;
    if (!block.length) groups.push(block);
    block.push(row(newParagraph ? "letter" : "line", line));
  }
  if (!groups.length) throw new Error("Add a cover letter before downloading.");
  return format === "pdf" ? pdfDocument(groups, letterPage) : wordDocument(groups, letterPage);
}
