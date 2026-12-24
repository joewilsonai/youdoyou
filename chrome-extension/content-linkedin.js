(() => {
  const VERSION = "1.1.0";
  if (window.__YOUDOYOU_LINKEDIN_CLIPPER_VERSION__ === VERSION) return;
  window.__YOUDOYOU_LINKEDIN_CLIPPER_VERSION__ = VERSION;

  const HOST_ID = "youdoyou-linkedin-clipper-host";
  // Remove any stale host left behind by an earlier version of the extension
  document.getElementById(HOST_ID)?.remove();

  let savedJobsCache = [];
  let minimized = false;
  let lastUrl = location.href;
  let lastJobKey = "";
  let currentJob = null;
  let savedPageJobs = [];
  let shadowRoot = null;
  let statusFlash = null;
  let flashTimer = null;

  function isSavedJobsListPage() {
    return /^\/my-items\/saved-jobs/i.test(location.pathname);
  }

  function isJobsPage() {
    if (isSavedJobsListPage()) return true;
    if (/^\/jobs(\/|$)/i.test(location.pathname)) return true;
    return new URLSearchParams(location.search).has("currentJobId");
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
          if (txt && txt.length >= 2) return txt;
        }
      } catch {
        // Ignore invalid selector
      }
    }
    return "";
  }

  function parseDocumentTitle() {
    // Handles "(3) Senior AI Engineer | Stripe | LinkedIn" or "Senior AI Engineer - Stripe | LinkedIn"
    const cleaned = cleanText(
      document.title
        .replace(/^\(\d+\+?\)\s*/, "")
        .replace(/\s*\|\s*LinkedIn.*$/i, "")
    );
    if (!cleaned || /^jobs$/i.test(cleaned) || /^linkedin$/i.test(cleaned)) {
      return { title: "", company: "" };
    }
    if (cleaned.includes(" | ")) {
      const [t, c] = cleaned.split(" | ").map((s) => s.trim());
      return { title: t || "", company: c || "" };
    }
    if (cleaned.includes(" - ")) {
      const parts = cleaned.split(" - ").map((s) => s.trim());
      if (parts.length >= 2) {
        return { title: parts[0] || "", company: parts[1] || "" };
      }
    }
    return { title: cleaned, company: "" };
  }

  function findAboutTheJobHeading() {
    const candidates = document.querySelectorAll(
      "h1, h2, h3, h4, p, span, strong, div"
    );
    for (const el of candidates) {
      if (el.children.length > 2) continue;
      const txt = cleanText(el.textContent || "");
      if (/^(about the job|about this job|job description)$/i.test(txt)) {
        return el;
      }
    }
    return null;
  }

  function findDetailPaneRoot(aboutHeading) {
    const classic =
      document.querySelector(".jobs-search__job-details--wrapper") ||
      document.querySelector(".jobs-details__main-content") ||
      document.querySelector(".jobs-semantic-search__job-details") ||
      document.querySelector(".scaffold-layout__detail") ||
      document.querySelector('[data-view-name*="job-detail"]');
    if (classic) return classic;

    // Modern LinkedIn SDUI fallback: climb up from "About the job" heading to the right-hand pane
    if (aboutHeading) {
      let node = aboutHeading.parentElement;
      let best = aboutHeading.parentElement;
      for (let depth = 0; depth < 12 && node && node !== document.body; depth++) {
        const hasCompanyOrTitle = Boolean(
          node.querySelector(
            'a[href*="/company/"], a[href*="/jobs/view/"], h1, h2'
          )
        );
        const textLen = (node.innerText || "").length;
        if (hasCompanyOrTitle && textLen >= 250 && textLen <= 45000) {
          best = node;
          // Stop before engulfing the whole left+right two-column layout
          const jobLinks = node.querySelectorAll('a[href*="/jobs/view/"]').length;
          if (jobLinks <= 3) {
            return node;
          }
          break;
        }
        node = node.parentElement;
      }
      if (best) return best;
    }

    return document.querySelector("main") || document.body || document;
  }

  function findDescriptionContainer(detailRoot, aboutHeading) {
    const classic =
      detailRoot.querySelector("#job-details") ||
      detailRoot.querySelector(".jobs-description__content .jobs-box__html-content") ||
      detailRoot.querySelector(".jobs-description-content__text") ||
      detailRoot.querySelector(".jobs-description__content") ||
      detailRoot.querySelector(".show-more-less-html__markup") ||
      detailRoot.querySelector('[data-testid="expandable-text-box"]') ||
      document.querySelector("#job-details");
    if (classic && cleanText(classic.innerText || classic.textContent).length >= 60) {
      return classic;
    }

    // Modern LinkedIn SDUI fallback: find the text block right next to / wrapping "About the job"
    if (aboutHeading) {
      let sibling = aboutHeading.nextElementSibling;
      while (sibling) {
        if (cleanText(sibling.innerText || sibling.textContent).length >= 120) {
          return sibling;
        }
        sibling = sibling.nextElementSibling;
      }
      let parent = aboutHeading.parentElement;
      for (let i = 0; i < 5 && parent && parent !== document.body; i++) {
        const len = cleanText(parent.innerText || parent.textContent).length;
        if (len >= 160 && len <= 28000) {
          return parent;
        }
        parent = parent.parentElement;
      }
    }

    // Last fallback: pick the largest text-rich article/section inside detailRoot
    const blocks = detailRoot.querySelectorAll("article, section, div");
    let bestEl = null;
    let bestScore = 0;
    blocks.forEach((el) => {
      if (el.id === HOST_ID || el.closest(`#${HOST_ID}`)) return;
      const text = cleanText(el.innerText || "");
      if (text.length < 220 || text.length > 22000) return;
      // Prefer containers with few links (descriptions have few links compared to job lists)
      const linkCount = el.querySelectorAll("a").length;
      if (linkCount > 18) return;
      const score = text.length - linkCount * 120;
      if (score > bestScore) {
        bestScore = score;
        bestEl = el;
      }
    });

    return bestEl;
  }

  function extractLinkedinJobId(detailRoot = document) {
    const params = new URLSearchParams(location.search);
    const paramId = params.get("currentJobId");
    if (paramId && /^\d+$/.test(paramId)) return paramId;

    const pathMatch = location.pathname.match(/\/jobs\/view\/(\d+)/i);
    if (pathMatch) return pathMatch[1];

    const link =
      detailRoot.querySelector('a[href*="/jobs/view/"]') ||
      document.querySelector(
        '.job-details-jobs-unified-top-card__job-title a[href*="/jobs/view/"], .jobs-unified-top-card__job-title a[href*="/jobs/view/"]'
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
          /^(reposted|posted|\d+\s+(second|minute|hour|day|week|month)|over\s+\d+|less than|\d+\s+applicant|promoted|actively reviewing|people clicked|clicked apply|responses managed|matches your)/i.test(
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

    // Check chips, buttons, and top spans for workplace type & salary (classic + SDUI)
    const insightNodes = detailRoot.querySelectorAll(
      ".job-details-fit-level-preferences button, .job-details-fit-level-preferences span, .job-details-jobs-unified-top-card__job-insight, .jobs-unified-top-card__job-insight, button, span, p"
    );
    let chipSalary = "";
    let checked = 0;
    for (const node of insightNodes) {
      if (checked > 120) break;
      checked += 1;
      if (node.children.length > 2) continue;
      const txt = cleanText(node.innerText || node.textContent || "");
      if (!txt || txt.length > 90) continue;
      if (!workplaceType && /^(remote|hybrid|on-?site)$/i.test(txt)) {
        workplaceType = txt;
      }
      if (!chipSalary && /[\$\u20AC\u00A3]/.test(txt)) {
        const sal = extractSalary(txt);
        if (sal) chipSalary = sal;
      }
      if (
        !location &&
        /,\s*[A-Z]{2}\b|\b(United States|Remote|Canada|United Kingdom|New York|San Francisco|Austin|Seattle|Boston|Chicago|London|Toronto)\b/.test(
          txt
        ) &&
        !/^(promoted|reposted|posted|applicants|apply|save|easy apply)/i.test(txt)
      ) {
        location = txt.split(/\s*[\u00B7•]\s*/)[0].trim();
      }
    }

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
      'button.jobs-description__footer-button, button[aria-label*="See more" i], button[aria-label*="Show more" i], button.show-more-less-html__button--more, button'
    );
    let clicked = false;
    btns.forEach((btn) => {
      const txt = cleanText(btn.innerText || btn.textContent || "");
      if (/^(see more|show more|\u2026\s*more|\.\.\.\s*more)$/i.test(txt)) {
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

  function extractLinkedInJob(autoExpand = false, forceCapture = false) {
    if (!forceCapture && !isJobsPage()) return null;
    if (!forceCapture && isSavedJobsListPage()) return null;

    const aboutHeading = findAboutTheJobHeading();
    const detailRoot = findDetailPaneRoot(aboutHeading);

    if (autoExpand) {
      expandSeeMoreIfNeeded(detailRoot);
    }

    const docMeta = parseDocumentTitle();

    let title = firstText(
      [
        ".job-details-jobs-unified-top-card__job-title h1",
        ".job-details-jobs-unified-top-card__job-title a",
        ".job-details-jobs-unified-top-card__job-title",
        ".jobs-unified-top-card__job-title h1",
        ".jobs-unified-top-card__job-title",
        ".top-card-layout__title",
        '[data-testid*="job-title"]',
        'h1[class*="job-title"]',
        "h1.t-24",
        "h1",
      ],
      detailRoot
    );

    // Filter out generic sidebar headings accidentally caught in fallback
    if (
      /^(top job picks|jobs based on|recommended for you|my jobs|search results|linkedin)$/i.test(
        title
      )
    ) {
      title = "";
    }

    if (!title) {
      // Check first prominent job link or h2 in detail pane (SDUI layout)
      const sduiTitleEl =
        detailRoot.querySelector('a[href*="/jobs/view/"]') ||
        detailRoot.querySelector("h2");
      const candidate = cleanText(
        sduiTitleEl?.innerText || sduiTitleEl?.textContent || ""
      );
      if (
        candidate &&
        candidate.length >= 3 &&
        candidate.length <= 140 &&
        !/^(about the job|about the company|meet the hiring team|people you can reach out to)/i.test(
          candidate
        )
      ) {
        title = candidate;
      }
    }

    if (!title && docMeta.title) {
      title = docMeta.title;
    }

    let company = firstText(
      [
        ".job-details-jobs-unified-top-card__company-name a",
        ".job-details-jobs-unified-top-card__company-name",
        ".jobs-unified-top-card__company-name a",
        ".jobs-unified-top-card__company-name",
        ".topcard__org-name-link",
        'a[data-tracking-control-name*="company-name"]',
        'a[href*="/company/"]',
        'a[href*="/school/"]',
      ],
      detailRoot
    );

    if (!company && docMeta.company) {
      company = docMeta.company;
    }

    const descContainer = findDescriptionContainer(detailRoot, aboutHeading);
    let rawText = extractFormattedDescription(descContainer);

    // If still empty and we are forcing capture or clearly on a job ID URL, use detailRoot text
    const linkedinJobId = extractLinkedinJobId(detailRoot);
    if (!rawText && (forceCapture || linkedinJobId)) {
      rawText = extractFormattedDescription(detailRoot).slice(0, 12000);
    }

    if (!forceCapture && !title && !rawText && !linkedinJobId) return null;

    const { location: jobLoc, workplaceType, salaryRange } =
      extractLocationAndWorkplace(detailRoot, rawText);

    const canonicalUrl = linkedinJobId
      ? `https://www.linkedin.com/jobs/view/${linkedinJobId}/`
      : location.href;

    const finalTitle = title || docMeta.title || "LinkedIn Role";
    const finalCompany = company || docMeta.company || "LinkedIn Employer";

    return {
      id: linkedinJobId ? `li-${linkedinJobId}` : `li-${Date.now()}`,
      linkedinJobId,
      title: finalTitle,
      company: finalCompany,
      location: jobLoc,
      workplaceType,
      salaryRange,
      url: canonicalUrl,
      rawText:
        rawText ||
        `${finalTitle} at ${finalCompany}\nLocation: ${jobLoc}\nURL: ${canonicalUrl}`,
      savedAt: new Date().toISOString(),
    };
  }

  /**
   * Extracts visible job cards on https://www.linkedin.com/my-items/saved-jobs/
   * so users can batch-import jobs they already saved on LinkedIn.
   */
  function extractSavedJobsList() {
    if (!isSavedJobsListPage()) return [];
    const results = [];
    const seen = new Set();
    const links = document.querySelectorAll('main a[href*="/jobs/view/"]');

    links.forEach((link) => {
      const href = link.getAttribute("href") || "";
      const idMatch = href.match(/\/jobs\/view\/(\d+)/i);
      if (!idMatch) return;
      const jobId = idMatch[1];
      if (seen.has(jobId)) return;

      const card =
        link.closest("li") ||
        link.closest('[class*="entity-result"]') ||
        link.closest("div.reusable-search__result-container") ||
        link.parentElement?.parentElement;

      const linkText = cleanText(link.innerText || link.textContent || "");
      const lines = cleanText(card?.innerText || "")
        .split("\n")
        .map((l) => l.trim())
        .filter(
          (l) =>
            l.length >= 2 &&
            !/^(apply|easy apply|saved|unsave|more actions|promoted|viewed|active|status)/i.test(
              l
            )
        );

      const title =
        (linkText && linkText.length >= 3 ? linkText.split("\n")[0] : "") ||
        lines[0] ||
        "Saved LinkedIn Job";
      const company = lines.find((l) => l !== title) || "LinkedIn Employer";
      const jobLoc =
        lines.find((l) => l !== title && l !== company) || "See LinkedIn posting";

      seen.add(jobId);
      results.push({
        id: `li-${jobId}`,
        linkedinJobId: jobId,
        title,
        company,
        location: jobLoc,
        workplaceType: /\bremote\b/i.test(jobLoc)
          ? "Remote"
          : /\bhybrid\b/i.test(jobLoc)
          ? "Hybrid"
          : "",
        salaryRange: extractSalary(card?.innerText || "") || "Not listed",
        url: `https://www.linkedin.com/jobs/view/${jobId}/`,
        rawText: `${title} at ${company}\nLocation: ${jobLoc}\nSaved from LinkedIn My Jobs: https://www.linkedin.com/jobs/view/${jobId}/\n\n(Tip: Open this posting on LinkedIn and click + Save Job to capture the full job description if you want a deeper A–H scorecard.)`,
        savedAt: new Date().toISOString(),
      });
    });

    return results;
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

  async function safeSendMessage(payload) {
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || "");
      if (/invalidated/i.test(msg)) {
        flashMessage("Extension updated — refresh this tab once.", "err");
      }
      return { ok: false, error: msg || "Extension communication failed." };
    }
  }

  async function refreshSavedJobs() {
    const res = await safeSendMessage({ type: "GET_SAVED_JOBS" });
    if (res?.ok && Array.isArray(res.jobs)) {
      savedJobsCache = res.jobs;
      renderWidget();
    }
  }

  function flashMessage(text, kind = "ok") {
    statusFlash = { text, kind };
    renderWidget();
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      statusFlash = null;
      renderWidget();
    }, 3800);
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

    const onSavedList = isSavedJobsListPage();
    const job = currentJob;
    const alreadySaved = isJobSaved(job);
    const pendingCount = savedJobsCache.filter((j) => !j.evaluatedWorkspaceId).length;

    const styles = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; }
        .pill {
          background: rgba(6, 10, 23, 0.96);
          color: #f8fafc;
          border: 1px solid rgba(56, 189, 248, 0.38);
          border-radius: 16px;
          box-shadow: 0 18px 45px -12px rgba(2, 6, 23, 0.75);
          backdrop-filter: blur(12px);
          width: 324px;
          overflow: hidden;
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
          border: 1px solid rgba(45, 212, 191, 0.42);
          background: rgba(15, 118, 110, 0.25);
          color: #99f6e4;
          border-radius: 999px;
          padding: 2px 8px;
          font-size: 10px;
          font-weight: 700;
          cursor: pointer;
        }
        .queue-btn:hover { background: rgba(15, 118, 110, 0.42); }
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
          margin-top: 4px;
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
        .actions.single {
          grid-template-columns: 1fr;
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
        }
        .btn-save {
          background: rgba(255,255,255,0.1);
          color: #f8fafc;
          border: 1px solid rgba(255,255,255,0.14);
        }
        .btn-save:hover { background: rgba(255,255,255,0.18); }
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

    let bodyHtml = "";
    if (onSavedList) {
      bodyHtml = `
        <div class="title">LinkedIn Saved Jobs (${savedPageJobs.length} visible)</div>
        <div class="hint">Import your saved LinkedIn jobs into YouDoYou in one click.</div>
        <div class="actions single">
          <button class="btn btn-eval" id="ydy-import-saved-list">
            ${
              savedPageJobs.length > 0
                ? `Import ${savedPageJobs.length} Saved Job${savedPageJobs.length === 1 ? "" : "s"} → YouDoYou`
                : "Rescan Saved Jobs Page"
            }
          </button>
        </div>
      `;
    } else if (job) {
      bodyHtml = `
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
      `;
    } else {
      bodyHtml = `
        <div class="hint">Click any LinkedIn job listing (or press LinkedIn's Save button) to send it to YouDoYou.</div>
        <div class="actions single">
          <button class="btn btn-save" id="ydy-force-clip">Clip Current Page</button>
        </div>
      `;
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
          ${bodyHtml}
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
      void safeSendMessage({ type: "OPEN_YOUDOYOU" });
    });

    shadowRoot
      .getElementById("ydy-import-saved-list")
      ?.addEventListener("click", async () => {
        const list = extractSavedJobsList();
        savedPageJobs = list;
        if (list.length === 0) {
          flashMessage("No saved job cards visible yet—scroll down or refresh.", "err");
          return;
        }
        const res = await safeSendMessage({ type: "SAVE_JOBS_BATCH", jobs: list });
        if (res?.ok) {
          savedJobsCache = res.jobs || savedJobsCache;
          flashMessage(
            `Synced ${list.length} LinkedIn job${list.length === 1 ? "" : "s"} to YouDoYou!`
          );
          await safeSendMessage({ type: "OPEN_YOUDOYOU" });
        } else {
          flashMessage(res?.error || "Could not import saved list.", "err");
        }
      });

    shadowRoot.getElementById("ydy-force-clip")?.addEventListener("click", async () => {
      const forced = extractLinkedInJob(true, true);
      if (!forced) {
        flashMessage("Could not read this page.", "err");
        return;
      }
      await new Promise((r) => setTimeout(r, 140));
      const finalJob = extractLinkedInJob(false, true) || forced;
      currentJob = finalJob;
      const res = await safeSendMessage({ type: "SAVE_JOB", job: finalJob });
      if (res?.ok) {
        savedJobsCache = res.jobs || savedJobsCache;
        flashMessage(`Saved "${finalJob.title}" to YouDoYou!`);
      } else {
        flashMessage(res?.error || "Could not save job.", "err");
      }
    });

    shadowRoot.getElementById("ydy-save")?.addEventListener("click", async () => {
      const fresh = extractLinkedInJob(true, true) || currentJob;
      if (!fresh) {
        flashMessage("Select a LinkedIn job first.", "err");
        return;
      }
      await new Promise((r) => setTimeout(r, 160));
      const finalJob = extractLinkedInJob(false, true) || fresh;
      const res = await safeSendMessage({ type: "SAVE_JOB", job: finalJob });
      if (res?.ok) {
        savedJobsCache = res.jobs || savedJobsCache;
        flashMessage(
          res.alreadyExisted
            ? "Updated saved job in YouDoYou!"
            : "Saved! Synced live to YouDoYou."
        );
      } else {
        flashMessage(res?.error || "Could not save job.", "err");
      }
    });

    shadowRoot.getElementById("ydy-eval")?.addEventListener("click", async () => {
      const fresh = extractLinkedInJob(true, true) || currentJob;
      if (!fresh) {
        flashMessage("Select a LinkedIn job first.", "err");
        return;
      }
      await new Promise((r) => setTimeout(r, 160));
      const finalJob = extractLinkedInJob(false, true) || fresh;
      const res = await safeSendMessage({ type: "SAVE_AND_OPEN", job: finalJob });
      if (res?.ok) {
        savedJobsCache = res.jobs || savedJobsCache;
        flashMessage("Sent to YouDoYou Studio!");
      } else {
        flashMessage(res?.error || "Could not open YouDoYou.", "err");
      }
    });
  }

  function scanPage() {
    if (!isJobsPage()) {
      if (currentJob || savedPageJobs.length > 0) {
        currentJob = null;
        savedPageJobs = [];
        lastJobKey = "";
      }
      removeHost();
      return;
    }

    if (isSavedJobsListPage()) {
      const list = extractSavedJobsList();
      const nextKey = `saved-list::${list.length}`;
      if (nextKey !== lastJobKey || !shadowRoot) {
        savedPageJobs = list;
        currentJob = null;
        lastJobKey = nextKey;
        renderWidget();
      }
      return;
    }

    const extracted = extractLinkedInJob(false, false);
    const nextKey = extracted
      ? `${extracted.linkedinJobId}::${extracted.title}::${extracted.company}::${extracted.rawText.length > 100 ? "full" : "short"}`
      : "none";

    if (nextKey !== lastJobKey || !shadowRoot) {
      currentJob = extracted;
      lastJobKey = nextKey;
      renderWidget();
    }
  }

  // Auto-mirror clicks on LinkedIn's native "Save" button straight into YouDoYou!
  document.addEventListener(
    "click",
    (event) => {
      if (!isJobsPage() || isSavedJobsListPage()) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(`#${HOST_ID}`)) return;

      const btn = target.closest("button");
      if (!btn) return;

      const text = cleanText(btn.innerText || btn.textContent || "");
      const aria = cleanText(btn.getAttribute("aria-label") || "");
      const isNativeSave =
        btn.classList.contains("jobs-save-button") ||
        /^save$/i.test(text) ||
        (/^save\b/i.test(aria) &&
          !/saved|unsave|search|alert|changes|filter|draft/i.test(aria));

      if (!isNativeSave) return;
      // Don't trigger when unsaving an already-saved LinkedIn job
      if (/saved|unsave/i.test(text) || btn.getAttribute("aria-pressed") === "true") {
        return;
      }

      setTimeout(async () => {
        const job = extractLinkedInJob(true, true);
        if (!job) return;
        const res = await safeSendMessage({ type: "SAVE_JOB", job });
        if (res?.ok) {
          savedJobsCache = res.jobs || savedJobsCache;
          currentJob = job;
          flashMessage("Mirrored LinkedIn Save → YouDoYou!");
        }
      }, 260);
    },
    true
  );

  // Respond to popup asking for current LinkedIn job or saved list
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "EXTRACT_CURRENT_JOB") {
      if (isSavedJobsListPage()) {
        const list = extractSavedJobsList();
        savedPageJobs = list;
        sendResponse({
          ok: true,
          mode: "saved_list",
          savedList: list,
          isJobsPage: true,
        });
        return true;
      }
      const job = extractLinkedInJob(
        Boolean(msg.expand),
        Boolean(msg.forceCapture)
      );
      currentJob = job;
      sendResponse({
        ok: Boolean(job),
        mode: "single_job",
        job,
        isJobsPage: isJobsPage(),
      });
      return true;
    }
    return false;
  });

  // Keep pill count & "Saved" state in sync across tabs via chrome.storage.onChanged
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.ydy_saved_jobs) return;
    savedJobsCache = Array.isArray(changes.ydy_saved_jobs.newValue)
      ? changes.ydy_saved_jobs.newValue
      : [];
    renderWidget();
  });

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
