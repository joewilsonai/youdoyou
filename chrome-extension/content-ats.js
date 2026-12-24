(() => {
  const VERSION = "2.0.1";
  if (window.__YOUDOYOU_ATS_SIDEKICK_VERSION__ === VERSION) return;

  function isDisallowedHost() {
    const host = String(location.host || "").toLowerCase();
    const hostname = String(location.hostname || "").toLowerCase();
    if (
      hostname === "youdoyou.joewilson.ai" ||
      hostname.endsWith(".youdoyou.joewilson.ai")
    ) {
      return true;
    }
    if (host === "localhost:3000" || host === "127.0.0.1:3000") {
      return true;
    }
    if (hostname === "linkedin.com" || hostname.endsWith(".linkedin.com")) {
      return true;
    }
    return false;
  }

  if (isDisallowedHost()) return;
  window.__YOUDOYOU_ATS_SIDEKICK_VERSION__ = VERSION;

  const STORAGE_KEY = "ydy_apply_packet";
  const HOST_ID = "youdoyou-ats-sidekick-host";

  // Remove any stale widget left behind by an earlier version of the extension
  document.getElementById(HOST_ID)?.remove();

  // Strictly allowed <input> types (never password, hidden, file, submit, button, search, etc.)
  const ALLOWED_INPUT_TYPES = new Set(["", "text", "email", "tel", "url"]);

  // Absolute Zero-Submit safety guard (we never click/submit anything, and also skip submit-like controls)
  const FORBIDDEN_SUBMIT_TEXT_RE =
    /\b(submit|apply|send[\s_-]?application|next|continue|finish)\b/i;

  // Strict privacy, EEO, demographic, work authorization, background & compensation exclusion
  const SENSITIVE_FIELD_RE =
    /password|passcode|one[\s_-]?time[\s_-]?code|captcha|\bssn\b|social[\s_-]?security|\btax[\s_-]?id\b|birth|\bdob\b|gender|pronoun|\brace\b|racial|ethnic|hispanic|latino|latinx|veteran|disab|\beeo\b|equal[\s_-]?employment|voluntary[\s_-]?self|self[\s_-]?identif|demographic|work[\s_-]?auth|authorization|\bauthorized\b|sponsorship|\bvisa\b|citizen|immigration|convict|felon|criminal[\s_-]?history|salary|compensation|desired[\s_-]?pay|expected[\s_-]?pay|pay[\s_-]?expectation|hourly[\s_-]?rate|target[\s_-]?comp|credit[\s_-]?card|bank[\s_-]?account|routing[\s_-]?number/i;

  const SENSITIVE_AUTOCOMPLETE_RE =
    /password|bday|sex|cc-|one-time-code/i;

  const SENSITIVE_FIELDSET_LEGEND_RE =
    /\beeo\b|equal[\s_-]?employment|voluntary[\s_-]?self|self[\s_-]?identif|demographic|work[\s_-]?authorization|veteran|disability|race|ethnicity|gender/i;

  // Prevent filling the candidate's own info into third-party contact fields
  const THIRD_PARTY_FIELD_RE =
    /\b(referr(?:er|al)|who referred you|emergency[\s_-]?contact|supervisor|reference[\s_-]?(?:name|email|phone|contact|\d)|spouse|guardian)\b/i;

  // Field classifiers
  const RE_MIDDLE_NAME = /middle[\s_-]?name|\bmname\b|middle[\s_-]?initial/i;
  const RE_FIRST_NAME = /first[\s_-]?name|given[\s_-]?name|\bfname\b/i;
  const RE_LAST_NAME = /last[\s_-]?name|family[\s_-]?name|surname|\blname\b/i;
  const RE_FULL_NAME_EXPLICIT =
    /\bfull[\s_-]?name\b|\blegal[\s_-]?name\b|\byour[\s_-]?name\b/i;
  const RE_NON_PERSON_NAME =
    /\b(company|employer|organization|org|school|university|college|institution|user|file|project|business|preferred|middle|nick|display|account|team|department)\b/i;

  const RE_EMAIL = /\bemail\b|e-mail/i;
  const RE_PHONE = /\bphone\b|mobile|telephone|\bcell\b/i;
  const RE_PHONE_SUBFIELD =
    /\b(ext|extension|country[\s_-]?code|area[\s_-]?code|dial[\s_-]?code)\b/i;

  const RE_LINKEDIN = /linkedin|linked\s+in/i;
  const RE_GITHUB = /github|git\s+hub/i;
  const RE_WEBSITE =
    /portfolio|website|personal[\s_-]?site|personal[\s_-]?url|other[\s_-]?website|web[\s_-]?url|homepage/i;
  const RE_WEBSITE_EXCLUDE =
    /\b(twitter|dribbble|behance|facebook|instagram|tiktok|youtube|stackoverflow|stack overflow|angellist|wellfound|kaggle|medium|substack|company[\s_-]?website|employer[\s_-]?website)\b/i;

  const RE_LOCATION =
    /\blocation\b|\bcity\b|current[\s_-]?city|where are you located|mailing[\s_-]?address/i;
  const RE_LOCATION_EXCLUDE =
    /\b(street|address[\s_-]?line|apt|apartment|suite|zip|postal|post[\s_-]?code|relocat|willing to relocate)\b/i;
  const RE_LOCATION_EXACT_SKIP =
    /^(country|state|province|region|county|zip|zip code|postal code)$/i;

  const RE_CURRENT_COMPANY =
    /current[\s_-]?company|current[\s_-]?employer|most[\s_-]?recent[\s_-]?employer|most[\s_-]?recent[\s_-]?company|\borganization\b/i;
  const RE_CURRENT_ROLE =
    /current[\s_-]?title|current[\s_-]?role|current[\s_-]?job[\s_-]?title|most[\s_-]?recent[\s_-]?title|most[\s_-]?recent[\s_-]?role/i;

  const RE_COVER_NOTE =
    /cover[\s_-]?letter|cover[\s_-]?note|why do you want|why are you interested|additional[\s_-]?information|tell us about yourself|anything else|message to (?:the )?hiring (?:manager|team)|note to (?:the )?hiring (?:manager|team)/i;

  const FRIENDLY_LABELS = {
    firstName: "First Name",
    lastName: "Last Name",
    fullName: "Full Name",
    email: "Email",
    phone: "Phone",
    linkedin: "LinkedIn",
    github: "GitHub",
    website: "Website",
    location: "Location",
    currentCompany: "Current Company",
    currentRole: "Current Role",
    coverNote: "Cover Note",
    customQuestion: "Application Question",
  };

  const STOPWORDS = new Set([
    "a",
    "an",
    "the",
    "and",
    "or",
    "but",
    "in",
    "on",
    "at",
    "to",
    "for",
    "of",
    "with",
    "by",
    "from",
    "as",
    "is",
    "am",
    "are",
    "was",
    "were",
    "be",
    "been",
    "being",
    "have",
    "has",
    "had",
    "do",
    "does",
    "did",
    "will",
    "would",
    "shall",
    "should",
    "can",
    "could",
    "may",
    "might",
    "must",
    "that",
    "this",
    "these",
    "those",
    "it",
    "its",
    "we",
    "us",
    "our",
    "you",
    "your",
    "yours",
    "they",
    "them",
    "their",
    "me",
    "my",
    "he",
    "she",
    "his",
    "her",
    "if",
    "than",
    "then",
    "so",
    "no",
    "not",
    "yes",
    "any",
    "all",
    "some",
    "such",
    "into",
    "out",
    "up",
    "down",
    "over",
    "under",
    "about",
    "above",
    "below",
    "between",
    "through",
    "during",
    "before",
    "after",
    "please",
    "optional",
    "required",
  ]);

  let applyPacket = null;
  let shadowRoot = null;
  let minimized = false;
  let dismissedByUser = false;
  let forceMounted = false;
  let qaExpanded = false;
  let statusFlash = null;
  let flashTimer = null;
  let lastFilledCount = 0;
  let scanTimer = null;

  const highlightTimers = new WeakMap();
  const originalStyles = new WeakMap();

  function cleanText(str, maxLen = 0) {
    let text = String(str || "")
      .replace(/\u00A0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (maxLen > 0 && text.length > maxLen) {
      text = text.slice(0, maxLen).trim();
    }
    return text;
  }

  function cleanLabelText(str) {
    return cleanText(str, 140)
      .replace(/\s*[*✱]+\s*$/g, "")
      .replace(/\s*\((?:required|optional)\)\s*$/i, "")
      .replace(/\s*:\s*$/g, "")
      .trim();
  }

  function toSpacedLower(str) {
    return String(str || "")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .replace(/[_./\\[\]()-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function buildCombinedText(parts) {
    const joined = parts.filter(Boolean).join(" ");
    const raw = cleanText(joined).toLowerCase();
    const spaced = toSpacedLower(joined);
    return spaced && spaced !== raw ? `${raw} ${spaced}` : raw;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function escapeSelectorAttr(value) {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      return CSS.escape(value);
    }
    return String(value).replace(/["\\]/g, "\\$&");
  }

  function normalizeApplyPacket(raw) {
    if (!raw || typeof raw !== "object") return null;

    const str = (v) => (typeof v === "string" ? v.trim() : "");
    const rawQuestions = Array.isArray(raw.applicationQuestions)
      ? raw.applicationQuestions
      : [];
    const applicationQuestions = rawQuestions
      .map((item) => ({
        question: str(item?.question),
        answer: str(item?.answer),
      }))
      .filter((item) => item.question && item.answer);

    const normalized = {
      workspaceId: str(raw.workspaceId),
      company: str(raw.company),
      title: str(raw.title),
      directApplyUrl: str(raw.directApplyUrl),
      resumeFilename: str(raw.resumeFilename),
      fullName: str(raw.fullName),
      firstName: str(raw.firstName),
      lastName: str(raw.lastName),
      email: str(raw.email),
      phone: str(raw.phone),
      location: str(raw.location),
      linkedin: str(raw.linkedin),
      github: str(raw.github),
      website: str(raw.website),
      currentRole: str(raw.currentRole),
      currentCompany: str(raw.currentCompany),
      summary: str(raw.summary),
      coverNote: str(raw.coverNote),
      outreachMessage: str(raw.outreachMessage),
      applicationQuestions,
      updatedAt: raw.updatedAt || null,
    };

    const hasContent = Boolean(
      normalized.company ||
        normalized.title ||
        normalized.fullName ||
        normalized.firstName ||
        normalized.email ||
        normalized.resumeFilename ||
        normalized.coverNote ||
        normalized.outreachMessage ||
        normalized.applicationQuestions.length > 0
    );

    return hasContent ? normalized : null;
  }

  function formatResumeFilename(filename) {
    const clean = cleanText(filename);
    if (!clean) return "";
    return clean.toLowerCase().endsWith(".pdf") ? clean : `${clean}.pdf`;
  }

  function splitFullName(fullName) {
    const parts = cleanText(fullName).split(" ").filter(Boolean);
    if (parts.length === 0) return { firstName: "", lastName: "" };
    if (parts.length === 1) return { firstName: parts[0], lastName: "" };
    return {
      firstName: parts[0],
      lastName: parts.slice(1).join(" "),
    };
  }

  function resolvePacketValue(packet, fieldType) {
    if (!packet) return "";
    switch (fieldType) {
      case "firstName":
        return packet.firstName || splitFullName(packet.fullName).firstName;
      case "lastName":
        return packet.lastName || splitFullName(packet.fullName).lastName;
      case "fullName":
        return (
          packet.fullName ||
          [packet.firstName, packet.lastName].filter(Boolean).join(" ").trim()
        );
      case "email":
        return packet.email;
      case "phone":
        return packet.phone;
      case "linkedin":
        return packet.linkedin;
      case "github":
        return packet.github;
      case "website":
        return packet.website;
      case "location":
        return packet.location;
      case "currentCompany":
        return packet.currentCompany;
      case "currentRole":
        return packet.currentRole;
      case "coverNote":
        return packet.coverNote;
      default:
        return "";
    }
  }

  function tokenizeMeaningful(text) {
    const words = toSpacedLower(text)
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok));
    return new Set(words);
  }

  function matchCustomQuestion(fieldQuestionText, packet) {
    if (!fieldQuestionText || !packet?.applicationQuestions?.length) {
      return null;
    }
    const fieldTokens = tokenizeMeaningful(fieldQuestionText);
    if (fieldTokens.size < 2) return null;

    let best = null;
    for (const qa of packet.applicationQuestions) {
      if (!qa?.question || !qa?.answer) continue;
      const qTokens = tokenizeMeaningful(qa.question);
      if (qTokens.size < 2) continue;

      let shared = 0;
      for (const tok of fieldTokens) {
        if (qTokens.has(tok)) shared += 1;
      }
      if (shared < 2) continue;

      const unionSize = fieldTokens.size + qTokens.size - shared;
      const jaccard = unionSize > 0 ? shared / unionSize : 0;
      const minSize = Math.min(fieldTokens.size, qTokens.size);
      const overlap = minSize > 0 ? shared / minSize : 0;

      const passesThreshold =
        jaccard >= 0.45 || (overlap >= 0.65 && shared >= 3);
      if (!passesThreshold) continue;

      const score = jaccard + overlap * 0.5;
      if (!best || score > best.score) {
        best = {
          question: qa.question,
          answer: qa.answer,
          score,
          jaccard,
          overlap,
          shared,
        };
      }
    }

    return best;
  }

  function isInsideOwnWidget(el) {
    if (!el) return false;
    if (typeof el.closest === "function" && el.closest(`#${HOST_ID}`)) {
      return true;
    }
    if (typeof el.getRootNode === "function") {
      const root = el.getRootNode();
      if (root && root.host && root.host.id === HOST_ID) {
        return true;
      }
    }
    return false;
  }

  function isSubmitOrActionElement(el) {
    if (!el) return true;
    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "BUTTON" || tag === "A") return true;
    if (tag !== "INPUT" && tag !== "TEXTAREA") return true;

    const role = String(el.getAttribute?.("role") || "").toLowerCase();
    if (role === "button" || role === "link" || role === "submit") {
      return true;
    }

    if (tag === "INPUT") {
      const type = String(el.getAttribute?.("type") || el.type || "")
        .trim()
        .toLowerCase();
      if (
        type === "submit" ||
        type === "button" ||
        type === "image" ||
        type === "reset"
      ) {
        return true;
      }
      if (!ALLOWED_INPUT_TYPES.has(type)) {
        return true;
      }
    }

    const ariaLabel = cleanText(el.getAttribute?.("aria-label") || "");
    if (
      (role === "button" || tag === "BUTTON") &&
      FORBIDDEN_SUBMIT_TEXT_RE.test(ariaLabel)
    ) {
      return true;
    }

    return false;
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (el.getAttribute?.("aria-hidden") === "true") return false;

    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "INPUT") {
      const type = String(el.getAttribute?.("type") || el.type || "")
        .trim()
        .toLowerCase();
      if (type === "hidden") return false;
    }

    if (el.offsetParent === null) {
      return false;
    }

    if (typeof window.getComputedStyle === "function") {
      try {
        const style = window.getComputedStyle(el);
        if (
          style &&
          (style.display === "none" ||
            style.visibility === "hidden" ||
            style.opacity === "0")
        ) {
          return false;
        }
      } catch {
        // Ignore cross-realm style errors
      }
    }

    if (typeof el.getBoundingClientRect === "function") {
      try {
        const rect = el.getBoundingClientRect();
        if (rect && rect.width === 0 && rect.height === 0) {
          return false;
        }
      } catch {
        // Ignore rect errors
      }
    }

    return true;
  }

  function extractLabelNodeText(node) {
    if (!node) return "";
    if (typeof node.cloneNode === "function") {
      try {
        const clone = node.cloneNode(true);
        if (typeof clone.querySelectorAll === "function") {
          clone
            .querySelectorAll("input, textarea, select, option, script, style")
            .forEach((n) => n.remove());
        }
        return cleanText(clone.textContent || "", 140);
      } catch {
        // Fall back to raw textContent
      }
    }
    return cleanText(node.textContent || "", 140);
  }

  function getPrecedingLabelSiblingText(el) {
    const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "BR", "HR", "NOSCRIPT"]);
    const isLabelCandidate = (node) => {
      if (!node) return false;
      const tag = String(node.tagName || "").toUpperCase();
      if (SKIP_TAGS.has(tag)) return false;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return false;
      }
      if (
        typeof node.querySelector === "function" &&
        node.querySelector("input, textarea, select")
      ) {
        return false;
      }
      const txt = cleanText(node.textContent || "", 140);
      return txt.length >= 1 && txt.length <= 140;
    };

    let prev = el.previousElementSibling;
    let steps = 0;
    while (prev && steps < 3) {
      if (isLabelCandidate(prev)) {
        return cleanText(prev.textContent || "", 140);
      }
      prev = prev.previousElementSibling;
      steps += 1;
    }

    // Common React / Workday / Ashby pattern: <div class="label">...</div><div><input /></div>
    const parent = el.parentElement;
    if (parent && parent.previousElementSibling) {
      const parentPrev = parent.previousElementSibling;
      if (isLabelCandidate(parentPrev)) {
        return cleanText(parentPrev.textContent || "", 140);
      }
    }

    return "";
  }

  function getFieldContext(el) {
    const id = String(el.getAttribute?.("id") || el.id || "").trim();
    const name = String(el.getAttribute?.("name") || el.name || "").trim();
    const placeholder = cleanText(
      el.getAttribute?.("placeholder") || el.placeholder || "",
      140
    );
    const ariaLabel = cleanText(el.getAttribute?.("aria-label") || "", 140);
    const autocomplete = cleanText(
      el.getAttribute?.("autocomplete") || "",
      64
    ).toLowerCase();

    let labelForText = "";
    if (id) {
      const root =
        typeof el.getRootNode === "function" ? el.getRootNode() : document;
      const lookupRoot =
        root && typeof root.querySelector === "function" ? root : document;
      try {
        const labelEl = lookupRoot.querySelector(
          `label[for="${escapeSelectorAttr(id)}"]`
        );
        if (labelEl) {
          labelForText = extractLabelNodeText(labelEl);
        }
      } catch {
        // Ignore selector errors
      }
    }

    if (!labelForText && el.labels && el.labels.length > 0) {
      labelForText = extractLabelNodeText(el.labels[0]);
    }

    let closestLabelText = "";
    if (typeof el.closest === "function") {
      const closestLabel = el.closest("label");
      if (closestLabel) {
        closestLabelText = extractLabelNodeText(closestLabel);
      }
    }

    let ariaLabelledByText = "";
    const labelledBy = cleanText(el.getAttribute?.("aria-labelledby") || "");
    if (labelledBy) {
      const root =
        typeof el.getRootNode === "function" ? el.getRootNode() : document;
      const parts = labelledBy
        .split(/\s+/)
        .map((refId) => {
          const refEl =
            (root && typeof root.getElementById === "function"
              ? root.getElementById(refId)
              : null) ||
            (typeof document.getElementById === "function"
              ? document.getElementById(refId)
              : null);
          return refEl ? cleanText(refEl.textContent || "", 140) : "";
        })
        .filter(Boolean);
      ariaLabelledByText = cleanText(parts.join(" "), 140);
    }

    const siblingText = getPrecedingLabelSiblingText(el);

    let fieldsetLegend = "";
    if (typeof el.closest === "function") {
      const fieldset = el.closest("fieldset");
      if (fieldset && typeof fieldset.querySelector === "function") {
        const legend = fieldset.querySelector("legend");
        if (legend) {
          fieldsetLegend = cleanText(legend.textContent || "", 140);
        }
      }
    }

    const primaryRaw =
      labelForText ||
      closestLabelText ||
      ariaLabel ||
      ariaLabelledByText ||
      siblingText ||
      "";
    const primaryLabel = cleanLabelText(primaryRaw);

    const questionLabel = cleanLabelText(
      [
        labelForText,
        closestLabelText,
        ariaLabel,
        ariaLabelledByText,
        siblingText,
        placeholder,
      ]
        .filter(Boolean)
        .join(" ")
    );

    const combined = buildCombinedText([
      labelForText,
      closestLabelText,
      ariaLabel,
      ariaLabelledByText,
      siblingText,
      placeholder,
      name,
      id,
      autocomplete,
    ]);

    const displayLabel =
      primaryLabel && primaryLabel.length <= 48
        ? primaryLabel
        : placeholder && placeholder.length <= 48
          ? cleanLabelText(placeholder)
          : name || id || "Field";

    return {
      id,
      name,
      placeholder,
      ariaLabel,
      autocomplete,
      primaryLabel,
      questionLabel,
      displayLabel,
      fieldsetLegend,
      combined,
    };
  }

  function classifyField(el, packet = applyPacket) {
    if (!el || isInsideOwnWidget(el)) {
      return { skip: true, reason: "internal", field: null, label: "" };
    }

    const tag = String(el.tagName || "").toUpperCase();
    const inputType =
      tag === "INPUT"
        ? String(el.getAttribute?.("type") || el.type || "")
            .trim()
            .toLowerCase()
        : "";

    // Explicitly reject password, hidden, file, search, and all non-text/submit controls
    if (
      inputType === "password" ||
      inputType === "hidden" ||
      inputType === "file"
    ) {
      return {
        skip: true,
        reason: `disallowed input type (${inputType})`,
        field: null,
        label: inputType,
      };
    }

    if (isSubmitOrActionElement(el)) {
      return {
        skip: true,
        reason: "submit/action control (never auto-triggered)",
        field: null,
        label: tag.toLowerCase(),
      };
    }

    const role = String(el.getAttribute?.("role") || "").toLowerCase();
    if (role === "searchbox") {
      return { skip: true, reason: "searchbox", field: null, label: "Search" };
    }

    if (
      el.disabled ||
      el.getAttribute?.("aria-disabled") === "true" ||
      el.readOnly ||
      el.hasAttribute?.("readonly") ||
      !isElementVisible(el)
    ) {
      return {
        skip: true,
        reason: "disabled/readonly/hidden",
        field: null,
        label: "",
      };
    }

    const ctx = getFieldContext(el);

    if (String(el.value || "").trim().length > 0) {
      return {
        skip: true,
        reason: "already filled",
        field: null,
        label: ctx.displayLabel,
      };
    }

    // Strict privacy, EEO, work authorization & compensation skip check
    if (
      (ctx.autocomplete && SENSITIVE_AUTOCOMPLETE_RE.test(ctx.autocomplete)) ||
      SENSITIVE_FIELD_RE.test(ctx.combined) ||
      (ctx.fieldsetLegend &&
        SENSITIVE_FIELDSET_LEGEND_RE.test(toSpacedLower(ctx.fieldsetLegend)))
    ) {
      return {
        skip: true,
        reason: "sensitive/EEO/auth (manual only)",
        field: null,
        label: ctx.displayLabel,
      };
    }

    // Never populate candidate details into third-party contact fields
    if (THIRD_PARTY_FIELD_RE.test(ctx.combined)) {
      return {
        skip: true,
        reason: "third-party contact field",
        field: null,
        label: ctx.displayLabel,
      };
    }

    // <textarea> classification: custom grounded Q&A first, then coverNote
    if (tag === "TEXTAREA") {
      const qaMatch = matchCustomQuestion(ctx.questionLabel, packet);
      if (qaMatch) {
        return {
          skip: false,
          field: "customQuestion",
          value: qaMatch.answer,
          matchedQuestion: qaMatch.question,
          label:
            ctx.primaryLabel && ctx.primaryLabel.length <= 48
              ? ctx.primaryLabel
              : FRIENDLY_LABELS.customQuestion,
        };
      }

      if (RE_COVER_NOTE.test(ctx.combined)) {
        return {
          skip: false,
          field: "coverNote",
          label:
            ctx.primaryLabel && ctx.primaryLabel.length <= 48
              ? ctx.primaryLabel
              : FRIENDLY_LABELS.coverNote,
        };
      }

      return {
        skip: true,
        reason: "unmatched textarea",
        field: null,
        label: ctx.displayLabel,
      };
    }

    // <input> classification
    if (RE_MIDDLE_NAME.test(ctx.combined)) {
      return {
        skip: true,
        reason: "middle name (manual)",
        field: null,
        label: ctx.displayLabel,
      };
    }

    let matchedField = null;

    if (
      inputType === "email" ||
      ctx.autocomplete === "email" ||
      RE_EMAIL.test(ctx.combined)
    ) {
      matchedField = "email";
    } else if (
      !RE_PHONE_SUBFIELD.test(ctx.combined) &&
      (inputType === "tel" ||
        /\btel\b/i.test(ctx.autocomplete) ||
        RE_PHONE.test(ctx.combined))
    ) {
      matchedField = "phone";
    } else if (RE_LINKEDIN.test(ctx.combined)) {
      matchedField = "linkedin";
    } else if (RE_GITHUB.test(ctx.combined)) {
      matchedField = "github";
    } else if (
      RE_WEBSITE.test(ctx.combined) &&
      !RE_WEBSITE_EXCLUDE.test(ctx.combined)
    ) {
      matchedField = "website";
    } else if (
      ctx.autocomplete === "given-name" ||
      RE_FIRST_NAME.test(ctx.combined)
    ) {
      matchedField = "firstName";
    } else if (
      ctx.autocomplete === "family-name" ||
      RE_LAST_NAME.test(ctx.combined)
    ) {
      matchedField = "lastName";
    } else if (
      ctx.autocomplete === "name" ||
      RE_FULL_NAME_EXPLICIT.test(ctx.combined) ||
      (!RE_NON_PERSON_NAME.test(ctx.combined) &&
        (/^name$/i.test(ctx.primaryLabel) ||
          (!ctx.primaryLabel && /^name$/i.test(ctx.name))))
    ) {
      matchedField = "fullName";
    } else if (RE_CURRENT_COMPANY.test(ctx.combined)) {
      matchedField = "currentCompany";
    } else if (RE_CURRENT_ROLE.test(ctx.combined)) {
      matchedField = "currentRole";
    } else if (
      RE_LOCATION.test(ctx.combined) &&
      !RE_LOCATION_EXCLUDE.test(ctx.combined) &&
      !RE_LOCATION_EXACT_SKIP.test(ctx.primaryLabel)
    ) {
      matchedField = "location";
    }

    if (!matchedField) {
      return {
        skip: true,
        reason: "unrecognized field",
        field: null,
        label: ctx.displayLabel,
      };
    }

    const label =
      ctx.primaryLabel && ctx.primaryLabel.length <= 48
        ? ctx.primaryLabel
        : FRIENDLY_LABELS[matchedField] || ctx.displayLabel;

    return {
      skip: false,
      field: matchedField,
      label,
    };
  }

  function collectCandidateFields(root = document, visited = new Set()) {
    const results = [];
    if (!root || visited.has(root)) return results;
    visited.add(root);

    if (typeof root.querySelectorAll !== "function") return results;

    const directFields = root.querySelectorAll("input, textarea");
    for (const el of directFields) {
      if (!isInsideOwnWidget(el)) {
        results.push(el);
      }
    }

    // Also inspect open shadow roots on modern Web Component ATS pages (never our own host)
    const allEls = root.querySelectorAll("*");
    for (const node of allEls) {
      if (node.id === HOST_ID) continue;
      if (node.shadowRoot) {
        results.push(...collectCandidateFields(node.shadowRoot, visited));
      }
    }

    return results;
  }

  function hasFillableApplicationForm() {
    const candidates = collectCandidateFields(document);
    let visibleFillableCount = 0;

    for (const el of candidates) {
      if (isSubmitOrActionElement(el)) continue;
      const role = String(el.getAttribute?.("role") || "").toLowerCase();
      if (role === "searchbox") continue;
      if (
        el.disabled ||
        el.getAttribute?.("aria-disabled") === "true" ||
        el.readOnly ||
        el.hasAttribute?.("readonly")
      ) {
        continue;
      }
      if (!isElementVisible(el)) continue;

      visibleFillableCount += 1;
      if (visibleFillableCount >= 2) return true;
    }

    return false;
  }

  function setNativeInputValue(el, value) {
    const stringVal = String(value);
    const tag = String(el.tagName || "").toUpperCase();
    const proto =
      tag === "TEXTAREA"
        ? window.HTMLTextAreaElement && window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement && window.HTMLInputElement.prototype;

    const descriptor = proto
      ? Object.getOwnPropertyDescriptor(proto, "value")
      : null;

    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, stringVal);
    } else {
      el.value = stringVal;
    }

    // Support React 16+ internal _valueTracker when present
    if (el._valueTracker && typeof el._valueTracker.setValue === "function") {
      try {
        el._valueTracker.setValue("");
      } catch {
        // Ignore tracker errors
      }
    }

    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  function highlightFilledField(el) {
    if (!el || !el.style) return;
    if (!originalStyles.has(el)) {
      originalStyles.set(el, {
        boxShadow: el.style.boxShadow || "",
        transition: el.style.transition || "",
      });
    }

    const prevTimer = highlightTimers.get(el);
    if (prevTimer) clearTimeout(prevTimer);

    el.style.transition = "box-shadow 180ms ease";
    el.style.boxShadow = "0 0 0 2px rgba(15, 118, 110, 0.55)";

    const timer = setTimeout(() => {
      const orig = originalStyles.get(el);
      if (orig) {
        el.style.boxShadow = orig.boxShadow;
        el.style.transition = orig.transition;
        originalStyles.delete(el);
      }
      highlightTimers.delete(el);
    }, 2500);

    highlightTimers.set(el, timer);
  }

  function autofillVisibleForm(packet = applyPacket) {
    const normalized = normalizeApplyPacket(packet);
    if (!normalized) {
      return {
        filledCount: 0,
        filledLabels: [],
        skippedReasons: ["No active Apply Packet loaded"],
      };
    }

    const candidates = collectCandidateFields(document);
    const filledLabels = [];
    const skippedReasons = [];

    for (const el of candidates) {
      const classification = classifyField(el, normalized);
      if (classification.skip || !classification.field) {
        if (
          classification.reason &&
          classification.reason !== "internal" &&
          classification.reason !== "disabled/readonly/hidden" &&
          classification.reason !== "unrecognized field" &&
          classification.reason !== "unmatched textarea" &&
          skippedReasons.length < 50
        ) {
          const prefix = classification.label ? `${classification.label}: ` : "";
          skippedReasons.push(`${prefix}${classification.reason}`);
        }
        continue;
      }

      const valueToFill =
        classification.field === "customQuestion"
          ? String(classification.value || "").trim()
          : resolvePacketValue(normalized, classification.field);

      if (!valueToFill) {
        if (skippedReasons.length < 50) {
          skippedReasons.push(
            `${classification.label}: empty in Apply Packet`
          );
        }
        continue;
      }

      try {
        setNativeInputValue(el, valueToFill);
        highlightFilledField(el);
        filledLabels.push(classification.label);
      } catch {
        if (skippedReasons.length < 50) {
          skippedReasons.push(`${classification.label}: write blocked by page`);
        }
      }
    }

    lastFilledCount = filledLabels.length;
    return {
      filledCount: filledLabels.length,
      filledLabels,
      skippedReasons,
    };
  }

  async function copyToClipboard(text) {
    const str = String(text || "");
    if (!str) return false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(str);
        return true;
      } catch {
        // Fall through to execCommand fallback
      }
    }

    try {
      const tmp = document.createElement("textarea");
      tmp.value = str;
      tmp.setAttribute("readonly", "");
      tmp.style.position = "fixed";
      tmp.style.top = "-9999px";
      tmp.style.left = "-9999px";
      tmp.style.opacity = "0";
      document.body.appendChild(tmp);
      tmp.select();
      const copied = document.execCommand("copy");
      tmp.remove();
      return Boolean(copied);
    } catch {
      return false;
    }
  }

  function showFlash(text, kind = "ok", detail = "") {
    statusFlash = { text, kind, detail };
    if (flashTimer) clearTimeout(flashTimer);
    renderWidget();
    flashTimer = setTimeout(() => {
      statusFlash = null;
      if (shadowRoot) renderWidget();
    }, 6500);
  }

  function ensureHost() {
    let host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = HOST_ID;
      host.style.all = "initial";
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

  function handleAutofillClick() {
    if (!applyPacket) {
      showFlash(
        "No Apply Packet found — open a job in YouDoYou first.",
        "err"
      );
      return {
        filledCount: 0,
        filledLabels: [],
        skippedReasons: ["No active Apply Packet loaded"],
      };
    }

    const result = autofillVisibleForm(applyPacket);
    if (result.filledCount > 0) {
      const shown = result.filledLabels.slice(0, 5);
      const extra =
        result.filledLabels.length > 5
          ? ` +${result.filledLabels.length - 5} more`
          : "";
      showFlash(
        `Filled ${result.filledCount} field${result.filledCount === 1 ? "" : "s"} — review & YOU press Submit`,
        "ok",
        `${shown.join(", ")}${extra}`
      );
    } else {
      showFlash(
        "0 empty matching fields found — review form or copy below",
        "warn"
      );
    }
    return result;
  }

  function flashCopyButton(btn, originalLabel) {
    if (!btn) return;
    btn.textContent = "Copied ✓";
    btn.classList.add("copied");
    setTimeout(() => {
      btn.textContent = originalLabel;
      btn.classList.remove("copied");
    }, 1800);
  }

  function renderWidget() {
    if (dismissedByUser) {
      removeHost();
      return;
    }

    if (!forceMounted && (!applyPacket || !hasFillableApplicationForm())) {
      removeHost();
      return;
    }

    ensureHost();
    if (!shadowRoot) return;

    const styles = `
      <style>
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif;
          -webkit-font-smoothing: antialiased;
        }
        button {
          transition: transform 130ms cubic-bezier(0.23, 1, 0.32, 1), background-color 150ms ease, border-color 150ms ease, filter 150ms ease;
        }
        button:not(:disabled):active {
          transform: scale(0.97);
        }
        .card {
          width: 324px;
          max-height: calc(100vh - 40px);
          display: flex;
          flex-direction: column;
          background: linear-gradient(165deg, rgba(10, 17, 36, 0.84) 0%, rgba(5, 9, 22, 0.91) 100%);
          color: #f8fafc;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 22px;
          box-shadow:
            0 24px 58px -14px rgba(2, 6, 23, 0.82),
            0 0 0 1px rgba(56, 189, 248, 0.18),
            inset 0 1px 0 rgba(255, 255, 255, 0.24);
          backdrop-filter: blur(28px) saturate(190%);
          -webkit-backdrop-filter: blur(28px) saturate(190%);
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
            0 16px 38px -10px rgba(2, 6, 23, 0.78),
            0 0 0 1px rgba(56, 189, 248, 0.22),
            inset 0 1px 0 rgba(255, 255, 255, 0.26);
          backdrop-filter: blur(26px) saturate(190%);
          -webkit-backdrop-filter: blur(26px) saturate(190%);
        }
        .mini:hover {
          border-color: rgba(45, 212, 191, 0.55);
        }
        .mini-badge {
          background: rgba(15, 118, 110, 0.30);
          color: #5eead4;
          border: 1px solid rgba(45, 212, 191, 0.40);
          border-radius: 999px;
          padding: 1px 7px;
          font-size: 10px;
          font-weight: 700;
        }
        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 11px 13px 9px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.09);
          background: radial-gradient(circle at top left, rgba(37, 99, 235, 0.24), transparent 65%);
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
        }
        .logo {
          width: 24px;
          height: 24px;
          flex-shrink: 0;
          border-radius: 8px;
          background: linear-gradient(145deg, #2563EB 0%, #4F46E5 55%, #06B6D4 100%);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: -0.02em;
          color: #ffffff;
          box-shadow:
            0 4px 12px -2px rgba(37, 99, 235, 0.55),
            inset 0 1px 0.5px rgba(255, 255, 255, 0.5);
        }
        .brand-title {
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
          font-size: 12.5px;
          font-weight: 700;
          letter-spacing: -0.02em;
          color: #f8fafc;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .head-actions {
          display: flex;
          align-items: center;
          gap: 5px;
          flex-shrink: 0;
        }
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
        .icon-btn:hover {
          background: rgba(255, 255, 255, 0.16);
          color: #ffffff;
        }
        .body {
          padding: 11px 13px 12px;
          display: flex;
          flex-direction: column;
          gap: 9px;
          overflow-y: auto;
        }
        .packet-header {
          background: rgba(255, 255, 255, 0.055);
          border: 1px solid rgba(255, 255, 255, 0.11);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
          border-radius: 13px;
          padding: 8px 10px;
          font-size: 11.5px;
          line-height: 1.35;
          color: #cbd5e1;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .packet-header strong {
          color: #ffffff;
          font-weight: 700;
        }
        .empty-note {
          background: rgba(255, 255, 255, 0.04);
          border: 1px dashed rgba(255, 255, 255, 0.16);
          border-radius: 13px;
          padding: 10px;
          font-size: 11px;
          line-height: 1.45;
          color: #94a3b8;
        }
        .cta {
          width: 100%;
          border: none;
          border-radius: 999px;
          padding: 9px 14px;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: -0.01em;
          color: #ffffff;
          background: linear-gradient(180deg, #3b82f6 0%, #2563eb 55%, #0f766e 100%);
          box-shadow:
            0 10px 24px -8px rgba(37, 99, 235, 0.72),
            inset 0 1px 0 rgba(255, 255, 255, 0.34);
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }
        .cta:hover:not(:disabled) {
          filter: brightness(1.08);
        }
        .cta:disabled {
          opacity: 0.42;
          cursor: not-allowed;
          box-shadow: none;
        }
        .flash {
          border-radius: 12px;
          padding: 7px 10px;
          font-size: 11px;
          line-height: 1.35;
          font-weight: 600;
          background: rgba(15, 118, 110, 0.24);
          color: #99f6e4;
          border: 1px solid rgba(45, 212, 191, 0.36);
        }
        .flash.warn {
          background: rgba(245, 158, 11, 0.16);
          color: #fde68a;
          border-color: rgba(251, 191, 36, 0.35);
        }
        .flash.err {
          background: rgba(190, 18, 60, 0.26);
          color: #fecdd3;
          border-color: rgba(244, 63, 94, 0.42);
        }
        .flash-detail {
          margin-top: 3px;
          font-size: 10px;
          font-weight: 500;
          opacity: 0.88;
          color: #ccfbf1;
        }
        .resume-strip {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(56, 189, 248, 0.26);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
          border-radius: 13px;
          padding: 7px 9px;
        }
        .resume-info {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
          flex: 1;
        }
        .pdf-tag {
          flex-shrink: 0;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: 0.04em;
          padding: 2px 6px;
          border-radius: 999px;
          background: rgba(37, 99, 235, 0.26);
          color: #93c5fd;
          border: 1px solid rgba(96, 165, 250, 0.35);
        }
        .resume-name {
          font-size: 11px;
          font-weight: 600;
          color: #e2e8f0;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .chip-copy {
          flex-shrink: 0;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(255, 255, 255, 0.08);
          color: #f8fafc;
          border-radius: 999px;
          padding: 4px 9px;
          font-size: 10.5px;
          font-weight: 650;
          cursor: pointer;
        }
        .chip-copy:hover {
          background: rgba(255, 255, 255, 0.16);
        }
        .chip-copy.copied,
        .copy-btn.copied {
          background: rgba(15, 118, 110, 0.32);
          color: #5eead4;
          border-color: rgba(45, 212, 191, 0.48);
        }
        .quick-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 7px;
        }
        .copy-btn {
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.06);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
          color: #e2e8f0;
          border-radius: 12px;
          padding: 7px 8px;
          font-size: 11px;
          font-weight: 650;
          cursor: pointer;
          text-align: center;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .copy-btn:hover:not(:disabled) {
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
        }
        .copy-btn:disabled {
          opacity: 0.38;
          cursor: not-allowed;
        }
        .qa-wrap {
          border: 1px solid rgba(255, 255, 255, 0.11);
          background: rgba(255, 255, 255, 0.04);
          border-radius: 13px;
          overflow: hidden;
        }
        .qa-toggle {
          width: 100%;
          border: none;
          background: transparent;
          color: #e2e8f0;
          padding: 8px 10px;
          font-size: 11px;
          font-weight: 650;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .qa-toggle:hover {
          background: rgba(255, 255, 255, 0.06);
        }
        .qa-caret {
          color: #94a3b8;
          font-size: 11px;
        }
        .qa-list {
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          max-height: 185px;
          overflow-y: auto;
          padding: 7px;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .qa-item {
          border: 1px solid rgba(255, 255, 255, 0.09);
          background: rgba(11, 18, 36, 0.65);
          border-radius: 10px;
          padding: 7px 8px;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 8px;
        }
        .qa-text {
          min-width: 0;
          flex: 1;
        }
        .qa-q {
          font-size: 10.5px;
          font-weight: 650;
          color: #f1f5f9;
          line-height: 1.3;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .qa-a {
          margin-top: 3px;
          font-size: 10px;
          color: #94a3b8;
          line-height: 1.35;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .foot {
          padding: 7px 12px 9px;
          border-top: 1px solid rgba(255, 255, 255, 0.09);
          background: rgba(3, 7, 18, 0.70);
          font-size: 10px;
          font-weight: 600;
          color: #94a3b8;
          text-align: center;
          letter-spacing: 0.005em;
        }
      </style>
    `;

    if (minimized) {
      shadowRoot.innerHTML = `
        ${styles}
        <button type="button" class="mini" id="ydy-ats-expand" title="Expand YouDoYou Apply Sidekick">
          <span class="logo">YDY</span>
          <span>Apply Sidekick</span>
          ${lastFilledCount > 0 ? `<span class="mini-badge">✓ ${lastFilledCount}</span>` : ""}
        </button>
      `;
      shadowRoot
        .getElementById("ydy-ats-expand")
        ?.addEventListener("click", () => {
          minimized = false;
          renderWidget();
        });
      return;
    }

    const packet = applyPacket;
    const resumeFile = packet ? formatResumeFilename(packet.resumeFilename) : "";
    const qaList = packet?.applicationQuestions || [];
    const headerCompany = packet?.company || "YouDoYou Packet";
    const headerTitle = packet?.title || "";

    const packetHeaderHtml = packet
      ? `
        <div class="packet-header" title="${escapeHtml(
          headerTitle ? `${headerCompany} · ${headerTitle}` : headerCompany
        )}">
          <strong>${escapeHtml(headerCompany)}</strong>${
            headerTitle ? ` · ${escapeHtml(headerTitle)}` : ""
          }
        </div>
      `
      : `
        <div class="empty-note">
          No active Apply Packet yet. Open a tailored job in <strong>YouDoYou Studio</strong> and click <strong>Prepare Apply Packet</strong>.
        </div>
      `;

    const flashHtml = statusFlash
      ? `
        <div class="flash ${
          statusFlash.kind === "err"
            ? "err"
            : statusFlash.kind === "warn"
              ? "warn"
              : ""
        }">
          <div>${escapeHtml(statusFlash.text)}</div>
          ${
            statusFlash.detail
              ? `<div class="flash-detail">${escapeHtml(statusFlash.detail)}</div>`
              : ""
          }
        </div>
      `
      : "";

    const resumeHtml = resumeFile
      ? `
        <div class="resume-strip">
          <div class="resume-info" title="${escapeHtml(resumeFile)}">
            <span class="pdf-tag">PDF</span>
            <span class="resume-name">${escapeHtml(resumeFile)}</span>
          </div>
          <button type="button" class="chip-copy" id="ydy-ats-copy-resume" title="Copy exact resume filename for file picker">Copy</button>
        </div>
      `
      : "";

    const quickCopyHtml = packet
      ? `
        <div class="quick-grid">
          <button type="button" class="copy-btn" id="ydy-ats-copy-cover" ${
            packet.coverNote ? "" : 'disabled title="No cover note in packet"'
          }>Copy Cover Note</button>
          <button type="button" class="copy-btn" id="ydy-ats-copy-outreach" ${
            packet.outreachMessage
              ? ""
              : 'disabled title="No outreach DM in packet"'
          }>Copy Outreach DM</button>
        </div>
      `
      : "";

    const qaDrawerHtml =
      qaList.length > 0
        ? `
          <div class="qa-wrap">
            <button type="button" class="qa-toggle" id="ydy-ats-qa-toggle">
              <span>Q&amp;A Drafts (${qaList.length})</span>
              <span class="qa-caret">${qaExpanded ? "▾" : "▸"}</span>
            </button>
            ${
              qaExpanded
                ? `
                  <div class="qa-list">
                    ${qaList
                      .map(
                        (item, idx) => `
                          <div class="qa-item">
                            <div class="qa-text">
                              <div class="qa-q" title="${escapeHtml(item.question)}">${escapeHtml(item.question)}</div>
                              <div class="qa-a">${escapeHtml(item.answer)}</div>
                            </div>
                            <button type="button" class="chip-copy" data-qa-index="${idx}" title="Copy grounded answer">Copy</button>
                          </div>
                        `
                      )
                      .join("")}
                  </div>
                `
                : ""
            }
          </div>
        `
        : "";

    shadowRoot.innerHTML = `
      ${styles}
      <div class="card" role="region" aria-label="YouDoYou Apply Sidekick">
        <div class="head">
          <div class="brand">
            <span class="logo">YDY</span>
            <span class="brand-title">YouDoYou Apply Sidekick</span>
          </div>
          <div class="head-actions">
            <button type="button" class="icon-btn" id="ydy-ats-min" title="Minimize">–</button>
            <button type="button" class="icon-btn" id="ydy-ats-close" title="Close">×</button>
          </div>
        </div>
        <div class="body">
          ${packetHeaderHtml}
          <button type="button" class="cta" id="ydy-ats-autofill" ${
            packet ? "" : "disabled"
          }>
            ✨ Autofill Verified Fields
          </button>
          ${flashHtml}
          ${resumeHtml}
          ${quickCopyHtml}
          ${qaDrawerHtml}
        </div>
        <div class="foot">Manual gate: Review every field &amp; YOU press Submit.</div>
      </div>
    `;

    shadowRoot.getElementById("ydy-ats-min")?.addEventListener("click", () => {
      minimized = true;
      renderWidget();
    });

    shadowRoot.getElementById("ydy-ats-close")?.addEventListener("click", () => {
      dismissedByUser = true;
      forceMounted = false;
      removeHost();
    });

    shadowRoot
      .getElementById("ydy-ats-autofill")
      ?.addEventListener("click", () => {
        handleAutofillClick();
      });

    shadowRoot
      .getElementById("ydy-ats-copy-resume")
      ?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget;
        if (await copyToClipboard(resumeFile)) {
          flashCopyButton(btn, "Copy");
        }
      });

    shadowRoot
      .getElementById("ydy-ats-copy-cover")
      ?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget;
        if (packet?.coverNote && (await copyToClipboard(packet.coverNote))) {
          flashCopyButton(btn, "Copy Cover Note");
        }
      });

    shadowRoot
      .getElementById("ydy-ats-copy-outreach")
      ?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget;
        if (
          packet?.outreachMessage &&
          (await copyToClipboard(packet.outreachMessage))
        ) {
          flashCopyButton(btn, "Copy Outreach DM");
        }
      });

    shadowRoot
      .getElementById("ydy-ats-qa-toggle")
      ?.addEventListener("click", () => {
        qaExpanded = !qaExpanded;
        renderWidget();
      });

    shadowRoot.querySelectorAll("button[data-qa-index]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.getAttribute("data-qa-index"));
        const answer = qaList[idx]?.answer;
        if (answer && (await copyToClipboard(answer))) {
          flashCopyButton(btn, "Copy");
        }
      });
    });
  }

  async function loadApplyPacketFromStorage() {
    if (!chrome?.storage?.local) return applyPacket;
    try {
      const data = await chrome.storage.local.get([STORAGE_KEY]);
      applyPacket = normalizeApplyPacket(data?.[STORAGE_KEY]);
    } catch {
      // Ignore storage access errors if extension context was invalidated
    }
    return applyPacket;
  }

  function evaluateAutoMount() {
    if (dismissedByUser) return;
    if (applyPacket && hasFillableApplicationForm()) {
      if (!shadowRoot) {
        renderWidget();
      }
    } else if (!forceMounted && shadowRoot) {
      removeHost();
    }
  }

  function scheduleScan() {
    if (dismissedByUser || !applyPacket) return;
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = null;
      evaluateAutoMount();
    }, 450);
  }

  // Listen for popup / background messages
  if (chrome?.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== "object") return false;

      if (msg.type === "YDY_RUN_ATS_AUTOFILL") {
        (async () => {
          const incomingPacket =
            "applyPacket" in msg
              ? msg.applyPacket
              : "packet" in msg
                ? msg.packet
                : undefined;

          if (incomingPacket !== undefined) {
            applyPacket = normalizeApplyPacket(incomingPacket);
          } else if (!applyPacket) {
            await loadApplyPacketFromStorage();
          }

          dismissedByUser = false;
          minimized = false;
          forceMounted = true;
          ensureHost();

          if (!applyPacket) {
            showFlash(
              "No Apply Packet found — open a job in YouDoYou first.",
              "err"
            );
            sendResponse({
              ok: false,
              error: "No active Apply Packet found.",
              filledCount: 0,
              filledLabels: [],
              skippedReasons: ["No active Apply Packet loaded"],
            });
            return;
          }

          const result = handleAutofillClick();
          sendResponse({
            ok: true,
            filledCount: result.filledCount,
            filledLabels: result.filledLabels,
            skippedReasons: result.skippedReasons,
          });
        })();
        return true;
      }

      if (msg.type === "YDY_APPLY_PACKET_UPDATED") {
        (async () => {
          if ("applyPacket" in msg) {
            applyPacket = normalizeApplyPacket(msg.applyPacket);
          } else if ("packet" in msg) {
            applyPacket = normalizeApplyPacket(msg.packet);
          } else {
            await loadApplyPacketFromStorage();
          }

          if (!applyPacket) {
            if (forceMounted) {
              renderWidget();
            } else {
              removeHost();
            }
          } else if (!dismissedByUser) {
            if (shadowRoot || forceMounted || hasFillableApplicationForm()) {
              renderWidget();
            }
          }

          sendResponse({ ok: true });
        })();
        return true;
      }

      return false;
    });
  }

  // Live updates when YouDoYou Studio writes a new Apply Packet to chrome.storage.local
  if (chrome?.storage?.onChanged?.addListener) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[STORAGE_KEY]) return;
      applyPacket = normalizeApplyPacket(changes[STORAGE_KEY].newValue);

      if (!applyPacket) {
        if (forceMounted) {
          renderWidget();
        } else {
          removeHost();
        }
        return;
      }

      if (
        !dismissedByUser &&
        (shadowRoot || forceMounted || hasFillableApplicationForm())
      ) {
        renderWidget();
      }
    });
  }

  // Initialize on page load & observe dynamic SPA ATS forms (Ashby, Workday, Greenhouse, etc.)
  void loadApplyPacketFromStorage().then(() => {
    evaluateAutoMount();

    if (typeof MutationObserver === "function" && document.body) {
      const observer = new MutationObserver((mutations) => {
        if (dismissedByUser || !applyPacket) return;
        for (const m of mutations) {
          if (m.target && isInsideOwnWidget(m.target)) continue;
          if (m.addedNodes && m.addedNodes.length > 0) {
            scheduleScan();
            break;
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  });
})();
