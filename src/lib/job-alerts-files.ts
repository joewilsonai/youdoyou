// Private, persistent, single-volume storage. Files are never addresses supplied by an alert.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdir, open, readdir, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { isRecord } from "./ai-input";
import { parseBoundedJson } from "./bounded-fetch";
import type { AlertDraft, AlertScore } from "./job-alerts";

// Match the app's hosted reservation per provider attempt, including timeouts.
const ATTEMPT_MICROS = 180_000;
const MAX_ATTEMPTS = Math.floor(2_000_000 / ATTEMPT_MICROS);
export const MAX_DRAFTS = 5;
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const central = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago", year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", hourCycle: "h23",
});

// Noon to noon, so a restart after midnight never creates another night's allowance.
export function alertNight(now = new Date()) {
  const p = Object.fromEntries(central.formatToParts(now).map(part => [part.type, Number(part.value)]));
  return new Date(Date.UTC(p.year, p.month - 1, p.day - Number(p.hour < 12))).toISOString().slice(0, 10);
}

function hasCode(error: unknown, code: string) {
  return isRecord(error) && error.code === code;
}

async function exists(path: string) {
  try { await lstat(path); return true; }
  catch (error) { if (hasCode(error, "ENOENT")) return false; throw error; }
}

async function checkDirectory(path: string, privateOnly = true) {
  if (!isAbsolute(path)) throw new Error("Expected an absolute alerts directory.");
  const info = await lstat(path);
  if (!info.isDirectory() || info.uid !== process.getuid?.() ||
      (privateOnly && (info.mode & 0o077))) throw new Error("Expected a private alerts directory.");
}

async function syncDirectory(dir: string) {
  const fd = await open(dir, constants.O_RDONLY | constants.O_DIRECTORY);
  try { await fd.sync(); } finally { await fd.close(); }
}

async function readText(path: string, limit: number, inbox = false) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > limit || (inbox && info.nlink !== 1)) throw new Error("Invalid alert file.");
    const buffer = Buffer.alloc(info.size);
    let read = 0;
    while (read < info.size) {
      const n = (await file.read(buffer, read, info.size - read)).bytesRead;
      if (n === 0) throw new Error("Incomplete alert file.");
      read += n;
    }
    if ((await file.stat()).size !== read) throw new Error("Alert file changed.");
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } finally { await file.close(); }
}

// One immutable file per slot. link() cannot replace a winner between checking and
// writing, and an interrupted writer can leave only an ignored private temp file.
async function publish(dir: string, name: string, value: unknown) {
  // This temp file exists only on the configured private runtime volume.
  const temp = join(/*turbopackIgnore: true*/ dir, "." + randomUUID());
  await writeFile(temp, JSON.stringify(value), { flag: "wx", mode: 0o600, flush: true });
  try {
    try { await link(temp, join(dir, name)); }
    catch (error) { if (hasCode(error, "EEXIST")) return false; throw error; }
    await syncDirectory(dir);
    return true;
  } finally { await unlink(temp); }
}

