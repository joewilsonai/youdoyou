let savedJobs = [];
let syncedJobs = [];
let syncStatus = null;
let inboxItems = [];
let applyPacket = null;
let activeJob = null;
let activeSavedList = [];
let activeTabId = null;
let activeTabInfo = { isLinkedIn: false, job: null };
let currentAppUrl = "https://youdoyou.joewilson.ai";

const elBanner = document.getElementById("status-banner");
const elApplySection = document.getElementById("apply-packet-section");
const elApplyCard = document.getElementById("apply-packet-card");
const elActiveCard = document.getElementById("active-job-card");
const elQueueList = document.getElementById("queue-list");
const elQueueCount = document.getElementById("queue-count");
const elImportAll = document.getElementById("btn-import-all");
const elInboxBtn = document.getElementById("btn-inbox-agent");
const elInboxCount = document.getElementById("inbox-count");
const elSettingsPanel = document.getElementById("settings-panel");
const elInputAppUrl = document.getElementById("input-app-url");

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showBanner(text, isError = false) {
  elBanner.textContent = text;
  elBanner.classList.remove("hidden", "error");
  if (isError) elBanner.classList.add("error");
  setTimeout(() => {
    if (elBanner.textContent === text) elBanner.classList.add("hidden");
  }, 3800);
}

async function copyToClipboard(text) {
  const val = String(text || "");
  if (!val) return false;
  try {
    await navigator.clipboard.writeText(val);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = val;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function formatResumeFilename(raw) {
  const cleaned = String(raw || "").trim();
  if (!cleaned) return "";
  return `${cleaned.replace(/\.pdf$/i, "")}.pdf`;
}

function buildContactsBadgeHtml(job, mini = false) {
  if (!job) return "";
  const contacts = Array.isArray(job.contacts) ? job.contacts : [];
  const connCount = Number(job.connectionsCount || 0);
  if (contacts.length === 0 && connCount <= 0) return "";

  let label = "";
  if (contacts.length > 0) {
    label = `\uD83D\uDC65 ${contacts.length} contact${
      contacts.length === 1 ? "" : "s"
    }`;
    if (!mini && connCount > 0) {
      label += ` · ${connCount} here`;
    }
  } else {
    label = `\uD83D\uDC65 ${connCount} connection${connCount === 1 ? "" : "s"}`;
  }

  const namesTitle =
    contacts.length > 0
      ? contacts
          .slice(0, 4)
          .map((c) => c.name)
          .filter(Boolean)
          .join(", ")
      : job.connectionsSummary || label;

  return `<span class="badge teal${mini ? " mini" : ""}" title="${escapeHtml(
    namesTitle
  )}">${escapeHtml(label)}</span>`;
}

function isJobSynced(job) {
  if (!job) return false;
  const textKey = `txt:${job.company.trim().toLowerCase()}::${job.title
    .trim()
    .toLowerCase()}`;
  return syncedJobs.some((m) =>
    job.linkedinJobId && m.key.startsWith("li:")
      ? m.key === `li:${job.linkedinJobId}`
      : m.textKey === textKey
  );
}

// What the list under the active job says when jobs wait here, or when none do.
function queueNote() {
  const waiting = savedJobs.length;
  if (waiting > 0) {
    if (syncStatus?.state === "signed_out") {
      return "Sign in to YouDoYou in this browser and these move to your account.";
    }
    if (syncStatus?.state === "offline" || syncStatus?.state === "error") {
      return "YouDoYou could not be reached. These stay here and go up on the next try.";
    }
    return "Moving to your YouDoYou account…";
  }
  if (syncedJobs.length > 0) {
    return "All caught up. Your saved jobs are in YouDoYou.";
  }
  return "";
}

// Title and company only decide when one of the two has no LinkedIn id: one
// company can post the same title twice.
function isJobSaved(job) {
  if (!job) return false;
  return savedJobs.some((j) =>
    job.linkedinJobId && j.linkedinJobId
      ? j.linkedinJobId === job.linkedinJobId
      : j.company.toLowerCase() === job.company.toLowerCase() &&
        j.title.toLowerCase() === job.title.toLowerCase()
  );
}

async function sendTabMessageWithInject(tabId, payload) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, payload);
    if (res) return res;
  } catch {
    // Content script was not yet injected into this already-open tab — inject it now
  }

  if (chrome.scripting) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content-linkedin.js"],
      });
      await new Promise((r) => setTimeout(r, 220));
      return await chrome.tabs.sendMessage(tabId, payload);
    } catch {
      return null;
    }
  }
  return null;
}

