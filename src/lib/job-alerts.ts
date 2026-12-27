// Owner-only server operations. Importing this module starts no work. Never run
// preparation on a GET, render or client startup. The private root and evidence
// must come from the server for the authenticated workspace, never a request body.
import { runCareerOpsEvaluationAndTailor, runIncrementalWorkspaceRefresh } from "./ai-engine";
import { isRecord, strings, validMaster } from "./ai-input";
import { fetchBounded } from "./bounded-fetch";
import { navigationUrl } from "./direct-apply-utils";
import { employerSearch, parseAlert, type WorkdayBoard } from "./job-alerts-employers";
import { alertFiles, alertNight, MAX_DRAFTS } from "./job-alerts-files";
import { authorizeRun, getQuota, requireAccess } from "./rate-limit";
import { reviewResumeClaims } from "./resume-evidence";
import type { ApplicationWorkspace, FlaggedResumeTerm, JobPosting, MasterResume } from "./types";
import { computeMasterFingerprint } from "./workspace-utils";

type Owner = { root: string; ownerId: string };
export type JobAlertOptions = Owner & {
  masterResume: MasterResume;
  liveBoardNotes?: string[];
  nearby: string[];
  workday?: WorkdayBoard[];
  existingWorkspaces?: Pick<ApplicationWorkspace, "id" | "job">[];
};
export type AlertDraft = ApplicationWorkspace & {
  reviewRequired: true;
  reviewQuestions: FlaggedResumeTerm[];
};
export type AlertScore = Pick<ApplicationWorkspace, "job" | "evaluation" | "tailored" | "aiMeta" | "evaluatedMasterHash">;
type Status = "disabled" | "denied" | "limited" | "partial" | "empty" | "ready";
type Result = { status: Status; night: string; ready: AlertDraft[]; reservedMicros: number };
type Files = Awaited<ReturnType<typeof alertFiles>>;

const empty = (status: Status): Result => ({ status, night: alertNight(), ready: [], reservedMicros: 0 });
const enabled = () => process.env.YDY_JOB_ALERTS_ENABLED === "true";
const isOwner = (who: { owner: boolean; userId: string }, owner: Owner) =>
  enabled() && who.owner && who.userId === owner.ownerId;

async function result(files: Files, limited = false, partial = false): Promise<Result> {
  const ready = await files.drafts();
  return {
    status: limited || await files.exhausted() ? "limited" : partial ? "partial" : ready.length ? "ready" : "empty",
    night: files.night, ready, reservedMicros: await files.reservedMicros(),
  };
}

export async function readReadyJobAlerts(request: Request, owner: Owner): Promise<Result> {
  if (!enabled()) return empty("disabled");
  if (!isOwner(await requireAccess(request), owner)) return empty("denied");
  return result(await alertFiles(owner.root, owner.ownerId, false));
}

async function makeDraft(score: AlertScore, options: JobAlertOptions): Promise<AlertDraft> {
  const { masterResume, liveBoardNotes } = options;
  const { job, evaluation, tailored } = score;
  // This is the same local evidence pass used by "Make my resume". An empty
  // credential prevents an accidental provider call even if the mode changes.
  const draft = await runIncrementalWorkspaceRefresh({
    scope: "resume_only", provider: "openrouter", apiKey: "", model: "local-evidence",
    masterResume, liveBoardNotes, job, existingEvaluation: evaluation, existingTailored: tailored,
  });
  const at = new Date().toISOString();
  return {
    ...score, id: "ws-" + job.id, resumePending: false, isDemo: false,
    evaluation: draft.evaluation, tailored: draft.tailored, trackerStatus: "evaluated",
    createdAt: at, updatedAt: at, notes: "",
    reviewRequired: true,
    reviewQuestions: reviewResumeClaims(masterResume, draft.tailored, liveBoardNotes),
    checklist: {
      reviewedScorecard: false, verifiedZeroFabrications: false, checkedAtsLint: false,
      reviewedCoverNote: false, readyToPressSubmitMyself: false,
    },
  };
}

async function finishDrafts(files: Files, options: JobAlertOptions, hash: string) {
  const ready = await files.drafts();
  const ids = new Set(ready.map(ws => ws.job.id));
  const scores = (await files.scores())
    .filter(s => s.evaluatedMasterHash === hash && s.evaluation.applyThresholdMet &&
      s.evaluation.blockG_legitimacy.trustLevel !== "high_risk" && !ids.has(s.job.id))
    .sort((a, b) => b.evaluation.overallScore - a.evaluation.overallScore);
  for (const score of scores.slice(0, MAX_DRAFTS - ready.length)) {
    const draft = await makeDraft(score, options);
    if (draft.evaluation.applyThresholdMet) await files.saveDraft(draft);
  }
}

