import { requireAccess, routeError } from "@/lib/rate-limit";
import { Worker } from "node:worker_threads";
import { NextResponse } from "next/server";
import { InputError, readLimitedBytes, withDeadline } from "@/lib/bounded-fetch";

export const maxDuration = 30;

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 5;
const MAX_CHARS = 30_000;
const TOO_MANY = "Upload up to five resume files at once.";
const UNREADABLE = "Could not read the document. Try a PDF, DOCX, TXT or Markdown file, or paste your resume text.";

type Budget = { remainingChars: number; remainingPages: number; remainingBytes: number };
type Extracted = { text: string; pages: number; unpacked: number };

let activeParsers = 0;

/** A stalled parser can occupy its own event loop. Terminate it from the route
 * on expiry or client cancellation, even during synchronous decompression. */
async function parseDocument(
  kind: "pdf" | "docx", bytes: ArrayBuffer, budget: Budget, signal: AbortSignal
): Promise<Extracted> {
  if (activeParsers >= 2) throw new InputError("The document reader is busy. Try again shortly.", 503);
  const worker = new Worker(new URL("../../../lib/resume-worker.mjs", import.meta.url), {
    workerData: { kind, bytes, ...budget },
    transferList: [bytes],
    env: {}, execArgv: [], stdout: true, stderr: true,
    resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
  });
  activeParsers++;
  try {
    return await withDeadline(5000, signal, () => new Promise<Extracted>((resolve, reject) => {
      worker.once("message", result => {
        if (result.limit) reject(new InputError(result.limit, 413));
        else if (result.invalid) reject(new InputError(UNREADABLE));
        else resolve(result);
      });
      worker.once("error", () => reject(new InputError(UNREADABLE)));
      worker.once("exit", () => reject(new InputError(UNREADABLE)));
    }));
  } finally {
    await worker.terminate();
    activeParsers--;
  }
}

async function extract(file: File, budget: Budget, signal: AbortSignal): Promise<string> {
  const name = file.name.toLowerCase();
  const pdf = name.endsWith(".pdf") || file.type === "application/pdf";
  const docx = name.endsWith(".docx") ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (pdf || docx) {
    const result = await parseDocument(pdf ? "pdf" : "docx", await file.arrayBuffer(), budget, signal);
    if (pdf && result.text.length < 20) {
      throw new InputError("I couldn’t find enough text in this PDF. If it’s a scan, try a PDF with selectable text, upload the original Word file, or paste your résumé below.");
    }
    budget.remainingPages -= result.pages;
    budget.remainingBytes -= result.unpacked;
    return result.text;
  }
  if (!/\.(txt|md|markdown|json)$/.test(name) && !file.type.startsWith("text/")) {
    throw new InputError(UNREADABLE);
  }
  if (file.size > budget.remainingChars * 4) {
    throw new InputError("Shorten the resume to 30,000 characters in total.", 413);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()).trim();
}

async function readFiles(request: Request): Promise<File[]> {
  const contentType = request.headers.get("content-type") || "";
  const boundary = /^multipart\/form-data;\s*boundary=(?:"([^"\r\n]{1,70})"|([^\s;]{1,70}))\s*$/i.exec(contentType);
  if (!boundary) throw new InputError("Upload at least one resume file.");
  const bytes = await withDeadline(8000, request.signal, signal =>
    readLimitedBytes(request, MAX_UPLOAD_BYTES, signal, "Upload up to 4 MB in total.")
  );
  // Cap multipart sections before constructing File objects. The first delimiter
  // starts at byte zero, each subsequent one (including the last) has a CRLF.
  const body = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const marker = Buffer.from("\r\n--" + (boundary[1] || boundary[2]));
  let sections = 0;
  for (let i = body.indexOf(marker); i >= 0; i = body.indexOf(marker, i + marker.length)) {
    if (++sections > MAX_FILES) throw new InputError(TOO_MANY, 413);
  }
  const form = await new Response(bytes, { headers: { "content-type": contentType } }).formData();
  const files: File[] = [];
  for (const [key, item] of form) {
    if ((key !== "files" && key !== "file") || !(item instanceof File) ||
        item.name.length > 200 || /[\r\n]/.test(item.name)) throw new InputError(UNREADABLE);
    if (files.length >= MAX_FILES) throw new InputError(TOO_MANY, 413);
    files.push(item);
  }
  if (!files.length) throw new InputError("Upload at least one PDF, DOCX, TXT, or Markdown resume.");
  return files;
}

/** Parse uploads in memory, with shared limits across all files and headings. */
export async function POST(request: Request) {
  try { await requireAccess(request, "external"); }
  catch(error) { return routeError(error); }
  try {
    const files = await readFiles(request);
    return await withDeadline(12_000, request.signal, async signal => {
      const budget = { remainingChars: MAX_CHARS, remainingPages: 20, remainingBytes: 8 * 1024 * 1024 };
      const parsed = [];
      let combinedText = "";
      for (const file of files) {
        signal.throwIfAborted();
        const heading = files.length > 1 ? `=== SOURCE RESUME: ${file.name} ===\n` : "";
        combinedText += (combinedText ? "\n\n" : "") + heading;
        budget.remainingChars = MAX_CHARS - combinedText.length;
        const text = await extract(file, budget, signal);
        if (text.length > budget.remainingChars) {
          throw new InputError("Shorten the resume to 30,000 characters in total.", 413);
        }
        if (text.length < 20) throw new InputError(UNREADABLE);
        parsed.push({ name: file.name, chars: text.length });
        combinedText += text;
      }
      return NextResponse.json({ files: parsed, combinedText });
    });
  } catch (err) {
    const error = err instanceof InputError ? err : new InputError(UNREADABLE);
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
}