async function requestExtractionFromTab(tabId, options = {}) {
  return sendTabMessageWithInject(tabId, {
    type: "EXTRACT_CURRENT_JOB",
    ...options,
  });
}

async function requestInboxFromTab(tabId) {
  return sendTabMessageWithInject(tabId, {
    type: "EXTRACT_CURRENT_INBOX",
  });
}

function renderInboxPill() {
  const unprocessed = inboxItems.filter((item) => !item.processed).length;
  if (unprocessed > 0) {
    elInboxCount.textContent = String(unprocessed);
    elInboxBtn.classList.remove("hidden");
  } else {
    elInboxBtn.classList.add("hidden");
  }
}

function renderApplyPacket() {
  if (!applyPacket || typeof applyPacket !== "object") {
    elApplySection.classList.add("hidden");
    elApplyCard.innerHTML = "";
    return;
  }

  const company = String(applyPacket.company || "").trim();
  const title = String(applyPacket.title || "").trim();
  const headerLine =
    [company, title].filter(Boolean).join(" · ") || "Active Apply Packet";

  const filename = formatResumeFilename(applyPacket.resumeFilename || "");
  const coverNote = String(
    applyPacket.coverNote ||
      applyPacket.coverLetter ||
      applyPacket.whyCompany ||
      ""
  ).trim();
  const linkedinUrl = String(
    applyPacket.linkedin ||
      applyPacket.linkedinUrl ||
      applyPacket.profile?.linkedin ||
      ""
  ).trim();
  const email = String(
    applyPacket.email || applyPacket.profile?.email || ""
  ).trim();

  elApplySection.classList.remove("hidden");
  elApplyCard.innerHTML = `
    <div class="apply-title" title="${escapeHtml(headerLine)}">${escapeHtml(
      headerLine
    )}</div>
    ${
      filename
        ? `<div class="apply-filename-row">
             <span class="filename-chip" title="${escapeHtml(filename)}">\uD83D\uDCC4 ${escapeHtml(
               filename
             )}</span>
           </div>`
        : ""
    }
    <button id="btn-autofill-page" class="btn-autofill">
      \u2728 Autofill This Page
    </button>
    <div class="copy-chips">
      <button type="button" class="copy-chip" data-copy="coverNote" ${
        coverNote ? "" : "disabled"
      } title="${coverNote ? "Copy tailored cover note" : "No cover note in packet"}">
        Copy Cover Note
      </button>
      <button type="button" class="copy-chip" data-copy="linkedin" ${
        linkedinUrl ? "" : "disabled"
      } title="${linkedinUrl ? linkedinUrl : "No LinkedIn URL in packet"}">
        Copy LinkedIn
      </button>
      <button type="button" class="copy-chip" data-copy="email" ${
        email ? "" : "disabled"
      } title="${email ? email : "No email in packet"}">
        Copy Email
      </button>
      <button type="button" class="copy-chip" data-copy="filename" ${
        filename ? "" : "disabled"
      } title="${filename ? filename : "No filename in packet"}">
        Copy Filename
      </button>
    </div>
  `;

  const copyMap = {
    coverNote: { label: "Cover Note", value: coverNote },
    linkedin: { label: "LinkedIn URL", value: linkedinUrl },
    email: { label: "Email", value: email },
    filename: { label: "Filename", value: filename },
  };

  const autofillBtn = document.getElementById("btn-autofill-page");
  autofillBtn?.addEventListener("click", async () => {
    autofillBtn.disabled = true;
    autofillBtn.textContent = "Filling application fields...";
    try {
      const res = await chrome.runtime.sendMessage({
        type: "TRIGGER_ATS_AUTOFILL",
        tabId: activeTabId,
      });
      if (res?.ok) {
        const count =
          typeof res.filledCount === "number"
            ? res.filledCount
            : Array.isArray(res.filledFields)
            ? res.filledFields.length
            : null;
        if (count !== null) {
          showBanner(
            count > 0
              ? `Autofilled ${count} field${count === 1 ? "" : "s"}! Review carefully — You Press Submit.`
              : "No matching empty fields found on this tab."
          );
        } else {
          showBanner(
            res.message || "Autofill complete! Review carefully — You Press Submit."
          );
        }
      } else {
        showBanner(
          res?.error ||
            "Could not autofill this page. Open a job application form first.",
          true
        );
      }
    } catch {
      showBanner("Could not reach ATS Apply Sidekick on this tab.", true);
    } finally {
      autofillBtn.disabled = false;
      autofillBtn.textContent = "\u2728 Autofill This Page";
    }
  });

  elApplyCard.querySelectorAll(".copy-chip").forEach((chip) => {
    chip.addEventListener("click", async () => {
      const key = chip.getAttribute("data-copy");
      const entry = key ? copyMap[key] : null;
      if (!entry || !entry.value) return;
      const ok = await copyToClipboard(entry.value);
      if (ok) {
        const originalText = chip.textContent;
        chip.classList.add("copied");
        chip.textContent = "✓ Copied";
        showBanner(`Copied ${entry.label} to clipboard.`);
        setTimeout(() => {
          chip.classList.remove("copied");
          chip.textContent = originalText;
        }, 1600);
      } else {
        showBanner(`Could not copy ${entry.label}.`, true);
      }
    });
  });
}

