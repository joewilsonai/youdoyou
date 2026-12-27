// Offline browser fixture harness. A fresh profile, anonymous blank document,
// and inherited pipes only. No server, installed extensions or HTTP navigation.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

const binary = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  // Prefer the native Linux binary. A launcher can close inherited CDP pipes.
  "/opt/google/chrome/chrome", "/usr/bin/google-chrome",
  "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);

export async function offlineDOM(t) {
  if (!binary) {
    t.skip("Install Chrome or Chromium to exercise the DOM fixtures.");
    return;
  }
  const profile = mkdtempSync(join(tmpdir(), "youdoyou-fixture-"));
  const proc = spawn(binary, [
    "--headless=new", "--disable-gpu", "--disable-extensions", "--no-first-run", "--no-default-browser-check",
    "--disable-background-networking", "--disable-sync", "--disable-component-update", "--disable-breakpad",
    "--disable-default-apps", "--disable-domain-reliability", "--disable-client-side-phishing-detection",
    "--disable-features=OptimizationHints,MediaRouter,Translate", "--host-resolver-rules=MAP * ~NOTFOUND",
    "--proxy-server=http://127.0.0.1:0", "--password-store=basic", "--use-mock-keychain",
    "--remote-debugging-pipe", "--user-data-dir=" + profile, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
  let buffer = "", serial = 0, sessionId, stderr = "";
  const pending = new Map();
  proc.stderr.on("data", value => { stderr = (stderr + value).slice(-800); });
  proc.stdio[4].setEncoding("utf8");
  proc.stdio[4].on("data", data => {
    const parts = (buffer + data).split("\0");
    buffer = parts.pop();
    for (const part of parts) {
      const { id, result, error } = JSON.parse(part);
      const listener = pending.get(id);
      if (listener) {
        pending.delete(id);
        if (error) listener.reject(new Error(error.message));
        else listener.resolve(result);
      }
    }
  });
  let disconnected;
  function fail(reason) {
    disconnected ??= new Error("Browser connection ended (" + reason + "). " + stderr);
    for (const { reject } of pending.values()) reject(disconnected);
    pending.clear();
  }
  proc.on("exit", (code, signal) => fail(signal || code));
  proc.on("error", error => fail(error.code));
  // Linux may reset the read pipe as a normal part of closing Chrome.
  // No pending command can succeed after either pipe closes.
  for (const pipe of [proc.stdio[3], proc.stdio[4]]) {
    pipe.on("error", error => fail(error.code));
    pipe.on("close", () => fail("closed pipe"));
  }
  function call(method, params = {}) {
    if (disconnected) return Promise.reject(disconnected);
    return new Promise((resolve, reject) => {
      const id = ++serial;
      pending.set(id, { resolve, reject });
      proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }
  t.after(async () => {
    if (proc.exitCode === null && !proc.signalCode) {
      const closed = once(proc, "exit");
      proc.kill("SIGTERM");
      await closed;
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  });
  const { targetInfos } = await call("Target.getTargets");
  const blank = targetInfos.find(info => info.type === "page" && info.url === "about:blank");
  const { targetId } = blank || await call("Target.createTarget", { url: "about:blank" });
  ({ sessionId } = await call("Target.attachToTarget", { targetId, flatten: true }));
  await call("Network.enable");
  await call("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  // about:blank lacks the secure-context randomUUID method available on HTTPS.
  await call("Runtime.evaluate", { expression: 'crypto.randomUUID ??= () => String(Math.random())' });
  const { frameTree } = await call("Page.getFrameTree");
  return {
    async load(html) {
      const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'">';
      await call("Page.setDocumentContent", { frameId: frameTree.frame.id, html: "<!DOCTYPE html>" + csp + html });
    },
    async press(selector) {
      const coordinate = await this.run('(()=>{const button=document.querySelector(' + JSON.stringify(selector) + ');button.scrollIntoView({block:"center"});const rect=button.getBoundingClientRect();return {x:rect.left+rect.width/2,y:rect.top+rect.height/2}})()');
      for (const type of ["mousePressed", "mouseReleased"]) await call("Input.dispatchMouseEvent", {
        type, ...coordinate, button: "left", clickCount: 1,
      });
    },
    async run(expression) {
      const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    },
  };
}
