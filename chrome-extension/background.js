const STORAGE_JOBS_KEY = "ydy_saved_jobs";
const STORAGE_APP_URL_KEY = "ydy_app_url";
const STORAGE_PENDING_EVAL_KEY = "ydy_pending_evaluate_id";
const STORAGE_APPLY_PACKET_KEY = "ydy_apply_packet";
const STORAGE_INBOX_CAPTURES_KEY = "ydy_inbox_captures";
const STORAGE_PENDING_OPEN_INBOX_KEY = "ydy_pending_open_inbox";
const STORAGE_SYNCED_KEY = "ydy_synced_jobs";
const STORAGE_SYNC_STATUS_KEY = "ydy_sync_status";

const DEFAULT_APP_URL = "https://youdoyou.joewilson.ai";
const MAX_SAVED_JOBS = 100;
const MAX_SYNCED_MARKS = 500;
const SYNC_TIMEOUT_MS = 20000;
const MAX_INBOX_CAPTURES = 50;
const MAX_JOB_CONTACTS = 25;

const YOUDOYOU_URL_PATTERNS = [
  "https://youdoyou.joewilson.ai/*",
  "http://localhost:3000/*",
];

const LINKEDIN_URL_PATTERNS = [
  "https://www.linkedin.com/*",
  "https://linkedin.com/*",
];

const ATS_URL_PATTERNS = [
  "https://*.greenhouse.io/*",
  "https://*.lever.co/*",
  "https://*.ashbyhq.com/*",
  "https://*.myworkdayjobs.com/*",
  "https://*.icims.com/*",
  "https://*.smartrecruiters.com/*",
  "https://*.workable.com/*",
  "https://*.bamboohr.com/*",
  "https://*.jobvite.com/*",
  "https://*.rippling.com/*",
  "https://*.breezy.hr/*",
  "https://*.recruitee.com/*",
  "https://*.dover.com/*",
];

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

function sanitizeHttpUrl(url, maxLen = 300) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return parsed.toString().slice(0, maxLen);
  } catch {
    return "";
  }
}

function sanitizeOptionalCount(value) {
  if (value === null || value === undefined || value === "") return undefined;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.floor(num);
}

function contactKey(contact) {
  if (!contact) return "";
  if (contact.linkedinUrl) {
    return `url:${contact.linkedinUrl.toLowerCase().replace(/\/+$/, "")}`;
  }
  return `name:${String(contact.name || "").trim().toLowerCase()}`;
}

function sanitizeContact(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim().slice(0, 120);
  if (!name) return null;
  const role = String(raw.role || "").trim().slice(0, 180);
  const relationship = String(raw.relationship || "").trim().slice(0, 120);
  const linkedinUrl = sanitizeHttpUrl(raw.linkedinUrl, 240);
  const degree = String(raw.degree || "").trim().slice(0, 20);
  const isRecruiter = Boolean(raw.isRecruiter);
  return {
    name,
    role,
    relationship,
    linkedinUrl,
    isRecruiter,
    degree,
  };
}

function sanitizeContacts(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const clean = sanitizeContact(item);
    if (!clean) continue;
    const key = contactKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_JOB_CONTACTS) break;
  }
  return out;
}

function mergeTwoContacts(a, b) {
  const aIsHiring = /hiring team|job poster/i.test(a.relationship || "");
  const bIsHiring = /hiring team|job poster/i.test(b.relationship || "");
  const relationship = aIsHiring
    ? a.relationship
    : bIsHiring
    ? b.relationship
    : (b.relationship || "").length > (a.relationship || "").length
    ? b.relationship
    : a.relationship;

  return {
    name: a.name.length >= b.name.length ? a.name : b.name,
    role: (b.role || "").length > (a.role || "").length ? b.role : a.role,
    relationship: relationship || "",
    linkedinUrl: a.linkedinUrl || b.linkedinUrl || "",
    isRecruiter: Boolean(a.isRecruiter || b.isRecruiter),
    degree: a.degree || b.degree || "",
  };
}

