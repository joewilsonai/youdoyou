(() => {
  const byId = id => document.getElementById(id);
  const status = byId("status"), details = byId("details"), job = byId("job");
  const preview = byId("preview"), fill = byId("fill");
  let review = null, generation = 0, busy = false;

  function node(parent, type, content, className) {
    const el = document.createElement(type);
    if (content !== undefined) el.textContent = content;
    if (className) el.className = className;
    parent.appendChild(el);
    return el;
  }

  function reset(message) {
    generation++;
    review = null;
    busy = false;
    job.textContent = "";
    status.textContent = message;
    details.replaceChildren();
    fill.hidden = true;
    preview.disabled = false;
  }

  function selection() {
    return review?.plan.proposed.filter(item => item.box.checked && !item.box.disabled) || [];
  }

  function refresh() {
    for (const item of review?.plan.proposed || []) {
      if (item.requiresYear !== undefined) {
        item.box.disabled = !review.plan.proposed.find(year => year.index === item.requiresYear)?.box.checked;
        if (item.box.disabled) item.box.checked = false;
      }
    }
    preview.disabled = busy;
    fill.disabled = busy || !selection().length;
    fill.textContent = "Fill selected fields (" + selection().length + ")";
  }

  function trusted(button, action) {
    button.addEventListener("click", async event => {
      if (!event.isTrusted || event.currentTarget !== button || !button.isConnected || button.disabled ||
          busy || document.visibilityState !== "visible" || window.top !== window) return;
      const start = generation;
      busy = true;
      refresh();
      try {
        await action(start);
      } catch (error) {
        if (start === generation) reset(error instanceof ReviewError ? error.message :
          "This page could not be checked. Use the extension icon on the active application tab, then preview again.");
      } finally {
        if (start === generation) {
          busy = false;
          refresh();
        }
      }
    });
  }

  class ReviewError extends Error {}
  function ensure(start) {
    if (start !== generation || document.visibilityState !== "visible") throw new ReviewError("Preview this page again.");
  }
  async function ask(type, target, extra = {}) {
    const reply = await chrome.runtime.sendMessage({
      type, tabId: target.tabId, url: target.url, revision: target.revision, ...extra,
    });
    if (!reply?.ok) throw new ReviewError(reply?.error || "The application changed. Preview again.");
    return reply;
  }

  async function activeTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || tab.pendingUrl || !YDYForms.posting(tab.url)) {
      throw new ReviewError("Open a Workday, Greenhouse, Lever or Ashby job you shared from Studio.");
    }
    return { tabId: tab.id, url: tab.url };
  }

  async function run(target, func, args) {
    const [response] = await chrome.scripting.executeScript({
      target: { tabId: target.tabId, documentIds: [target.documentId] },
      world: "ISOLATED", func, args,
    });
    if (response?.frameId !== 0 || response.documentId !== target.documentId || !response.result) {
      throw new ReviewError("The page changed. Preview it again.");
    }
    return response.result;
  }

  async function validate(start, current) {
    const active = await activeTab();
    if (!current || active.tabId !== current.tabId || active.url !== current.url) {
      throw new ReviewError("The active application changed. Preview again.");
    }
    await ask("PANEL_VALIDATE", current);
    ensure(start);
  }

  function remaining(items, allowSave) {
    if (!items.length) return;
    node(details, "h2", "For you to finish");
    for (const item of items) {
      const row = node(details, "div", undefined, "item");
      node(row, "strong", item.label + (item.required ? " · Required" : ""));
      if (item.reason) node(row, "p", item.reason);
      if (item.question && allowSave) {
        const input = node(row, "input");
        input.type = "text";
        input.maxLength = 2000;
        input.autocomplete = "off";
        input.setAttribute("aria-label", "Your answer to " + item.question);
        input.placeholder = "Your answer, if you want to save it";
        const save = node(row, "button", "Save my answer for next time");
        save.type = "button";
        trusted(save, async start => {
          const current = review;
          const answer = YDYForms.savedAnswer({ question: item.question, answer: input.value, source: "user" });
          if (!answer) {
            status.textContent = "Enter a work-related answer only. Keep sensitive details on the application.";
            return;
          }
          await validate(start, current);
          const reply = await ask("PANEL_ANSWER", current, { question: answer.question, answer: answer.answer });
          if (start === generation || (!review && status.textContent === changedMessage)) {
            reset(reply.delivered ?
              "Answer sent to Studio. Check Studio for confirmation, then preview again to use it." :
              "Saved for this session only. Keep Studio open to save it for next time. Preview again to use it.");
          }
        });
      }
    }
  }

  const stepInstructions = {
    "Sign in": "Sign in or create your account yourself. Preview again on the next page.",
    "Voluntary Disclosures": "These choices are yours. Finish this step manually.",
    "Review": "Check every answer and file. Only you can submit this application.",
  };

  function showPreview(current) {
    const { plan, step } = current;
    review = current;
    details.replaceChildren();
    status.textContent = stepInstructions[step] || (plan.proposed.length ?
      "Uncheck anything you want to skip. Your approved résumé starts selected if there’s an empty spot for it." :
      "No changes selected. Check your answers and continue on the application.");
    for (const action of plan.add) {
      const button = node(details, "button", action.label + " · " + action.missing + " missing");
      button.type = "button";
      trusted(button, start => commit(start, [action], true));
    }
    if (plan.proposed.length) node(details, "h2", "What to fill");
    for (const item of plan.proposed) {
      const row = node(details, "label", undefined, "item");
      const box = node(row, "input");
      box.type = "checkbox";
      box.checked = !item.previous && !item.original && !item.evidence;
      box.addEventListener("change", refresh);
      item.box = box;
      const section = node(row, "span");
      node(section, "strong", item.label);
      if (item.previous) node(section, "small", "Replace " + item.previous);
      if (item.original) {
        node(section, "small", "Original · " + item.original);
        node(section, "small", "Select to use curved quotes for Workday. Your résumé stays unchanged.");
      }
      if (item.requiresYear !== undefined) node(section, "small", "Select the year first.");
      node(section, "p", item.display, "value");
      if (item.saved) node(section, "small", "Your saved answer");
      if (item.evidence) {
        node(section, "small", "Check this résumé line before selecting the answer.");
        node(section, "p", item.evidence, "value");
      }
      if (item.file) {
        const size = Math.ceil(item.file.base64.length * .75 / 1024);
        node(section, "small", size + " KB · " + (item.file.mime === "application/pdf" ? "PDF" : "Word") +
          " · The site may upload this file immediately.");
      }
    }
    remaining(plan.manual, true);
    if (plan.unchanged.length) node(details, "p", "Already matched · " + plan.unchanged.join(", "));
    fill.hidden = !plan.proposed.length;
    refresh();
    window.scrollTo(0, 0);
  }

  trusted(preview, async start => {
    review = null;
    fill.hidden = true;
    job.textContent = "";
    details.replaceChildren();
    status.textContent = "Checking this page…";
    const target = await activeTab();
    const { packet, revision } = await ask("PANEL_REVIEW", target);
    ensure(start);
    const posting = YDYForms.posting(target.url);
    if (!packet?.approved || !revision || posting.id !== YDYForms.posting(packet.directApplyUrl)?.id) {
      throw new ReviewError("Share the approved resume for this exact job.");
    }
    const [reader] = await chrome.scripting.executeScript({
      target: { tabId: target.tabId, frameIds: [0] }, world: "ISOLATED",
      files: ["forms-policy.js", "content-ats.js"],
    });
    ensure(start);
    if (!reader?.documentId || reader.frameId !== 0) throw new ReviewError("Refresh the application tab and try again.");
    const current = { ...target, revision, documentId: reader.documentId };
    const view = await run(current, (url, board) => globalThis.YDYDocument.inspect(url, board), [target.url, posting.board]);
    await validate(start, current);
    const plan = YDYPlan(view, packet, posting.board);
    await ask("PANEL_PROGRESS", current, { step: view.step });
    ensure(start);
    job.textContent = packet.title + " at " + packet.company + "\n" + posting.url + "\n" + posting.board + " · " + view.step;
    if (posting.board === "Workday" && !stepInstructions[view.step]) {
      job.textContent += "\nCheck the signed-in Workday account before filling." +
        (packet.email ? "\nRésumé email · " + packet.email : "");
    }
    showPreview({ ...current, plan, token: view.token, step: view.step });
  });

  async function commit(start, items, adding = false) {
    const current = review;
    if (!current || !items.length) return;
    await validate(start, current);
    // No page receives an entire resume, the other rows or the saved-answer list.
    const actions = items.map(({ index, value, choice, file }) => ({
      index, ...(value !== undefined && { value }), ...(choice !== undefined && { choice }), ...(file && { file }),
    }));
    const response = await run(current, (token, approved) => globalThis.YDYDocument.apply(token, approved), [current.token, actions]);
    ensure(start);
    review = null;
    fill.hidden = true;
    details.replaceChildren();
    const results = new Map(response.results.map(result => [result.index, result.status]));
    if (adding) {
      status.textContent = results.get(items[0].index) === "requested" ?
        "Row requested. Check the new row on the page, then preview again." : "The page changed. Preview again before adding a row.";
    } else {
      const filled = items.filter(item => results.get(item.index) === "filled");
      status.textContent = (response.stale ? "The form changed. Preview again. " : "") +
        filled.length + " of " + items.length + " selected fields filled. Check them before continuing on the site.";
      if (filled.length) node(details, "h2", "Filled on this page");
      for (const item of filled) node(details, "p", item.label + " · " + item.display, "item");
      const left = current.plan.proposed.filter(item => results.get(item.index) !== "filled").map(item => ({
        label: item.label, reason: results.has(item.index) ? "Couldn’t confirm. Check it on the page." :
          item.box.checked ? "Page changed before this field." : "Left as you chose.",
      }));
      remaining([...left, ...current.plan.manual], false);
      if (current.plan.add.length) node(details, "p", "More rows needed. Preview again to add one at a time.");
      node(details, "h2", "Check before continuing");
      node(details, "p", "Confirm dates, selections and file uploads. Continue on the site, then preview the next page here.");
    }
    window.scrollTo(0, 0);
  }

  trusted(fill, start => commit(start, selection()));
  const changedMessage = "Your shared information changed. Preview again.";
  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === "session" && changes.ydy_form_session) || (area === "local" && changes.ydy_owner_id)) reset(changedMessage);
  });
  chrome.tabs.onActivated.addListener(() => reset("Tab changed. Preview the current page."));
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if ((tabId === review?.tabId || busy) && (change.url || change.status === "loading")) reset("Application changed. Preview this page.");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") reset("Preview this page to review it again.");
  });
})();
