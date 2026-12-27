(() => {
  const VERSION = "2.1.1";
  if (window.__YOUDOYOU_BRIDGE_VERSION__ === VERSION) {
    // Already running this version — just re-announce full state
    chrome.runtime
      .sendMessage({ type: "GET_SAVED_JOBS" })
      .then((res) => {
        if (res?.ok) {
          window.postMessage(
            {
              source: "youdoyou-extension",
              version: VERSION,
              type: "YOUDOYOU_EXT_READY",
              jobs: res.jobs || [],
              pendingEvaluateId: res.pendingEvaluateId || null,
              inboxItems: res.inboxItems || [],
              applyPacket: res.applyPacket || null,
            },
            window.location.origin
          );
        }
      })
      .catch(() => {});
    return;
  }
  window.__YOUDOYOU_BRIDGE_VERSION__ = VERSION;
  document.documentElement.dataset.youdoyouExtension = VERSION;

  function postToPage(type, payload = {}) {
    window.postMessage(
      {
        source: "youdoyou-extension",
        version: VERSION,
        type,
        ...payload,
      },
      window.location.origin
    );
  }

  async function pushCurrentState(
    type = "YOUDOYOU_EXT_READY",
    consumePendingInbox = false
  ) {
    try {
      const res = await chrome.runtime.sendMessage({ type: "GET_SAVED_JOBS" });
      if (res?.ok) {
        postToPage(type, {
          jobs: res.jobs || [],
          pendingEvaluateId: res.pendingEvaluateId || null,
          inboxItems: res.inboxItems || [],
          applyPacket: res.applyPacket || null,
        });

        if (consumePendingInbox && res.pendingOpenInbox === "1") {
          postToPage("YOUDOYOU_EXT_OPEN_INBOX", {
            inboxItems: res.inboxItems || [],
          });
          void chrome.runtime
            .sendMessage({ type: "CLEAR_PENDING_OPEN_INBOX" })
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
          const res = await chrome.runtime.sendMessage({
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
          const res = await chrome.runtime.sendMessage({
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
          await chrome.runtime.sendMessage({ type: "CLEAR_PENDING_EVALUATE" });
          break;
        }
        case "YOUDOYOU_WEB_CLEAR_IMPORTED": {
          const res = await chrome.runtime.sendMessage({
            type: "CLEAR_IMPORTED",
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_JOBS", { jobs: res.jobs || [] });
          }
          break;
        }
        case "YOUDOYOU_WEB_CLEAR_ALL": {
          const res = await chrome.runtime.sendMessage({
            type: "CLEAR_ALL_JOBS",
            accountWiped: true,
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_JOBS", { jobs: res.jobs || [] });
          }
          break;
        }

        // --- Phase B: ATS Apply Packet ---
        case "YOUDOYOU_WEB_SET_APPLY_PACKET": {
          const res = await chrome.runtime.sendMessage({
            type: "SET_APPLY_PACKET",
            packet: msg.packet ?? msg.applyPacket ?? null,
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_APPLY_PACKET", {
              applyPacket: res.applyPacket ?? null,
            });
          }
          break;
        }
        case "YOUDOYOU_WEB_GET_APPLY_PACKET": {
          const res = await chrome.runtime.sendMessage({
            type: "GET_APPLY_PACKET",
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_APPLY_PACKET", {
              applyPacket: res.applyPacket ?? null,
            });
          }
          break;
        }

        // --- Phase C: LinkedIn Inbox Agent ---
        case "YOUDOYOU_WEB_GET_INBOX": {
          const res = await chrome.runtime.sendMessage({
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
          const res = await chrome.runtime.sendMessage({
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
          const res = await chrome.runtime.sendMessage({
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
          const res = await chrome.runtime.sendMessage({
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
          await chrome.runtime.sendMessage({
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
      void chrome.runtime
        .sendMessage({ type: "CLEAR_PENDING_OPEN_INBOX" })
        .catch(() => {});
      sendResponse({ ok: true });
    } else if (msg?.type === "YDY_APPLY_PACKET_UPDATED") {
      postToPage("YOUDOYOU_EXT_APPLY_PACKET", {
        applyPacket: msg.applyPacket ?? null,
      });
      sendResponse({ ok: true });
    }
  });

  // Belt-and-suspenders real-time sync directly from chrome.storage.local changes
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.ydy_saved_jobs) {
      const nextJobs = Array.isArray(changes.ydy_saved_jobs.newValue)
        ? changes.ydy_saved_jobs.newValue
        : [];
      postToPage("YOUDOYOU_EXT_JOBS", { jobs: nextJobs });
    }
    if (changes.ydy_inbox_captures) {
      const nextInbox = Array.isArray(changes.ydy_inbox_captures.newValue)
        ? changes.ydy_inbox_captures.newValue
        : [];
      postToPage("YOUDOYOU_EXT_INBOX", { inboxItems: nextInbox });
    }
    if (changes.ydy_apply_packet) {
      const nextPacket =
        changes.ydy_apply_packet.newValue &&
        typeof changes.ydy_apply_packet.newValue === "object"
          ? changes.ydy_apply_packet.newValue
          : null;
      postToPage("YOUDOYOU_EXT_APPLY_PACKET", { applyPacket: nextPacket });
    }
  });

  // Announce presence right away
  void pushCurrentState("YOUDOYOU_EXT_READY", false);
})();
