const STORAGE_JOBS_KEY = "ydy_saved_jobs";
const STORAGE_APP_URL_KEY = "ydy_app_url";
const STORAGE_PENDING_EVAL_KEY = "ydy_pending_evaluate_id";
const DEFAULT_APP_URL = "https://youdoyou.joewilson.ai";
const MAX_SAVED_JOBS = 100;

function normalizeAppUrl(url) {
  const raw = String(url || "").trim().replace(/\/+$/, "");
  if (!raw) return DEFAULT_APP_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_APP_URL;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_APP_URL;
  }
}

async function getState() {
  const data = await chrome.storage.local.get([
    STORAGE_JOBS_KEY,
    STORAGE_APP_URL_KEY,
    STORAGE_PENDING_EVAL_KEY,
  ]);
  const jobs = Array.isArray(data[STORAGE_JOBS_KEY]) ? data[STORAGE_JOBS_KEY] : [];
  const appUrl = normalizeAppUrl(data[STORAGE_APP_URL_KEY] || DEFAULT_APP_URL);
  const pendingEvaluateId =
    typeof data[STORAGE_PENDING_EVAL_KEY] === "string"
      ? data[STORAGE_PENDING_EVAL_KEY]
      : null;
  return { jobs, appUrl, pendingEvaluateId };
}

async function updateBadge(jobs) {
  const unimported = jobs.filter((j) => !j.evaluatedWorkspaceId).length;
  const text = unimported > 0 ? String(Math.min(unimported, 99)) : "";
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: "#1D4ED8" });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
  }
}

async function broadcastToYouDoYouTabs(payload) {
  try {
    const tabs = await chrome.tabs.query({
      url: ["https://youdoyou.joewilson.ai/*", "http://localhost:3000/*"],
    });
    await Promise.all(
      tabs.map((tab) =>
        tab.id
          ? chrome.tabs.sendMessage(tab.id, payload).catch(() => {})
          : Promise.resolve()
      )
    );
  } catch {
    // Ignore tab query issues
  }
}

function makeDedupeKey(job) {
  if (job.linkedinJobId) return `li:${job.linkedinJobId}`;
  return `txt:${(job.company || "").trim().toLowerCase()}::${(job.title || "")
    .trim()
    .toLowerCase()}`;
}

async function saveJob(incoming) {
  const { jobs } = await getState();
  const now = new Date().toISOString();
  const cleanJob = {
    id:
      incoming.id ||
      (incoming.linkedinJobId
        ? `li-${incoming.linkedinJobId}`
        : `li-${Date.now()}`),
    linkedinJobId: incoming.linkedinJobId || "",
    title: String(incoming.title || "LinkedIn Role").trim().slice(0, 200),
    company: String(incoming.company || "Company").trim().slice(0, 140),
    location: String(incoming.location || "See posting").trim().slice(0, 140),
    workplaceType: String(incoming.workplaceType || "").trim().slice(0, 40),
    salaryRange:
      String(incoming.salaryRange || "Not listed").trim().slice(0, 100) ||
      "Not listed",
    url: String(incoming.url || "").trim(),
    rawText: String(incoming.rawText || "").trim().slice(0, 18000),
    savedAt: incoming.savedAt || now,
  };

  const incomingKey = makeDedupeKey(cleanJob);
  const existingIdx = jobs.findIndex((j) => makeDedupeKey(j) === incomingKey);

  let nextJobs;
  let savedJob = cleanJob;
  if (existingIdx >= 0) {
    const prev = jobs[existingIdx];
    savedJob = {
      ...prev,
      ...cleanJob,
      id: prev.id,
      // Keep longer description if the new capture was truncated
      rawText:
        cleanJob.rawText.length >= (prev.rawText || "").length
          ? cleanJob.rawText
          : prev.rawText,
      savedAt: now,
    };
    nextJobs = [savedJob, ...jobs.filter((_, idx) => idx !== existingIdx)];
  } else {
    nextJobs = [cleanJob, ...jobs].slice(0, MAX_SAVED_JOBS);
  }

  await chrome.storage.local.set({ [STORAGE_JOBS_KEY]: nextJobs });
  await updateBadge(nextJobs);
  await broadcastToYouDoYouTabs({
    type: "YDY_JOBS_UPDATED",
    jobs: nextJobs,
  });

  return { job: savedJob, jobs: nextJobs, alreadyExisted: existingIdx >= 0 };
}

