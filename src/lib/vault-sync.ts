import type { BrainDumpCard } from "./board-sync";
import type { ApplicationWorkspace, LizMemoryEntry, MasterResume } from "./types";
import { isReservedRowId } from "./linkedin-queue";

export const VAULT_REQUEST_BYTES = 2 * 1024 * 1024;

export type VaultSnapshot = {
  onboardingCompleted: boolean;
  masterResume: MasterResume;
  boardCards: BrainDumpCard[];
  lizMemory: LizMemoryEntry[];
  workspaces: ApplicationWorkspace[];
};

type VaultPage = {
  version: string;
  user: { id: string };
  workspaces: ApplicationWorkspace[];
  nextOffset: number | null;
};

export class VaultError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// A partial list must never become the baseline for deletions.
export async function loadVaultJobs(first: VaultPage): Promise<ApplicationWorkspace[]> {
  const jobs: ApplicationWorkspace[] = [];
  let page = first;
  for (;;) {
    if (!first.version || page.version !== first.version ||
        page.user?.id !== first.user.id || !Array.isArray(page.workspaces)) {
      throw new Error("Your saved jobs changed while loading.");
    }
    if (jobs.length && !page.workspaces.length) throw new Error("Missing saved jobs.");
    jobs.push(...page.workspaces);
    if (jobs.length > 500 || new Set(jobs.map((w) => w.id)).size !== jobs.length) {
      throw new Error("Invalid saved jobs.");
    }
    if (page.nextOffset === null) return jobs.filter((w) => !w.isDemo);
    if (!page.workspaces.length || page.nextOffset !== jobs.length) {
      throw new Error("Could not load all saved jobs.");
    }
    const query = new URLSearchParams({ version: first.version, offset: String(jobs.length) });
    const res = await fetch("/api/vault?" + query, { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load all saved jobs.");
    page = await res.json();
  }
}

type Changes = Partial<VaultSnapshot> & { deletedIds?: string[] };
const byteSize = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

// Studio updates state immutably. Compare against the last *acknowledged* state,
// keeping unchanged jobs out of the request even when the user edits the board.
function changesSince(before: VaultSnapshot, next: VaultSnapshot): Changes[] {
  const meta: Changes = {};
  if (before.onboardingCompleted !== next.onboardingCompleted) meta.onboardingCompleted = next.onboardingCompleted;
  if (before.masterResume !== next.masterResume) meta.masterResume = next.masterResume;
  if (before.boardCards !== next.boardCards) meta.boardCards = next.boardCards;
  if (before.lizMemory !== next.lizMemory) meta.lizMemory = next.lizMemory;

  const old = new Map(before.workspaces.map((w) => [w.id, w]));
  const changed = next.workspaces.filter((w) => {
    const previous = old.get(w.id);
    old.delete(w.id);
    return previous !== w && !w.isDemo && !isReservedRowId(w.id);
  });
  if (old.size) meta.deletedIds = [...old.keys()];
  if (!changed.length && !Object.keys(meta).length) return [];

  // Only the final part carries metadata and deletions. Reserve space for
  // the version, owner and batch envelope, and measure UTF-8 bytes.
  const budget = VAULT_REQUEST_BYTES - 1024;
  const parts: Changes[] = [];
  let group: ApplicationWorkspace[] = [];
  let size = 0;
  for (const w of changed) {
    const bytes = byteSize(w) + 1;
    if (size + bytes > budget && group.length) {
      parts.push({ workspaces: group });
      group = [];
      size = 0;
    }
    if (bytes > budget) throw new VaultError(413, "This job is too large to save.");
    group.push(w);
    size += bytes;
  }
  if (size + byteSize(meta) > budget && group.length) {
    parts.push({ workspaces: group });
    group = [];
  }
  parts.push({ ...meta, workspaces: group });
  return parts;
}

/** One queue per open tab. Only a complete commit advances this tab's version. */
export class VaultSync {
  readonly ownerId: string;
  private version: string;
  private saved: VaultSnapshot;
  private pending: Promise<unknown> = Promise.resolve();
  private conflict?: VaultError;

  constructor(ownerId: string, version: string, initial: VaultSnapshot) {
    this.ownerId = ownerId;
    this.version = version;
    this.saved = initial;
  }

  private enqueue<T>(action: () => Promise<T>) {
    const next = this.pending.then(() => {
      if (this.conflict) throw this.conflict;
      return action();
    });
    this.pending = next.catch(() => undefined);
    return next;
  }

  private async write(method: "PUT" | "DELETE", changes: object, keepalive = false) {
    const body = JSON.stringify({ ...changes, ownerId: this.ownerId, version: this.version });
    const bytes = new TextEncoder().encode(body).length;
    if (bytes > VAULT_REQUEST_BYTES) throw new VaultError(413, "This edit is too large to save.");
    const res = await fetch("/api/vault", {
      method,
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: keepalive && bytes < 60 * 1024,
    });
    const result = await res.json().catch(() => null);
    if (res.status === 409 || res.status === 401) {
      this.conflict = new VaultError(res.status, "The saved version or account changed.");
      throw this.conflict;
    }
    if (!res.ok || !result) {
      throw new VaultError(res.status, result?.error || "Could not save your changes. Try again.");
    }
    return result;
  }

  hasChanges(next: VaultSnapshot) {
    return this.saved.workspaces !== next.workspaces ||
      this.saved.masterResume !== next.masterResume ||
      this.saved.boardCards !== next.boardCards ||
      this.saved.onboardingCompleted !== next.onboardingCompleted ||
      this.saved.lizMemory !== next.lizMemory;
  }

  save(next: VaultSnapshot, keepalive = false) {
    return this.enqueue(async () => {
      if (!this.hasChanges(next)) return;
      const parts = changesSince(this.saved, next);
      if (!parts.length) this.saved = next;
      const batch = parts.length > 1 ? crypto.randomUUID() : undefined;
      for (const [part, changes] of parts.entries()) {
        const last = part === parts.length - 1;
        const result = await this.write("PUT", { ...changes, batch, part, last }, keepalive && !batch);
        if (!last && result.staged === true) continue;
        if (!last || !result.ok || !result.version || !result.savedAt) {
          throw new Error("Could not confirm that your changes were saved.");
        }
        this.version = result.version;
        this.saved = next;
        return result.savedAt as string;
      }
    });
  }

  wipe() {
    return this.enqueue(async () => {
      const result = await this.write("DELETE", {});
      if (!result.wiped) throw new Error("Could not confirm the wipe.");
      this.conflict = new VaultError(409, "This vault was cleared.");
    });
  }
}
