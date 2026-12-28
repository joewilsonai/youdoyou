// A disposable Node worker. No user data goes to disk or the process logs.
import { parentPort, workerData } from "node:worker_threads";

const { bytes, kind, remainingChars, remainingPages, remainingBytes } = workerData;
const MB = 1024 * 1024;

class Limit extends Error {}

// PDF content streams may paint interleaved columns or even paint a whole
// sidebar last. Rebuild visual rows before interpreting any heading.
function pageText(items) {
  const rows = [];
  items.sort((a, b) => b.y - a.y);
  for (const item of items) {
    let row = rows.at(-1);
    if (!row || row.y - item.y > 2) {
      row = { y: item.y, runs: [] };
      rows.push(row);
    }
    row.runs.push(item);
  }
  const lines = rows.map(({runs}) => {
    const cells = [];
    let edge;
    for (const run of runs.sort((a, b) => a.x - b.x)) {
      const gap = run.x - edge;
      if (!cells.length || gap > Math.max(12, run.height * 1.5)) {
        cells.push({ x: run.x, text: run.str });
      } else {
        cells.at(-1).text += (gap > run.height * 0.17 ? " " : "") + run.str;
      }
      edge = run.x + run.width;
    }
    for (const cell of cells) cell.text = cell.text.replace(/\s+/g, " ").trim();
    return cells;
  });
  // Require independent headings. Right-aligned dates and ordinary tables
  // should stay alongside their rows.
  const section = /^(?:(?:work |professional )?(?:experience|history|summary)|education|(?:technical )?skills|certifications|projects|contact):?$/i;
  // Sidebars can sit a few points higher or lower than the main column.
  let split = -1, boundary;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.every(cell => section.test(cell.text))) continue;
    const pair = line.length === 1 && lines[i+1]?.length === 1 &&
      rows[i].y - rows[i+1].y < 24 && section.test(lines[i+1][0].text)
      ? [line[0], lines[i+1][0]] : line;
    if (pair.length !== 2 || Math.abs(pair[1].x - pair[0].x) < 80) continue;
    split = i;
    boundary = Math.max(pair[1].x, pair[0].x) - 8;
    break;
  }
  const text = row => row.map(cell => cell.text).join("\t");
  if (split < 0) return lines.map(text).join("\n");
  const below = lines.slice(split);
  return [
    ...lines.slice(0, split).map(text),
    ...below.map(row => text(row.filter(cell => cell.x < boundary))).filter(Boolean),
    ...below.map(row => text(row.filter(cell => cell.x >= boundary))).filter(Boolean),
  ].join("\n");
}

async function pdfText() {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes), {
    verbosity: 0, useWorkerFetch: false, useWasm: false, enableXfa: false,
    disableFontFace: true, maxImageSize: 1_000_000,
  });
  try {
    if (pdf.numPages > remainingPages) throw new Limit("Upload at most 20 PDF pages in total.");
    const parts = [];
    let length = 0, items = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const runs = [];
      const reader = page.streamTextContent().getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          items += value.items.length;
          if (items > 40_000 || process.memoryUsage().arrayBuffers > 64 * MB) {
            throw new Limit("This PDF is too complex. Paste your resume text instead.");
          }
          for (const item of value.items) {
            if (typeof item.str !== "string") continue;
            length += item.str.length;
            if (length > remainingChars) throw new Limit("Shorten the resume to 30,000 characters in total.");
            if (item.str.trim()) runs.push({
              str: item.str, x: item.transform[4], y: item.transform[5],
              width: item.width, height: item.height,
            });
          }
        }
      } finally {
        reader.releaseLock();
        page.cleanup();
      }
      parts.push(pageText(runs));
    }
    const text = parts.join("\n\n").trim();
    return { text, pages: pdf.numPages, unpacked: 0 };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

// JSZip opens lazily. Count the actual output of every part, including media,
// before handing the same bytes to Mammoth. Never buffer the inflated archive.
async function docxText() {
  const data = Buffer.from(bytes);
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > data.length) throw new Error();
  const count = data.readUInt16LE(end + 10);
  if (count > 256 || data.readUInt32LE(end + 12) > 128 * 1024) {
    throw new Limit("This Word file has too many parts. Paste your resume text instead.");
  }
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(data);
  const entries = Object.values(zip.files);
  if (entries.length !== count || !zip.file("word/document.xml")) throw new Error();
  let unpacked = 0;
  for (const part of entries) {
    if (part.dir) continue;
    let size = 0;
    const maxPart = /\.(xml|rels)$/i.test(part.name) ? MB : 4 * MB;
    await new Promise((resolve, reject) => {
      const stream = part.internalStream("uint8array");
      stream.on("data", chunk => {
        size += chunk.byteLength;
        unpacked += chunk.byteLength;
        if (size > maxPart || unpacked > remainingBytes) {
          stream.pause();
          reject(new Limit("Word files are too large when unpacked. Remove images or paste your resume text."));
        }
      }).on("error", reject).on("end", resolve).resume();
    });
  }
  const { default: mammoth } = await import("mammoth");
  // extractRawText loses both empty cells and row boundaries. Read Mammoth's
  // text nodes before rendering, keeping tabs between cells, never HTML.
  function plain(node) {
    if (node.type === "text") return node.value;
    if (node.type === "tab") return "\t";
    if (node.type === "break") return "\n";
    const children = (node.children || []).map(plain);
    if (node.type === "tableCell") return children.join("").trim();
    if (node.type === "tableRow") {
      // Two long cells are often two whole columns, not a list of records.
      if (children.length === 2 && children.some(cell => cell.includes("\n"))) return children.join("\n") + "\n";
      return children.map(value => value.replace(/\s+/g, " ")).join("\t") + "\n";
    }
    return children.join("") + (node.type === "paragraph" ? "\n" : "");
  }
  let text = "";
  await mammoth.convertToHtml({ buffer: data }, {
    externalFileAccess: false, includeEmbeddedStyleMap: false,
    transformDocument(doc) {
      text = plain(doc).trim();
      return { ...doc, children: [] };
    },
  });
  return { text, pages: 0, unpacked };
}

try {
  const result = await (kind === "pdf" ? pdfText() : docxText());
  if (result.text.length > remainingChars) throw new Limit("Shorten the resume to 30,000 characters in total.");
  parentPort.postMessage(result);
} catch (err) {
  parentPort.postMessage(err instanceof Limit ? { limit: err.message } : { invalid: true });
}