async function openOrFocusYouDoYou(evaluateJobId = null) {
  const { appUrl, jobs } = await getState();

  if (evaluateJobId) {
    await chrome.storage.local.set({
      [STORAGE_PENDING_EVAL_KEY]: evaluateJobId,
    });
  } else {
    await chrome.storage.local.remove(STORAGE_PENDING_EVAL_KEY);
  }

  const targetOrigin = normalizeAppUrl(appUrl);
  const tabs = await chrome.tabs.query({ url: [`${targetOrigin}/*`] });

  if (tabs.length > 0 && tabs[0].id) {
    const tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    await chrome.tabs
      .sendMessage(tab.id, {
        type: "YDY_OPEN_IMPORT_MODAL",
        jobs,
        evaluateJobId,
      })
      .catch(() => {});
    return { opened: "existing", tabId: tab.id };
  }

  const query = new URLSearchParams({ import: "linkedin" });
  if (evaluateJobId) query.set("jobId", evaluateJobId);
  const created = await chrome.tabs.create({
    url: `${targetOrigin}/?${query.toString()}`,
  });
  return { opened: "new", tabId: created.id };
}

chrome.runtime.onInstalled.addListener(async () => {
  const { jobs } = await getState();
  await updateBadge(jobs);
});

chrome.runtime.onStartup.addListener(async () => {
  const { jobs } = await getState();
  await updateBadge(jobs);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case "SAVE_JOB": {
          const result = await saveJob(message.job || {});
          sendResponse({ ok: true, ...result });
          return;
        }
        case "SAVE_AND_OPEN": {
          const result = await saveJob(message.job || {});
          const openRes = await openOrFocusYouDoYou(result.job.id);
          sendResponse({ ok: true, ...result, ...openRes });
          return;
        }
        case "GET_SAVED_JOBS": {
          const state = await getState();
          sendResponse({ ok: true, ...state });
          return;
        }
        case "REMOVE_JOB": {
          const { jobs } = await getState();
          const targetId = String(message.id || "");
          const nextJobs = jobs.filter(
            (j) => j.id !== targetId && j.linkedinJobId !== targetId
          );
          await chrome.storage.local.set({ [STORAGE_JOBS_KEY]: nextJobs });
          await updateBadge(nextJobs);
          await broadcastToYouDoYouTabs({
            type: "YDY_JOBS_UPDATED",
            jobs: nextJobs,
          });
          sendResponse({ ok: true, jobs: nextJobs });
          return;
        }
        case "MARK_IMPORTED": {
          const { jobs } = await getState();
          const idSet = new Set(Array.isArray(message.ids) ? message.ids : []);
          const workspaceMap = message.workspaceMap || {};
          const now = new Date().toISOString();
          const nextJobs = jobs.map((j) => {
            if (!idSet.has(j.id) && !idSet.has(j.linkedinJobId)) return j;
            return {
              ...j,
              importedAt: j.importedAt || now,
              evaluatedWorkspaceId:
                workspaceMap[j.id] || j.evaluatedWorkspaceId || undefined,
            };
          });
          await chrome.storage.local.set({ [STORAGE_JOBS_KEY]: nextJobs });
          await updateBadge(nextJobs);
          await broadcastToYouDoYouTabs({
            type: "YDY_JOBS_UPDATED",
            jobs: nextJobs,
          });
          sendResponse({ ok: true, jobs: nextJobs });
          return;
        }
        case "CLEAR_PENDING_EVALUATE": {
          await chrome.storage.local.remove(STORAGE_PENDING_EVAL_KEY);
          sendResponse({ ok: true });
          return;
        }
        case "CLEAR_IMPORTED": {
          const { jobs } = await getState();
          const nextJobs = jobs.filter((j) => !j.evaluatedWorkspaceId);
          await chrome.storage.local.set({ [STORAGE_JOBS_KEY]: nextJobs });
          await updateBadge(nextJobs);
          await broadcastToYouDoYouTabs({
            type: "YDY_JOBS_UPDATED",
            jobs: nextJobs,
          });
          sendResponse({ ok: true, jobs: nextJobs });
          return;
        }
        case "CLEAR_ALL_JOBS": {
          await chrome.storage.local.set({ [STORAGE_JOBS_KEY]: [] });
          await updateBadge([]);
          await broadcastToYouDoYouTabs({
            type: "YDY_JOBS_UPDATED",
            jobs: [],
          });
          sendResponse({ ok: true, jobs: [] });
          return;
        }
        case "SET_APP_URL": {
          const normalized = normalizeAppUrl(message.appUrl);
          await chrome.storage.local.set({ [STORAGE_APP_URL_KEY]: normalized });
          sendResponse({ ok: true, appUrl: normalized });
          return;
        }
        case "OPEN_YOUDOYOU": {
          const openRes = await openOrFocusYouDoYou(message.evaluateJobId || null);
          sendResponse({ ok: true, ...openRes });
          return;
        }
        default:
          sendResponse({ ok: false, error: "Unknown message type" });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : "Extension error",
      });
    }
  })();
  return true;
});
