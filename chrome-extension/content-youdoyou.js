(() => {
  if (window.__YOUDOYOU_BRIDGE_LOADED__) return;
  window.__YOUDOYOU_BRIDGE_LOADED__ = true;

  const VERSION = "1.0.0";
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

  async function pushCurrentState(type = "YOUDOYOU_EXT_READY") {
    try {
      const res = await chrome.runtime.sendMessage({ type: "GET_SAVED_JOBS" });
      if (res?.ok) {
        postToPage(type, {
          jobs: res.jobs || [],
          pendingEvaluateId: res.pendingEvaluateId || null,
        });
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
        case "YOUDOYOU_WEB_PING":
        case "YOUDOYOU_WEB_GET_JOBS": {
          await pushCurrentState("YOUDOYOU_EXT_READY");
          break;
        }
        case "YOUDOYOU_WEB_REMOVE_JOB": {
          const res = await chrome.runtime.sendMessage({
            type: "REMOVE_JOB",
            id: msg.id,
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
          });
          if (res?.ok) {
            postToPage("YOUDOYOU_EXT_JOBS", { jobs: res.jobs || [] });
          }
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
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "YDY_JOBS_UPDATED") {
      postToPage("YOUDOYOU_EXT_JOBS", { jobs: msg.jobs || [] });
    } else if (msg?.type === "YDY_OPEN_IMPORT_MODAL") {
      postToPage("YOUDOYOU_EXT_OPEN_IMPORT", {
        jobs: msg.jobs || [],
        evaluateJobId: msg.evaluateJobId || null,
      });
    }
  });

  // Announce presence right away
  void pushCurrentState("YOUDOYOU_EXT_READY");
})();
