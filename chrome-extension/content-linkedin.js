(() => {
  if (window.__YOUDOYOU_LINKEDIN_CLIPPER_LOADED__) return;
  window.__YOUDOYOU_LINKEDIN_CLIPPER_LOADED__ = true;

  const HOST_ID = "youdoyou-linkedin-clipper-host";
  let savedJobsCache = [];
  let minimized = false;
  let lastUrl = location.href;
  let lastJobKey = "";
  let currentJob = null;
  let shadowRoot = null;
  let statusFlash = null;
  let flashTimer = null;

  function isJobsPage() {
    return /^\/jobs(\/|$)/i.test(location.pathname);
  }

  function cleanText(str) {
    return String(str || "")
      .replace(/\u00A0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function firstText(selectors, root = document) {
    for (const sel of selectors) {
      try {
        const el = root.querySelector(sel);
        if (el) {
          const txt = cleanText(el.innerText || el.textContent || "");
          if (txt) return txt;
        }
      } catch {
        // Ignore invalid selector
      }
    }
    return "";
  }

  function extractLinkedinJobId() {
    const params = new URLSearchParams(location.search);
    const paramId = params.get("currentJobId");
    if (paramId && /^\d+$/.test(paramId)) return paramId;

    const pathMatch = location.pathname.match(/\/jobs\/view\/(\d+)/i);
    if (pathMatch) return pathMatch[1];

    // Check active top-card title link
    const link = document.querySelector(
      '.job-details-jobs-unified-top-card__job-title a[href*="/jobs/view/"], .jobs-unified-top-card__job-title a[href*="/jobs/view/"], main a[href*="/jobs/view/"]'
    );
    const href = link?.getAttribute("href") || "";
    const hrefMatch = href.match(/\/jobs\/view\/(\d+)/i);
    if (hrefMatch) return hrefMatch[1];

    return "";
  }

  function extractSalary(text) {
    const m = String(text || "").match(
      /(?:US)?[\$\u20AC\u00A3]\s?\d{2,3}(?:[,.]\d{3})?(?:\s?[kK])?(?:\/(?:yr|year|hr|hour))?\s*(?:-|to|\u2013|\u2014)\s*(?:US)?[\$\u20AC\u00A3]\s?\d{2,3}(?:[,.]\d{3})?(?:\s?[kK])?(?:\/(?:yr|year|hr|hour))?/
    );
    return m ? cleanText(m[0]) : "";
  }

  function extractFormattedDescription(container) {
    if (!container) return "";
    // Clone so we can format list items & headings cleanly without mutating LinkedIn's DOM
    const clone = container.cloneNode(true);
    clone
      .querySelectorAll("script, style, button, svg, .visually-hidden")
      .forEach((n) => n.remove());

    clone.querySelectorAll("li").forEach((li) => {
      li.insertAdjacentText("afterbegin", "- ");
      li.insertAdjacentText("beforeend", "\n");
    });
    clone.querySelectorAll("p, h1, h2, h3, h4, h5, h6, br, div").forEach((el) => {
      if (el.tagName === "BR") {
        el.replaceWith("\n");
      } else {
        el.insertAdjacentText("beforeend", "\n");
      }
    });

    const raw = (clone.textContent || "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    return raw.replace(/^About the job\s*\n+/i, "").trim();
  }

  function extractLocationAndWorkplace(detailRoot, fullText) {
    let location = "";
    let workplaceType = "";

    const metaCandidates = [
      ".job-details-jobs-unified-top-card__primary-description-container",
      ".job-details-jobs-unified-top-card__tertiary-description-container",
      ".jobs-unified-top-card__primary-description",
      ".jobs-unified-top-card__bullet",
      ".topcard__flavor--bullet",
    ];

    for (const sel of metaCandidates) {
      const el = detailRoot.querySelector(sel) || document.querySelector(sel);
      if (!el) continue;
      const text = cleanText(el.innerText || el.textContent || "");
      if (!text) continue;

      const parts = text
        .split(/\s*[\u00B7•|]\s*/)
        .map((p) => p.trim())
        .filter(Boolean);

      for (const part of parts) {
        if (
          /^(reposted|posted|\d+\s+(second|minute|hour|day|week|month)|over\s+\d+|less than|\d+\s+applicant|promoted|actively reviewing|people clicked|clicked apply|responses managed)/i.test(
            part
          )
        ) {
          continue;
        }
        if (/^(remote|hybrid|on-?site)$/i.test(part)) {
          if (!workplaceType) workplaceType = part;
          continue;
        }
        if (!location && part.length >= 2 && part.length <= 90) {
          location = part;
        }
      }
      if (location) break;
    }

    // Look at LinkedIn preference chips / insights for workplace type & salary
    const insightNodes = detailRoot.querySelectorAll(
      ".job-details-fit-level-preferences button, .job-details-fit-level-preferences span, .job-details-jobs-unified-top-card__job-insight, .jobs-unified-top-card__job-insight"
    );
    let chipSalary = "";
    insightNodes.forEach((node) => {
      const txt = cleanText(node.innerText || node.textContent || "");
      if (!txt) return;
      if (!workplaceType) {
        const wpMatch = txt.match(/\b(Remote|Hybrid|On-?site)\b/i);
        if (wpMatch) workplaceType = wpMatch[1];
      }
      if (!chipSalary) {
        const sal = extractSalary(txt);
        if (sal) chipSalary = sal;
      }
    });

    if (workplaceType && location && !new RegExp(workplaceType, "i").test(location)) {
      location = `${location} (${workplaceType})`;
    } else if (!location && workplaceType) {
      location = workplaceType;
    }

    const salaryRange = chipSalary || extractSalary(fullText) || "Not listed";
    return {
      location: location || "See LinkedIn posting",
      workplaceType,
      salaryRange,
    };
  }

  function expandSeeMoreIfNeeded(detailRoot) {
    const btns = detailRoot.querySelectorAll(
      'button.jobs-description__footer-button, button[aria-label*="See more" i], button.show-more-less-html__button--more'
    );
    let clicked = false;
    btns.forEach((btn) => {
      const txt = cleanText(btn.innerText || btn.textContent || "");
      if (/see more|show more/i.test(txt)) {
        try {
          btn.click();
          clicked = true;
        } catch {
          // ignore
        }
      }
    });
    return clicked;
  }

  function extractLinkedInJob(autoExpand = false) {
    if (!isJobsPage()) return null;

    const detailRoot =
      document.querySelector(".jobs-search__job-details--wrapper") ||
      document.querySelector(".jobs-details__main-content") ||
      document.querySelector(".scaffold-layout__detail") ||
      document.querySelector("main") ||
      document;

    if (autoExpand) {
      expandSeeMoreIfNeeded(detailRoot);
    }

    const title = firstText(
      [
        ".job-details-jobs-unified-top-card__job-title h1",
        ".job-details-jobs-unified-top-card__job-title a",
        ".job-details-jobs-unified-top-card__job-title",
        ".jobs-unified-top-card__job-title h1",
        ".jobs-unified-top-card__job-title",
        ".top-card-layout__title",
        'h1[class*="job-title"]',
        "h1.t-24",
        "main h1",
      ],
      detailRoot
    );

    const company = firstText(
      [
        ".job-details-jobs-unified-top-card__company-name a",
        ".job-details-jobs-unified-top-card__company-name",
        ".jobs-unified-top-card__company-name a",
        ".jobs-unified-top-card__company-name",
        ".topcard__org-name-link",
        'a[data-tracking-control-name*="company-name"]',
        '.job-details-jobs-unified-top-card__primary-description-without-tagline a[href*="/company/"]',
      ],
      detailRoot
    );

    const descContainer =
      detailRoot.querySelector("#job-details") ||
      detailRoot.querySelector(".jobs-description__content .jobs-box__html-content") ||
      detailRoot.querySelector(".jobs-description-content__text") ||
      detailRoot.querySelector(".jobs-description__content") ||
      detailRoot.querySelector(".show-more-less-html__markup") ||
      document.querySelector("#job-details");

    const rawText = extractFormattedDescription(descContainer);
    const linkedinJobId = extractLinkedinJobId();

    if (!title && !rawText) return null;

    const { location: jobLoc, workplaceType, salaryRange } =
      extractLocationAndWorkplace(detailRoot, rawText);

    const canonicalUrl = linkedinJobId
      ? `https://www.linkedin.com/jobs/view/${linkedinJobId}/`
      : location.href;

    const fallbackTitle =
      title ||
      cleanText(document.title.replace(/\|\s*LinkedIn.*$/i, "").split(" - ")[0]);

    return {
      id: linkedinJobId ? `li-${linkedinJobId}` : `li-${Date.now()}`,
      linkedinJobId,
      title: fallbackTitle || "LinkedIn Role",
      company: company || "LinkedIn Employer",
      location: jobLoc,
      workplaceType,
      salaryRange,
      url: canonicalUrl,
      rawText:
        rawText ||
        `${fallbackTitle} at ${company || "LinkedIn Employer"}\nLocation: ${jobLoc}\nURL: ${canonicalUrl}`,
      savedAt: new Date().toISOString(),
    };
  }

  function isJobSaved(job) {
    if (!job) return false;
    return savedJobsCache.some(
      (s) =>
        (job.linkedinJobId && s.linkedinJobId === job.linkedinJobId) ||
        (s.company.toLowerCase() === job.company.toLowerCase() &&
          s.title.toLowerCase() === job.title.toLowerCase())
    );
  }

  async function refreshSavedJobs() {
    try {
      const res = await chrome.runtime.sendMessage({ type: "GET_SAVED_JOBS" });
      if (res?.ok && Array.isArray(res.jobs)) {
        savedJobsCache = res.jobs;
        renderWidget();
      }
    } catch {
      // Extension context may be invalidated during dev reload
    }
  }

  function flashMessage(text, kind = "ok") {
    statusFlash = { text, kind };
    renderWidget();
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      statusFlash = null;
      renderWidget();
    }, 3200);
  }

  function ensureHost() {
    let host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = HOST_ID;
      host.style.position = "fixed";
      host.style.right = "20px";
      host.style.bottom = "20px";
      host.style.zIndex = "2147483640";
      document.documentElement.appendChild(host);
      shadowRoot = host.attachShadow({ mode: "open" });
    } else if (!shadowRoot && host.shadowRoot) {
      shadowRoot = host.shadowRoot;
    }
    return host;
  }

  function removeHost() {
    const host = document.getElementById(HOST_ID);
    if (host) host.remove();
    shadowRoot = null;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function renderWidget() {
    if (!isJobsPage()) {
      removeHost();
      return;
    }
    ensureHost();
    if (!shadowRoot) return;

    const job = currentJob;
    const alreadySaved = isJobSaved(job);
    const pendingCount = savedJobsCache.filter((j) => !j.evaluatedWorkspaceId).length;

    const styles = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; }
        .pill {
          background: rgba(6, 10, 23, 0.96);
          color: #f8fafc;
          border: 1px solid rgba(56, 189, 248, 0.35);
          border-radius: 16px;
          box-shadow: 0 18px 45px -12px rgba(2, 6, 23, 0.72);
          backdrop-filter: blur(12px);
          width: 316px;
          overflow: hidden;
          transition: transform 0.18s ease, opacity 0.18s ease;
        }
        .mini {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          background: rgba(6, 10, 23, 0.96);
          color: #f8fafc;
          border: 1px solid rgba(56, 189, 248, 0.42);
          border-radius: 999px;
          padding: 8px 14px;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          box-shadow: 0 14px 35px -10px rgba(2, 6, 23, 0.75);
        }
        .mini:hover { border-color: rgba(56, 189, 248, 0.75); }
        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 10px 12px 8px;
          border-bottom: 1px solid rgba(255,255,255,0.08);
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 7px;
          font-size: 12px;
          font-weight: 800;
          letter-spacing: -0.01em;
        }
        .logo {
          width: 22px;
          height: 22px;
          border-radius: 6px;
          background: linear-gradient(135deg, #2563EB, #4F46E5, #22D3EE);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 9px;
          font-weight: 900;
          color: #fff;
        }
        .head-actions { display: flex; align-items: center; gap: 6px; }
        .queue-btn {
          border: 1px solid rgba(45, 212, 191, 0.35);
          background: rgba(15, 118, 110, 0.22);
          color: #99f6e4;
          border-radius: 999px;
          padding: 2px 8px;
          font-size: 10px;
          font-weight: 700;
          cursor: pointer;
        }
        .queue-btn:hover { background: rgba(15, 118, 110, 0.38); }
        .icon-btn {
          border: none;
          background: rgba(255,255,255,0.08);
          color: #cbd5e1;
          width: 22px;
          height: 22px;
          border-radius: 6px;
          font-size: 14px;
          line-height: 1;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .icon-btn:hover { background: rgba(255,255,255,0.16); color: #fff; }
        .body { padding: 10px 12px 12px; }
        .title {
          font-size: 13px;
          font-weight: 700;
          color: #ffffff;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .meta {
          margin-top: 3px;
          font-size: 11px;
          color: #94a3b8;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .meta strong { color: #e2e8f0; font-weight: 600; }
        .hint {
          margin-top: 6px;
          font-size: 11px;
          color: #94a3b8;
          line-height: 1.4;
        }
        .actions {
          margin-top: 10px;
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }
        .btn {
          border: none;
          border-radius: 10px;
          padding: 8px 10px;
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          transition: background 0.15s ease, transform 0.1s ease;
        }
        .btn:active { transform: scale(0.98); }
        .btn-save {
          background: rgba(255,255,255,0.1);
          color: #f8fafc;
          border: 1px solid rgba(255,255,255,0.14);
        }
        .btn-save:hover { background: rgba(255,255,255,0.17); }
        .btn-saved {
          background: rgba(15, 118, 110, 0.28);
          color: #5eead4;
          border: 1px solid rgba(45, 212, 191, 0.45);
        }
        .btn-eval {
          background: linear-gradient(135deg, #2563EB, #1D4ED8);
          color: #ffffff;
          box-shadow: 0 6px 18px -6px rgba(37, 99, 235, 0.85);
        }
        .btn-eval:hover { background: linear-gradient(135deg, #3B82F6, #2563EB); }
        .flash {
          margin-top: 8px;
          border-radius: 8px;
          padding: 6px 8px;
          font-size: 11px;
          font-weight: 600;
          background: rgba(15, 118, 110, 0.28);
          color: #99f6e4;
          border: 1px solid rgba(45, 212, 191, 0.35);
        }
        .flash.err {
          background: rgba(190, 18, 60, 0.28);
          color: #fecdd3;
          border-color: rgba(244, 63, 94, 0.4);
        }
      </style>
    `;

    if (minimized) {
      shadowRoot.innerHTML = `
        ${styles}
        <button class="mini" id="ydy-expand" title="Expand YouDoYou LinkedIn Clipper">
          <span class="logo">YDY</span>
          <span>YouDoYou${pendingCount > 0 ? ` (${pendingCount})` : ""}</span>
        </button>
      `;
      shadowRoot.getElementById("ydy-expand")?.addEventListener("click", () => {
        minimized = false;
        renderWidget();
      });
      return;
    }

    shadowRoot.innerHTML = `
      ${styles}
      <div class="pill">
        <div class="head">
          <div class="brand">
            <span class="logo">YDY</span>
            <span>YouDoYou Clipper</span>
          </div>
          <div class="head-actions">
            ${
              pendingCount > 0
                ? `<button class="queue-btn" id="ydy-open-queue" title="Open saved LinkedIn jobs in YouDoYou">${pendingCount} saved ↗</button>`
                : ""
            }
            <button class="icon-btn" id="ydy-minimize" title="Minimize">–</button>
          </div>
        </div>
        <div class="body">
          ${
            job
              ? `
                <div class="title" title="${escapeHtml(job.title)}">${escapeHtml(job.title)}</div>
                <div class="meta"><strong>${escapeHtml(job.company)}</strong> · ${escapeHtml(job.location)}</div>
                <div class="actions">
                  <button class="btn ${alreadySaved ? "btn-saved" : "btn-save"}" id="ydy-save">
                    ${alreadySaved ? "✓ Saved" : "+ Save Job"}
                  </button>
                  <button class="btn btn-eval" id="ydy-eval">
                    Evaluate →
                  </button>
                </div>
              `
              : `
                <div class="hint">Click any LinkedIn job listing to clip its full description straight into YouDoYou.</div>
              `
          }
          ${
            statusFlash
              ? `<div class="flash ${statusFlash.kind === "err" ? "err" : ""}">${escapeHtml(statusFlash.text)}</div>`
              : ""
          }
        </div>
      </div>
    `;

    shadowRoot.getElementById("ydy-minimize")?.addEventListener("click", () => {
      minimized = true;
      renderWidget();
    });

    shadowRoot.getElementById("ydy-open-queue")?.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "OPEN_YOUDOYOU" }).catch(() => {});
    });

    shadowRoot.getElementById("ydy-save")?.addEventListener("click", async () => {
      const fresh = extractLinkedInJob(true) || currentJob;
      if (!fresh) {
        flashMessage("Select a LinkedIn job first.", "err");
        return;
      }
      // Small wait if "See more" just expanded
      await new Promise((r) => setTimeout(r, 140));
      const finalJob = extractLinkedInJob(false) || fresh;
      const res = await chrome.runtime.sendMessage({
        type: "SAVE_JOB",
        job: finalJob,
      });
      if (res?.ok) {
        savedJobsCache = res.jobs || savedJobsCache;
        flashMessage(
          res.alreadyExisted
            ? "Updated saved job in YouDoYou queue."
            : "Saved! Open YouDoYou anytime to import & score."
        );
      } else {
        flashMessage(res?.error || "Could not save job.", "err");
      }
    });

    shadowRoot.getElementById("ydy-eval")?.addEventListener("click", async () => {
      const fresh = extractLinkedInJob(true) || currentJob;
      if (!fresh) {
        flashMessage("Select a LinkedIn job first.", "err");
        return;
      }
      await new Promise((r) => setTimeout(r, 140));
      const finalJob = extractLinkedInJob(false) || fresh;
      const res = await chrome.runtime.sendMessage({
        type: "SAVE_AND_OPEN",
        job: finalJob,
      });
      if (res?.ok) {
        savedJobsCache = res.jobs || savedJobsCache;
        flashMessage("Sent to YouDoYou Studio!");
      } else {
        flashMessage(res?.error || "Could not send to YouDoYou.", "err");
      }
    });
  }

  function scanPage() {
    if (!isJobsPage()) {
      if (currentJob) {
        currentJob = null;
        lastJobKey = "";
      }
      removeHost();
      return;
    }

    const extracted = extractLinkedInJob(false);
    const nextKey = extracted
      ? `${extracted.linkedinJobId}::${extracted.title}::${extracted.company}::${extracted.rawText.length > 100 ? "full" : "short"}`
      : "none";

    if (nextKey !== lastJobKey || !shadowRoot) {
      currentJob = extracted;
      lastJobKey = nextKey;
      renderWidget();
    }
  }

  // Respond to popup asking for current LinkedIn job
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "EXTRACT_CURRENT_JOB") {
      const job = extractLinkedInJob(Boolean(msg.expand));
      currentJob = job;
      sendResponse({ ok: Boolean(job), job, isJobsPage: isJobsPage() });
      return true;
    }
    return false;
  });

  // Watch LinkedIn SPA navigation + DOM updates
  let scanTimer = null;
  const scheduleScan = () => {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        lastJobKey = "";
      }
      scanPage();
    }, 350);
  };

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  window.addEventListener("popstate", scheduleScan);
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      lastJobKey = "";
      scheduleScan();
    }
  }, 1000);

  void refreshSavedJobs();
  scheduleScan();
})();
