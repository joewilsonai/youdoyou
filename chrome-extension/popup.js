let savedJobs = [];
let activeJob = null;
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
  }, 3500);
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

function renderActiveCard(info) {
  if (!info.isLinkedIn) {
    elActiveCard.innerHTML = `
      <div class="muted">
        Open any job on <strong>linkedin.com/jobs</strong> to clip its full job description in one click—or import your saved queue below.
      </div>
    `;
    return;
  }

  if (!info.job) {
    elActiveCard.innerHTML = `
      <div class="muted">
        You're on LinkedIn! Click a specific job listing on the left or open a job page to capture it.
      </div>
    `;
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
        res.alreadyExisted ? "Updated saved job." : "Saved to YouDoYou queue!"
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
        No LinkedIn jobs saved yet. Browse <strong>linkedin.com/jobs</strong> and click <strong>+ Save Job</strong> to queue roles for honest fit scoring.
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
          if (activeJob) renderActiveCard({ isLinkedIn: true, job: activeJob });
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
    const isLinkedIn = /^https:\/\/(www\.)?linkedin\.com\//i.test(url);
    if (!isLinkedIn || !tab?.id) {
      activeJob = null;
      renderActiveCard({ isLinkedIn: false, job: null });
      return;
    }

    const response = await chrome.tabs
      .sendMessage(tab.id, { type: "EXTRACT_CURRENT_JOB", expand: true })
      .catch(() => null);

    activeJob = response?.ok ? response.job : null;
    renderActiveCard({ isLinkedIn: true, job: activeJob });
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
    version: "1.0.0",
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
    if (activeJob) renderActiveCard({ isLinkedIn: true, job: activeJob });
    showBanner("Cleared saved queue.");
  }
});

void init();