function renderActiveCard(info) {
  activeTabInfo = info;

  if (!info.isLinkedIn) {
    elActiveCard.innerHTML = `
      <div class="muted">
        ${
          applyPacket
            ? `On an external page — click <strong>\u2728 Autofill This Page</strong> above on any application form, or open <strong>linkedin.com</strong> to clip jobs &amp; DMs.`
            : `Open any job on <strong>linkedin.com/jobs</strong>, your <strong>Saved Jobs</strong>, or <strong>LinkedIn Messaging / Notifications</strong> to capture straight into YouDoYou.`
        }
      </div>
    `;
    return;
  }

  // Phase C: LinkedIn Messaging tab
  if (info.mode === "messaging") {
    const capture = info.capture;
    if (!capture) {
      elActiveCard.innerHTML = `
        <div class="job-title">LinkedIn Messaging · Inbox Agent</div>
        <div class="job-meta">
          Open a recruiter DM or InMail thread on the left, then click rescan to capture it.
        </div>
        <div class="action-row" style="grid-template-columns: 1fr;">
          <button id="btn-rescan-inbox" class="btn-secondary">
            Scan Open DM Thread
          </button>
        </div>
      `;
      document
        .getElementById("btn-rescan-inbox")
        ?.addEventListener("click", async () => {
          if (!activeTabId) return;
          const res = await requestInboxFromTab(activeTabId);
          renderActiveCard({
            isLinkedIn: true,
            mode: "messaging",
            capture: res?.capture || null,
          });
          if (res?.capture) {
            showBanner(`Found thread with ${res.capture.senderName}.`);
          } else {
            showBanner("Select a conversation thread on LinkedIn first.", true);
          }
        });
      return;
    }

    const chars = (capture.rawText || "").length;
    elActiveCard.innerHTML = `
      <div class="job-title">${escapeHtml(capture.senderName)}</div>
      <div class="job-meta">
        ${
          capture.senderRole
            ? `<strong>${escapeHtml(capture.senderRole)}</strong>`
            : "LinkedIn DM / InMail thread"
        }
      </div>
      <div class="job-badges">
        <span class="badge teal">Inbox Agent</span>
        ${
          capture.companyHint
            ? `<span class="badge blue">${escapeHtml(capture.companyHint)}</span>`
            : ""
        }
        <span class="badge">${chars.toLocaleString()} chars</span>
      </div>
      <div class="action-row">
        <button id="btn-capture-dm-popup" class="btn-secondary">
          + Capture DM
        </button>
        <button id="btn-send-dm-popup" class="btn-primary">
          Send to Inbox →
        </button>
      </div>
    `;

    document
      .getElementById("btn-capture-dm-popup")
      ?.addEventListener("click", async () => {
        const res = await chrome.runtime.sendMessage({
          type: "SAVE_INBOX_CAPTURE",
          item: capture,
        });
        if (res?.ok) {
          inboxItems = res.inboxItems || [];
          renderInboxPill();
          showBanner(`Captured DM from ${capture.senderName}!`);
        } else {
          showBanner(res?.error || "Could not capture DM.", true);
        }
      });

    document
      .getElementById("btn-send-dm-popup")
      ?.addEventListener("click", async () => {
        const res = await chrome.runtime.sendMessage({
          type: "SAVE_INBOX_AND_OPEN",
          item: capture,
        });
        if (res?.ok) {
          window.close();
        } else {
          showBanner(res?.error || "Could not open Inbox Agent.", true);
        }
      });
    return;
  }

  // Phase C: LinkedIn Notifications tab
  if (info.mode === "notifications") {
    const count = Number(info.alertCount || 0);
    const capture = info.capture;
    elActiveCard.innerHTML = `
      <div class="job-title">LinkedIn Notifications · Inbox Agent</div>
      <div class="job-meta">
        Detected <strong>${count}</strong> visible job / recruiter alert${
          count === 1 ? "" : "s"
        } on this page.
      </div>
      <div class="job-badges">
        <span class="badge teal">Opt-In Capture</span>
        <span class="badge">Job &amp; Recruiter Alerts Only</span>
      </div>
      <div class="action-row" style="grid-template-columns: 1fr;">
        <button id="btn-capture-notifs-popup" class="btn-primary" ${
          !capture || count === 0 ? "disabled" : ""
        }>
          ${
            count > 0
              ? `Capture ${count} Job Alert${count === 1 ? "" : "s"} → Inbox Agent`
              : "No Job / Recruiter Alerts Visible"
          }
        </button>
      </div>
    `;

    document
      .getElementById("btn-capture-notifs-popup")
      ?.addEventListener("click", async () => {
        if (!capture) return;
        const res = await chrome.runtime.sendMessage({
          type: "SAVE_INBOX_AND_OPEN",
          item: capture,
        });
        if (res?.ok) {
          window.close();
        } else {
          showBanner(res?.error || "Could not send alerts to Inbox Agent.", true);
        }
      });
    return;
  }

  if (info.mode === "saved_list") {
    const count = info.savedList.length;
    elActiveCard.innerHTML = `
      <div class="job-title">LinkedIn Saved Jobs Page</div>
      <div class="job-meta">
        Detected <strong>${count}</strong> visible saved job${count === 1 ? "" : "s"} on this page.
      </div>
      <div class="action-row" style="grid-template-columns: 1fr;">
        <button id="btn-import-saved-list" class="btn-primary" ${count === 0 ? "disabled" : ""}>
          ${count > 0 ? `Import All ${count} Saved Jobs to YouDoYou` : "No Saved Job Cards Visible"}
        </button>
      </div>
    `;

    document
      .getElementById("btn-import-saved-list")
      ?.addEventListener("click", async () => {
        const res = await chrome.runtime.sendMessage({
          type: "SAVE_JOBS_BATCH",
          jobs: info.savedList,
        });
        if (res?.ok) {
          savedJobs = res.jobs || [];
          renderQueue();
          showBanner(`Added ${info.savedList.length} LinkedIn jobs to YouDoYou!`);
          await chrome.runtime.sendMessage({ type: "OPEN_YOUDOYOU" });
          window.close();
        } else {
          showBanner(res?.error || "Could not import saved jobs.", true);
        }
      });
    return;
  }

  if (!info.job) {
    elActiveCard.innerHTML = `
      <div class="muted">
        On LinkedIn! Click a job listing on the left—or force-clip this page below.
      </div>
      <div class="action-row" style="grid-template-columns: 1fr;">
        <button id="btn-force-capture" class="btn-secondary">
          Clip Current LinkedIn Tab
        </button>
      </div>
    `;

    document
      .getElementById("btn-force-capture")
      ?.addEventListener("click", async () => {
        if (!activeTabId) return;
        const response = await requestExtractionFromTab(activeTabId, {
          expand: true,
          forceCapture: true,
        });
        if (response?.ok && response.job) {
          activeJob = response.job;
          renderActiveCard({ isLinkedIn: true, mode: "single_job", job: activeJob });
          showBanner("Captured current LinkedIn page!");
        } else {
          showBanner(
            "Open a LinkedIn job posting page and refresh once if needed.",
            true
          );
        }
      });
    return;
  }

  const job = info.job;
  const inYouDoYou = isJobSynced(job);
  const alreadySaved = inYouDoYou || isJobSaved(job);
  const chars = (job.rawText || "").length;
  const hasSalary = job.salaryRange && job.salaryRange.toLowerCase() !== "not listed";
  const contactsBadge = buildContactsBadgeHtml(job, false);

  elActiveCard.innerHTML = `
    <div class="job-title">${escapeHtml(job.title)}</div>
    <div class="job-meta">
      <strong>${escapeHtml(job.company)}</strong> · ${escapeHtml(job.location)}
    </div>
    <div class="job-badges">
      <span class="badge blue">LinkedIn</span>
      ${contactsBadge}
      ${hasSalary ? `<span class="badge teal">${escapeHtml(job.salaryRange)}</span>` : ""}
      <span class="badge">${chars.toLocaleString()} chars captured</span>
    </div>
    <div class="action-row">
      <button id="btn-save-active" class="${alreadySaved ? "btn-saved" : "btn-secondary"}">
        ${inYouDoYou ? "✓ In YouDoYou" : alreadySaved ? "✓ Saved in Queue" : "+ Save Job"}
      </button>
      <button id="btn-eval-active" class="btn-primary">
        Save &amp; Evaluate →
      </button>
    </div>
  `;

  document.getElementById("btn-save-active")?.addEventListener("click", async () => {
    const res = await chrome.runtime.sendMessage({ type: "SAVE_JOB", job });
    if (res?.ok) {
      savedJobs = res.jobs || [];
      renderActiveCard(info);
      renderQueue();
      showBanner(
        res.alreadyExisted ? "Updated saved job." : "Saved."
      );
    } else {
      showBanner(res?.error || "Failed to save job.", true);
    }
  });

  document.getElementById("btn-eval-active")?.addEventListener("click", async () => {
    const res = await chrome.runtime.sendMessage({ type: "SAVE_AND_OPEN", job });
    if (res?.ok) {
      window.close();
    } else {
      showBanner(res?.error || "Could not open YouDoYou.", true);
    }
  });
}

