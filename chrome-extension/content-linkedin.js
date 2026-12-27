(() => {
  const VERSION = "2.3.0";
  if (window.__YOUDOYOU_LINKEDIN_CLIPPER_VERSION__ === VERSION) return;
  window.__YOUDOYOU_LINKEDIN_CLIPPER_VERSION__ = VERSION;

  const HOST_ID = "youdoyou-linkedin-clipper-host";
  // Remove any stale host left behind by an earlier version of the extension
  document.getElementById(HOST_ID)?.remove();

  let ownerId = null;
  let ownerRevision = 0;
  let savedJobsCache = [];
  // Jobs that already moved to the YouDoYou account and left the extension
  let syncedJobsCache = [];
  const ENRICH_AFTER_SYNC_MS = 10 * 60 * 1000;
  let inboxCache = [];
  let minimized = false;
  let lastUrl = location.href;
  let lastJobKey = "";
  let currentJob = null;
  let savedPageJobs = [];
  let currentInboxCapture = null;
  let currentNotifCount = 0;
  let shadowRoot = null;
  let statusFlash = null;
  let flashTimer = null;

  const RECRUITER_RE =
    /\b(recruiter|recruiting|talent|sourcer|staffing|hiring|people|ta|job poster)\b/i;

  const JOB_NOTIF_RE =
    /\b(job|jobs|hiring|recruiter|recruiting|talent|interview|viewed your application|application|applied|inmail|role|position|opportunity|resume|offer|screen|screening|referral|shortlist|career|opening|openings|applicant)\b/i;

  // LinkedIn now sends /my-items/saved-jobs/ to its job tracker, whose other
  // tabs (applied, archived...) share the path and differ only in ?stage=.
  function isSavedJobsListPage() {
    if (/^\/my-items\/saved-jobs/i.test(location.pathname)) return true;
    if (!/^\/jobs-tracker(\/|$)/i.test(location.pathname)) return false;
    const stage = new URLSearchParams(location.search).get("stage");
    return !stage || stage.toLowerCase() === "saved";
  }

  function isJobsPage() {
    if (isSavedJobsListPage()) return true;
    if (/^\/jobs(\/|$)/i.test(location.pathname)) return true;
    return new URLSearchParams(location.search).has("currentJobId");
  }

  function isMessagingPage() {
    return /^\/messaging(\/|$)/i.test(location.pathname);
  }

  function isNotificationsPage() {
    return /^\/notifications(\/|$)/i.test(location.pathname);
  }

  function isSupportedLinkedInPage() {
    return isJobsPage() || isMessagingPage() || isNotificationsPage();
  }

  function cleanText(str) {
    return String(str || "")
      .replace(/\u00A0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function visibleTextOf(el) {
    if (!el) return "";
    try {
      const clone = el.cloneNode(true);
      clone
        .querySelectorAll(
          ".visually-hidden, .sr-only, script, style, svg, [aria-hidden='true'] .visually-hidden"
        )
        .forEach((n) => n.remove());
      return cleanText(clone.innerText || clone.textContent || "");
    } catch {
      return cleanText(el.innerText || el.textContent || "");
    }
  }

  function firstText(selectors, root = document) {
    for (const sel of selectors) {
      try {
        const el = root.querySelector(sel);
        if (el) {
          const txt = visibleTextOf(el) || cleanText(el.innerText || el.textContent || "");
          if (txt && txt.length >= 2) return txt;
        }
      } catch {
        // Ignore invalid selector
      }
    }
    return "";
  }

  function canonicalizeProfileUrl(href) {
    const raw = String(href || "").trim();
    if (!raw) return "";
    try {
      const parsed = new URL(raw, "https://www.linkedin.com");
      if (!/linkedin\.com$/i.test(parsed.hostname)) return "";
      const match = parsed.pathname.match(/^\/in\/([^/?#]+)/i);
      if (!match || !match[1]) return "";
      const slug = decodeURIComponent(match[1]).replace(/\/+$/, "");
      if (!slug || slug.toLowerCase() === "unavailable") return "";
      return `https://www.linkedin.com/in/${encodeURIComponent(slug)}/`;
    } catch {
      return "";
    }
  }

  function extractDegree(text) {
    const m = String(text || "").match(/\b(1st|2nd|3rd)\+?/i);
    return m ? m[1].toLowerCase() : "";
  }

  function cleanPersonName(raw) {
    let txt = cleanText(raw);
    if (!txt) return "";
    txt = txt.split("\n")[0].trim();
    txt = txt
      .replace(/\s*[\u00B7•|]\s*(1st|2nd|3rd\+?)\b.*$/i, "")
      .replace(/\s+(1st|2nd|3rd\+?)\s+degree\s+connection.*$/i, "")
      .replace(/\s*\b(1st|2nd|3rd\+?)\s*$/i, "")
      .replace(/\s*\((?:he\/him|she\/her|they\/them|he\/they|she\/they)[^)]*\)/gi, "")
      .replace(/\s*status is (?:online|reachable|offline).*$/i, "")
      .replace(/^view\s+(.+?)(?:'s|\u2019s)?\s+profile$/i, "$1")
      .trim();

    if (txt.length < 2 || txt.length > 80) return "";
    if (!/[A-Za-z\u00C0-\u024F]/.test(txt)) return "";
    if (
      /^(linkedin member|view profile|message|connect|follow|inmail|see all|show all|meet the hiring team|hiring team|job poster|people you can reach out to|ask for a referral|premium|learn more|about|send message|\d+\+?\s+connections?)$/i.test(
        txt
      )
    ) {
      return "";
    }
    return txt;
  }

  function isNoiseRoleLine(line, name) {
    const l = cleanText(line);
    if (!l || l.length < 3 || l.length > 180) return true;
    if (name && l.toLowerCase() === name.toLowerCase()) return true;
    if (
      /^(1st|2nd|3rd\+?|[\u00B7•|]+|1st degree connection|2nd degree connection|3rd degree connection|job poster|meet the hiring team|hiring team|message|connect|follow|following|pending|inmail|view profile|ask for a referral|send message|status is online|status is reachable|verified|premium|people you can reach out to)$/i.test(
        l
      )
    ) {
      return true;
    }
    if (/^\d+\s+mutual\s+connection/i.test(l)) return true;
    return false;
  }

  function isNavOrWidgetElement(el) {
    if (!el || !(el instanceof Element)) return true;
    return Boolean(
      el.closest(`#${HOST_ID}, header.global-nav, nav.global-nav, .global-nav, .global-nav__me`)
    );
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

  /**
   * Phase A: Strictly DOM-only extraction of Hiring Team / Job Poster cards
   * and visible inside-connections / alumni signals already rendered on the page.
   */
  function extractProfileCardData(card, link, fallbackContext = "") {
    const linkedinUrl = link
      ? canonicalizeProfileUrl(link.getAttribute("href") || "")
      : "";
    const cardText = visibleTextOf(card);
    const lines = cardText
      .split("\n")
      .map((l) => cleanText(l))
      .filter(Boolean);

    let name = "";
    const nameEl = card.querySelector(
      '.jobs-poster__name, .hirer-card__hirer-information strong, .entity-result__title-text a span[aria-hidden="true"], strong, h3, h4'
    );
    if (nameEl) {
      name = cleanPersonName(visibleTextOf(nameEl));
    }
    if (!name && link) {
      name = cleanPersonName(visibleTextOf(link));
    }
    if (!name) {
      const aria = link?.getAttribute("aria-label") || "";
      name = cleanPersonName(aria);
    }
    if (!name) {
      for (const line of lines) {
        const candidate = cleanPersonName(line);
        if (candidate) {
          name = candidate;
          break;
        }
      }
    }
    if (!name) return null;

    const degreeEl = card.querySelector(
      ".hirer-card__connection-degree, .dist-value, [class*='connection-degree'], [class*='degree']"
    );
    const degree =
      extractDegree(visibleTextOf(degreeEl)) || extractDegree(cardText);

    let role = "";
    const roleEl = card.querySelector(
      ".hirer-card__hirer-information .linked-area .text-body-small, .hirer-card__hirer-information .t-14, .entity-result__primary-subtitle, [class*='subtitle'], [class*='headline']"
    );
    if (roleEl) {
      const cand = cleanText(visibleTextOf(roleEl));
      if (!isNoiseRoleLine(cand, name)) role = cand;
    }
    if (!role) {
      for (const line of lines) {
        if (!isNoiseRoleLine(line, name)) {
          role = line;
          break;
        }
      }
    }

    const contextCombined = `${role} ${fallbackContext} ${cardText.slice(0, 260)}`;
    const isRecruiter = RECRUITER_RE.test(contextCombined);

    return {
      name: name.slice(0, 120),
      role: role.slice(0, 180),
      linkedinUrl,
      degree,
      isRecruiter,
      cardText,
    };
  }

  function findSectionContainersByHeading(
    root,
    headingRegex,
    maxTextLen = 4500,
    options = {}
  ) {
    const requireProfileLinks = options.requireProfileLinks !== false;
    const containers = [];
    const seen = new Set();
    const nodes = root.querySelectorAll("h1, h2, h3, h4, p, span, strong, div");
    let scanned = 0;
    for (const el of nodes) {
      if (scanned > 950) break;
      scanned += 1;
      if (el.children.length > 2) continue;
      if (isNavOrWidgetElement(el)) continue;
      const txt = cleanText(el.textContent || "");
      if (!txt || txt.length > 120 || !headingRegex.test(txt)) continue;

      let cur = el.parentElement;
      for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
        const len = (cur.innerText || "").length;
        const meetsContentCheck = requireProfileLinks
          ? Boolean(cur.querySelector('a[href*="/in/"]'))
          : len > txt.length + 10;
        if (len >= 24 && len <= maxTextLen && meetsContentCheck) {
          if (!seen.has(cur)) {
            seen.add(cur);
            containers.push(cur);
          }
          break;
        }
        cur = cur.parentElement;
      }
    }
    return containers;
  }

  function isElementVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    try {
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.opacity === "0"
      ) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch {
      return false;
    }
  }

  function findShowAllNetworkButton(detailRoot) {
    const searchRoot = detailRoot || document.querySelector("main") || document.body;
    if (!searchRoot) return null;

    const collapsedContainers = findSectionContainersByHeading(
      searchRoot,
      /^(people you can reach out to|connections?\s+who\s+work\s+here|in your network|meet the hiring team)$/i,
      1800,
      { requireProfileLinks: false }
    );

    for (const container of collapsedContainers) {
      const candidates = container.querySelectorAll("button, a");
      for (const el of candidates) {
        if (isNavOrWidgetElement(el) || !isElementVisible(el)) continue;
        const txt = cleanText(el.innerText || el.textContent || "");
        if (/^(show all|see all|view all)$/i.test(txt)) {
          return el;
        }
      }
    }

    // Fallback: look for a "Show all" button whose immediate card mentions "in your network" or "reach out"
    const allButtons = searchRoot.querySelectorAll("button, a");
    for (const el of allButtons) {
      if (isNavOrWidgetElement(el) || !isElementVisible(el)) continue;
      const txt = cleanText(el.innerText || el.textContent || "");
      if (!/^(show all|see all|view all)$/i.test(txt)) continue;
      const card = el.closest("section, article, li, div")?.parentElement || el.parentElement;
      const cardTxt = cleanText(card?.innerText || "");
      if (
        cardTxt.length <= 600 &&
        /(in your network|people you can reach out to|connections?\s+work|alumni\s+work)/i.test(
          cardTxt
        )
      ) {
        return el;
      }
    }

    return null;
  }

  function cleanAvatarAltName(alt) {
    const raw = cleanText(alt || "")
      .replace(/^(profile\s+photo\s+of|photo\s+of|picture\s+of|avatar\s+of|view\s+|image\s+of)\s+/i, "")
      .replace(/\s*(’s|'s)?\s*(profile\s+photo|photo|avatar|headshot|graphic|picture).*$/i, "")
      .trim();
    if (!raw || raw.length < 2 || raw.length > 70) return "";
    if (
      /^(profile|photo|avatar|member|user|logo|company|linkedin|icon|image|graphic|people|connections?|alumni|network|others?)$/i.test(
        raw
      )
    ) {
      return "";
    }
    return cleanPersonName(raw);
  }

  function extractLeadNamesFromNetworkLine(line) {
    const match =
      line.match(
        /^(.+?)\s+and\s+(?:(\d[\d,]*)\s+)?others?\s+in\s+your\s+network/i
      ) ||
      line.match(/^(.+?)\s+(?:is|are)\s+in\s+your\s+network/i) ||
      line.match(/^(.+?)\s+and\s+(?:(\d[\d,]*)\s+)?others?\s+work(?:s)?\s+here/i);
    if (!match) return { names: [], othersCount: 0, matched: false };

    const rawLead = cleanText(match[1] || "");
    const explicitOthers = match[2]
      ? parseInt(match[2].replace(/,/g, ""), 10)
      : 0;
    const rawParts = rawLead
      .split(/\s*,\s*|\s+and\s+/i)
      .map((s) => cleanText(s))
      .filter(Boolean);

    const names = [];
    for (const part of rawParts) {
      if (
        part.length < 2 ||
        part.length > 50 ||
        /\d/.test(part) ||
        /^(people|someone|others?|connections?|alumni|members?|friends?|colleagues?|you|your|show|see|view|meet|hiring)$/i.test(
          part
        )
      ) {
        continue;
      }
      // Accept clean first names ("Scott") or full names ("Scott Miller")
      if (/^[A-Z][a-zA-Z'’-]+(?:\s+[A-Z][a-zA-Z.'’-]+){0,3}$/.test(part)) {
        names.push(part);
      }
    }

    return {
      names,
      othersCount: Number.isFinite(explicitOthers) ? explicitOthers : 0,
      matched: true,
    };
  }

  function extractContactsFromOpenNetworkModal(company) {
    const dialogs = document.querySelectorAll(
      '[role="dialog"], .artdeco-modal, [data-test-modal], [aria-modal="true"]'
    );
    if (!dialogs || dialogs.length === 0) return [];

    const safeCompany =
      company && !/^(linkedin employer|company)$/i.test(company.trim())
        ? company.trim()
        : "";
    const results = [];
    const seen = new Set();

    for (const dialog of dialogs) {
      if (isNavOrWidgetElement(dialog) || !isElementVisible(dialog)) continue;
      const dialogText = cleanText(dialog.innerText || dialog.textContent || "");
      if (!dialogText) continue;

      const links = Array.from(dialog.querySelectorAll('a[href*="/in/"]')).filter(
        (a) => !isNavOrWidgetElement(a)
      );
      if (links.length === 0) continue;

      const looksLikePeopleModal =
        /(people you can reach out to|in your network|connections|alumni|hiring team|who work|reach out|referral|people at|job poster)/i.test(
          dialogText.slice(0, 600)
        ) || (isJobsPage() && links.length >= 2);
      if (!looksLikePeopleModal) continue;

      const linksByUrl = new Map();
      for (const link of links) {
        const url = canonicalizeProfileUrl(link.getAttribute("href") || "");
        if (!url) continue;
        const prev = linksByUrl.get(url);
        const curText = visibleTextOf(link);
        const prevText = prev ? visibleTextOf(prev) : "";
        if (!prev || curText.length > prevText.length) {
          linksByUrl.set(url, link);
        }
      }

      for (const link of linksByUrl.values()) {
        if (results.length >= 25) break;
        const card =
          link.closest("li, article, [class*='entity-result'], [class*='card']") ||
          link.parentElement?.parentElement ||
          dialog;
        const profile = extractProfileCardData(card, link, "in your network");
        if (!profile) continue;

        const key = profile.linkedinUrl
          ? `url:${profile.linkedinUrl.toLowerCase().replace(/\/+$/, "")}`
          : `name:${profile.name.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);

        let relationship = safeCompany
          ? `In your network at ${safeCompany}`
          : "In your network";
        if (/job poster/i.test(profile.cardText)) {
          relationship = "Hiring team · Job poster";
        } else if (/hiring team/i.test(profile.cardText)) {
          relationship = "Hiring team";
        } else if (profile.degree === "1st") {
          relationship = safeCompany
            ? `1st-degree connection at ${safeCompany}`
            : "1st-degree connection";
        } else if (/alumni/i.test(profile.cardText)) {
          relationship = safeCompany
            ? `Alumni at ${safeCompany}`
            : "Alumni connection";
        }

        results.push({
          name: profile.name,
          role: profile.role,
          relationship,
          linkedinUrl: profile.linkedinUrl,
          isRecruiter:
            profile.isRecruiter ||
            RECRUITER_RE.test(`${profile.role} ${relationship}`),
          degree: profile.degree,
        });
      }
    }

    return results;
  }

  function extractInsideConnectionsAndHiringTeam(detailRoot, company) {
    const searchRoot = detailRoot || document.querySelector("main") || document.body;
    if (!searchRoot) {
      return {
        contacts: [],
        connectionsCount: undefined,
        alumniCount: undefined,
        connectionsSummary: "",
        hasShowAllButton: false,
      };
    }

    const contacts = [];
    const seenKeys = new Set();

    const addContact = (entry) => {
      if (!entry || !entry.name || contacts.length >= 25) return;
      const key = entry.linkedinUrl
        ? `url:${entry.linkedinUrl.toLowerCase().replace(/\/+$/, "")}`
        : `name:${entry.name.toLowerCase()}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      contacts.push({
        name: entry.name,
        role: entry.role || "",
        relationship: entry.relationship || "",
        linkedinUrl: entry.linkedinUrl || "",
        isRecruiter: Boolean(entry.isRecruiter),
        degree: entry.degree || "",
      });
    };

    const safeCompany =
      company && !/^(linkedin employer|company)$/i.test(company.trim())
        ? company.trim()
        : "";

    // 0. If user already opened LinkedIn's "Show all" people modal, grab those rich full profiles first
    const modalContacts = extractContactsFromOpenNetworkModal(safeCompany);
    for (const mc of modalContacts) {
      addContact(mc);
    }

    // 1. Hiring Team / Job Poster containers
    const hirerContainers = [];
    const hirerContainerSet = new Set();
    const pushHirer = (el) => {
      if (!el || isNavOrWidgetElement(el) || hirerContainerSet.has(el)) return;
      hirerContainerSet.add(el);
      hirerContainers.push(el);
    };

    searchRoot
      .querySelectorAll(
        '.hirer-card__hirer-information, [class*="hirer-card"], [class*="hiring-team"], [data-view-name*="hiring-team"]'
      )
      .forEach(pushHirer);

    findSectionContainersByHeading(
      searchRoot,
      /^(meet the hiring team|hiring team|job poster)$/i,
      3600
    ).forEach(pushHirer);

    for (const container of hirerContainers) {
      const links = Array.from(container.querySelectorAll('a[href*="/in/"]')).filter(
        (a) => !isNavOrWidgetElement(a)
      );
      const linksByUrl = new Map();
      for (const link of links) {
        const url = canonicalizeProfileUrl(link.getAttribute("href") || "");
        if (!url) continue;
        const prev = linksByUrl.get(url);
        // Prefer the link with actual name text over an avatar-only link
        const curText = visibleTextOf(link);
        const prevText = prev ? visibleTextOf(prev) : "";
        if (!prev || curText.length > prevText.length) {
          linksByUrl.set(url, link);
        }
      }

      if (linksByUrl.size > 0) {
        for (const link of linksByUrl.values()) {
          const card =
            link.closest(
              '.hirer-card__hirer-information, [class*="hirer-card"], li, section, article'
            ) || container;
          const profile = extractProfileCardData(card, link, "hiring team");
          if (!profile) continue;
          const isPoster = /job poster/i.test(profile.cardText);
          const relationship = isPoster
            ? "Hiring team · Job poster"
            : "Hiring team";
          addContact({
            ...profile,
            relationship,
            isRecruiter:
              profile.isRecruiter ||
              RECRUITER_RE.test(`${profile.role} ${relationship}`),
          });
        }
      } else {
        // Fallback when hiring team card has no /in/ link (e.g., locked view)
        const profile = extractProfileCardData(container, null, "hiring team");
        if (profile) {
          const isPoster = /job poster/i.test(profile.cardText);
          const relationship = isPoster
            ? "Hiring team · Job poster"
            : "Hiring team";
          addContact({
            ...profile,
            relationship,
            isRecruiter:
              profile.isRecruiter ||
              RECRUITER_RE.test(`${profile.role} ${relationship}`),
          });
        }
      }
    }

    // 2. Network & Connection signal counts across detailRoot (classic + 2026 "Scott and others in your network")
    const rawDetailText = String(searchRoot.innerText || searchRoot.textContent || "");
    const uniqueLines = Array.from(
      new Set(
        rawDetailText
          .split("\n")
          .map((l) => cleanText(l))
          .filter((l) => l.length >= 6 && l.length <= 220)
      )
    );

    let connectionsCount = 0;
    let companyAlumniCount = 0;
    let schoolAlumniCount = 0;
    let genericAlumniCount = 0;
    let collapsedNetworkLine = "";
    const collapsedLeadNames = [];

    for (const line of uniqueLines) {
      const connMatch =
        line.match(
          /(\d[\d,]*)\s+(?:1st-degree\s+)?connections?\s+work(?:s)?\s+here/i
        ) ||
        line.match(/(\d[\d,]*)\s+people\s+you\s+know\s+work(?:s)?\s+here/i) ||
        line.match(/(\d[\d,]*)\s+connections?\s+(?:at\s+|in\s+your\s+network)/i) ||
        line.match(/(\d[\d,]*)\s+people\s+(?:in\s+your\s+network|you\s+can\s+reach\s+out\s+to)/i);
      if (connMatch) {
        const n = parseInt(connMatch[1].replace(/,/g, ""), 10);
        if (Number.isFinite(n) && n > connectionsCount) connectionsCount = n;
      }

      if (
        !collapsedNetworkLine &&
        /(in\s+your\s+network|and\s+(?:\d+\s+)?others?\s+work(?:s)?\s+here)/i.test(line)
      ) {
        const parsed = extractLeadNamesFromNetworkLine(line);
        if (parsed.matched) {
          collapsedNetworkLine = line;
          for (const nm of parsed.names) {
            if (!collapsedLeadNames.includes(nm)) collapsedLeadNames.push(nm);
          }
          const inferred =
            parsed.othersCount > 0
              ? Math.max(1, parsed.names.length) + parsed.othersCount
              : /and\s+others?/i.test(line)
              ? Math.max(2, parsed.names.length + 1)
              : Math.max(1, parsed.names.length);
          if (inferred > connectionsCount) connectionsCount = inferred;
        }
      }

      const compAlum = line.match(
        /(\d[\d,]*)\s+company\s+alumni\s+work(?:s)?\s+here/i
      );
      if (compAlum) {
        const n = parseInt(compAlum[1].replace(/,/g, ""), 10);
        if (Number.isFinite(n) && n > companyAlumniCount) companyAlumniCount = n;
        continue;
      }

      const schoolAlum = line.match(
        /(\d[\d,]*)\s+school\s+alumni\s+work(?:s)?\s+here/i
      );
      if (schoolAlum) {
        const n = parseInt(schoolAlum[1].replace(/,/g, ""), 10);
        if (Number.isFinite(n) && n > schoolAlumniCount) schoolAlumniCount = n;
        continue;
      }

      const genAlum = line.match(
        /(\d[\d,]*)\s+alumni\s+(?:work(?:s)?\s+here|from\s+your)/i
      );
      if (genAlum) {
        const n = parseInt(genAlum[1].replace(/,/g, ""), 10);
        if (Number.isFinite(n) && n > genericAlumniCount) genericAlumniCount = n;
      }
    }

    const alumniCount =
      companyAlumniCount + schoolAlumniCount > 0
        ? companyAlumniCount + schoolAlumniCount
        : genericAlumniCount;

    // 3. Visible named connection profile links inside network/connection sections
    const networkContainers = [];
    const networkSet = new Set();
    const pushNetwork = (el) => {
      if (!el || isNavOrWidgetElement(el) || networkSet.has(el)) return;
      if ((el.innerText || "").length > 6500) return;
      networkSet.add(el);
      networkContainers.push(el);
    };

    searchRoot
      .querySelectorAll(
        '.job-details-how-you-match, [class*="how-you-match"], [class*="connection"], [class*="alumni"], [class*="reach-out"], [class*="referral"], [class*="network"]'
      )
      .forEach(pushNetwork);

    findSectionContainersByHeading(
      searchRoot,
      /people you can reach out to|connections?\s+who\s+work\s+here|connections?\s+work(?:s)?\s+here|company\s+alumni|school\s+alumni|ask for a referral|inside your network/i,
      5000,
      { requireProfileLinks: false }
    ).forEach(pushNetwork);

    for (const container of networkContainers) {
      if (contacts.length >= 25) break;
      const links = Array.from(container.querySelectorAll('a[href*="/in/"]')).filter(
        (a) =>
          !isNavOrWidgetElement(a) &&
          !a.closest('.hirer-card__hirer-information, [class*="hirer-card"]')
      );
      const linksByUrl = new Map();
      for (const link of links) {
        const url = canonicalizeProfileUrl(link.getAttribute("href") || "");
        if (!url) continue;
        const prev = linksByUrl.get(url);
        const curText = visibleTextOf(link);
        const prevText = prev ? visibleTextOf(prev) : "";
        if (!prev || curText.length > prevText.length) {
          linksByUrl.set(url, link);
        }
      }

      for (const link of linksByUrl.values()) {
        if (contacts.length >= 25) break;
        const card =
          link.closest("li, article, [class*='entity-result'], [class*='card']") ||
          link.parentElement?.parentElement ||
          container;
        const profile = extractProfileCardData(card, link, "");
        if (!profile) continue;

        let relationship = safeCompany
          ? `Inside connection at ${safeCompany}`
          : "Inside connection";
        if (profile.degree === "1st") {
          relationship = "1st-degree connection";
        } else if (/alumni/i.test(profile.cardText)) {
          relationship = safeCompany
            ? `Alumni at ${safeCompany}`
            : "Alumni connection";
        }

        addContact({
          ...profile,
          relationship,
          isRecruiter: RECRUITER_RE.test(`${profile.role} ${profile.cardText.slice(0, 180)}`),
        });
      }
    }

    // 4. Collapsed "People you can reach out to" avatar count & alt-name extraction when LinkedIn hides /in/ links behind "Show all"
    const reachOutCollapsed = findSectionContainersByHeading(
      searchRoot,
      /^(people you can reach out to|connections?\s+who\s+work\s+here)$/i,
      1800,
      { requireProfileLinks: false }
    );
    for (const container of reachOutCollapsed) {
      const imgs = Array.from(container.querySelectorAll("img")).filter(
        (img) => !isNavOrWidgetElement(img)
      );
      if (imgs.length > connectionsCount) {
        connectionsCount = imgs.length;
      }
      if (contacts.length === 0) {
        for (const img of imgs) {
          const altName = cleanAvatarAltName(img.getAttribute("alt") || "");
          if (altName) {
            addContact({
              name: altName,
              role: safeCompany
                ? `In your network at ${safeCompany}`
                : "In your network",
              relationship: safeCompany
                ? `Inside connection at ${safeCompany}`
                : "Inside connection",
              linkedinUrl: "",
              isRecruiter: false,
              degree: "",
            });
          }
        }
      }
    }

    // If LinkedIn collapsed connections into "Scott and others in your network" with no full avatar/link names yet,
    // still save the named lead so YouDoYou marks the job Warm Contact immediately (replaced cleanly once Show all is clicked).
    if (contacts.length === 0 && collapsedLeadNames.length > 0) {
      for (const leadName of collapsedLeadNames.slice(0, 3)) {
        addContact({
          name: leadName,
          role: "Click 'Show all' on LinkedIn to pull full title & profile",
          relationship: safeCompany
            ? `In your network at ${safeCompany}`
            : "In your network",
          linkedinUrl: "",
          isRecruiter: false,
          degree: "",
        });
      }
    }

    if (modalContacts.length > connectionsCount) {
      connectionsCount = modalContacts.length;
    }

    const hasShowAllButton = Boolean(findShowAllNetworkButton(searchRoot));

    const summaryParts = [];
    const richContactsCount = contacts.filter((c) => Boolean(c.linkedinUrl)).length;
    if (richContactsCount > 0) {
      summaryParts.push(
        `${richContactsCount} inside contact${richContactsCount === 1 ? "" : "s"}`
      );
    } else if (collapsedNetworkLine) {
      summaryParts.push(collapsedNetworkLine);
    } else if (contacts.length > 0) {
      summaryParts.push(
        `${contacts.length} inside contact${contacts.length === 1 ? "" : "s"}`
      );
    }
    if (connectionsCount > 0 && !collapsedNetworkLine) {
      summaryParts.push(
        `${connectionsCount} connection${connectionsCount === 1 ? "" : "s"} work here`
      );
    }
    if (alumniCount > 0) {
      summaryParts.push(`${alumniCount} alumni`);
    }
    const connectionsSummary = summaryParts.join(" · ").slice(0, 280);

    return {
      contacts,
      connectionsCount: connectionsCount > 0 ? connectionsCount : undefined,
      alumniCount: alumniCount > 0 ? alumniCount : undefined,
      connectionsSummary,
      hasShowAllButton,
    };
  }

  function expandSeeMoreIfNeeded(detailRoot) {
    const btns = detailRoot.querySelectorAll(
      'button.jobs-description__footer-button, button[aria-label*="See more" i], button[aria-label*="Show more" i], button[aria-label*="more" i], button.show-more-less-html__button--more, button'
    );
    let clicked = false;
    btns.forEach((btn) => {
      if (isNavOrWidgetElement(btn)) return;
      const txt = cleanText(btn.innerText || btn.textContent || "");
      const aria = cleanText(btn.getAttribute("aria-label") || "");
      const isStandardMore = /^(see more|show more|\u2026\s*more|\.\.\.\s*more)$/i.test(
        txt
      );
      // LinkedIn's 2026 UI renders a plain "more" button right at the end of "About the job"
      const isInlineDescriptionMore =
        /^more$/i.test(txt) &&
        !/more\s+(options|actions|jobs|results|filters)/i.test(aria) &&
        Boolean(
          btn.closest(
            '[class*="description"], [class*="about"], [class*="show-more"], article, section, p'
          )
        );
      if (isStandardMore || isInlineDescriptionMore) {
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

    const network = extractInsideConnectionsAndHiringTeam(
      detailRoot,
      finalCompany
    );

    const jobObj = {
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
      contacts: network.contacts,
    };

    if (network.connectionsCount !== undefined) {
      jobObj.connectionsCount = network.connectionsCount;
    }
    if (network.alumniCount !== undefined) {
      jobObj.alumniCount = network.alumniCount;
    }
    if (network.connectionsSummary) {
      jobObj.connectionsSummary = network.connectionsSummary;
    }
    if (network.hasShowAllButton) {
      jobObj.hasShowAllButton = true;
    }

    return jobObj;
  }

  /**
   * Extracts the job cards LinkedIn shows on its saved jobs page (one page at a time)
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
      // The job tracker also holds a hidden copy of each card for other screen
      // sizes, whose innerText runs title, company and location together
      if (link.getClientRects().length === 0) return;

      const card =
        link.closest("li") ||
        link.closest('[class*="entity-result"]') ||
        link.closest("div.reusable-search__result-container") ||
        link.parentElement?.parentElement;

      const linkText = cleanText(link.innerText || link.textContent || "");
      const linkLines = linkText
        .split("\n")
        .map((l) => l.replace(/\s*\(Verified job\)\s*$/i, "").trim())
        .filter(Boolean);
      // The job tracker puts the whole card in the link: title, then "Company · Location"
      const trackerLine = linkLines
        .slice(1)
        .map((l) => l.match(/^(.+?) \u00B7 (.+)$/))
        .find(Boolean);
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
        (linkText.length >= 3 ? linkLines[0] : "") ||
        lines[0] ||
        "Saved LinkedIn Job";
      const company =
        trackerLine?.[1] || lines.find((l) => l !== title) || "LinkedIn Employer";
      const jobLoc =
        trackerLine?.[2] ||
        lines.find((l) => l !== title && l !== company) ||
        "See LinkedIn posting";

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

  /**
   * Phase C: Opt-in extraction of the currently open LinkedIn Messaging DM/InMail thread.
   * Strictly reads DOM already visible in the active conversation pane.
   */
  function extractCompanyHintFromText(role, subject) {
    const combined = `${role || ""}\n${subject || ""}`;
    const atMatch =
      combined.match(/\b(?:at|@)\s+([A-Z0-9][A-Za-z0-9&.,'/\- ]{1,42})/) ||
      combined.match(/\bat\s+([^|•·,\n]{2,42})/i);
    if (!atMatch || !atMatch[1]) return "";
    return cleanText(atMatch[1])
      .replace(/\s*[\u00B7•|(-].*$/, "")
      .replace(/[.,;:]+$/, "")
      .trim()
      .slice(0, 80);
  }

  function simpleHash(str) {
    let h = 5381;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) {
      h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    }
    return h.toString(36);
  }

  function extractCurrentMessagingThread() {
    if (!isMessagingPage()) return null;

    const threadRoot =
      document.querySelector(".msg-thread") ||
      document.querySelector(".msg-convo-wrapper") ||
      document.querySelector('[class*="msg-thread"]') ||
      document.querySelector(".scaffold-layout__detail") ||
      document.querySelector("main");

    if (!threadRoot) return null;

    const rawSender = firstText(
      [
        ".msg-entity-lockup__entity-title",
        ".msg-thread__link-to-profile h2",
        ".msg-thread__link-to-profile",
        ".msg-title-bar h2",
        '[class*="msg-title-bar"] h2',
        '[class*="msg-entity-lockup"] h2',
        "header h2",
        'a[href*="/in/"] h2',
        'a[href*="/in/"]',
      ],
      threadRoot
    );
    const senderName = cleanPersonName(rawSender) || cleanText(rawSender).slice(0, 120);

    const senderRole = firstText(
      [
        ".msg-entity-lockup__entity-info",
        ".msg-thread__topcard-subtitle",
        '[class*="msg-entity-lockup"] [class*="subtitle"]',
        '[class*="msg-thread"] header p',
      ],
      threadRoot
    );

    let senderLinkedinUrl = "";
    const profileLink =
      threadRoot.querySelector('.msg-thread__link-to-profile[href*="/in/"]') ||
      threadRoot.querySelector('header a[href*="/in/"]') ||
      threadRoot.querySelector('a.msg-s-message-group__profile-link[href*="/in/"]') ||
      threadRoot.querySelector('a[href*="/in/"]');
    if (profileLink && !isNavOrWidgetElement(profileLink)) {
      senderLinkedinUrl = canonicalizeProfileUrl(
        profileLink.getAttribute("href") || ""
      );
    }

    const subject = firstText(
      [
        ".msg-s-message-group__subject",
        '[class*="inmail-subject"]',
        '[class*="msg-s-event"] [class*="subject"]',
        ".msg-thread__subject",
      ],
      threadRoot
    );

    // Collect visible message items from message list
    const msgList =
      threadRoot.querySelector(".msg-s-message-list") ||
      threadRoot.querySelector('[class*="msg-s-message-list"]') ||
      threadRoot;

    const eventNodes = Array.from(
      msgList.querySelectorAll(
        "li.msg-s-message-list__event, [class*='msg-s-event-listitem'], [class*='msg-s-message-group']"
      )
    ).filter((node) => {
      // Avoid double-reading nested event elements inside a parent already in the list
      const parentMatch = node.parentElement?.closest(
        "li.msg-s-message-list__event, [class*='msg-s-event-listitem'], [class*='msg-s-message-group']"
      );
      return !parentMatch;
    });

    const formattedLines = [];
    let lastAuthor = senderName || "Contact";
    let messageCount = 0;

    for (const node of eventNodes) {
      if (isNavOrWidgetElement(node)) continue;
      const authorRaw = firstText(
        [
          ".msg-s-message-group__name",
          ".msg-s-message-group__profile-link",
          '[class*="message-group__name"]',
        ],
        node
      );
      const author = cleanPersonName(authorRaw) || lastAuthor;
      if (author) lastAuthor = author;

      const timeTxt = firstText(
        [".msg-s-message-group__timestamp", "time", '[class*="timestamp"]'],
        node
      );

      const bodies = Array.from(
        node.querySelectorAll(
          ".msg-s-event-listitem__body, .msg-s-event__content p, [class*='msg-s-event-listitem__message-bubble'] p"
        )
      )
        .map((b) => visibleTextOf(b))
        .filter((t) => t.length > 0);

      let bodyText = bodies.join("\n").trim();
      if (!bodyText) {
        const clone = node.cloneNode(true);
        clone
          .querySelectorAll(
            "button, svg, .visually-hidden, .msg-s-message-group__meta, .msg-s-message-group__name, time, [class*='reaction']"
          )
          .forEach((el) => el.remove());
        bodyText = cleanText(clone.innerText || clone.textContent || "");
      }

      if (!bodyText || bodyText.length < 2) continue;
      messageCount += 1;
      const header = timeTxt ? `${author} (${timeTxt})` : author;
      formattedLines.push(`${header}:\n${bodyText}`);
    }

    let rawText = formattedLines.join("\n\n").trim();

    // Fallback for SDUI / alternate messaging markup (strip sidebar + composer)
    if (!rawText) {
      const clone = threadRoot.cloneNode(true);
      clone
        .querySelectorAll(
          `#${HOST_ID}, .msg-conversations-container, [class*="conversations-list"], form, textarea, [contenteditable="true"], button, svg, script, style, .visually-hidden, nav, aside`
        )
        .forEach((n) => n.remove());
      rawText = cleanText(clone.innerText || clone.textContent || "");
    }

    rawText = rawText.slice(0, 15000);
    if (!rawText && !senderName) return null;

    const threadMatch = location.pathname.match(/\/messaging\/thread\/([^/?#]+)/i);
    const threadSlug = threadMatch
      ? threadMatch[1].replace(/[^A-Za-z0-9_-]/g, "").slice(0, 36)
      : simpleHash(`${senderName}:${rawText.slice(0, 120)}`);

    const companyHint = extractCompanyHintFromText(senderRole, subject);

    return {
      id: `li-dm-${threadSlug}`,
      source: "linkedin_dm",
      senderName: senderName || "LinkedIn Contact",
      senderRole: senderRole || "",
      senderLinkedinUrl,
      subject: subject || (senderName ? `LinkedIn DM with ${senderName}` : ""),
      companyHint,
      url: location.href,
      rawText,
      capturedAt: new Date().toISOString(),
      messageCount,
    };
  }

  /**
   * Phase C: Opt-in extraction of visible recruiter / job / application notifications
   * on https://www.linkedin.com/notifications/
   */
  function extractJobNotifications() {
    if (!isNotificationsPage()) {
      return { capture: null, alertCount: 0, previewItems: [] };
    }

    const candidates = Array.from(
      document.querySelectorAll(
        'article.nt-card, .nt-card, [class*="nt-card"], main article, main section li'
      )
    ).filter((el) => {
      if (isNavOrWidgetElement(el)) return false;
      const parentCard = el.parentElement?.closest(
        'article.nt-card, .nt-card, [class*="nt-card"], main article'
      );
      return !parentCard;
    });

    const seenTexts = new Set();
    const matched = [];

    for (const card of candidates) {
      if (matched.length >= 25) break;
      const clone = card.cloneNode(true);
      clone
        .querySelectorAll("button, svg, script, style, .visually-hidden")
        .forEach((n) => n.remove());
      const txt = cleanText(clone.innerText || clone.textContent || "")
        .replace(/\n+/g, " ")
        .trim();
      if (txt.length < 18 || txt.length > 900) continue;
      if (!JOB_NOTIF_RE.test(txt)) continue;

      const dedupeKey = txt.toLowerCase().slice(0, 100);
      if (seenTexts.has(dedupeKey)) continue;
      seenTexts.add(dedupeKey);

      const linkEl = card.querySelector('a[href*="linkedin.com"], a[href^="/"]');
      let itemUrl = "";
      if (linkEl) {
        try {
          itemUrl = new URL(
            linkEl.getAttribute("href") || "",
            "https://www.linkedin.com"
          ).toString();
        } catch {
          itemUrl = "";
        }
      }

      matched.push({
        text: txt.slice(0, 420),
        url: itemUrl,
      });
    }

    if (matched.length === 0) {
      return { capture: null, alertCount: 0, previewItems: [] };
    }

    const rawText = matched
      .map((item) => (item.url ? `- ${item.text}\n  ${item.url}` : `- ${item.text}`))
      .join("\n\n")
      .slice(0, 15000);

    const dateTag = new Date().toISOString().slice(0, 10);
    const sig = simpleHash(matched.slice(0, 3).map((m) => m.text).join("|"));

    return {
      alertCount: matched.length,
      previewItems: matched.slice(0, 3),
      capture: {
        id: `li-notif-${dateTag}-${sig}`,
        source: "linkedin_notification",
        senderName: "LinkedIn Job Alerts",
        senderRole: `${matched.length} job & recruiter notification${
          matched.length === 1 ? "" : "s"
        }`,
        senderLinkedinUrl: "",
        subject: `LinkedIn Notifications (${matched.length} job/recruiter alert${
          matched.length === 1 ? "" : "s"
        })`,
        companyHint: "",
        url: location.href,
        rawText,
        capturedAt: new Date().toISOString(),
      },
    };
  }

  // One company can post the same title twice (say, once per city), so title and
  // company only decide when one of the two has no LinkedIn id.
  function isSameJob(a, b) {
    if (a.linkedinJobId && b.linkedinJobId) {
      return a.linkedinJobId === b.linkedinJobId;
    }
    return (
      a.company.toLowerCase() === b.company.toLowerCase() &&
      a.title.toLowerCase() === b.title.toLowerCase()
    );
  }

  function isJobSaved(job) {
    if (!job) return false;
    return savedJobsCache.some((s) => isSameJob(s, job));
  }

  function findSyncedMark(job) {
    if (!job) return null;
    const textKey = `txt:${job.company.trim().toLowerCase()}::${job.title
      .trim()
      .toLowerCase()}`;
    return (
      syncedJobsCache.find((m) =>
        job.linkedinJobId && m.key.startsWith("li:")
          ? m.key === `li:${job.linkedinJobId}`
          : m.textKey === textKey
      ) || null
    );
  }

  async function safeSendMessage(payload) {
    try {
      const owner = ownerId;
      const revision = ownerRevision;
      if (!owner && payload.type !== "GET_SAVED_JOBS") return { ok: false };
      const response = await chrome.runtime.sendMessage({ ...payload, ownerId: owner });
      return revision === ownerRevision ? response : { ok: false };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || "");
      if (/invalidated/i.test(msg)) {
        flashMessage("Extension updated — refresh this tab once.", "err");
      }
      return { ok: false, error: msg || "Extension communication failed." };
    }
  }

  async function refreshExtensionCaches() {
    const res = await safeSendMessage({ type: "GET_SAVED_JOBS" });
    if (res?.ok && res.ownerId) {
      ownerId = res.ownerId;
      if (Array.isArray(res.jobs)) savedJobsCache = res.jobs;
      if (Array.isArray(res.syncedJobs)) syncedJobsCache = res.syncedJobs;
      if (Array.isArray(res.inboxItems)) inboxCache = res.inboxItems;
      scanPage();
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

  function buildNetworkPillHtml(job) {
    if (!job) return "";
    const contacts = Array.isArray(job.contacts) ? job.contacts : [];
    const richContacts = contacts.filter((c) => Boolean(c.linkedinUrl));
    const connCount = Number(job.connectionsCount || 0);
    const alumCount = Number(job.alumniCount || 0);
    const summary = String(job.connectionsSummary || "").trim();
    if (
      contacts.length === 0 &&
      connCount <= 0 &&
      alumCount <= 0 &&
      !summary &&
      !job.hasShowAllButton
    ) {
      return "";
    }

    const statParts = [];
    if (richContacts.length > 0) {
      statParts.push(
        `${richContacts.length} contact${richContacts.length === 1 ? "" : "s"}`
      );
    } else if (summary) {
      statParts.push(summary);
    } else if (contacts.length > 0) {
      statParts.push(
        `${contacts.length} contact${contacts.length === 1 ? "" : "s"}`
      );
    }
    if (connCount > 0 && richContacts.length > 0 && connCount > richContacts.length) {
      statParts.push(`${connCount} here`);
    } else if (connCount > 0 && !summary && richContacts.length === 0) {
      statParts.push(
        `${connCount} connection${connCount === 1 ? "" : "s"} here`
      );
    } else if (alumCount > 0 && !/alumni/i.test(summary)) {
      statParts.push(`${alumCount} alumni`);
    }

    const previewSource = richContacts.length > 0 ? richContacts : contacts;
    const previewNames =
      richContacts.length > 0 || !summary
        ? previewSource
            .slice(0, 2)
            .map((c) => c.name)
            .filter(Boolean)
            .join(", ")
        : "";

    const showPullNamesBtn = Boolean(
      job.hasShowAllButton && richContacts.length === 0
    );

    return `
      <div class="network-pill" title="${escapeHtml(
        summary || statParts.join(" · ")
      )}">
        <div class="network-top">
          <span class="network-stat">\uD83D\uDC65 ${escapeHtml(
            statParts.join(" · ") || "Connections in your network"
          )}</span>
          ${
            showPullNamesBtn
              ? `<button class="pull-btn" id="ydy-pull-names" type="button" title="Opens LinkedIn's Show all list and saves full names & profile links">Pull names</button>`
              : ""
          }
        </div>
        ${
          previewNames
            ? `<span class="network-names">${escapeHtml(previewNames)}${
                previewSource.length > 2 ? ` +${previewSource.length - 2}` : ""
              }</span>`
            : showPullNamesBtn
            ? `<span class="network-names">Click Pull names (or Show all) to capture full profiles</span>`
            : ""
        }
      </div>
    `;
  }

  function renderWidget() {
    if (!ownerId || !isSupportedLinkedInPage()) {
      removeHost();
      return;
    }
    ensureHost();
    if (!shadowRoot) return;

    const onSavedList = isSavedJobsListPage();
    const onMessaging = isMessagingPage();
    const onNotifications = isNotificationsPage();
    const onInboxSurface = onMessaging || onNotifications;

    const job = currentJob;
    const inYouDoYou = Boolean(findSyncedMark(job));
    const alreadySaved = inYouDoYou || isJobSaved(job);
    const pendingJobsCount = savedJobsCache.filter(
      (j) => !j.evaluatedWorkspaceId
    ).length;
    const pendingInboxCount = inboxCache.filter((i) => !i.processed).length;
    const badgeCount = onInboxSurface ? pendingInboxCount : pendingJobsCount;

    const styles = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
        button { transition: transform 130ms cubic-bezier(0.23, 1, 0.32, 1), background-color 150ms ease, border-color 150ms ease, filter 150ms ease; }
        button:active { transform: scale(0.97); }
        .pill {
          background: linear-gradient(165deg, rgba(10, 17, 36, 0.84) 0%, rgba(5, 9, 22, 0.90) 100%);
          color: #f8fafc;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 22px;
          box-shadow:
            0 24px 56px -14px rgba(2, 6, 23, 0.78),
            0 0 0 1px rgba(56, 189, 248, 0.18),
            inset 0 1px 0 rgba(255, 255, 255, 0.24);
          backdrop-filter: blur(28px) saturate(190%);
          -webkit-backdrop-filter: blur(28px) saturate(190%);
          width: 336px;
          overflow: hidden;
        }
        .mini {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          background: linear-gradient(165deg, rgba(10, 17, 36, 0.86) 0%, rgba(5, 9, 22, 0.92) 100%);
          color: #f8fafc;
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 999px;
          padding: 7px 14px 7px 8px;
          font-size: 12px;
          font-weight: 650;
          cursor: pointer;
          box-shadow:
            0 16px 38px -10px rgba(2, 6, 23, 0.76),
            0 0 0 1px rgba(56, 189, 248, 0.22),
            inset 0 1px 0 rgba(255, 255, 255, 0.26);
          backdrop-filter: blur(26px) saturate(190%);
          -webkit-backdrop-filter: blur(26px) saturate(190%);
        }
        .mini:hover { border-color: rgba(125, 211, 252, 0.45); }
        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 11px 13px 9px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.09);
          background: radial-gradient(circle at top left, rgba(37, 99, 235, 0.22), transparent 65%);
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 8px;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
          font-size: 12.5px;
          font-weight: 700;
          letter-spacing: -0.02em;
        }
        .logo {
          width: 24px;
          height: 24px;
          border-radius: 8px;
          background: linear-gradient(145deg, #2563EB 0%, #4F46E5 55%, #06B6D4 100%);
          box-shadow:
            0 4px 12px -2px rgba(37, 99, 235, 0.55),
            inset 0 1px 0.5px rgba(255, 255, 255, 0.5);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: -0.02em;
          color: #fff;
        }
        .head-actions { display: flex; align-items: center; gap: 6px; }
        .queue-btn {
          border: 1px solid rgba(45, 212, 191, 0.38);
          background: rgba(15, 118, 110, 0.24);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
          color: #99f6e4;
          border-radius: 999px;
          padding: 3px 9px;
          font-size: 10px;
          font-weight: 650;
          cursor: pointer;
        }
        .queue-btn:hover { background: rgba(15, 118, 110, 0.42); }
        .icon-btn {
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: rgba(255, 255, 255, 0.07);
          color: #cbd5e1;
          width: 24px;
          height: 24px;
          border-radius: 999px;
          font-size: 14px;
          line-height: 1;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .icon-btn:hover { background: rgba(255, 255, 255, 0.16); color: #fff; }
        .body { padding: 11px 13px 13px; }
        .title {
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
          font-size: 13.5px;
          font-weight: 700;
          letter-spacing: -0.015em;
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
        .network-pill {
          margin-top: 8px;
          display: flex;
          flex-direction: column;
          gap: 3px;
          border-radius: 12px;
          padding: 7px 9px;
          background: rgba(15, 118, 110, 0.22);
          border: 1px solid rgba(45, 212, 191, 0.34);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
          color: #5eead4;
          font-size: 10.5px;
          line-height: 1.3;
        }
        .network-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
        }
        .network-stat {
          font-weight: 700;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .pull-btn {
          flex-shrink: 0;
          border: 1px solid rgba(94, 234, 212, 0.55);
          background: rgba(15, 118, 110, 0.45);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
          color: #f0fdfa;
          border-radius: 999px;
          padding: 2px 8px;
          font-size: 9.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .pull-btn:hover {
          background: rgba(20, 184, 166, 0.65);
        }
        .network-names {
          color: #ccfbf1;
          font-size: 10px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .hint {
          margin-top: 4px;
          font-size: 11px;
          color: #94a3b8;
          line-height: 1.42;
        }
        .actions {
          margin-top: 11px;
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }
        .actions.single {
          grid-template-columns: 1fr;
        }
        .btn {
          border: none;
          border-radius: 999px;
          padding: 8px 12px;
          font-size: 11.5px;
          font-weight: 650;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
        }
        .btn-save {
          background: rgba(255, 255, 255, 0.08);
          color: #f8fafc;
          border: 1px solid rgba(255, 255, 255, 0.15);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
        }
        .btn-save:hover { background: rgba(255, 255, 255, 0.15); }
        .btn-saved {
          background: rgba(15, 118, 110, 0.26);
          color: #5eead4;
          border: 1px solid rgba(45, 212, 191, 0.42);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
        }
        .btn-eval {
          background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
          color: #ffffff;
          box-shadow:
            0 8px 20px -6px rgba(37, 99, 235, 0.72),
            inset 0 1px 0 rgba(255, 255, 255, 0.32);
        }
        .btn-eval:hover { filter: brightness(1.08); }
        .flash {
          margin-top: 9px;
          border-radius: 11px;
          padding: 6px 9px;
          font-size: 11px;
          font-weight: 600;
          background: rgba(15, 118, 110, 0.26);
          color: #99f6e4;
          border: 1px solid rgba(45, 212, 191, 0.34);
        }
        .flash.err {
          background: rgba(190, 18, 60, 0.26);
          color: #fecdd3;
          border-color: rgba(244, 63, 94, 0.42);
        }
      </style>
    `;

    if (minimized) {
      shadowRoot.innerHTML = `
        ${styles}
        <button class="mini" id="ydy-expand" title="Expand YouDoYou Sidekick">
          <span class="logo">YDY</span>
          <span>YouDoYou${badgeCount > 0 ? ` (${badgeCount})` : ""}</span>
        </button>
      `;
      shadowRoot.getElementById("ydy-expand")?.addEventListener("click", () => {
        minimized = false;
        renderWidget();
      });
      return;
    }

    let bodyHtml = "";
    if (onMessaging) {
      if (currentInboxCapture) {
        const chars = (currentInboxCapture.rawText || "").length;
        const metaLine = [
          currentInboxCapture.senderRole,
          currentInboxCapture.companyHint,
        ]
          .filter(Boolean)
          .join(" · ");
        bodyHtml = `
          <div class="title" title="${escapeHtml(currentInboxCapture.senderName)}">
            ${escapeHtml(currentInboxCapture.senderName)}
          </div>
          <div class="meta">
            ${
              metaLine
                ? `<strong>${escapeHtml(metaLine)}</strong>`
                : "Open LinkedIn DM / InMail thread"
            } · ${chars.toLocaleString()} chars
          </div>
          <div class="actions">
            <button class="btn btn-save" id="ydy-capture-dm">
              + Capture DM
            </button>
            <button class="btn btn-eval" id="ydy-send-inbox">
              Send to Inbox Agent →
            </button>
          </div>
        `;
      } else {
        bodyHtml = `
          <div class="title">LinkedIn Messaging</div>
          <div class="hint">Open any recruiter DM or InMail thread, then click below to capture it into YouDoYou Inbox Agent.</div>
          <div class="actions single">
            <button class="btn btn-save" id="ydy-rescan-inbox">Scan Open Thread</button>
          </div>
        `;
      }
    } else if (onNotifications) {
      bodyHtml = `
        <div class="title">LinkedIn Job Alerts (${currentNotifCount} visible)</div>
        <div class="hint">Opt-in capture — reads only visible job, recruiter, interview, and application notifications.</div>
        <div class="actions single">
          <button class="btn btn-eval" id="ydy-capture-notifs">
            Capture Job Alerts → Inbox Agent
          </button>
        </div>
      `;
    } else if (onSavedList) {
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
      const networkPillHtml = buildNetworkPillHtml(job);
      bodyHtml = `
        <div class="title" title="${escapeHtml(job.title)}">${escapeHtml(job.title)}</div>
        <div class="meta"><strong>${escapeHtml(job.company)}</strong> · ${escapeHtml(job.location)}</div>
        ${networkPillHtml}
        <div class="actions">
          <button class="btn ${alreadySaved ? "btn-saved" : "btn-save"}" id="ydy-save">
            ${inYouDoYou ? "✓ In YouDoYou" : alreadySaved ? "✓ Saved" : "+ Save Job"}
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

    const brandLabel = onInboxSurface ? "YouDoYou Inbox" : "YouDoYou Clipper";
    const queueBtnHtml = onInboxSurface
      ? pendingInboxCount > 0
        ? `<button class="queue-btn" id="ydy-open-inbox" title="Open captured DMs & alerts in YouDoYou Inbox Agent">${pendingInboxCount} inbox ↗</button>`
        : ""
      : pendingJobsCount > 0
      ? `<button class="queue-btn" id="ydy-open-queue" title="Open saved LinkedIn jobs in YouDoYou">${pendingJobsCount} saved ↗</button>`
      : "";

    shadowRoot.innerHTML = `
      ${styles}
      <div class="pill">
        <div class="head">
          <div class="brand">
            <span class="logo">YDY</span>
            <span>${brandLabel}</span>
          </div>
          <div class="head-actions">
            ${queueBtnHtml}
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

    shadowRoot.getElementById("ydy-open-inbox")?.addEventListener("click", () => {
      void safeSendMessage({ type: "OPEN_INBOX_AGENT" });
    });

    // Messaging & Notifications handlers
    shadowRoot.getElementById("ydy-rescan-inbox")?.addEventListener("click", () => {
      currentInboxCapture = extractCurrentMessagingThread();
      if (!currentInboxCapture) {
        flashMessage("Open a conversation thread on the left first.", "err");
      } else {
        renderWidget();
        flashMessage(`Ready to capture thread with ${currentInboxCapture.senderName}.`);
      }
    });

    shadowRoot
      .getElementById("ydy-capture-dm")
      ?.addEventListener("click", async () => {
        const fresh = extractCurrentMessagingThread() || currentInboxCapture;
        if (!fresh || !fresh.rawText) {
          flashMessage("No visible messages in this thread yet.", "err");
          return;
        }
        currentInboxCapture = fresh;
        const res = await safeSendMessage({
          type: "SAVE_INBOX_CAPTURE",
          item: fresh,
        });
        if (res?.ok) {
          inboxCache = res.inboxItems || inboxCache;
          flashMessage(`Captured DM from ${fresh.senderName} → Inbox Agent!`);
        } else {
          flashMessage(res?.error || "Could not capture DM.", "err");
        }
      });

    shadowRoot
      .getElementById("ydy-send-inbox")
      ?.addEventListener("click", async () => {
        const fresh = extractCurrentMessagingThread() || currentInboxCapture;
        if (!fresh || !fresh.rawText) {
          flashMessage("No visible messages in this thread yet.", "err");
          return;
        }
        currentInboxCapture = fresh;
        const res = await safeSendMessage({
          type: "SAVE_INBOX_AND_OPEN",
          item: fresh,
        });
        if (res?.ok) {
          inboxCache = res.inboxItems || inboxCache;
          flashMessage("Sent thread to YouDoYou Inbox Agent!");
        } else {
          flashMessage(res?.error || "Could not open Inbox Agent.", "err");
        }
      });

    shadowRoot
      .getElementById("ydy-capture-notifs")
      ?.addEventListener("click", async () => {
        const { capture, alertCount } = extractJobNotifications();
        currentNotifCount = alertCount;
        currentInboxCapture = capture;
        if (!capture || alertCount === 0) {
          flashMessage(
            "No job or recruiter notifications visible yet — scroll down or refresh.",
            "err"
          );
          return;
        }
        const res = await safeSendMessage({
          type: "SAVE_INBOX_AND_OPEN",
          item: capture,
        });
        if (res?.ok) {
          inboxCache = res.inboxItems || inboxCache;
          flashMessage(
            `Sent ${alertCount} job alert${alertCount === 1 ? "" : "s"} to Inbox Agent!`
          );
        } else {
          flashMessage(res?.error || "Could not capture notifications.", "err");
        }
      });

    // Jobs handlers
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

    shadowRoot.getElementById("ydy-pull-names")?.addEventListener("click", async () => {
      const aboutHeading = findAboutTheJobHeading();
      const detailRoot = findDetailPaneRoot(aboutHeading);
      const showAllBtn = findShowAllNetworkButton(detailRoot);
      if (!showAllBtn) {
        flashMessage("Scroll to 'People you can reach out to' and click Show all.", "err");
        return;
      }

      flashMessage("Opening LinkedIn network list...");
      try {
        showAllBtn.click();
      } catch {
        flashMessage("Click LinkedIn's 'Show all' button directly to capture names.", "err");
        return;
      }

      const companyForModal = currentJob?.company || "";
      let captured = [];
      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise((r) => setTimeout(r, 200));
        captured = extractContactsFromOpenNetworkModal(companyForModal);
        if (captured.length > 0) break;
      }

      const enriched = extractLinkedInJob(false, true);
      if (enriched && enriched.contacts && enriched.contacts.length > 0) {
        currentJob = enriched;
        lastJobKey = "";
        const res = await safeSendMessage({ type: "SAVE_JOB", job: enriched });
        if (res?.ok) {
          savedJobsCache = res.jobs || savedJobsCache;
        }
        const richCount = enriched.contacts.filter((c) => Boolean(c.linkedinUrl)).length;
        const count = richCount || enriched.contacts.length;
        flashMessage(
          `Saved ${count} inside contact${count === 1 ? "" : "s"} at ${enriched.company}!`
        );
      } else {
        flashMessage(
          "Opened list — scroll it once and we'll auto-capture visible contacts."
        );
      }
    });

    shadowRoot.getElementById("ydy-save")?.addEventListener("click", async () => {
      const fresh = extractLinkedInJob(true, true) || currentJob;
      if (!fresh) {
        flashMessage("Select a LinkedIn job first.", "err");
        return;
      }
      await new Promise((r) => setTimeout(r, 200));
      const finalJob = extractLinkedInJob(false, true) || fresh;
      currentJob = finalJob;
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
      await new Promise((r) => setTimeout(r, 200));
      const finalJob = extractLinkedInJob(false, true) || fresh;
      currentJob = finalJob;
      const res = await safeSendMessage({ type: "SAVE_AND_OPEN", job: finalJob });
      if (res?.ok) {
        savedJobsCache = res.jobs || savedJobsCache;
        flashMessage("Sent to YouDoYou Studio!");
      } else {
        flashMessage(res?.error || "Could not open YouDoYou.", "err");
      }
    });
  }

  let lastAutoEnrichedKey = "";

  function scanPage() {
    if (!ownerId || !isSupportedLinkedInPage()) {
      if (currentJob || savedPageJobs.length > 0 || currentInboxCapture) {
        currentJob = null;
        savedPageJobs = [];
        currentInboxCapture = null;
        currentNotifCount = 0;
        lastJobKey = "";
      }
      removeHost();
      return;
    }

    if (isMessagingPage()) {
      const thread = extractCurrentMessagingThread();
      const nextKey = thread
        ? `dm::${thread.id}::${thread.senderName}::${thread.rawText.length}`
        : "dm::none";
      if (nextKey !== lastJobKey || !shadowRoot) {
        currentInboxCapture = thread;
        currentJob = null;
        savedPageJobs = [];
        lastJobKey = nextKey;
        renderWidget();
      }
      return;
    }

    if (isNotificationsPage()) {
      const { capture, alertCount } = extractJobNotifications();
      const nextKey = `notif::${alertCount}::${capture?.id || "none"}`;
      if (nextKey !== lastJobKey || !shadowRoot) {
        currentInboxCapture = capture;
        currentNotifCount = alertCount;
        currentJob = null;
        savedPageJobs = [];
        lastJobKey = nextKey;
        renderWidget();
      }
      return;
    }

    if (isSavedJobsListPage()) {
      const list = extractSavedJobsList();
      const nextKey = `saved-list::${list.length}`;
      if (nextKey !== lastJobKey || !shadowRoot) {
        savedPageJobs = list;
        currentJob = null;
        currentInboxCapture = null;
        lastJobKey = nextKey;
        renderWidget();
      }
      return;
    }

    const extracted = extractLinkedInJob(false, false);
    const richCount = extracted?.contacts
      ? extracted.contacts.filter((c) => Boolean(c.linkedinUrl)).length
      : 0;
    const nextKey = extracted
      ? `${extracted.linkedinJobId}::${extracted.title}::${extracted.company}::${
          extracted.rawText.length > 100 ? "full" : "short"
        }::c${extracted.contacts?.length || 0}::r${richCount}::n${
          extracted.connectionsCount || 0
        }::a${extracted.alumniCount || 0}::s${
          extracted.connectionsSummary || ""
        }::sa${extracted.hasShowAllButton ? 1 : 0}`
      : "none";

    if (nextKey !== lastJobKey || !shadowRoot) {
      currentJob = extracted;
      currentInboxCapture = null;
      lastJobKey = nextKey;
      renderWidget();

      // If this job is already saved and we just captured richer contacts (e.g. user clicked LinkedIn's "Show all"),
      // automatically merge them into the saved job and push live to YouDoYou!
      // A job that already moved to YouDoYou only gets this right after the save, so
      // looking at it again days later never puts it back in the queue.
      const syncedMark = findSyncedMark(extracted);
      const justSynced =
        Boolean(syncedMark) &&
        Date.now() - (syncedMark.at || 0) < ENRICH_AFTER_SYNC_MS;
      if (extracted && (isJobSaved(extracted) || justSynced)) {
        const savedMatch = savedJobsCache.find((j) => isSameJob(j, extracted));
        const savedRichCount = Array.isArray(savedMatch?.contacts)
          ? savedMatch.contacts.filter((c) => Boolean(c.linkedinUrl)).length
          : syncedMark?.contacts || 0;
        const savedSummary = String(
          savedMatch?.connectionsSummary || (syncedMark?.hasSummary ? "synced" : "")
        );
        const hasNewNetworkData =
          richCount > savedRichCount ||
          (!savedSummary && Boolean(extracted.connectionsSummary));
        const enrichKey = `${extracted.linkedinJobId || extracted.id}::r${richCount}::s${
          extracted.connectionsSummary || ""
        }`;

        if (hasNewNetworkData && enrichKey !== lastAutoEnrichedKey) {
          lastAutoEnrichedKey = enrichKey;
          void safeSendMessage({ type: "SAVE_JOB", job: extracted }).then(
            (res) => {
              if (res?.ok) {
                savedJobsCache = res.jobs || savedJobsCache;
                if (richCount > savedRichCount) {
                  flashMessage(
                    `Added ${richCount} inside contact${
                      richCount === 1 ? "" : "s"
                    } to ${extracted.company}!`
                  );
                }
              }
            }
          );
        }
      }
    }
  }

  // Auto-mirror clicks on LinkedIn's native "Save" button straight into YouDoYou!
  document.addEventListener(
    "click",
    (event) => {
      if (!ownerId || !isJobsPage() || isSavedJobsListPage()) return;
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

      const owner = ownerId;
      setTimeout(async () => {
        if (owner !== ownerId) return;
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

  // Respond to popup asking for current LinkedIn job, saved list, or inbox capture
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!ownerId) {
      sendResponse({ ok: false, error: "Connect Studio first." });
      return false;
    }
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

    if (msg?.type === "EXTRACT_CURRENT_INBOX") {
      if (isMessagingPage()) {
        const capture = extractCurrentMessagingThread();
        currentInboxCapture = capture;
        sendResponse({
          ok: Boolean(capture),
          mode: "messaging",
          capture,
          isInboxPage: true,
        });
        return true;
      }
      if (isNotificationsPage()) {
        const { capture, alertCount, previewItems } = extractJobNotifications();
        currentInboxCapture = capture;
        currentNotifCount = alertCount;
        sendResponse({
          ok: Boolean(capture),
          mode: "notifications",
          capture,
          alertCount,
          previewItems,
          isInboxPage: true,
        });
        return true;
      }
      sendResponse({
        ok: false,
        mode: "none",
        capture: null,
        isInboxPage: false,
      });
      return true;
    }

    return false;
  });

  // Keep pill counts & "Saved" state in sync across tabs via chrome.storage.onChanged
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.ydy_owner_id) {
      ownerRevision++;
      ownerId = null;
      savedJobsCache = [];
      syncedJobsCache = [];
      inboxCache = [];
      currentInboxCapture = null;
      currentJob = null;
      savedPageJobs = [];
      currentNotifCount = 0;
      statusFlash = null;
      lastJobKey = lastAutoEnrichedKey = "";
      removeHost();
      if (changes.ydy_owner_id.newValue) void refreshExtensionCaches();
      return;
    }
    if (!ownerId) return;
    let shouldRender = false;
    if (changes.ydy_saved_jobs) {
      savedJobsCache = Array.isArray(changes.ydy_saved_jobs.newValue)
        ? changes.ydy_saved_jobs.newValue
        : [];
      shouldRender = true;
    }
    if (changes.ydy_synced_jobs) {
      syncedJobsCache = Array.isArray(changes.ydy_synced_jobs.newValue)
        ? changes.ydy_synced_jobs.newValue
        : [];
      shouldRender = true;
    }
    if (changes.ydy_inbox_captures) {
      inboxCache = Array.isArray(changes.ydy_inbox_captures.newValue)
        ? changes.ydy_inbox_captures.newValue
        : [];
      shouldRender = true;
    }
    if (shouldRender) renderWidget();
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

  void refreshExtensionCaches();
  scheduleScan();
})();
