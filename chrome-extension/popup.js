let savedJobs = [];
let activeJob = null;
let activeSavedList = [];
let activeTabId = null;
let currentAppUrl = "https://youdoyou.joewilson.ai";

const elBanner = document.getElementById("status-banner");
const elActiveCard = document.getElementById("active-job-card");
const elQueueList = document.getElementById("queue-list");
const elQueueCount = document.getElementById("queue-count");
const elImportAll = document.getElementById("btn-import-all");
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

function isJobSaved(job) {
  if (!job) return false;
  return savedJobs.some(
    (j) =>
      (job.linkedinJobId && j.linkedinJobId === job.linkedinJobId) ||
      (j.company.toLowerCase() === job.company.toLowerCase() &&
        j.title.toLowerCase() === job.title.toLowerCase())
  );
}

async function requestExtractionFromTab(tabId, options = {}) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, {
      type: "EXTRACT_CURRENT_JOB",
      ...options,
    });
    if (res) return res;
  } catch {
    // Content script was not yet injected into this already-open tab — inject it now!
  }

  if (chrome.scripting) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content-linkedin.js"],
      });
      await new Promise((r) => setTimeout(r, 220));
      return await chrome.tabs.sendMessage(tabId, {
        type: "EXTRACT_CURRENT_JOB",
        ...options,
      });
    } catch {
      return null;
    }
  }
  return null;
}

function renderActiveCard(info) {
  if (!info.isLinkedIn) {
    elActiveCard.innerHTML = `
      <div class="muted">
        Open any job on <strong>linkedin.com/jobs</strong> (or your LinkedIn <strong>Saved Jobs</strong> list) to clip it straight into YouDoYou.
      </div>
    `;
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
  const alreadySaved = isJobSaved(job);
  const chars = (job.rawText || "").length;
  const hasSalary = job.salaryRange && job.salaryRange.toLowerCase() !== "not listed";

  elActiveCard.innerHTML = `
    <div class="job-title">${escapeHtml(job.title)}</div>
    <div class="job-meta">
      <strong>${escapeHtml(job.company)}</strong> · ${escapeHtml(job.location)}
    </div>
    <div class="job-badges">
      <span class="badge blue">LinkedIn</span>
      ${hasSalary ? `<span class="badge teal">${escapeHtml(job.salaryRange)}</span>` : ""}
      <span class="badge">${chars.toLocaleString()} chars captured</span>
    </div>
    <div class="action-row">
      <button id="btn-save-active" class="${alreadySaved ? "btn-saved" : "btn-secondary"}">
        ${alreadySaved ? "✓ Saved in Queue" : "+ Save Job"}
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
        res.alreadyExisted ? "Updated saved job." : "Saved & synced to YouDoYou!"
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
  elImportAll.disabled = savedJobs.length === 0;
  elImportAll.textContent =
    savedJobs.length > 0
      ? `Import ${savedJobs.length} Saved Job${savedJobs.length === 1 ? "" : "s"} to YouDoYou`
      : "Import Saved Jobs to YouDoYou";

  if (savedJobs.length === 0) {
    elQueueList.innerHTML = `
      <div class="empty-state">
        No LinkedIn jobs saved yet. Browse <strong>linkedin.com/jobs</strong> and click <strong>+ Save Job</strong> (or LinkedIn's native <strong>Save</strong> button) to queue roles.
      </div>
    `;
    return;
  }

  elQueueList.innerHTML = savedJobs
    .map((job) => {
      const evaluated = Boolean(job.evaluatedWorkspaceId);
      return `
        <div class="queue-item" data-id="${escapeHtml(job.id)}">
          <div class="queue-main">
            <div class="queue-title" title="${escapeHtml(job.title)}">${escapeHtml(job.title)}</div>
            <div class="queue-sub">
              ${escapeHtml(job.company)} · ${escapeHtml(job.location)}
              ${evaluated ? " · ✓ Scored" : ""}
            </div>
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
    currentAppUrl = state.appUrl || currentAppUrl;
    elInputAppUrl.value = currentAppUrl;
  }

  renderQueue();
  await detectActiveTabJob();
}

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

document.getElementById("btn-open-app")?.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "OPEN_YOUDOYOU" });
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
    app: "YouDoYou LinkedIn Clipper",
    version: "1.1.0",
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