function mergeContacts(prevList, nextList) {
  const prev = sanitizeContacts(prevList);
  const next = sanitizeContacts(nextList);
  if (prev.length === 0) return next;
  if (next.length === 0) return prev;

  const ordered = next.length >= prev.length ? [...next, ...prev] : [...prev, ...next];
  const byKey = new Map();
  for (const item of ordered) {
    const key = contactKey(item);
    const existing = byKey.get(key);
    if (existing) {
      byKey.set(key, mergeTwoContacts(existing, item));
    } else {
      byKey.set(key, item);
    }
  }

  const merged = Array.from(byKey.values());
  // Drop first-name-only placeholders (no URL) when a fuller named contact with the same first name exists
  const fullFirstNames = new Set(
    merged
      .filter((c) => c.linkedinUrl || /\s+/.test(c.name))
      .map((c) => c.name.trim().split(/\s+/)[0].toLowerCase())
      .filter(Boolean)
  );
  const filtered = merged.filter((c) => {
    const isFirstNameOnly = !c.linkedinUrl && !/\s+/.test(c.name.trim());
    if (isFirstNameOnly && fullFirstNames.has(c.name.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  return filtered.slice(0, MAX_JOB_CONTACTS);
}

function mergeOptionalCount(prevVal, nextVal) {
  const a = sanitizeOptionalCount(prevVal);
  const b = sanitizeOptionalCount(nextVal);
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Math.max(a, b);
}

async function getState() {
  const data = await chrome.storage.local.get([
    STORAGE_JOBS_KEY,
    STORAGE_APP_URL_KEY,
    STORAGE_PENDING_EVAL_KEY,
    STORAGE_APPLY_PACKET_KEY,
    STORAGE_INBOX_CAPTURES_KEY,
    STORAGE_PENDING_OPEN_INBOX_KEY,
  ]);
  const jobs = Array.isArray(data[STORAGE_JOBS_KEY]) ? data[STORAGE_JOBS_KEY] : [];
  const appUrl = normalizeAppUrl(data[STORAGE_APP_URL_KEY] || DEFAULT_APP_URL);
  const pendingEvaluateId =
    typeof data[STORAGE_PENDING_EVAL_KEY] === "string"
      ? data[STORAGE_PENDING_EVAL_KEY]
      : null;
  const applyPacket =
    data[STORAGE_APPLY_PACKET_KEY] &&
    typeof data[STORAGE_APPLY_PACKET_KEY] === "object"
      ? data[STORAGE_APPLY_PACKET_KEY]
      : null;
  const inboxItems = Array.isArray(data[STORAGE_INBOX_CAPTURES_KEY])
    ? data[STORAGE_INBOX_CAPTURES_KEY]
    : [];
  const pendingOpenInbox =
    data[STORAGE_PENDING_OPEN_INBOX_KEY] === "1" ? "1" : null;

  return {
    jobs,
    appUrl,
    pendingEvaluateId,
    applyPacket,
    inboxItems,
    pendingOpenInbox,
  };
}

async function updateBadge(jobs, inboxItems) {
  let effectiveJobs = jobs;
  let effectiveInbox = inboxItems;
  if (!Array.isArray(effectiveJobs) || !Array.isArray(effectiveInbox)) {
    const state = await getState();
    if (!Array.isArray(effectiveJobs)) effectiveJobs = state.jobs;
    if (!Array.isArray(effectiveInbox)) effectiveInbox = state.inboxItems;
  }
  const unimportedJobs = effectiveJobs.filter((j) => !j.evaluatedWorkspaceId).length;
  const pendingInbox = effectiveInbox.filter((i) => !i.processed).length;
  const total = unimportedJobs + pendingInbox;
  const text = total > 0 ? String(Math.min(total, 99)) : "";
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: "#1D4ED8" });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
  }
}

async function injectScriptSafe(tabId, files) {
  if (!tabId || !chrome.scripting) return false;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files,
    });
    return true;
  } catch {
    return false;
  }
}

