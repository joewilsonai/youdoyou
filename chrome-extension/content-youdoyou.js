(() => {
  const VERSION = "2.4.2";
  if (window.__YOUDOYOU_BRIDGE_VERSION__ === VERSION) return;
  window.__YOUDOYOU_BRIDGE_VERSION__ = VERSION;
  document.documentElement.dataset.youdoyouExtension = VERSION;

  let ownerId = null;
  let disconnected = false;

  function postToPage(type, payload = {}) {
    if (!ownerId) return;
    window.postMessage(
      { source: "youdoyou-extension", version: VERSION, type, ownerId, ...payload },
      window.location.origin
    );
  }

  async function send(message) {
    const owner = ownerId;
    if (!owner) return null;
    const response = await chrome.runtime.sendMessage({ ...message, ownerId: owner });
    return owner === ownerId ? response : null;
  }

  function disconnect(owner) {
    disconnected = true;
    ownerId = null;
    return chrome.runtime.sendMessage({
      type: "CLEAR_ALL_JOBS", accountWiped: true, ownerId: owner || null,
    }).catch(() => {});
  }

  // Dispatch into the worker synchronously, even if the tab is about to navigate.
  window.addEventListener("youdoyou:disconnect", (event) => {
    void disconnect(event.detail);
  });

  async function pushCurrentState(
    type = "YOUDOYOU_EXT_READY",
    consumePendingInbox = false
  ) {
    try {
      const res = await send({ type: "GET_SAVED_JOBS" });
      if (res?.ok) {
        postToPage(type, {
          jobs: res.jobs || [],
          pendingEvaluateId: res.pendingEvaluateId || null,
          inboxItems: res.inboxItems || [],
          applyPacket: res.applyPacket || null,
          applicationProgress: res.applicationProgress || null,
        });

        if (consumePendingInbox && res.pendingOpenInbox === "1") {
          postToPage("YOUDOYOU_EXT_OPEN_INBOX", {
            inboxItems: res.inboxItems || [],
          });
          void send({ type: "CLEAR_PENDING_OPEN_INBOX" })
            .catch(() => {});
        }
      }
    } catch {
      // Ignore if service worker is temporarily sleeping
    }
  }

  // Listen for messages from YouDoYou web app
  window.addEventListener("message", async (event) => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== "youdoyou-web") return;

    try {
      if (msg.type === "YOUDOYOU_WEB_CLEAR_ALL") {
        await disconnect(msg.ownerId);
        return;
      }
      if (disconnected || typeof msg.ownerId !== "string" || !msg.ownerId) return;
      if (!ownerId && msg.type === "YOUDOYOU_WEB_PING") {
        const paired = await chrome.runtime.sendMessage({
          type: "CONNECT_STUDIO", ownerId: msg.ownerId,
        });
        if (disconnected || !paired?.ok || paired.ownerId !== msg.ownerId) return;
        ownerId = paired.ownerId;
      }
      if (ownerId !== msg.ownerId) return;
      switch (msg.type) {
        case "YOUDOYOU_WEB_PING": {
          await pushCurrentState("YOUDOYOU_EXT_READY", true);
          break;
        }
        case "YOUDOYOU_WEB_GET_JOBS": {
          await pushCurrentState("YOUDOYOU_EXT_READY", false);
          break;
        }
        case "YOUDOYOU_WEB_REMOVE_JOB": {
          const res = await send({
            type: "REMOVE_JOB",
            id: msg.id,
            key: msg.key,
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_JOBS", { jobs: res.jobs || [] });
          }
          break;
        }
        case "YOUDOYOU_WEB_MARK_IMPORTED": {
          const res = await send({
            type: "MARK_IMPORTED",
            ids: msg.ids || [],
            workspaceMap: msg.workspaceMap || {},
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_JOBS", { jobs: res.jobs || [] });
          }
          break;
        }
        case "YOUDOYOU_WEB_CLEAR_PENDING": {
          await send({ type: "CLEAR_PENDING_EVALUATE" });
          break;
        }
        case "YOUDOYOU_WEB_CLEAR_IMPORTED": {
          const res = await send({
            type: "CLEAR_IMPORTED",
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_JOBS", { jobs: res.jobs || [] });
          }
          break;
        }
        case "YOUDOYOU_WEB_SET_APPLY_PACKET": {
          const res = await send({ type: "SET_APPLY_PACKET", packet: msg.packet });
          if (res) postToPage("YOUDOYOU_EXT_APPLY_PACKET", {
            ok: res.ok === true,
            applyPacket: res.applyPacket || null,
            error: res.error,
          });
          break;
        }

        // --- Phase C: LinkedIn Inbox Agent ---
        case "YOUDOYOU_WEB_GET_INBOX": {
          const res = await send({
            type: "GET_INBOX_CAPTURES",
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_INBOX", {
              inboxItems: res.inboxItems || [],
            });
          }
          break;
        }
        case "YOUDOYOU_WEB_REMOVE_INBOX": {
          const res = await send({
            type: "REMOVE_INBOX_CAPTURE",
            id: msg.id,
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_INBOX", {
              inboxItems: res.inboxItems || [],
            });
          }
          break;
        }
        case "YOUDOYOU_WEB_MARK_INBOX_PROCESSED": {
          const res = await send({
            type: "MARK_INBOX_PROCESSED",
            ids: msg.ids || (msg.id ? [msg.id] : []),
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_INBOX", {
              inboxItems: res.inboxItems || [],
            });
          }
          break;
        }
        case "YOUDOYOU_WEB_CLEAR_INBOX": {
          const res = await send({
            type: "CLEAR_INBOX_CAPTURES",
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_INBOX", {
              inboxItems: res.inboxItems || [],
            });
          }
          break;
        }
        case "YOUDOYOU_WEB_CLEAR_PENDING_INBOX": {
          await send({
            type: "CLEAR_PENDING_OPEN_INBOX",
          });
          break;
        }

        default:
          break;
      }
    } catch {
      // Ignore transient worker errors
    }
  });

  // Listen for live pushes from the extension background worker
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!ownerId || msg?.ownerId !== ownerId) return;
    if (msg?.type === "YDY_JOBS_UPDATED") {
      postToPage("YOUDOYOU_EXT_JOBS", { jobs: msg.jobs || [] });
      sendResponse({ ok: true });
    } else if (msg?.type === "YDY_OPEN_IMPORT_MODAL") {
      postToPage("YOUDOYOU_EXT_OPEN_IMPORT", {
        jobs: msg.jobs || [],
        evaluateJobId: msg.evaluateJobId || null,
      });
      sendResponse({ ok: true });
    } else if (msg?.type === "YDY_INBOX_UPDATED") {
      postToPage("YOUDOYOU_EXT_INBOX", { inboxItems: msg.inboxItems || [] });
      sendResponse({ ok: true });
    } else if (msg?.type === "YDY_OPEN_INBOX_MODAL") {
      postToPage("YOUDOYOU_EXT_OPEN_INBOX", {
        inboxItems: msg.inboxItems || [],
      });
      void send({ type: "CLEAR_PENDING_OPEN_INBOX" })
        .catch(() => {});
      sendResponse({ ok: true });
    } else if (msg.type === "YDY_APPLICATION_PROGRESS") {
      postToPage("YOUDOYOU_EXT_APPLICATION_PROGRESS", msg.progress);
      sendResponse({ ok: true });
    } else if (msg.type === "YDY_SAVE_ANSWER") {
      postToPage("YOUDOYOU_EXT_SAVE_ANSWER", {
        workspaceId: msg.workspaceId, question: msg.question, answer: msg.answer,
        answerSource: "user",
      });
      sendResponse({ ok: true });
    }
  });

  // Storage updates are global across all sites. Only forward messages sent
  // by the worker for this specific origin and account.
  chrome.storage.onChanged.addListener((changes, area) => {
    const changed = changes.ydy_owner_id;
    if (area === "local" && ownerId && changed?.oldValue === ownerId && changed.newValue !== ownerId) {
      ownerId = null;
      disconnected = true;
    }
  });

  // A late content-script injection must also pick up an opted-out Studio.
  window.dispatchEvent(new Event("youdoyou:available"));
})();
