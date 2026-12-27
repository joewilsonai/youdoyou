if (typeof importScripts === "function") importScripts("forms-policy.js");

const FORM_SESSION = "ydy_form_session";
const FORM_PROGRESS = "ydy_form_progress";
const STORAGE_JOBS_KEY = "ydy_saved_jobs";
const STORAGE_APP_URL_KEY = "ydy_app_url";
const STORAGE_PENDING_EVAL_KEY = "ydy_pending_evaluate_id";
const STORAGE_APPLY_PACKET_KEY = "ydy_apply_packet";
const STORAGE_INBOX_CAPTURES_KEY = "ydy_inbox_captures";
const STORAGE_PENDING_OPEN_INBOX_KEY = "ydy_pending_open_inbox";
const STORAGE_SYNCED_KEY = "ydy_synced_jobs";
const STORAGE_SYNC_STATUS_KEY = "ydy_sync_status";
const STORAGE_OWNER_KEY = "ydy_owner_id";
const PERSONAL_KEYS = [
  STORAGE_OWNER_KEY, STORAGE_JOBS_KEY, STORAGE_SYNCED_KEY, STORAGE_SYNC_STATUS_KEY,
  STORAGE_PENDING_EVAL_KEY, STORAGE_APPLY_PACKET_KEY, STORAGE_INBOX_CAPTURES_KEY,
  STORAGE_PENDING_OPEN_INBOX_KEY,
];

const registered = chrome.runtime.getManifest().content_scripts;
const patternsFor = file => registered.find(script => script.js.includes(file)).matches;
const YOUDOYOU_URL_PATTERNS = patternsFor("content-youdoyou.js");
const LINKEDIN_URL_PATTERNS = patternsFor("content-linkedin.js");
const SITES = YOUDOYOU_URL_PATTERNS.map(pattern => new URL(pattern).origin);
const [DEFAULT_APP_URL, PREVIOUS_APP_URL] = SITES;
const MAX_SAVED_JOBS = 100;
const MAX_SYNCED_MARKS = 500;
const SYNC_TIMEOUT_MS = 20000;
const MAX_INBOX_CAPTURES = 50;
const MAX_JOB_CONTACTS = 25;

function normalizeAppUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password &&
      SITES.includes(parsed.origin) ? parsed.origin : null;
  } catch {
    return null;
  }
}

// Older builds left the selected destination unset for the original site.
// Never silently reroute a paired account or its local queue to a new host.
function selectedSite(data) {
  const saved = data[STORAGE_APP_URL_KEY];
  if (saved === undefined) return data[STORAGE_OWNER_KEY] ? PREVIOUS_APP_URL : DEFAULT_APP_URL;
  return SITES.includes(saved) ? saved : null;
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
    STORAGE_OWNER_KEY,
    STORAGE_JOBS_KEY,
    STORAGE_APP_URL_KEY,
    STORAGE_PENDING_EVAL_KEY,
    STORAGE_INBOX_CAPTURES_KEY,
    STORAGE_PENDING_OPEN_INBOX_KEY,
  ]);
  const jobs = Array.isArray(data[STORAGE_JOBS_KEY]) ? data[STORAGE_JOBS_KEY] : [];
  const appUrl = selectedSite(data);
  const ownerId = data[STORAGE_OWNER_KEY];
  if (!ownerId || !appUrl) {
    return { ownerId: null, appUrl: appUrl || DEFAULT_APP_URL, jobs: [], inboxItems: [], applyPacket: null };
  }
  const pendingEvaluateId =
    typeof data[STORAGE_PENDING_EVAL_KEY] === "string"
      ? data[STORAGE_PENDING_EVAL_KEY]
      : null;
  const inboxItems = Array.isArray(data[STORAGE_INBOX_CAPTURES_KEY])
    ? data[STORAGE_INBOX_CAPTURES_KEY]
    : [];
  const pendingOpenInbox =
    data[STORAGE_PENDING_OPEN_INBOX_KEY] === "1" ? "1" : null;

  return {
    ownerId,
    jobs,
    appUrl,
    pendingEvaluateId,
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
  await chrome.action.setBadgeBackgroundColor({ color: "#FFC629" });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ color: "#101A33" });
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
    const [liTabs, ydyTabs] = await Promise.all([
      chrome.tabs.query({ url: LINKEDIN_URL_PATTERNS }),
      chrome.tabs.query({ url: YOUDOYOU_URL_PATTERNS }),
    ]);

    await Promise.all([
      ...liTabs.map((t) => injectScriptSafe(t.id, ["content-linkedin.js"])),
      ...ydyTabs.map((t) => injectScriptSafe(t.id, ["content-youdoyou.js"])),
    ]);
  } catch {
    // Ignore tab injection issues on restricted pages
  }
}

