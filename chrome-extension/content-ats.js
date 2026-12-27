// Injected only into the active top document on an explicit panel preview.
// This isolated world holds DOM references, never an application packet.
// There is deliberately no page widget, event command channel, or network I/O.
(() => {
  const VERSION = "2.4.1";
  const { clean, key, words, restricted } = globalThis.YDYForms;
  const controls = 'input, textarea, select, button[aria-haspopup="listbox"], button[type="button"]';
  const attr = (node, name) => node?.getAttribute(name) || "";
  const automation = node => attr(node, "data-automation-id");
  const text = node => {
    if (!node) return "";
    const copy = node.cloneNode(true);
    copy.querySelectorAll("input, select, textarea, button, script, style, [role=listbox], [aria-hidden=true]").forEach(n => n.remove());
    return (copy.textContent || "").replace(/\s+/g, " ").trim();
  };
  const byIds = (el, name) => attr(el, name).split(/\s+/).filter(Boolean)
    .map(id => document.getElementById(id)).filter(Boolean);
  const accessible = el => byIds(el, "aria-labelledby").map(text).join(" ") || attr(el, "aria-label");
  let snapshot;

  function visible(el) {
    if (!el.isConnected || el.ownerDocument !== document || el.matches(":disabled") ||
        el.closest('[hidden], [inert], [aria-hidden="true" i], [aria-disabled="true" i], [aria-readonly="true" i], [disabled]')) return false;
    const box = el.getBoundingClientRect();
    if (!el.getClientRects().length || box.width < 2 || box.height < 2 ||
        box.right + scrollX <= 0 || box.bottom + scrollY <= 0 ||
        box.left >= document.documentElement.clientWidth || box.right <= 0 ||
        box.left + scrollX >= document.documentElement.scrollWidth ||
        box.top + scrollY >= document.documentElement.scrollHeight) return false;
    let opacity = 1;
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      opacity *= Number(style.opacity);
      if (style.display === "none" || style.visibility !== "visible" || opacity < 0.1 ||
          style.contentVisibility === "hidden" || style.pointerEvents === "none" ||
          style.clipPath !== "none" || style.clip !== "auto" || /opacity\(/.test(style.filter)) return false;
      if (style.position === "fixed" && (box.bottom <= 0 || box.top >= innerHeight)) return false;
      if (style.display === "contents") continue;
      const rect = node.getBoundingClientRect();
      if (!node.getClientRects().length || rect.width <= 0 || rect.height <= 0) return false;
      if (node !== el && ((/hidden|clip/.test(style.overflowX) && (box.right <= rect.left || box.left >= rect.right)) ||
          (/hidden|clip/.test(style.overflowY) && (box.bottom <= rect.top || box.top >= rect.bottom)))) return false;
    }
    return true;
  }

  function step() {
    const progress = [...document.querySelectorAll('[data-automation-id*="progressBarActiveStep"]')].filter(visible).map(text).join(" ");
    const headings = [...document.querySelectorAll('h1, h2, [aria-current="step"], [data-automation-id="pageHeaderTitle"], [data-automation-id*="progressBarActiveStep"]')]
      .filter(visible).map(text).join(" ");
    if (/\b(sign in|log in|create (an )?account|forgot (your )?password|verify your identity)\b/i.test(headings) ||
        [...document.querySelectorAll('input[type=password]')].some(visible)) return "Sign in";
    if (/\b(voluntary disclosures?|self.identification|equal employment opportunity|voluntary demographic)\b/i.test(headings)) return "Voluntary Disclosures";
    if (/\breview\b/i.test(progress) || /\breview (?:and|&) submit\b|^review(?: application)?$/i.test(headings.trim())) return "Review";
    if (/my experience|work experience/i.test(headings)) return "My Experience";
    if (/my information/i.test(headings)) return "My Information";
    if (/application questions/i.test(headings)) return "Application Questions";
    if (/autofill with resume|upload resume/i.test(headings)) return "Resume";
    return "Application";
  }

  function groupFor(el) {
    let group = "", row = "";
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const meta = [automation(node), node.id, attr(node, "name"), attr(node, "data-section")].join(" ");
      const match = meta.match(/\b(work[-_ ]?Experience|work[-_ ]?History|employment[-_ ]?History|education|websites?|socialNetworkAccount)(?:s?[-_ ]?Section)?(?:[-_ .]*\]?\[?(\d+))?/i);
      if (!match || (/web|social/i.test(match[1]) && !match[2] && !/section/i.test(match[0]))) continue;
      group = /^edu/i.test(match[1]) ? "education" : /web|social/i.test(match[1]) ? "links" : "experience";
      if (match[2]) {
        row = match[2];
        break;
      }
    }
    return { group, row };
  }

  const namedGroup = el => el?.querySelector(":scope > legend, :scope > .label, :scope > label, :scope > [data-automation-id=label]");
  // Classify only a specific field, never a requirement mentioned elsewhere on the page.
  function letterField(el, captions, raw) {
    if (!["file", "textarea", "text"].includes(el.type)) return;
    const identity = words([...captions, raw].join(" "));
    const match = /\bcover ?(letter|note)\b/.exec(identity);
    if (!match) return;
    // A combined slot or conflicting accessible name cannot establish which document is needed.
    if (/\b(resume|cv|curriculum vitae)\b/.test(identity.normalize("NFD").replace(/\p{M}/gu, ""))) return { mixed: true };
    const aria = key(attr(el, "aria-required"));
    let required = el.required || aria === "true", optional = aria === "false";
    for (const caption of captions) {
      if (!/\bcover ?(?:letter|note)\b/.test(words(caption))) continue;
      const label = words(caption).replace(/[()]/g, "").trim();
      if (/\b(?:letter|note|file|text) (?:is )?(?:not required|optional)$|^optional cover (?:letter|note)$/.test(label)) optional = true;
      if (/\b(?:letter|note|file|text) (?:is )?(?:required|not optional)$|^required cover (?:letter|note)$/.test(label) ||
               /^\s*\*|\*\s*$/.test(caption)) required = true;
    }
    return { note: match[1] === "note", status: required === optional ? "Requirement unclear" : required ? "Required" : "Optional" };
  }

  function labels(el) {
    const wrapper = el.closest('[data-automation-id^="formField-"], .application-question, .application-label, .ashby-application-form-field-entry, .form-field, .field, [data-qa="additional-question"]');
    const outer = el.closest('fieldset, [role="radiogroup"], [role="group"]');
    const groupLabel = accessible(outer) || text(namedGroup(outer));
    const wrapperLabel = text(wrapper?.querySelector(".application-label, .application-question-label, label, legend, [data-automation-id=label]"));
    const directLabels = [...(el.labels || [])];
    const directLabel = directLabels.map(text).filter(Boolean).join(" ");
    const name = accessible(el) || directLabel || wrapperLabel || groupLabel || attr(el, "placeholder") ||
      attr(el, "name") || el.id || automation(el);
    const question = el.type === "radio" ? groupLabel || wrapperLabel : "";
    const raw = [el.id, attr(el, "name"), automation(el), automation(wrapper), attr(el, "autocomplete")].join(" ");
    const evidence = [name, directLabel, accessible(el), groupLabel, wrapperLabel, raw, attr(el, "placeholder"),
      attr(el, "title"), attr(el, "class"), attr(el, "data-testid"), attr(el, "data-qa"),
      byIds(el, "aria-describedby").map(text).join(" ")];
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      evidence.push(n.id, automation(n), attr(n, "aria-label"), attr(n, "class"));
      if (n.matches('div, section, fieldset, form, [role=group], [role=radiogroup], [data-automation-id*="Section"]')) {
        evidence.push(text(n.querySelector(":scope > legend, :scope > h2, :scope > h3, :scope > h4")), accessible(n));
      }
    }
    // A visual asterisk may be hidden from screen readers but still visible to applicants.
    const star = directLabels.some(label => [...label.querySelectorAll('[aria-hidden="true"]')]
      .some(marker => marker.textContent.trim() === "*" && marker.getClientRects().length));
    return { label: clean(question || name, 300), option: question ? clean(name, 200) : "",
      hints: words(raw), evidence: evidence.join(" "),
      letter: letterField(el, [name, star ? directLabel + " *" : directLabel, attr(el, "aria-label"), attr(el, "title"),
        attr(el, "placeholder"), wrapperLabel, groupLabel, byIds(el, "aria-describedby").map(text).join(" ")], raw) };
  }

  function safeButton(el) {
    return !el.closest('a, [role="link"], [onclick], [formaction], [formtarget], [popovertarget], [commandfor], [type=submit], [type=reset]') &&
      (el.tagName !== "BUTTON" || el.type === "button");
  }

  function describe(el, board, index) {
    if (!visible(el) || el.readOnly || el.multiple || el.matches('input[type=hidden], input[type=password]')) return null;
    const combo = attr(el, "role") === "combobox" || attr(el, "aria-haspopup") === "listbox";
    const kind = combo ? "combo" : el.tagName === "SELECT" ? "select" : el.tagName === "BUTTON" ? "add" : el.type;
    if (!["text", "textarea", "email", "url", "tel", "number", "month", "date", "checkbox", "radio", "select", "combo", "file", "add"].includes(kind)) return null;
    const { group, row } = groupFor(el);
    const { label, option, hints, evidence, letter } = labels(el);
    if (restricted(evidence) || !safeButton(el)) return null;
    let name = label;
    if (kind === "add") {
      name = text(el);
      if (board !== "Workday" || !group || !/^add(?: another)?(?: (?:job|work experience|education|school|website))?$/i.test(name) ||
          !/^add(?:-?Button|AnotherButton|Another|WorkExperience|Education|Website)?$/i.test(automation(el))) return null;
    }
    if (!name || (kind === "radio" && !option)) return null;
    let selected = "";
    if (kind === "radio") {
      // Selecting a radio implicitly clears its checked sibling. Include that
      // sibling in both preview and validation, even if it cannot be filled.
      if (!el.name) return null;
      const checked = [...document.querySelectorAll('input[type="radio"]:checked')]
        .find(other => other.form === el.form && other.name === el.name);
      if (checked) {
        if (!visible(checked) || !safeButton(checked)) return null;
        const prior = labels(checked);
        if (!prior.option || restricted(prior.evidence) || prior.label !== name) return null;
        selected = prior.option;
      }
    }
    let options = [];
    if (kind === "select") options = [...el.options].filter(o => !o.matches(":disabled") && !o.hidden);
    if (kind === "combo") {
      const lists = [...byIds(el, "aria-controls"), ...byIds(el, "aria-owns")]
        .filter(list => attr(list, "role") === "listbox" && visible(list));
      if (lists.length === 1) options = [...lists[0].querySelectorAll('[role="option"]')]
        .filter(o => visible(o) && safeButton(o) && ["LI", "DIV", "SPAN", "BUTTON"].includes(o.tagName) &&
          !o.querySelector('a, button, input, [role=link]') && !restricted(text(o)));
    }
    const choices = options.map(o => clean(kind === "select" ? o.label : text(o), 300));
    const existingFile = kind === "file" && (el.files?.length ||
      [...document.querySelectorAll('[data-automation-id*="fileName" i], [data-automation-id*="uploadedFile" i], [data-automation-id*="removeFile" i], [class*="file-name"], [class*="filename"], [aria-label^="Remove file" i]')].some(visible));
    const selectedText = kind === "select" ? el.selectedOptions[0]?.label || "" : "";
    const placeholder = !el.value && /^(?:[-–—\s]*|(?:please )?(?:select|choose)\b.*)$/i.test(selectedText.trim());
    const buttonChoice = kind === "combo" && el.tagName === "BUTTON" ? text(el) : "";
    const emptyButton = board === "Workday" && /^(?:please )?(?:select|choose)(?: one)?$/i.test(buttonChoice.trim());
    const current = kind === "file" ? (existingFile ? "File already selected" : "") :
      kind === "radio" || kind === "checkbox" ? el.checked :
      kind === "select" ? placeholder ? "" : selectedText :
      buttonChoice ? emptyButton ? "" : buttonChoice : el.value || "";
    const field = {
      index, label: name, hints, group, row, kind, option, choices, current, selected,
      placeholder: attr(el, "placeholder"), required: el.required || attr(el, "aria-required") === "true",
      maxLength: el.maxLength, accept: attr(el, "accept"), letter,
    };
    if (board === "Workday" && group === "experience" && ["text", "number"].includes(kind)) {
      const unit = /dateSection(Month|Year)-input$/i.exec(el.id) || /^dateSection(Month|Year)-input$/i.exec(automation(el));
      if (unit) field.dateUnit = unit[1].toLowerCase();
    }
    // An identical-looking replacement node, changed option value, reparented
    // input or a changed form target all invalidate the approval.
    const signature = JSON.stringify([field, evidence, el.type, el.form?.action, el.form?.method,
      el.min, el.max, el.pattern, el.step, el.name, el.id, el.value, el.checked, el.selectedIndex,
      options.map(o => [o.value, o.id]), attr(el, "aria-controls"), attr(el, "role")]);
    return { el, parent: el.parentElement, form: el.form, field, options, signature };
  }

  function capture(board) {
    const page = step();
    const entries = [];
    if (!["Sign in", "Voluntary Disclosures", "Review"].includes(page)) {
      const nodes = document.querySelectorAll(controls);
      if (nodes.length > 1200) throw new Error("Review this large form manually.");
      for (const el of nodes) {
        const entry = describe(el, board, entries.length);
        if (entry) entries.push(entry);
      }
    }
    return { page, entries };
  }

  function same(a, b) {
    return b && a.el === b.el && a.form === b.form && a.parent === b.parent &&
      a.signature === b.signature && a.options.every((o, i) => o === b.options[i]);
  }
  const active = url => window === window.top && document.visibilityState === "visible" && location.href === url;

  function inspect(url, board) {
    snapshot = null;
    if (!active(url)) return null;
    const { page, entries } = capture(board);
    const token = crypto.randomUUID();
    snapshot = { token, url, board, entries, page, created: Date.now() };
    return { token, step: page, fields: entries.map(e => e.field) };
  }

  function inputEvents(el) {
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function write(entry, action, board) {
    const { el, field, options } = entry;
    const { kind } = field;
    const { value } = action;
    if (field.letter) return false;
    if (kind === "add") {
      el.click();
      return "requested";
    }
    if (kind === "file") {
      if (field.current || el.files.length || !action.file || value !== action.file.name) return false;
      const binary = atob(action.file.base64);
      const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], value, { type: action.file.mime }));
      el.files = transfer.files;
      inputEvents(el);
      return el.files[0]?.name === value && el.files[0]?.size === bytes.length;
    }
    if (kind === "checkbox" || kind === "radio") {
      if (typeof value !== "boolean" || (kind === "radio" && !value)) return false;
      if (el.checked !== value) el.click();
      return el.checked === value;
    }
    if (kind === "select" || kind === "combo") {
      const choice = options[action.choice];
      if (!choice || field.choices[action.choice] !== value) return false;
      if (kind === "combo") {
        if (!visible(choice) || !safeButton(choice)) return false;
        choice.click();
        return key(el.value || text(el)) === key(value);
      }
      el.selectedIndex = choice.index;
      inputEvents(el);
      return el.selectedOptions[0] === choice;
    }
    if (typeof value !== "string" || !value || (el.maxLength >= 0 && value.length > el.maxLength)) return false;
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    // Use the native setter so React observes the input/change pair.
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    inputEvents(el);
    if (board === "Workday") el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return el.value === value && el.validity.valid;
  }

  function apply(token, actions) {
    const before = snapshot;
    snapshot = null;
    const stale = { stale: true, results: [] };
    if (!before || token !== before.token || !active(before.url) || Date.now() - before.created > 300000 ||
        !actions.length || new Set(actions.map(a => a.index)).size !== actions.length) return stale;
    const { entries, page, board, url } = before;
    const now = capture(board);
    if (now.page !== page || entries.length !== now.entries.length || !entries.every((e, i) => same(e, now.entries[i]))) return stale;
    if (actions.some(a => !entries[a.index] || (entries[a.index].field.kind === "add" && actions.length !== 1))) return stale;
    const results = [];
    const verified = [...entries];
    for (const action of actions) {
      const entry = entries[action.index];
      if (!active(url) || step() !== page || !same(entry, describe(entry.el, board, action.index))) return { stale: true, results };
      // A site can synchronously rerender a matched row in response to an
      // earlier input. An unchanged description alone is not enough evidence
      // that it still belongs to the company, school or dates we previewed.
      if (entry.field.group && verified.some(other => other !== entry &&
          other.field.group === entry.field.group && other.field.row === entry.field.row &&
          !same(other, describe(other.el, board, other.field.index)))) return { stale: true, results };
      let status;
      try {
        const result = write(entry, action, board);
        status = result === "requested" ? result : result && entry.el.isConnected ? "filled" : "check";
      } catch { status = "check"; }
      results.push({ index: action.index, status });
      if (entry.field.group && status !== "requested") {
        const updated = describe(entry.el, board, action.index);
        if (!updated || status !== "filled" || updated.field.label !== entry.field.label ||
            updated.field.group !== entry.field.group || updated.field.row !== entry.field.row ||
            updated.field.kind !== entry.field.kind) return { stale: true, results };
        verified[action.index] = updated;
      }
    }
    return { stale: false, results };
  }

  if (!globalThis.YDYDocument) {
    window.addEventListener("pagehide", () => { snapshot = null; });
    document.addEventListener("visibilitychange", () => { snapshot = null; });
    globalThis.YDYDocument = Object.freeze({ VERSION, inspect, apply });
  }
})();
