import { alertNight } from "./job-alerts-files";
import { prepareNight, type NightPick } from "./night-shift";
import type { JobPosting, MasterResume } from "./types";

// Server-side only. The host supplies verified accounts and a durable store.
// One job per account per Central night. The queue itself carries no résumé.
export type NightTask = {
  ownerId: string;
  night: string;
  version: string;
  dueAt: number;
  attempts: number;
  status: "pending" | "ready" | "empty" | "cancelled" | "failed";
};

export type ApprovedNight = {
  ownerId: string;
  enabled: boolean;
  version: string;
  master: MasterResume;
  role: string;
  location: string;
  jobs: JobPosting[];
  limit?: number;
};

export interface NightQueue {
  /** Insert only when (ownerId,night) is absent, including retired rows. */
  enqueue(task: NightTask): Promise<boolean>;
  /** Read one pending, due task without destructively removing it. */
  next(now: number): Promise<NightTask | null>;
  /** Re-check eligibility and retrieve a consistent, account-bound snapshot. */
  readApproved(ownerId: string): Promise<ApprovedNight | null>;
  /**
   * Compare-and-swap the full expected task, atomically publishing its picks.
   * Require matching owner, current source version and opt-in for publication.
   * If another writer, deletion or changed consent wins the race, return false.
   * A cancelled or failed task must never publish a draft.
   */
  commit(expected: NightTask, next: NightTask, picks: NightPick[]): Promise<boolean>;
}

export function scheduleNight(queue: NightQueue, account: Pick<ApprovedNight,"ownerId"|"version"|"enabled">, dueAt: number) {
  if (account.enabled !== true || !account.ownerId?.trim() || !account.version?.trim() ||
      !Number.isSafeInteger(dueAt) || !Number.isFinite(new Date(dueAt).valueOf())) return Promise.resolve(false);
  return queue.enqueue({
    ownerId: account.ownerId, version: account.version, dueAt,
    night: alertNight(new Date(dueAt)), attempts: 0, status: "pending",
  });
}

// Multiple workers can evaluate the same immutable source concurrently, but
// only one can commit. There is no URL fetch, email, provider call or submit.
export async function runNightStep(queue: NightQueue, now=Date.now()) {
  const task = await queue.next(now);
  if (!task) return "idle";
  if (task.status !== "pending" || task.dueAt > now) throw new Error("Expected a pending night task.");
  const attempts = task.attempts + 1;
  const finish = async(status:NightTask["status"], picks:NightPick[]=[], dueAt=task.dueAt) => {
    const next: NightTask = {...task,status,attempts,dueAt};
    return await queue.commit(task,next,picks) ? status : "conflict";
  };
  if (task.night !== alertNight(new Date(now))) return finish("cancelled");
  let approved:ApprovedNight | null;
  try {
    approved = await queue.readApproved(task.ownerId);
  } catch {
    // A read timeout cannot repeat a paid operation. A failed commit, on the
    // other hand, must be resolved by re-reading the queue on the next tick.
    return attempts >= 3 ? finish("failed") : finish("pending",[],now + 60_000 * attempts);
  }
  if (approved?.enabled !== true || approved.ownerId !== task.ownerId ||
      !approved.version || approved.version !== task.version) return finish("cancelled");
  const limit=approved.limit ?? 1;
  if (!Number.isInteger(limit) || limit<1 || limit>5 || !Array.isArray(approved.jobs) ||
      approved.jobs.length>500) return finish("failed");
  const picks=prepareNight(approved.master,approved.jobs,approved.role,approved.location,limit,now);
  return finish(picks.length ? "ready" : "empty", picks);
}

// A serializable local store for isolated rehearsal and adapter tests. Never
// write it to a browser cache or rely on process memory across hosted calls.
export type NightLedger = Array<{task:NightTask; picks:NightPick[]}>;
export function localNightQueue(ledger:NightLedger, current:(ownerId:string)=>ApprovedNight|null):NightQueue {
  const same=(a:NightTask,b:NightTask)=>a.ownerId===b.ownerId && a.night===b.night;
  return {
    async enqueue(task) {
      if(ledger.some(row=>same(row.task,task))) return false;
      ledger.push({task:{...task},picks:[]});
      return true;
    },
    async next(now) {
      const first=ledger.filter(row=>row.task.status==="pending" && row.task.dueAt<=now)
        .sort((a,b)=>a.task.dueAt-b.task.dueAt)[0];
      return first ? {...first.task} : null;
    },
    async readApproved(ownerId) {
      return structuredClone(current(ownerId));
    },
    async commit(expected,next,picks) {
      const row=ledger.find(row=>same(row.task,expected));
      if (!row || row.task.status!=="pending" || row.task.attempts!==expected.attempts ||
          row.task.version!==expected.version || row.task.dueAt!==expected.dueAt ||
          !same(next,expected) || next.version!==expected.version || expected.status!=="pending" ||
          next.attempts!==expected.attempts+1 || (next.status==="ready")!==Boolean(picks.length)) return false;
      if (next.status==="ready" || next.status==="empty") {
        const account=current(expected.ownerId);
        if(account?.enabled!==true || account.ownerId!==expected.ownerId || account.version!==expected.version) return false;
      }
      const saved=structuredClone(picks);
      row.task={...next};
      row.picks=saved;
      return true;
    },
  };
}
