// Owner-only server operations. Importing this module starts no work. Never run
// preparation on a GET, render or client startup. The private root and evidence
// must come from the server for the authenticated workspace, never a request body.
import { normalizeMasterResume, runCareerOpsEvaluationAndTailor, runIncrementalWorkspaceRefresh } from "./ai-engine";
import { isRecord, strings, validMaster } from "./ai-input";
import { fetchBounded } from "./bounded-fetch";
import { alertKeys, openAlert } from "./morning-jobs";
import { assess, evidenceForJob } from "./resume-tailor";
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
type Evidence = Pick<JobAlertOptions, "masterResume" | "liveBoardNotes">;

const empty = (status: Status): Result => ({ status, night: alertNight(), ready: [], reservedMicros: 0 });
const enabled = () => process.env.YDY_JOB_ALERTS_ENABLED === "true";
const isOwner = (who: { owner: boolean; userId: string }, owner: Owner) =>
  enabled() && who.owner && who.userId === owner.ownerId;

async function result(files: Files, ready: AlertDraft[], limited = false, partial = false): Promise<Result> {
  return {
    status: limited || await files.exhausted() ? "limited" : partial ? "partial" : ready.length ? "ready" : "empty",
    night: files.night, ready, reservedMicros: await files.reservedMicros(),
  };
}

function evidenceHash({ masterResume, liveBoardNotes = [] }: Evidence) {
  if (!validMaster(masterResume) || !strings(liveBoardNotes) ||
      JSON.stringify([masterResume, liveBoardNotes]).length > 75_000) throw new Error("Check the owner’s résumé and preferences.");
  return computeMasterFingerprint(masterResume, liveBoardNotes);
}

export async function readReadyJobAlerts(request: Request, owner: Owner & Evidence): Promise<Result> {
  if (!enabled()) return empty("disabled");
  if (!isOwner(await requireAccess(request), owner)) return empty("denied");
  const files = await alertFiles(owner.root, owner.ownerId, false);
  return result(files, await currentDrafts(files, owner, evidenceHash(owner)));
}

async function makeDraft(score: AlertScore, options: Evidence, prior?: AlertDraft): Promise<AlertDraft> {
  const { masterResume, liveBoardNotes } = options;
  const { job, evaluation, tailored } = score;
  // This is the same local evidence pass used by "Make my resume". An empty
  // credential prevents an accidental provider call even if the mode changes.
  const draft = await runIncrementalWorkspaceRefresh({
    scope: "resume_only", provider: "openrouter", apiKey: "", model: "local-evidence",
    masterResume, liveBoardNotes, job, existingEvaluation: evaluation, existingTailored: tailored,
  });
  const at = prior?.createdAt || job.fetchedAt || new Date().toISOString();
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

// Night slots are immutable. Treat them as evidence, not a permanent ranking.
// Only an explicit POST can publish new slots. Reads refresh stale drafts in
// memory, including a replacement for an obsolete winner in a full batch.
async function currentDrafts(files: Files, options: Evidence, hash: string, saved?: Set<string>) {
  const published = await files.drafts();
  if (!saved && !published.length) return [];
  const drafts = new Map(published.map(d => [d.job.id, d]));
  const sources = new Map((await files.scores()).map(score => [score.job.id, score]));
  for (const draft of published) if (!sources.has(draft.job.id)) sources.set(draft.job.id, draft);

  const master = normalizeMasterResume(options.masterResume);
  const ranked: { source: AlertScore; score: number; prior?: AlertDraft }[] = [];
  for (const source of sources.values()) {
    const { job, evaluation } = source;
    const prior = drafts.get(job.id);
    if (!saved && !prior && published.length < MAX_DRAFTS) continue;
    if ((prior && !openAlert(prior)) || !openAlert(source)) continue;
    // Re-evaluate before checking the threshold, including legacy scores
    // with no draft. Only the winners get a full résumé and cover letter.
    const ctx = evidenceForJob(master, options.liveBoardNotes ?? [], job);
    const current = assess(ctx, { evaluation, priority: [] }, "", true, evaluation).evaluation;
    if (!current.applyThresholdMet || current.blockG_legitimacy.trustLevel === "high_risk") continue;
    ranked.push({ source, score: current.overallScore, prior });
  }

  const ready: AlertDraft[] = [];
  ranked.sort((a,b) => b.score - a.score);
  for (const {source,score,prior} of ranked.slice(0, MAX_DRAFTS)) {
    if (saved && alertKeys("ws-" + source.job.id, source.job).some(key => saved.has(key))) continue;
    if (prior && prior.evaluatedMasterHash === hash && prior.evaluation.fitModel?.version === 1 &&
        prior.evaluation.overallScore === score && prior.evaluation.applyThresholdMet &&
        prior.evaluation.fitModel.estimate === source.evaluation.fitModel?.estimate) {
      ready.push(prior);
      continue;
    }
    const draft = await makeDraft({ ...source, evaluatedMasterHash: hash }, options, prior);
    if (!draft.evaluation.applyThresholdMet || !openAlert(draft)) continue;
    if (saved && !prior && published.length < MAX_DRAFTS) await files.saveDraft(draft);
    ready.push(draft);
  }
  // The owner may have cleared this batch while it was being refreshed.
  if (!ready.length || files.night !== alertNight()) return [];
  const persisted = await files.drafts();
  return persisted.length === MAX_DRAFTS ? ready : ready.filter(d => persisted.some(p => p.id === d.id));
}

export async function prepareJobAlerts(request: Request, options: JobAlertOptions): Promise<Result> {
  if (!enabled()) return empty("disabled");
  if (request.method !== "POST" ||
      ["x-byok-key", "x-gemini-key", "x-openrouter-key"].some(k => request.headers.has(k)) ||
      !isOwner(await requireAccess(request), options)) return empty("denied");
  const { root, ownerId, masterResume, liveBoardNotes = [], nearby, workday = [], existingWorkspaces = [] } = options;
  if (!strings(nearby)) throw new Error("Check the owner’s preferences.");
  const hash = evidenceHash(options);
  const files = await alertFiles(root, ownerId, true);
  const saved = new Set(existingWorkspaces.flatMap(({ job, id }) => alertKeys(id,job)));
  if ((await files.drafts()).length >= MAX_DRAFTS) {
    return result(files, await currentDrafts(files, options, hash, saved));
  }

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
  const ready = await currentDrafts(files, options, hash, saved);
  return result(files, ready, limited, unavailable || failedScore);
}
