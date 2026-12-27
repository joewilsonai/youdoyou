import type { ApplicationWorkspace } from "./types";
import { isReservedRowId } from "./linkedin-queue";

// Compare with every page of the saved board, including unsent or edited drafts.
// Only successfully saved imports enter the vault's recent ID list.
export function newAlertJobs(
  saved: ApplicationWorkspace[],
  ready?: ApplicationWorkspace[],
  recent: string[] = [],
): ApplicationWorkspace[] {
  if (!Array.isArray(ready) || !Array.isArray(recent)) return [];
  const ids = new Set([...recent, ...saved.map(w => w.id)]);
  const links = new Set(saved.flatMap(w => [w.job?.url, w.job?.directApplyUrl]).filter(Boolean));
  const fresh: ApplicationWorkspace[] = [];
  for (const w of ready.slice(0, 5)) {
    if (saved.length + fresh.length >= 500) break;
    if (!w || w.isDemo || w.appliedAt || !w.evaluation || !w.tailored ||
        !w.job?.company || !w.job.title || typeof w.id !== "string" || !w.id ||
        w.id.length > 256 || isReservedRowId(w.id) || ids.has(w.id)) continue;
    const urls = [w.job.url, w.job.directApplyUrl].filter(Boolean);
    if (!urls.length || urls.some(link => links.has(link))) continue;
    ids.add(w.id);
    urls.forEach(link => links.add(link));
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