export async function prepareJobAlerts(request: Request, options: JobAlertOptions): Promise<Result> {
  if (!enabled()) return empty("disabled");
  if (request.method !== "POST" ||
      ["x-byok-key", "x-gemini-key", "x-openrouter-key"].some(k => request.headers.has(k)) ||
      !isOwner(await requireAccess(request), options)) return empty("denied");
  const { root, ownerId, masterResume, liveBoardNotes = [], nearby, workday = [], existingWorkspaces = [] } = options;
  if (!validMaster(masterResume) || !strings(liveBoardNotes) || !strings(nearby) ||
      JSON.stringify([masterResume, liveBoardNotes]).length > 75_000) throw new Error("Check the owner’s résumé and preferences.");
  const hash = computeMasterFingerprint(masterResume, liveBoardNotes);
  const files = await alertFiles(root, ownerId, true);
  const saved = new Set<string>();
  for (const { job, id } of existingWorkspaces) {
    saved.add(job.id);
    saved.add(id.replace(/^ws-/, ""));
    for (const raw of [job.url, job.directApplyUrl]) {
      const url = navigationUrl(raw);
      if (!url) continue;
      saved.add(url.origin + url.pathname.replace(/\/$/, ""));
      if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
        const number = /^\/jobs\/view\/(?:[^/]*-)?(\d+)\/?$/.exec(url.pathname)?.[1];
        if (number) saved.add("alert-" + number);
      }
    }
  }
  if ((await files.drafts()).length >= MAX_DRAFTS) return result(files);

  let allowed: boolean | undefined;
  let unavailable = false, failedScore = false;
  const search = employerSearch(nearby, workday, async url => {
    if (!isOwner(await requireAccess(request, "external"), options)) throw new Error("Owner access changed.");
    try {
      const response = await fetchBounded(url, {
        maxRedirects: 0, timeoutMs: 5000, maxBytes: 2 * 1024 * 1024, signal: request.signal,
      });
      if (response.status === 429 || response.status >= 500) unavailable = true;
      return response.ok ? response.text() : "";
    } catch {
      unavailable = true;
      return "";
    }
  });

  async function score(job: JobPosting): Promise<AlertScore | undefined> {
    // The durable night slot was taken first. The normal account, site, pause
    // and model checks still have to authorize this one hosted request.
    const run = await authorizeRun(request, { mode: "free_hosted" }, "evaluate");
    if (!isOwner(run, options) || run.byok || run.provider !== "openrouter" ||
        files.night !== alertNight() || request.signal.aborted) throw new Error("Scoring stopped.");
    allowed = run.quota.allowed;
    let report;
    try {
      report = await runCareerOpsEvaluationAndTailor({
        provider: run.provider, apiKey: run.apiKey, model: run.model, onUsage: run.onUsage,
        masterResume, liveBoardNotes, job, scoreOnly: true,
      });
      await run.onUsage?.settle();
      allowed = run.quota.allowed;
    } catch {
      // A timeout or unusable response may already have cost money.
      failedScore = true;
      return;
    }
    return {
      job, evaluation: report.evaluation, tailored: report.tailored, evaluatedMasterHash: hash,
      aiMeta: { provider: report.providerUsed, model: report.modelUsed, mode: "free_hosted" },
    };
  }

  async function processFiles() {
    for await (const file of files.inbox()) {
      for (const row of file.jobs) {
        const alert = parseAlert(row, nearby);
        if (!alert || saved.has("alert-" + alert.id) || await files.seen("id:" + alert.id)) continue;
        allowed ??= (await getQuota()).allowed;
        if (!allowed || request.signal.aborted || files.night !== alertNight() || await files.exhausted()) return true;
        const job = await search(alert);
        if (!job?.url || saved.has(job.url)) continue;
        const index = await files.reserve(alert.id, job.url);
        if (index === "duplicate") continue;
        if (index === "limit") return true;
        await files.score(index, () => score(job));
      }
      // An unavailable board can be reconsidered on a later explicit run.
      // Durable job claims still prevent any replays of provider attempts.
      if (!unavailable) await file.complete();
    }
    return false;
  }

  const limited = await processFiles().catch(error => {
    // The shared cap or pause can change after the last successful preflight.
    // Preserve those scores, but never swallow identity or storage failures.
    if (isRecord(error) && (error.status === 429 || error.status === 503)) return true;
    throw error;
  });
  if (!isOwner(await requireAccess(request), options)) return empty("denied");
  await finishDrafts(files, options, hash);
  return result(files, limited, unavailable || failedScore);
}