async function sendToTabWithAutoInject(tabId, files, payload) {
  if (!tabId) return false;
  try {
    await chrome.tabs.sendMessage(tabId, payload);
    return true;
  } catch {
    const injected = await injectScriptSafe(tabId, files);
    if (!injected) return false;
    await new Promise((r) => setTimeout(r, 180));
    try {
      await chrome.tabs.sendMessage(tabId, payload);
      return true;
    } catch {
      return false;
    }
  }
}

async function injectIntoExistingTabs() {
  try {
    const [liTabs, ydyTabs, atsTabs] = await Promise.all([
      chrome.tabs.query({ url: LINKEDIN_URL_PATTERNS }),
      chrome.tabs.query({ url: YOUDOYOU_URL_PATTERNS }),
      chrome.tabs.query({ url: ATS_URL_PATTERNS }),
    ]);

    await Promise.all([
      ...liTabs.map((t) => injectScriptSafe(t.id, ["content-linkedin.js"])),
      ...ydyTabs.map((t) => injectScriptSafe(t.id, ["content-youdoyou.js"])),
      ...atsTabs.map((t) => injectScriptSafe(t.id, ["content-ats.js"])),
    ]);
  } catch {
    // Ignore tab injection issues on restricted pages
  }
}

async function broadcastToYouDoYouTabs(payload) {
  try {
    const tabs = await chrome.tabs.query({ url: YOUDOYOU_URL_PATTERNS });
    await Promise.all(
      tabs.map((tab) =>
        tab.id
          ? sendToTabWithAutoInject(tab.id, ["content-youdoyou.js"], payload)
          : Promise.resolve()
      )
    );
  } catch {
    // Ignore tab query issues
  }
}

