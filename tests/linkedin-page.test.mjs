import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const SCRIPT = fs.readFileSync(
  new URL("../chrome-extension/content-linkedin.js", import.meta.url),
  "utf8"
);

const link = (id, innerText, shown = true) => ({
  innerText,
  getClientRects: () => (shown ? [{}] : []),
  getAttribute: () => `https://www.linkedin.com/jobs/view/${id}/?trk=x`,
  closest: () => null,
  parentElement: null,
});

// Just enough of a LinkedIn page for the content script to run on.
function openPage(url, { links = [], title = "LinkedIn", synced = [], saved = [], ownerId = "a" } = {}) {
  let onMessage;
  let onChange;
  const shadow = { innerHTML: "", getElementById: () => null };
  const blank = {
    querySelector: () => null,
    querySelectorAll: () => [],
    cloneNode: () => blank,
    textContent: "",
    innerText: "",
  };
  let host = null;
  const document = {
    title,
    body: blank,
    documentElement: { appendChild: (el) => (host = el) },
    getElementById: () => host,
    createElement: () => ({ style: {}, attachShadow: () => shadow, remove() {} }),
    querySelector: () => null,
    querySelectorAll: (sel) => (sel.startsWith("main a") ? links : []),
    addEventListener() {},
  };
  const window = { addEventListener() {} };
  vm.runInNewContext(SCRIPT, {
    window,
    document,
    location: new URL(url),
    chrome: {
      runtime: {
        onMessage: { addListener: (fn) => (onMessage = fn) },
        sendMessage: async () => ({ ok: true, ownerId, jobs: saved, syncedJobs: synced }),
      },
      storage: { onChanged: { addListener(fn) { onChange = fn; } } },
    },
    MutationObserver: class {
      observe() {}
    },
    Element: class {},
    URL,
    URLSearchParams,
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
    clearTimeout,
    setInterval() {},
  });
  return {
    shadow,
    disconnect: () => onChange({ ydy_owner_id: { oldValue: ownerId } }, "local"),
    extract: async () => {
      await new Promise((resolve) => setImmediate(resolve));
      let answer;
      onMessage({ type: "EXTRACT_CURRENT_JOB" }, {}, (a) => (answer = a));
      return answer;
    },
  };
}

const TRACKER = "https://www.linkedin.com/jobs-tracker/";

test("saved jobs are read from LinkedIn's job tracker", async () => {
  const { mode, savedList } = await openPage(TRACKER, {
    links: [
      // LinkedIn's hidden copy of the card, which comes first in the page
      link(
        1,
        "AI Lead (Verified job)AI Lead Acme · New York, NY (Hybrid)Reposted 13h ago",
        false
      ),
      link(1, "Apply", false),
      link(
        1,
        "AI Lead (Verified job)\nAI Lead\n\nAcme · New York, NY (Hybrid)\n\nReposted 13h ago"
      ),
      link(1, "Apply"),
      link(2, "AI Lead\n\nAcme · United States (Remote)\n\nPosted 2mo ago"),
    ],
  }).extract();
  assert.equal(mode, "saved_list");
  assert.deepEqual(
    Array.from(savedList, (j) => [
      j.linkedinJobId,
      j.title,
      j.company,
      j.location,
      j.workplaceType,
    ]),
    [
      ["1", "AI Lead", "Acme", "New York, NY (Hybrid)", "Hybrid"],
      ["2", "AI Lead", "Acme", "United States (Remote)", "Remote"],
    ]
  );
});

test("only the tracker's saved tab counts as saved jobs", async () => {
  const mode = async (search) => (await openPage(TRACKER + search).extract()).mode;
  assert.equal(await mode("?stage=saved"), "saved_list");
  assert.equal(await mode("?stage=applied"), "single_job");
});

test("a LinkedIn tab stops collecting page data while disconnected", async () => {
  const unpaired = openPage(TRACKER, { ownerId: null });
  assert.equal((await unpaired.extract()).ok, false);
  const page = openPage(TRACKER);
  assert.equal((await page.extract()).ok, true);
  page.disconnect();
  assert.equal((await page.extract()).ok, false);
});

const mark = (key) => ({ key, textKey: "txt:acme::ai lead", at: 0 });

async function buttonFor(id, options) {
  const page = openPage(`https://www.linkedin.com/jobs/view/${id}/`, {
    title: "AI Lead | Acme | LinkedIn",
    ...options,
  });
  for (let i = 0; i < 200 && !page.shadow.innerHTML.includes("ydy-save"); i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  await new Promise((r) => setTimeout(r, 30));
  return page.shadow.innerHTML.match(/id="ydy-save">\s*(.+?)\s*</)?.[1];
}

test("the same title at the same company is a different job when its id differs", async () => {
  assert.equal(await buttonFor(2, { synced: [mark("li:1")] }), "+ Save Job");
  assert.equal(await buttonFor(1, { synced: [mark("li:1")] }), "✓ In YouDoYou");
  const saved = [{ linkedinJobId: "1", title: "AI Lead", company: "Acme" }];
  assert.equal(await buttonFor(2, { saved }), "+ Save Job");
  assert.equal(await buttonFor(1, { saved }), "✓ Saved");
});

test("a job saved without an id is still recognised by title and company", async () => {
  assert.equal(
    await buttonFor(1, { synced: [mark("txt:acme::ai lead")] }),
    "✓ In YouDoYou"
  );
});