function renderQueue() {
  elQueueCount.textContent = String(savedJobs.length);
  elImportAll.disabled = savedJobs.length === 0 && syncedJobs.length === 0;
  elImportAll.textContent =
    savedJobs.length > 0
      ? `Import ${savedJobs.length} Saved Job${savedJobs.length === 1 ? "" : "s"} to YouDoYou`
      : syncedJobs.length > 0
      ? "Open my saved jobs in YouDoYou"
      : "Import Saved Jobs to YouDoYou";

  if (savedJobs.length === 0) {
    const note = queueNote();
    elQueueList.innerHTML = note
      ? `<div class="empty-state">${escapeHtml(note)}</div>`
      : `
      <div class="empty-state">
        No LinkedIn jobs saved yet. Browse <strong>linkedin.com/jobs</strong> and click <strong>+ Save Job</strong> (or LinkedIn's native <strong>Save</strong> button) to queue roles.
      </div>
    `;
    return;
  }

  const listHtml = savedJobs
    .map((job) => {
      const evaluated = Boolean(job.evaluatedWorkspaceId);
      const contactsBadge = buildContactsBadgeHtml(job, true);
      return `
        <div class="queue-item" data-id="${escapeHtml(job.id)}">
          <div class="queue-main">
            <div class="queue-title" title="${escapeHtml(job.title)}">${escapeHtml(job.title)}</div>
            <div class="queue-sub">
              ${escapeHtml(job.company)} · ${escapeHtml(job.location)}
              ${evaluated ? " · ✓ Scored" : ""}
            </div>
            ${contactsBadge ? `<div class="queue-badges">${contactsBadge}</div>` : ""}
          </div>
          <div class="queue-actions">
            <button class="mini-btn" data-action="eval" data-id="${escapeHtml(job.id)}" title="Open in YouDoYou to evaluate fit">
              Score
            </button>
            <button class="mini-del" data-action="del" data-id="${escapeHtml(job.id)}" title="Remove from queue">
              ×
            </button>
          </div>
        </div>
      `;
    })
    .join("");
  elQueueList.innerHTML = `<div class="empty-state">${escapeHtml(
    queueNote()
  )}</div>${listHtml}`;

  elQueueList.querySelectorAll("button[data-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.getAttribute("data-action");
      const id = btn.getAttribute("data-id");
      if (!id) return;

      if (action === "del") {
        const res = await chrome.runtime.sendMessage({ type: "REMOVE_JOB", id });
        if (res?.ok) {
          savedJobs = res.jobs || [];
          renderQueue();
          if (activeJob) {
            renderActiveCard({ isLinkedIn: true, mode: "single_job", job: activeJob });
          }
        }
      } else if (action === "eval") {
        await chrome.runtime.sendMessage({
          type: "OPEN_YOUDOYOU",
          evaluateJobId: id,
        });
        window.close();
      }
    });
  });
}