async function broadcastToYouDoYouTabs(payload) {
  try {
    const { ownerId, appUrl } = await getState();
    if (!ownerId) return;
    const tabs = await chrome.tabs.query({ url: [`${appUrl}/*`] });
    await Promise.all(
      tabs.map((tab) =>
        tab.id
          ? sendToTabWithAutoInject(tab.id, ["content-youdoyou.js"], { ...payload, ownerId })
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

// Serialize captures, pairing, cleanup and sync completions. The HTTP request
// itself runs outside this queue so disconnect never waits on the network.
let stateChain = Promise.resolve();
let generation = 0;
let syncController;
function withState(run) {
  const pending = stateChain.then(run);
  stateChain = pending.catch(() => {});
  return pending;
}

async function resetAccount() {
  generation++;
  syncController?.abort();
  syncAgain = false;
  await chrome.storage.local.remove(PERSONAL_KEYS);
  await chrome.storage.session?.remove([FORM_SESSION, FORM_PROGRESS]);
  // The popup, panel and LinkedIn scripts also clear their in-memory copies
  // on storage removal. No new tab needs to be opened or injected here.
  await updateBadge([], []);
}

async function changeJobs(change) {
  const { jobs, inboxItems } = await getState();
  const nextJobs = change(jobs);
  await chrome.storage.local.set({ [STORAGE_JOBS_KEY]: nextJobs });
  await updateBadge(nextJobs, inboxItems);
  await broadcastToYouDoYouTabs({ type: "YDY_JOBS_UPDATED", jobs: nextJobs });
  return nextJobs;
}

async function changeMarks(change) {
  const stored = await chrome.storage.local.get([STORAGE_SYNCED_KEY]);
  const marks = stored[STORAGE_SYNCED_KEY];
  await chrome.storage.local.set({
    [STORAGE_SYNCED_KEY]: change(Array.isArray(marks) ? marks : []),
  });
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
 * drops exactly what the account confirmed. Offline jobs can retry for this
 * owner only. An expired or changed account ends the pairing.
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
  const started = generation;
  const { jobs, appUrl, ownerId } = await getState();
  if (!ownerId || !jobs.length || started !== generation) return;

  let res;
  try {
    syncController = new AbortController();
    res = await fetch(`${appUrl}/api/linkedin-queue`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-YouDoYou-Owner": ownerId },
      redirect: "error",
      body: JSON.stringify({ jobs }),
      signal: AbortSignal.any([syncController.signal, AbortSignal.timeout(SYNC_TIMEOUT_MS)]),
    });
  } catch {
    return withState(() => started === generation && setSyncStatus("offline"));
  }
  const data = res.ok ? await res.json().catch(() => null) : null;
  return withState(async () => {
    if (started !== generation) return;
    if (res.status === 401 || res.status === 409) return resetAccount();
    await confirmSync(jobs, data);
  });
}

async function confirmSync(jobs, data) {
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
  const { appUrl, jobs, ownerId } = await getState();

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
        ownerId,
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
        ownerId: state.ownerId,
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

// The application content script has no messaging or storage interface.
// Only extension pages can access session storage. The Studio bridge gets an
// opaque acknowledgement. Every read and approval is scoped to the active job.
async function formSession(ownerId) {
  const data = await chrome.storage.session?.get([FORM_SESSION, FORM_PROGRESS]);
  const session = data?.[FORM_SESSION];
  if (!ownerId || session?.ownerId !== ownerId) return {};
  const progress = data[FORM_PROGRESS];
  return {
    session,
    applyPacket: { workspaceId: session.packet.workspaceId },
    applicationProgress: progress?.workspaceId === session.packet.workspaceId ? progress : null,
  };
}

async function replacePacket(ownerId, raw, sender) {
  await chrome.storage.local.remove(STORAGE_APPLY_PACKET_KEY);
  await chrome.storage.session.remove([FORM_SESSION, FORM_PROGRESS]);
  if (raw === null) return { ok: true, applyPacket: null };
  const packet = YDYForms.approvedPacket(raw);
  if (!packet) throw new Error("Send an approved resume and a supported job link from Studio.");
  await chrome.storage.session.set({
    [FORM_SESSION]: { ownerId, packet, revision: crypto.randomUUID(), studioTab: sender.tab.id, studioDocument: sender.documentId },
  });
  return { ok: true, applyPacket: { workspaceId: packet.workspaceId } };
}

async function notifyStudio(appUrl, session, payload) {
  try {
    const tab = await chrome.tabs.get(session.studioTab);
    if (normalizeAppUrl(tab.url) !== appUrl || !session.studioDocument) return false;
    const ack = await chrome.tabs.sendMessage(tab.id, { ...payload, ownerId: session.ownerId },
      { documentId: session.studioDocument });
    return ack?.ok === true;
  } catch { return false; } // The paired page may have closed.
}

async function panelRequest(message, sender, ownerId, appUrl) {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("panel.html") ||
      sender.tab || sender.frameId > 0) throw new Error("Use the extension side panel.");
  const { session } = await formSession(ownerId);
  if (!session) throw new Error("Send an approved resume from Studio first.");
  const { revision, packet } = session;
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const posting = YDYForms.posting(active?.url);
  if (!active?.id || active.id !== message.tabId || active.url !== message.url || active.pendingUrl ||
      !posting || posting.id !== YDYForms.posting(packet.directApplyUrl)?.id) {
    throw new Error("Open the exact job you sent from Studio in the active tab.");
  }
  if (message.type === "PANEL_REVIEW") return { ok: true, revision, packet };
  if (message.revision !== revision) throw new Error("Your resume changed. Preview again.");
  if (message.type === "PANEL_VALIDATE") return { ok: true };
  if (message.type === "PANEL_PROGRESS") {
    const progress = {
      workspaceId: packet.workspaceId, url: posting.url, updatedAt: new Date().toISOString(),
      step: ["My Information", "My Experience", "Application Questions", "Resume", "Review",
        "Sign in", "Voluntary Disclosures"].includes(message.step) ? message.step : "Application",
    };
    await chrome.storage.session.set({ [FORM_PROGRESS]: progress });
    await notifyStudio(appUrl, session, { type: "YDY_APPLICATION_PROGRESS", progress });
    return { ok: true };
  }
  if (message.type === "PANEL_ANSWER") {
    const entry = YDYForms.savedAnswer({ question: message.question, answer: message.answer, source: "user" });
    if (!entry) throw new Error("Keep this answer on the application page.");
    const savedAnswers = [entry, ...packet.savedAnswers.filter(a => YDYForms.key(a.question) !== YDYForms.key(entry.question))];
    if (savedAnswers.length > 100) throw new Error("Manage your saved answers in Studio first.");
    const delivered = await notifyStudio(appUrl, session, {
      type: "YDY_SAVE_ANSWER", workspaceId: packet.workspaceId,
      question: entry.question, answer: entry.answer, answerSource: "user",
    });
    packet.savedAnswers = savedAnswers;
    await chrome.storage.session.set({ [FORM_SESSION]: { ...session, packet, revision: crypto.randomUUID() } });
    return { ok: true, delivered };
  }
  throw new Error("Unknown panel action.");
}

async function initialize() {
  await withState(async () => {
    await chrome.storage.local.remove(STORAGE_APPLY_PACKET_KEY);
    const state = await getState();
    if (!state.ownerId) await resetAccount();
    else await updateBadge(state.jobs, state.inboxItems);
  });
  await injectIntoExistingTabs();
  await syncJobsToAccount();
}

chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  withState(async () => {
    try {
      const stored = await chrome.storage.local.get([STORAGE_OWNER_KEY, STORAGE_APP_URL_KEY]);
      if (!selectedSite(stored)) {
        await resetAccount();
        await chrome.storage.local.remove(STORAGE_APP_URL_KEY);
        delete stored[STORAGE_APP_URL_KEY];
        delete stored[STORAGE_OWNER_KEY];
      }
      const ownerId = stored[STORAGE_OWNER_KEY];
      const appUrl = selectedSite(stored);
      const webOrigin = normalizeAppUrl(sender.url);
      const ownSender = sender.id === chrome.runtime.id && !sender.frameId;
      const fromStudio = ownSender && !!sender.tab?.id && webOrigin === appUrl &&
        (!sender.origin || sender.origin === appUrl);
      const fromLinkedIn = ownSender && !!sender.tab?.id && LINKEDIN_URL_PATTERNS.some(pattern =>
        sender.url?.startsWith(pattern.slice(0, -1)));
      const fromPopup = ownSender && !sender.tab && sender.url === chrome.runtime.getURL("popup.html");
      const fromPanel = ownSender && !sender.tab && sender.url === chrome.runtime.getURL("panel.html");
      if (!fromStudio && !fromPopup && !fromLinkedIn && !fromPanel) throw new Error("Different Studio destination.");

      if (message?.type === "CONNECT_STUDIO") {
        if (!fromStudio || typeof message.ownerId !== "string" || !message.ownerId) {
          throw new Error("Open the selected Studio and sign in first.");
        }
        if (ownerId !== message.ownerId) {
          await resetAccount();
          await chrome.storage.local.set({ [STORAGE_OWNER_KEY]: message.ownerId, [STORAGE_APP_URL_KEY]: appUrl });
        }
        sendResponse({ ok: true, ownerId: message.ownerId });
        return;
      }

      if (message?.type === "CLEAR_ALL_JOBS" && message.accountWiped) {
        if (message.ownerId && ownerId && message.ownerId !== ownerId) {
          throw new Error("This Studio session has ended.");
        }
        await resetAccount();
        sendResponse({ ok: true, jobs: [] });
        return;
      }

      if ((fromStudio || message?.ownerId) && (!ownerId || message?.ownerId !== ownerId)) {
        throw new Error("This Studio session has ended.");
      }
      if (!ownerId && message?.type === "GET_SAVED_JOBS") {
        sendResponse({ ok: true, appUrl, ownerId: null, sites: SITES, jobs: [], syncedJobs: [], inboxItems: [], applyPacket: null });
        return;
      }
      if (!ownerId && message?.type !== "SET_APP_URL" && message?.type !== "OPEN_YOUDOYOU") {
        throw new Error("Open the selected Studio and sign in first.");
      }
      if (typeof message?.type === "string" && message.type.startsWith("PANEL_")) {
        sendResponse(await panelRequest(message, sender, ownerId, appUrl));
        return;
      }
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
          const forms = fromStudio ? await formSession(ownerId) : {};
          const extra = await chrome.storage.local.get([
            STORAGE_SYNCED_KEY,
            STORAGE_SYNC_STATUS_KEY,
          ]);
          sendResponse({
            ok: true,
            ...state,
            ...(fromPopup && { sites: SITES }),
            applyPacket: forms.applyPacket ?? null,
            applicationProgress: forms.applicationProgress ?? null,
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
          sendResponse({ ok: true, jobs: [] });
          return;
        }
        case "SET_APP_URL": {
          const normalized = normalizeAppUrl(message.appUrl);
          if (!fromPopup || !normalized || message.appUrl !== normalized) throw new Error("Choose a site in Settings.");
          if (appUrl !== normalized) await resetAccount();
          await chrome.storage.local.set({ [STORAGE_APP_URL_KEY]: normalized });
          sendResponse({ ok: true, appUrl: normalized });
          return;
        }
        case "OPEN_YOUDOYOU": {
          const openRes = await openOrFocusYouDoYou(ownerId ? message.evaluateJobId : null);
          sendResponse({ ok: true, ...openRes });
          return;
        }

        case "SET_APPLY_PACKET": {
          if (!fromStudio || !sender.tab?.id || sender.id !== chrome.runtime.id ||
              sender.frameId !== 0 || (sender.origin && sender.origin !== appUrl)) {
            throw new Error("Only the paired Studio can send a resume.");
          }
          sendResponse(await replacePacket(ownerId, message.packet, sender));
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
  });
  return true;
});