async function broadcastToYouDoYouAndAtsTabs(payload) {
  try {
    const [ydyTabs, atsTabs] = await Promise.all([
      chrome.tabs.query({ url: YOUDOYOU_URL_PATTERNS }),
      chrome.tabs.query({ url: ATS_URL_PATTERNS }),
    ]);
    await Promise.all([
      ...ydyTabs.map((tab) =>
        tab.id
          ? sendToTabWithAutoInject(tab.id, ["content-youdoyou.js"], payload)
          : Promise.resolve()
      ),
      ...atsTabs.map((tab) =>
        tab.id
          ? sendToTabWithAutoInject(tab.id, ["content-ats.js"], payload)
          : Promise.resolve()
      ),
    ]);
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

function sanitizeIncomingJob(incoming, now) {
  const id =
    incoming.id ||
    (incoming.linkedinJobId
      ? `li-${incoming.linkedinJobId}`
      : `li-${Date.now()}-${Math.floor(Math.random() * 1000)}`);

  const connectionsCount = sanitizeOptionalCount(incoming.connectionsCount);
  const alumniCount = sanitizeOptionalCount(incoming.alumniCount);
  const connectionsSummary = String(incoming.connectionsSummary || "")
    .trim()
    .slice(0, 280);
  const contacts = sanitizeContacts(incoming.contacts);

  const sanitized = {
    id: String(id),
    linkedinJobId: String(incoming.linkedinJobId || "").trim(),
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
    contacts,
  };

  if (connectionsCount !== undefined) {
    sanitized.connectionsCount = connectionsCount;
  }
  if (alumniCount !== undefined) {
    sanitized.alumniCount = alumniCount;
  }
  if (connectionsSummary) {
    sanitized.connectionsSummary = connectionsSummary;
  }

  return sanitized;
}

function mergeDuplicateJob(prev, clean, now) {
  const mergedContacts = mergeContacts(prev.contacts, clean.contacts);
  const mergedConnectionsCount = mergeOptionalCount(
    prev.connectionsCount,
    clean.connectionsCount
  );
  const mergedAlumniCount = mergeOptionalCount(
    prev.alumniCount,
    clean.alumniCount
  );
  const prevSummary = String(prev.connectionsSummary || "").trim();
  const nextSummary = String(clean.connectionsSummary || "").trim();
  const mergedSummary =
    nextSummary.length >= prevSummary.length ? nextSummary : prevSummary;

  const merged = {
    ...prev,
    ...clean,
    id: prev.id,
    rawText:
      clean.rawText.length >= (prev.rawText || "").length
        ? clean.rawText
        : prev.rawText,
    contacts: mergedContacts,
    savedAt: now || clean.savedAt || prev.savedAt,
  };

  if (mergedConnectionsCount !== undefined) {
    merged.connectionsCount = mergedConnectionsCount;
  } else {
    delete merged.connectionsCount;
  }

  if (mergedAlumniCount !== undefined) {
    merged.alumniCount = mergedAlumniCount;
  } else {
    delete merged.alumniCount;
  }

  if (mergedSummary) {
    merged.connectionsSummary = mergedSummary;
  } else {
    delete merged.connectionsSummary;
  }

  return merged;
}

// Every change to the saved list goes through here, one at a time, so a sync that is
// removing jobs can never overwrite a job that was saved at the same moment.
let jobsWriteChain = Promise.resolve();

async function changeJobs(change) {
  const write = jobsWriteChain.then(async () => {
    const { jobs, inboxItems } = await getState();
    const nextJobs = change(jobs);
    await chrome.storage.local.set({ [STORAGE_JOBS_KEY]: nextJobs });
    return { nextJobs, inboxItems };
  });
  jobsWriteChain = write.catch(() => {});
  const { nextJobs, inboxItems } = await write;
  await updateBadge(nextJobs, inboxItems);
  await broadcastToYouDoYouTabs({ type: "YDY_JOBS_UPDATED", jobs: nextJobs });
  return nextJobs;
}

// Marks of jobs that moved to the account. Same line as the jobs, for the same reason.
async function changeMarks(change) {
  const write = jobsWriteChain.then(async () => {
    const stored = await chrome.storage.local.get([STORAGE_SYNCED_KEY]);
    const marks = Array.isArray(stored[STORAGE_SYNCED_KEY])
      ? stored[STORAGE_SYNCED_KEY]
      : [];
    await chrome.storage.local.set({ [STORAGE_SYNCED_KEY]: change(marks) });
  });
  jobsWriteChain = write.catch(() => {});
  await write;
}

async function saveJob(incoming) {
  const now = new Date().toISOString();
  const cleanJob = sanitizeIncomingJob(incoming, now);
  const incomingKey = makeDedupeKey(cleanJob);

  let savedJob = cleanJob;
  let alreadyExisted = false;
  const nextJobs = await changeJobs((jobs) => {
    const existingIdx = jobs.findIndex((j) => makeDedupeKey(j) === incomingKey);
    alreadyExisted = existingIdx >= 0;
    if (!alreadyExisted) return [cleanJob, ...jobs].slice(0, MAX_SAVED_JOBS);
    savedJob = mergeDuplicateJob(jobs[existingIdx], cleanJob, now);
    return [savedJob, ...jobs.filter((_, idx) => idx !== existingIdx)];
  });

  void syncJobsToAccount();
  return { job: savedJob, jobs: nextJobs, alreadyExisted };
}

let syncRunning = false;
let syncAgain = false;

/**
 * Sends the saved jobs to the YouDoYou account this browser is signed in to, then
 * drops exactly what the account confirmed. Not signed in, offline or an error:
 * the jobs stay here and go up on the next try.
 */
async function syncJobsToAccount() {
  if (syncRunning) {
    syncAgain = true;
    return;
  }
  syncRunning = true;
  try {
    do {
      syncAgain = false;
      await syncOnce();
    } while (syncAgain);
  } finally {
    syncRunning = false;
  }
}

async function setSyncStatus(state) {
  await chrome.storage.local.set({
    [STORAGE_SYNC_STATUS_KEY]: { state, at: new Date().toISOString() },
  });
}

async function syncOnce() {
  const { jobs, appUrl } = await getState();
  if (jobs.length === 0) return;

  let res;
  try {
    res = await fetch(`${appUrl}/api/linkedin-queue`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobs }),
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    });
  } catch {
    await setSyncStatus("offline");
    return;
  }
  if (res.status === 401) {
    await setSyncStatus("signed_out");
    return;
  }
  const data = res.ok ? await res.json().catch(() => null) : null;
  if (!data?.ok || !Array.isArray(data.saved)) {
    await setSyncStatus("error");
    return;
  }

  const confirmed = new Set(data.saved);
  const sent = new Map();
  for (const job of jobs) {
    const key = makeDedupeKey(job);
    if (confirmed.has(key)) sent.set(key, JSON.stringify(job));
  }
  if (sent.size === 0) return;

  // Marks first, so LinkedIn never shows a job as unsaved in between.
  const at = Date.now();
  const newMarks = jobs
    .filter((j) => sent.has(makeDedupeKey(j)))
    .map((j) => ({
      key: makeDedupeKey(j),
      textKey: makeDedupeKey({ ...j, linkedinJobId: "" }),
      at,
      contacts: (j.contacts || []).filter((c) => c.linkedinUrl).length,
      hasSummary: Boolean(j.connectionsSummary),
    }));
  await changeMarks((marks) =>
    [...newMarks, ...marks.filter((m) => !sent.has(m.key))].slice(
      0,
      MAX_SYNCED_MARKS
    )
  );

  // A job that changed while it was on its way stays and goes up again.
  let changedMeanwhile = false;
  await changeJobs((current) =>
    current.filter((job) => {
      const sentCopy = sent.get(makeDedupeKey(job));
      if (sentCopy === undefined) return true;
      if (sentCopy === JSON.stringify(job)) return false;
      changedMeanwhile = true;
      return true;
    })
  );
  if (changedMeanwhile) syncAgain = true;
  await setSyncStatus("ok");
}