async function detectActiveTabJob() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url || "";
    activeTabId = tab?.id || null;
    const isLinkedIn = /^https:\/\/(www\.)?linkedin\.com\//i.test(url);
    if (!isLinkedIn || !tab?.id) {
      activeJob = null;
      activeSavedList = [];
      renderActiveCard({ isLinkedIn: false, job: null });
      return;
    }

    const isMessaging = /^https:\/\/(www\.)?linkedin\.com\/messaging(\/|$|\?)/i.test(
      url
    );
    const isNotifications =
      /^https:\/\/(www\.)?linkedin\.com\/notifications(\/|$|\?)/i.test(url);

    if (isMessaging || isNotifications) {
      activeJob = null;
      activeSavedList = [];
      const res = await requestInboxFromTab(tab.id);
      if (isMessaging) {
        renderActiveCard({
          isLinkedIn: true,
          mode: "messaging",
          capture: res?.capture || null,
        });
      } else {
        renderActiveCard({
          isLinkedIn: true,
          mode: "notifications",
          capture: res?.capture || null,
          alertCount: Number(res?.alertCount || 0),
        });
      }
      return;
    }

    const response = await requestExtractionFromTab(tab.id, { expand: true });
    if (response?.mode === "saved_list") {
      activeSavedList = response.savedList || [];
      activeJob = null;
      renderActiveCard({
        isLinkedIn: true,
        mode: "saved_list",
        savedList: activeSavedList,
      });
      return;
    }

    activeJob = response?.ok ? response.job : null;
    renderActiveCard({ isLinkedIn: true, mode: "single_job", job: activeJob });
  } catch {
    activeJob = null;
    renderActiveCard({ isLinkedIn: false, job: null });
  }
}