export async function alertFiles(root: string, ownerId: string, create: boolean) {
  const night = alertNight();
  const dir = join(root, ".job-alerts-" + digest(ownerId));
  await checkDirectory(root);
  if (create) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await syncDirectory(root);
  }
  if (await exists(dir)) await checkDirectory(dir);

  // Wiping the workspace retires this batch. Keep reservations, which are
  // independent of application data, even when a late provider returns.
  const retired = join(dir, night + ".cleared");
  const canWrite = async () => night === alertNight() && !await exists(retired);
  async function saveRecord(name: string, value: unknown) {
    if (!await canWrite()) return false;
    if (!await publish(dir, name, value)) return false;
    if (await canWrite()) return true;
    try { await unlink(join(dir, name)); }
    catch (error) { if (!hasCode(error, "ENOENT")) throw error; }
    return false;
  }

  const key = (value: string) => join(dir, digest(value) + ".seen");
  const slot = (index: number) => join(dir, night + "-" + index + ".reserved");
  const seen = (value: string) => exists(key(value));
  async function mark(path: string) {
    try { await mkdir(path, { mode: 0o700 }); }
    catch (error) { if (hasCode(error, "EEXIST")) return false; throw error; }
    await syncDirectory(dir);
    return true;
  }

  async function* inbox() {
    const path = join(root, "inbox");
    if (!await exists(path)) return;
    await checkDirectory(path, false);
    const names = (await readdir(path, { withFileTypes: true }))
      .filter(f => f.isFile() && /^[a-zA-Z0-9][\w .-]{0,180}\.json$/i.test(f.name))
      .map(f => f.name).sort();
    let remaining = 100;
    for (const name of names.slice(-64)) {
      let data: unknown;
      let fileKey: string;
      try {
        const text = await readText(join(path, name), 128 * 1024, true);
        fileKey = "file:" + digest(text);
        if (await seen(fileKey)) continue;
        data = parseBoundedJson(text);
      } catch { continue; } // An incomplete drop can be reconsidered on the next pass.
      const jobs: unknown = isRecord(data) ? data.jobs : data;
      if (!Array.isArray(jobs) || jobs.length > 100) continue;
      if (jobs.length > remaining) break;
      remaining -= jobs.length;
      yield { jobs: jobs as unknown[], complete: () => mark(key(fileKey)) };
    }
  }

  async function reserve(id: string, url: string) {
    if (!await canWrite()) return "limit";
    if (!await mark(key("id:" + id)) || !await mark(key("url:" + url))) return "duplicate";
    // Atomic slot acquisition is the budget check. No load/increment/write race,
    // stale process lock or refund after an uncertain provider outcome.
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      if (await mark(slot(i))) return i;
    }
    return "limit";
  }

  const pending = (index: number) => join(slot(index), "scoring");
  async function scoring(index: number) {
    try {
      // A hosted attempt has a 45s deadline. An interrupted process must not
      // hold up future ranking forever. Its reservation remains permanent.
      return Date.now() - (await lstat(pending(index))).mtimeMs < 120_000;
    } catch (error) { if (hasCode(error, "ENOENT")) return false; throw error; }
  }

  const record = (kind: string, i: number) => night + "-" + i + "." + kind + ".json";
  async function read<T>(kind: string, i: number) {
    const path = join(dir, record(kind, i));
    if (!await exists(path)) return null;
    return parseBoundedJson(await readText(path, 2 * 1024 * 1024)) as T;
  }
  async function drafts() {
    const ready: AlertDraft[] = [];
    for (let i = 0; i < MAX_DRAFTS; i++) {
      const draft = await read<AlertDraft>("draft", i);
      if (draft) ready.push(draft);
    }
    return ready.sort((a, b) => b.evaluation.overallScore - a.evaluation.overallScore);
  }
  return {
    night, inbox, seen, reserve, drafts,
    async clearGeneratedFiles() {
      if (!await exists(dir)) return;
      await mark(retired);
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (!entry.isFile() ||
            !/^\d{4}-\d{2}-\d{2}-\d+\.(?:draft|score)\.json$/.test(entry.name)) continue;
        try { await unlink(join(dir, entry.name)); }
        catch (error) { if (!hasCode(error, "ENOENT")) throw error; }
      }
      await syncDirectory(dir);
    },
    exhausted: () => exists(slot(MAX_ATTEMPTS - 1)),
    async reservedMicros() {
      let count = 0;
      for (let i = 0; i < MAX_ATTEMPTS; i++) if (await exists(slot(i))) count++;
      return count * ATTEMPT_MICROS;
    },
    async score(i: number, run: () => Promise<AlertScore | undefined>) {
      await writeFile(pending(i), "", { flag: "wx", mode: 0o600 });
      try {
        const score = await run();
        if (score) await saveRecord(record("score", i), score);
      } finally { await unlink(pending(i)); }
    },
    async scores() {
      const scores: AlertScore[] = [];
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        // When processors overlap, only the last one can rank the whole set.
        if (await scoring(i)) return [];
        const score = await read<AlertScore>("score", i);
        if (score) scores.push(score);
      }
      return scores;
    },
    async saveDraft(draft: AlertDraft) {
      for (let i = 0; i < MAX_DRAFTS; i++) {
        if (await saveRecord(record("draft", i), draft)) return;
        if ((await read<AlertDraft>("draft", i))?.id === draft.id) return;
      }
    },
  };
}