async function saveJobsBatch(incomingList) {
  const now = new Date().toISOString();
  let addedCount = 0;
  const nextJobs = await changeJobs((jobs) => {
    const byKey = new Map();
    for (const existing of jobs) {
      byKey.set(makeDedupeKey(existing), existing);
    }
    for (const raw of Array.isArray(incomingList) ? incomingList : []) {
      if (!raw || (!raw.title && !raw.url)) continue;
      const clean = sanitizeIncomingJob(raw, now);
      const key = makeDedupeKey(clean);
      const prev = byKey.get(key);
      if (prev) {
        byKey.set(key, mergeDuplicateJob(prev, clean, prev.savedAt || now));
      } else {
        byKey.set(key, clean);
        addedCount += 1;
      }
    }
    return Array.from(byKey.values())
      .sort((a, b) => (b.savedAt || "").localeCompare(a.savedAt || ""))
      .slice(0, MAX_SAVED_JOBS);
  });

  void syncJobsToAccount();
  return { addedCount, totalCount: nextJobs.length, jobs: nextJobs };
}

function sanitizeInboxCapture(incoming, now) {
  const raw = incoming && typeof incoming === "object" ? incoming : {};
  const id =
    String(raw.id || "").trim().slice(0, 120) ||
    `inbox-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const source = String(raw.source || "linkedin_dm").trim().slice(0, 60);
  const senderName = String(raw.senderName || "LinkedIn Contact")
    .trim()
    .slice(0, 140);
  const senderRole = String(raw.senderRole || "").trim().slice(0, 200);
  const senderLinkedinUrl = sanitizeHttpUrl(raw.senderLinkedinUrl, 260);
  const subject = String(raw.subject || "").trim().slice(0, 220);
  const companyHint = String(raw.companyHint || "").trim().slice(0, 140);
  const url = sanitizeHttpUrl(raw.url, 500);
  const rawText = String(raw.rawText || "").trim().slice(0, 16000);
  const capturedAt = raw.capturedAt || now;

  return {
    id,
    source,
    senderName: senderName || "LinkedIn Contact",
    senderRole,
    senderLinkedinUrl,
    subject,
    companyHint,
    url,
    rawText,
    capturedAt,
    processed: Boolean(raw.processed),
  };
}

function inboxSnippetSignature(item) {
  const sender = String(item?.senderName || "").trim().toLowerCase();
  const snippet = String(item?.rawText || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .slice(0, 80);
  return `${sender}::${snippet}`;
}

async function saveInboxCapture(incoming) {
  const { jobs, inboxItems } = await getState();
  const now = new Date().toISOString();
  const clean = sanitizeInboxCapture(incoming, now);

  if (!clean.rawText && !clean.subject) {
    return {
      ok: false,
      error: "No message content found to capture.",
      inboxItems,
    };
  }

  const incomingSig = inboxSnippetSignature(clean);
  const existingIdx = inboxItems.findIndex(
    (item) =>
      item.id === clean.id ||
      (clean.rawText.length > 0 && inboxSnippetSignature(item) === incomingSig)
  );

  let nextInbox;
  let savedItem = clean;
  if (existingIdx >= 0) {
    const prev = inboxItems[existingIdx];
    const hasNewContent = clean.rawText.length > (prev.rawText || "").length;
    savedItem = {
      ...prev,
      ...clean,
      id: prev.id,
      rawText:
        clean.rawText.length >= (prev.rawText || "").length
          ? clean.rawText
          : prev.rawText,
      senderRole: clean.senderRole || prev.senderRole || "",
      senderLinkedinUrl: clean.senderLinkedinUrl || prev.senderLinkedinUrl || "",
      subject: clean.subject || prev.subject || "",
      companyHint: clean.companyHint || prev.companyHint || "",
      capturedAt: now,
      processed: hasNewContent ? false : Boolean(prev.processed && clean.processed),
    };
    nextInbox = [
      savedItem,
      ...inboxItems.filter((_, idx) => idx !== existingIdx),
    ].slice(0, MAX_INBOX_CAPTURES);
  } else {
    nextInbox = [clean, ...inboxItems].slice(0, MAX_INBOX_CAPTURES);
  }

  await chrome.storage.local.set({ [STORAGE_INBOX_CAPTURES_KEY]: nextInbox });
  await updateBadge(jobs, nextInbox);
  await broadcastToYouDoYouTabs({
    type: "YDY_INBOX_UPDATED",
    inboxItems: nextInbox,
  });

  return {
    ok: true,
    item: savedItem,
    inboxItems: nextInbox,
    alreadyExisted: existingIdx >= 0,
  };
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
    const delivered = await sendToTabWithAutoInject(
      tab.id,
      ["content-youdoyou.js"],
      {
        type: "YDY_OPEN_IMPORT_MODAL",
        jobs,
        evaluateJobId,
      }
    );
    if (!delivered) {
      // Fallback: reload existing tab with import query param
      const query = new URLSearchParams({ import: "linkedin" });
      if (evaluateJobId) query.set("jobId", evaluateJobId);
      await chrome.tabs.update(tab.id, {
        url: `${targetOrigin}/?${query.toString()}`,
      });
    }
    return { opened: "existing", tabId: tab.id };
  }

  const query = new URLSearchParams({ import: "linkedin" });
  if (evaluateJobId) query.set("jobId", evaluateJobId);
  const created = await chrome.tabs.create({
    url: `${targetOrigin}/?${query.toString()}`,
  });
  return { opened: "new", tabId: created.id };
}

async function openOrFocusInboxAgent(inboxItemsOverride = null) {
  const state = await getState();
  const inboxItems = Array.isArray(inboxItemsOverride)
    ? inboxItemsOverride
    : state.inboxItems;

  await chrome.storage.local.set({ [STORAGE_PENDING_OPEN_INBOX_KEY]: "1" });

  const targetOrigin = normalizeAppUrl(state.appUrl);
  const tabs = await chrome.tabs.query({ url: [`${targetOrigin}/*`] });

  if (tabs.length > 0 && tabs[0].id) {
    const tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    const delivered = await sendToTabWithAutoInject(
      tab.id,
      ["content-youdoyou.js"],
      {
        type: "YDY_OPEN_INBOX_MODAL",
        inboxItems,
      }
    );
    if (!delivered) {
      await chrome.tabs.update(tab.id, {
        url: `${targetOrigin}/?import=inbox`,
      });
    }
    return { opened: "existing", tabId: tab.id };
  }

  const created = await chrome.tabs.create({
    url: `${targetOrigin}/?import=inbox`,
  });
  return { opened: "new", tabId: created.id };
}

async function triggerAtsAutofill(requestedTabId = null) {
  let tabId = typeof requestedTabId === "number" ? requestedTabId : null;
  if (!tabId) {
    const [active] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    tabId = active?.id || null;
  }
  if (!tabId) {
    return { ok: false, error: "No active browser tab found." };
  }

  const { applyPacket } = await getState();
  const payload = { type: "YDY_RUN_ATS_AUTOFILL", applyPacket };

  try {
    const res = await chrome.tabs.sendMessage(tabId, payload);
    if (res && typeof res === "object") return res;
    if (res !== undefined) return { ok: true, result: res };
  } catch {
    // Content script not yet injected on this tab — inject content-ats.js now via activeTab/scripting
  }

  const injected = await injectScriptSafe(tabId, ["content-ats.js"]);
  if (!injected) {
    return {
      ok: false,
      error:
        "Cannot autofill this browser page. Open a job application form tab and try again.",
    };
  }
  await new Promise((r) => setTimeout(r, 220));
  try {
    const res = await chrome.tabs.sendMessage(tabId, payload);
    if (res && typeof res === "object") return res;
    return { ok: true, result: res };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "ATS Apply Sidekick could not reach this page.",
    };
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const { jobs, inboxItems } = await getState();
  await updateBadge(jobs, inboxItems);
  await injectIntoExistingTabs();
  await syncJobsToAccount();
});

chrome.runtime.onStartup.addListener(async () => {
  const { jobs, inboxItems } = await getState();
  await updateBadge(jobs, inboxItems);
  await injectIntoExistingTabs();
  await syncJobsToAccount();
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
        case "SAVE_JOBS_BATCH": {
          const result = await saveJobsBatch(message.jobs || []);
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
          const extra = await chrome.storage.local.get([
            STORAGE_SYNCED_KEY,
            STORAGE_SYNC_STATUS_KEY,
          ]);
          sendResponse({
            ok: true,
            ...state,
            syncedJobs: extra[STORAGE_SYNCED_KEY] || [],
            syncStatus: extra[STORAGE_SYNC_STATUS_KEY] || null,
          });
          void syncJobsToAccount();
          return;
        }
        case "REMOVE_JOB": {
          const targetId = String(message.id || "");
          if (message.key) {
            await changeMarks((marks) =>
              marks.filter((m) => m.key !== message.key)
            );
          }
          const nextJobs = await changeJobs((jobs) =>
            jobs.filter(
              (j) => j.id !== targetId && j.linkedinJobId !== targetId
            )
          );
          sendResponse({ ok: true, jobs: nextJobs });
          return;
        }
        case "MARK_IMPORTED": {
          const idSet = new Set(Array.isArray(message.ids) ? message.ids : []);
          const workspaceMap = message.workspaceMap || {};
          const now = new Date().toISOString();
          const nextJobs = await changeJobs((jobs) =>
            jobs.map((j) => {
              if (!idSet.has(j.id) && !idSet.has(j.linkedinJobId)) return j;
              return {
                ...j,
                importedAt: j.importedAt || now,
                evaluatedWorkspaceId:
                  workspaceMap[j.id] || j.evaluatedWorkspaceId || undefined,
              };
            })
          );
          sendResponse({ ok: true, jobs: nextJobs });
          return;
        }
        case "CLEAR_PENDING_EVALUATE": {
          await chrome.storage.local.remove(STORAGE_PENDING_EVAL_KEY);
          sendResponse({ ok: true });
          return;
        }
        case "CLEAR_IMPORTED": {
          const nextJobs = await changeJobs((jobs) =>
            jobs.filter((j) => !j.evaluatedWorkspaceId)
          );
          sendResponse({ ok: true, jobs: nextJobs });
          return;
        }
        case "CLEAR_ALL_JOBS": {
          await changeJobs(() => []);
          if (message.accountWiped) await changeMarks(() => []);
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

        // --- Phase B: ATS Apply Packet & Autofill ---
        case "SET_APPLY_PACKET": {
          const rawPacket = message.packet ?? message.applyPacket ?? null;
          const applyPacket =
            rawPacket && typeof rawPacket === "object"
              ? {
                  ...rawPacket,
                  updatedAt: rawPacket.updatedAt || new Date().toISOString(),
                }
              : null;
          await chrome.storage.local.set({
            [STORAGE_APPLY_PACKET_KEY]: applyPacket,
          });
          await broadcastToYouDoYouAndAtsTabs({
            type: "YDY_APPLY_PACKET_UPDATED",
            applyPacket,
          });
          sendResponse({ ok: true, applyPacket });
          return;
        }
        case "GET_APPLY_PACKET": {
          const { applyPacket } = await getState();
          sendResponse({ ok: true, applyPacket });
          return;
        }
        case "TRIGGER_ATS_AUTOFILL": {
          const result = await triggerAtsAutofill(message.tabId ?? null);
          sendResponse(result);
          return;
        }

        // --- Phase C: LinkedIn Inbox Agent Captures ---
        case "SAVE_INBOX_CAPTURE": {
          const result = await saveInboxCapture(
            message.item || message.capture || {}
          );
          sendResponse(result);
          return;
        }
        case "SAVE_INBOX_AND_OPEN": {
          const result = await saveInboxCapture(
            message.item || message.capture || {}
          );
          if (!result.ok) {
            sendResponse(result);
            return;
          }
          const openRes = await openOrFocusInboxAgent(result.inboxItems);
          sendResponse({ ...result, ...openRes });
          return;
        }
        case "GET_INBOX_CAPTURES": {
          const { inboxItems, pendingOpenInbox } = await getState();
          sendResponse({ ok: true, inboxItems, pendingOpenInbox });
          return;
        }
        case "REMOVE_INBOX_CAPTURE": {
          const { jobs, inboxItems } = await getState();
          const targetId = String(message.id || "");
          const nextInbox = inboxItems.filter((item) => item.id !== targetId);
          await chrome.storage.local.set({
            [STORAGE_INBOX_CAPTURES_KEY]: nextInbox,
          });
          await updateBadge(jobs, nextInbox);
          await broadcastToYouDoYouTabs({
            type: "YDY_INBOX_UPDATED",
            inboxItems: nextInbox,
          });
          sendResponse({ ok: true, inboxItems: nextInbox });
          return;
        }
        case "MARK_INBOX_PROCESSED": {
          const { jobs, inboxItems } = await getState();
          const ids = Array.isArray(message.ids)
            ? message.ids
            : message.id
            ? [message.id]
            : [];
          const idSet = new Set(ids.map((id) => String(id)));
          const nextInbox = inboxItems.map((item) =>
            idSet.has(item.id) ? { ...item, processed: true } : item
          );
          await chrome.storage.local.set({
            [STORAGE_INBOX_CAPTURES_KEY]: nextInbox,
          });
          await updateBadge(jobs, nextInbox);
          await broadcastToYouDoYouTabs({
            type: "YDY_INBOX_UPDATED",
            inboxItems: nextInbox,
          });
          sendResponse({ ok: true, inboxItems: nextInbox });
          return;
        }
        case "CLEAR_INBOX_CAPTURES": {
          const { jobs } = await getState();
          await chrome.storage.local.set({
            [STORAGE_INBOX_CAPTURES_KEY]: [],
          });
          await chrome.storage.local.remove(STORAGE_PENDING_OPEN_INBOX_KEY);
          await updateBadge(jobs, []);
          await broadcastToYouDoYouTabs({
            type: "YDY_INBOX_UPDATED",
            inboxItems: [],
          });
          sendResponse({ ok: true, inboxItems: [] });
          return;
        }
        case "CLEAR_PENDING_OPEN_INBOX": {
          await chrome.storage.local.remove(STORAGE_PENDING_OPEN_INBOX_KEY);
          sendResponse({ ok: true });
          return;
        }
        case "OPEN_INBOX_AGENT": {
          const openRes = await openOrFocusInboxAgent();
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