async function init() {
  const state = await chrome.runtime.sendMessage({ type: "GET_SAVED_JOBS" });
  if (state?.ok) {
    savedJobs = state.jobs || [];
    syncedJobs = state.syncedJobs || [];
    syncStatus = state.syncStatus || null;
    inboxItems = state.inboxItems || [];
    applyPacket = state.applyPacket || null;
    currentAppUrl = state.appUrl || currentAppUrl;
    elInputAppUrl.value = currentAppUrl;
  }

  renderApplyPacket();
  renderInboxPill();
  renderQueue();
  await detectActiveTabJob();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.ydy_synced_jobs || changes.ydy_sync_status) {
    if (changes.ydy_synced_jobs) {
      syncedJobs = changes.ydy_synced_jobs.newValue || [];
    }
    if (changes.ydy_sync_status) {
      syncStatus = changes.ydy_sync_status.newValue || null;
    }
    renderQueue();
    if (activeJob) {
      renderActiveCard({ isLinkedIn: true, mode: "single_job", job: activeJob });
    }
  }
  if (changes.ydy_saved_jobs) {
    savedJobs = Array.isArray(changes.ydy_saved_jobs.newValue)
      ? changes.ydy_saved_jobs.newValue
      : [];
    renderQueue();
  }
  if (changes.ydy_inbox_captures) {
    inboxItems = Array.isArray(changes.ydy_inbox_captures.newValue)
      ? changes.ydy_inbox_captures.newValue
      : [];
    renderInboxPill();
  }
  if (changes.ydy_apply_packet) {
    applyPacket =
      changes.ydy_apply_packet.newValue &&
      typeof changes.ydy_apply_packet.newValue === "object"
        ? changes.ydy_apply_packet.newValue
        : null;
    renderApplyPacket();
    if (!activeTabInfo.isLinkedIn) {
      renderActiveCard(activeTabInfo);
    }
  }
});

