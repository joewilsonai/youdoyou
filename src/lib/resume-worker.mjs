// A disposable Node worker. No user data goes to disk or the process logs.
import { parentPort, workerData } from "node:worker_threads";

const { bytes, kind, remainingChars, remainingPages, remainingBytes } = workerData;
const MB = 1024 * 1024;

class Limit extends Error {}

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
            const part = item.str + (item.hasEOL ? "\n" : "");
            length += part.length;
            if (length > remainingChars) throw new Limit("Shorten the resume to 30,000 characters in total.");
            parts.push(part);
          }
        }
      } finally {
        reader.releaseLock();
        page.cleanup();
      }
      parts.push("\n");
    }
    const text = parts.join("").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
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
  const result = await mammoth.extractRawText({ buffer: data });
  return { text: result.value.trim(), pages: 0, unpacked };
}

try {
  const result = await (kind === "pdf" ? pdfText() : docxText());
  if (result.text.length > remainingChars) throw new Limit("Shorten the resume to 30,000 characters in total.");
  parentPort.postMessage(result);
} catch (err) {
  parentPort.postMessage(err instanceof Limit ? { limit: err.message } : { invalid: true });
}
