// Shared by the extension worker, the panel and its isolated document reader.
(() => {
  const clean = (value, max = 500) => typeof value === "string" && value.length <= max &&
    !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u202A-\u202E\u2066-\u2069]/.test(value)
    ? value.trim() : "";
  const key = value => String(value || "").replace(/\s+/g, " ").trim().replace(/\s*\*$/, "").trim().toLowerCase();
  const words = value => key(String(value || "").replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_./\-[\]:]+/g, " "));

  // Screen every source of meaning, not just the first matching label.
  function restricted(text) {
    const raw = String(text).normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ");
    const s = key(raw) + " " + words(raw);
    if (/\b(?:itar|typed? (?:your )?(?:full |legal )?name|sms opt in)\b/.test(s)) return true;
    return /\b(pass\w*|pwd|pin\d*|otp|mfa|2fa|login|log in|sign in|sign up|register|create (an )?account|username|user name|credentials?|secrets?|api key|bearer|security|account|security (answer|question|code)|verification|one time|auth\w* code|token|captcha|cvv|cvc|credit card|bank account|ssn|social security|national id|tax id|license number|driver'?s license|birth\w*|dob|signature\w*|e ?sign\w*|sign|initials|consent\w*|agree\w*|certify|attest\w*|acknowledg\w*|terms|privacy|accept\w*|opt in|subscribe|marketing|declaration|waiver|authorization to (contact|release)|submit\w*|disclos\w*|voluntary|self ident\w*|demograph\w*|equal (employment|opportunity)|eeo\w*|gender\w*|pronouns?|sex\w*|lgbt\w*|transgender|male|female|race|racial|ethnic\w*|hispanic|veteran\w*|military|disab\w*|health|medical|religio\w*|nationality|national origin|citizen\w*|marital|pregnan\w*|age|criminal|convict\w*|felon\w*|accommodation\w*|diversity|protected status)\b/i.test(s) ||
      /\b(?:pin|otp|pwd|passcode|password|verificationcode|securitycode|ssn|signature|disability|gender|ethnicity|veteran|consent|terms|disclosure)(?:number|field|input|code|confirm|status|answer|check|box|\d+)\b/.test(s) ||
      /\b(?:cc|one-time|new-password|current-password)-/.test(key(text));
  }

  function workQuestion(question) {
    return /\b(?:right to work|work authori[zs]ation|(?:authori[sz]ed|eligible|permitted|able) to work|sponsor\w*|notice|salary|pay|compensation|start date|available to start)\b/i.test(question);
  }

  function savedAnswer(entry) {
    if (entry?.source !== "user") return null;
    const question = clean(entry.question, 300);
    const answer = clean(entry.answer, 2000);
    const all = question + " " + answer;
    if (!question || !answer || !workQuestion(question) || restricted(all) ||
        /[\p{Cc}\p{Cf}]|\d{3}-\d{2}-\d{4}|\d{9,}|:\/\//u.test(all)) return null;
    return { question, answer, source: "user" };
  }

  function posting(value) {
    try {
      const u = new URL(clean(value, 2048));
      if (u.protocol !== "https:" || u.username || u.password || u.port ||
          /%(?:2f|5c|2e|00|25)/i.test(u.pathname)) return null;
      const host = u.hostname;
      const path = u.pathname.replace(/\/+$/, "");
      let board, id;
      if (/^[a-z0-9-]+(?:\.wd\d+)?\.myworkdayjobs\.com$/.test(host)) {
        board = "Workday";
        id = path.match(/^(\/(?:[^/]+\/){1,3}job\/(?:[^/]+\/)*?[^/]+?)(?:\/apply(?:\/(?:manually|autofillWithResume|useMyLastApplication|autofill|applyManually))?)?$/i)?.[1];
        if (/\/apply\//i.test(id || "")) return null;
      } else if (/^(?:job-)?boards(?:\.[a-z]{2})?\.greenhouse\.io$/.test(host)) {
        board = "Greenhouse";
        id = path.match(/^(\/[^/]+\/jobs\/\d+)(?:\/application)?$/)?.[1];
      } else if (/^jobs(?:\.[a-z]{2})?\.lever\.co$/.test(host)) {
        board = "Lever";
        id = path.match(/^(\/[^/]+\/[a-zA-Z0-9_-]+)(?:\/apply)?$/)?.[1];
      } else if (host === "jobs.ashbyhq.com") {
        board = "Ashby";
        id = path.match(/^(\/[^/]+\/[a-zA-Z0-9_-]+)(?:\/application)?$/)?.[1];
      }
      if (!id) return null;
      return { board, id: u.origin + id, url: u.origin + path };
    } catch {
      return null;
    }
  }

  function resumeFile(file) {
    const name = clean(file?.name, 180);
    const mime = file?.mime;
    const data = file?.base64;
    if (!name || /[\\/:*?"<>|\r\n]/.test(name) || typeof data !== "string" ||
        data.length > 4 * 1024 * 1024 || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
    const pdf = mime === "application/pdf" && /\.pdf$/i.test(name) && data.startsWith("JVBERi0");
    const word = mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" &&
      /\.docx$/i.test(name) && data.startsWith("UEsDB");
    if (!pdf && !word) return null;
    return { name, mime, base64: data };
  }

  function approvedPacket(raw) {
    if (raw?.approved !== true) return null;
    const destination = posting(raw.directApplyUrl);
    const workspaceId = clean(raw.workspaceId, 160);
    const company = clean(raw.company, 300), title = clean(raw.title, 300);
    if (!workspaceId || !company || !title || !destination) return null;
    const packet = { approved: true, workspaceId, company, title, directApplyUrl: destination.url };
    for (const name of ["fullName", "firstName", "lastName", "email", "phone", "location", "currentRole", "currentCompany"]) {
      packet[name] = clean(raw[name]);
    }
    for (const name of ["linkedin", "github", "website"]) {
      try {
        const link = new URL(clean(raw[name], 1000));
        if (link.protocol === "https:" && !link.username && !link.password &&
            !/[?&#](?:token|code|secret|password|api[_-]?key|access_token)=/i.test(link.href)) packet[name] = raw[name].trim();
      } catch { /* An absent or ambiguous link stays manual. */ }
    }
    packet.summary = clean(raw.summary, 6000);
    packet.coverNote = clean(raw.coverNote, 12000);
    const list = (items, max) => Array.isArray(items) ? items.slice(0, max) : [];
    packet.experience = list(raw.experience, 60).map(job => ({
      role: clean(job?.role), company: clean(job?.company), location: clean(job?.location),
      dates: clean(job?.dates), bullets: list(job?.bullets, 50).map(b => clean(b, 1500)).filter(Boolean),
    })).filter(job => job.role && job.company);
    packet.education = list(raw.education, 30).map(item => ({
      school: clean(item?.school), degree: clean(item?.degree), year: clean(item?.year),
    })).filter(item => item.school);
    packet.coreCompetencies = list(raw.coreCompetencies, 150).map(skill => clean(skill, 160)).filter(Boolean);
    packet.savedAnswers = list(raw.savedAnswers, 100).map(savedAnswer).filter(Boolean);
    packet.resumeFile = resumeFile(raw.resumeFile);
    if (raw.resumeFile != null && !packet.resumeFile) return null;
    return packet;
  }

  globalThis.YDYForms = Object.freeze({ clean, key, words, restricted, workQuestion, savedAnswer, posting, approvedPacket });
})();
