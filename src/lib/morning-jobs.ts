import type { ApplicationWorkspace, JobPosting } from "./types";
import { isReservedRowId } from "./linkedin-queue";
import { navigationUrl } from "./direct-apply-utils";
import { needsFitReview } from "./workspace-utils";

// A saved job may have a different workspace ID or tracking parameters.
export function alertKeys(id: string, job: JobPosting) {
  const keys = [id.replace(/^ws-/, "")];
  if (typeof job?.id === "string" && job.id.startsWith("alert-")) keys.push(job.id);
  for (const raw of [job?.url, job?.directApplyUrl]) {
    const url = navigationUrl(raw);
    if (!url) continue;
    keys.push(url.origin + url.pathname.replace(/\/$/, ""));
    if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
      const number = /^\/jobs\/view\/(?:[^/]*-)?(\d+)\/?$/.exec(url.pathname)?.[1];
      if (number) keys.push("alert-" + number);
    }
  }
  return keys;
}

export function openAlert(row: Partial<ApplicationWorkspace>) {
  return !row.isDemo && !row.appliedAt &&
    (!row.trackerStatus || row.trackerStatus === "evaluated" || row.trackerStatus === "shortlisted") &&
    row.job?.livenessStatus !== "closed" &&
    row.evaluation?.blockG_legitimacy?.trustLevel !== "high_risk";
}

// Compare with every page of the saved board, including unsent or edited drafts.
// Only successfully saved imports enter the vault's recent ID list.
export function newAlertJobs(
  saved: ApplicationWorkspace[],
  ready?: ApplicationWorkspace[],
  recent: string[] = [],
): ApplicationWorkspace[] {
  if (!Array.isArray(ready) || !Array.isArray(recent) || !recent.every(id => typeof id === "string")) return [];
  const seen = new Set([
    ...recent.map(id => id.replace(/^ws-/, "")),
    ...saved.flatMap(w => alertKeys(w.id, w.job)),
  ]);
  const fresh: ApplicationWorkspace[] = [];
  for (const w of ready.slice(0, 5)) {
    if (saved.length + fresh.length >= 500) break;
    if (!w || !openAlert(w) || !w.evaluation?.applyThresholdMet || !w.tailored || w.resumePending ||
        !w.job?.company || !w.job.title || typeof w.id !== "string" || !w.id ||
        w.id.length > 256 || isReservedRowId(w.id)) continue;
    if (needsFitReview(w.evaluation) || !Number.isFinite(w.evaluation.overallScore) || w.evaluation.overallScore < 3.3 ||
        (w.evaluatedMasterHash && w.evaluation.fitModel?.version !== 1)) continue;
    const keys = alertKeys(w.id, w.job);
    if (!keys.some(key => key.startsWith("https://")) || keys.some(key => seen.has(key))) continue;
    keys.forEach(key => seen.add(key));
    fresh.push({
      ...w,
      fromAlert: true,
      trackerStatus: "evaluated",
      checklist: {
        reviewedScorecard: false,
        verifiedZeroFabrications: false,
        checkedAtsLint: false,
        reviewedCoverNote: false,
        readyToPressSubmitMyself: false,
      },
    });
  }
  return fresh;
}
