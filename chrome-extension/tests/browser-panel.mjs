// Chrome's native popup and side panel are separate targets, outside
// Playwright's tab list. Use Chrome's testing protocol to drive real clicks.
import { setTimeout as delay } from "node:timers/promises";

export async function poll(fn) {
  const until = Date.now() + 5000;
  do {
    const value = await fn();
    if (value) return value;
    await delay(40);
  } while (Date.now() < until);
  throw new Error("Timed out waiting for " + fn.toString().slice(0, 160));
}

export async function openPopup(browser, id, url) {
  const { targetInfos } = await browser.send("Target.getTargets", { filter: [{type: "tab"}] });
  const tab = targetInfos.find(target => target.url === url);
  if (!tab) throw new Error("No synthetic application tab");
  await browser.send("Extensions.triggerAction", { id, targetId: tab.targetId });
  return surface(browser, "chrome-extension://" + id + "/popup.html");
}

export async function surface(browser, url) {
  const { targetId } = await poll(async () =>
    (await browser.send("Target.getTargets")).targetInfos.find(t => t.url === url));
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: false });
  let sequence = 0;
  function command(method, params = {}) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const done = () => {
        browser.off("Target.receivedMessageFromTarget", onMessage);
        clearTimeout(timer);
      };
      const onMessage = m => {
        if (m.sessionId !== sessionId) return;
        const response = JSON.parse(m.message);
        if (response.id !== id) return;
        done();
        if (response.error) reject(new Error(response.error.message));
        else resolve(response.result);
      };
      const timer = setTimeout(() => { done(); reject(new Error("Timeout in " + method)); }, 4000);
      browser.on("Target.receivedMessageFromTarget", onMessage);
      const message = JSON.stringify({method, id, params});
      browser.send("Target.sendMessageToTarget", {sessionId, message}).catch(err => { done(); reject(err); });
    });
  }
  async function run(expression) {
    const r = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  }
  async function click(selector) {
    const pos = await poll(() => run(`(() => {
      const e = document.querySelector(${JSON.stringify(selector)});
      if (!e || e.disabled || !e.offsetWidth) return;
      e.scrollIntoView({block: "center"});
      const r = e.getBoundingClientRect();
      return {x: r.x + r.width / 2, y: r.y + r.height / 2};
    })()`));
    for (const type of ["mousePressed", "mouseReleased"]) {
      await command("Input.dispatchMouseEvent", {type, ...pos, button: "left", clickCount: 1});
    }
  }
  async function capture(width, height, scroll) {
    if (width) await command("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false});
    if (scroll) await run(scroll);
    await delay(100);
    return (await command("Page.captureScreenshot", {format:"png"})).data;
  }
  return { run, click, capture };
}