document.getElementById("btn-settings")?.addEventListener("click", () => {
  elSettingsPanel.classList.toggle("hidden");
});

document.getElementById("btn-save-url")?.addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({
    type: "SET_APP_URL",
    appUrl: elInputAppUrl.value,
  });
  if (res?.ok) {
    currentAppUrl = res.appUrl;
    elInputAppUrl.value = currentAppUrl;
    elSettingsPanel.classList.add("hidden");
    showBanner(`Target set to ${currentAppUrl}`);
  }
});

document.querySelectorAll(".preset-link").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const url = btn.getAttribute("data-url");
    if (!url) return;
    const res = await chrome.runtime.sendMessage({
      type: "SET_APP_URL",
      appUrl: url,
    });
    if (res?.ok) {
      currentAppUrl = res.appUrl;
      elInputAppUrl.value = currentAppUrl;
      elSettingsPanel.classList.add("hidden");
      showBanner(`Target set to ${currentAppUrl}`);
    }
  });
});

document.getElementById("btn-clear-packet")?.addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({
    type: "SET_APPLY_PACKET",
    packet: null,
  });
  if (res?.ok) {
    applyPacket = null;
    renderApplyPacket();
    showBanner("Dismissed active Apply Packet.");
  }
});

document.getElementById("btn-open-app")?.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "OPEN_YOUDOYOU" });
  window.close();
});

elInboxBtn?.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "OPEN_INBOX_AGENT" });
  window.close();
});

elImportAll?.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "OPEN_YOUDOYOU" });
  window.close();
});

document.getElementById("btn-export-json")?.addEventListener("click", () => {
  if (savedJobs.length === 0) {
    showBanner("No saved jobs to export yet.", true);
    return;
  }
  const bundle = {
    app: "YouDoYou LinkedIn Clipper & ATS Apply Sidekick",
    version: "2.1.1",
    exportedAt: new Date().toISOString(),
    jobs: savedJobs,
  };
  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `youdoyou-linkedin-jobs-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showBanner(`Exported ${savedJobs.length} job(s) as JSON.`);
});

document.getElementById("btn-clear-all")?.addEventListener("click", async () => {
  if (savedJobs.length === 0) return;
  const res = await chrome.runtime.sendMessage({ type: "CLEAR_ALL_JOBS" });
  if (res?.ok) {
    savedJobs = [];
    renderQueue();
    if (activeJob) {
      renderActiveCard({ isLinkedIn: true, mode: "single_job", job: activeJob });
    }
    showBanner("Cleared saved queue.");
  }
});

void init();
