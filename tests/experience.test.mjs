import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Extend the project's .ts test loader for these React components only.
const components = new URL("../src/components/", import.meta.url);
const loader = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(components.href) && /^\.\/\w+$/.test(specifier)) {
      return next(specifier + ".tsx", context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      fileName: url,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { WelcomeGate } = await import("../src/components/WelcomeGate.tsx");
const { OnboardingWizard } = await import("../src/components/OnboardingWizard.tsx");
const { AddJobHubModal } = await import("../src/components/AddJobHubModal.tsx");
const { JobSearchModal } = await import("../src/components/JobSearchModal.tsx");
const { MasterResumeTab } = await import("../src/components/MasterResumeTab.tsx");
const { DEMO_MASTER_RESUME } = await import("../src/lib/demo-data.ts");
loader.deregister();

function render(Component, props = {}) {
  const html = renderToStaticMarkup(createElement(Component, props));
  return { html, text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
}

test("the Studio fallback explains closed registration and sends owners to the configured sign-in", () => {
  const { text, html } = render(WelcomeGate);
  assert.match(text, /owner sign-in/i);
  assert.match(text, /registration is closed/i);
  assert.match(text, /daily budget/i);
  assert.doesNotMatch(text, /sign in with Google|join the waiting list/i);
  assert.match(text, /may (be )?pause/i);
  assert.match(text, /sample/i);
  assert.match(text, /clinic office manager/i);
  assert.match(text, /architect/i);
  assert.match(text, /sales/i);
  assert.doesNotMatch(text, /interactive demo|install (the )?extension|voice|zero.fabrication|verified|never sold|1-click|Postgres|RAG |ATS/i);
  assert.match(html, /<footer\b.*href="\/privacy"/s);
  assert.match(html, /<footer\b.*href="\/terms"/s);
});

test("the first screen demonstrates Chrome without offering installation", () => {
  const { text, html } = render(WelcomeGate);
  assert.match(text, /Chrome extension · Private preview.*Save the job.*You press Submit/i);
  assert.match(text, /01 Save job 02 Check fit 03 Fill form/i);
  assert.match(text, /LinkedIn · Sample posting.*Save sample job.*Fictional walkthrough/i);
  assert.match(html, /href="\/extension"/);
  assert.doesNotMatch(html, /\.zip|chromewebstore|chrome:\/\/extensions/i);
});

test("job entry shows the guide to everyone and reserves pairing for private access", () => {
  const options = { open: true, extensionVersion: "99.8.7", extensionConnected: true };
  for (const extensionAllowed of [false, undefined]) {
    const { text, html } = render(AddJobHubModal, { ...options, extensionAllowed });
    assert.match(html, /href="\/extension"/);
    assert.match(text, /Preview only/i);
    assert.doesNotMatch(text, /99\.8\.7|paired|Load unpacked|chrome:\/\/extensions/i);
  }
  const { text } = render(AddJobHubModal, { ...options, extensionAllowed: true });
  assert.match(text, /Last paired in this tab · v99\.8\.7/);
  assert.match(text, /Load unpacked.*unsynced jobs/);
  assert.match(render(AddJobHubModal, { ...options, extensionAllowed: true, extensionConnected: false }).text,
    /Not yet detected · Requires v99\.8\.7/);
});

test("sign-in progress and a failed sign-in stay visible on the welcome screen", () => {
  assert.match(render(WelcomeGate, { signingIn: true }).html, /<button[^>]*disabled=""[^>]*>[^]*?Opening sign-in/);
  const { html } = render(WelcomeGate, { authError: "Please try again" });
  assert.match(html, /role="alert"[^]*?Please try again/);
});

test("the studio demo is available only with the sample callback", () => {
  const legacy = render(WelcomeGate, { onExploreDemo() {} });
  assert.doesNotMatch(legacy.text, /open sample studio/i);
  const { text } = render(WelcomeGate, { onPreviewDemo() {} });
  assert.match(text, /open sample studio/i);
});

test("clinic and sales samples use their own experience, numbers, and skills", async () => {
  const { PREVIEW_DEMOS } = await import("../src/lib/preview-demos.ts");
  const { DEMO_MASTER_RESUME } = await import("../src/lib/demo-data.ts");
  assert.equal(PREVIEW_DEMOS.tech.master, DEMO_MASTER_RESUME);
  for (const id of ["clinic", "sales"]) {
    const { master, workspaces } = PREVIEW_DEMOS[id];
    assert.ok(workspaces.length);
    for (const { isDemo, job, evaluation, tailored, aiMeta } of workspaces) {
      assert.equal(isDemo, true);
      assert.equal(aiMeta.mode, "demo");
      assert.equal(job.url, undefined);
      assert.equal(evaluation.axes.length, 6);
      assert.equal(tailored.integrityAudit.verifiedBulletCount,
        tailored.experience.flatMap(role => role.bullets.filter(b => master.experience.find(original => original.id === role.id).bullets.includes(b))).length);
      assert.equal(tailored.summary, master.summary);
      assert.equal(tailored.headline, master.headline);
      assert.deepEqual(tailored.coreCompetencies, master.coreCompetencies);
      assert.deepEqual(tailored.projects, master.projects);
      for (const { bullets, ...role } of tailored.experience) {
        const { bullets: source, ...original } = master.experience.find(item => item.id === role.id);
        assert.deepEqual(role, original);
        for (const [i, line] of bullets.entries()) {
          const numbers = text => text.match(/[\d,]+(?:\.\d+)?%?/g)?.filter(x => /\d/.test(x));
          assert.deepEqual(numbers(line), numbers(source[i]));
          if (line !== source[i]) {
            assert.ok(tailored.diffs.some(diff => diff.before === source[i] && diff.after === line));
          }
        }
      }
      for (const match of evaluation.blockB_matches) {
        assert.ok(master.experience.some(role => role.bullets.includes(match.evidenceQuote)));
      }
    }
  }
});

test("onboarding offers a plain-language path to upload or paste, with daily limits before starting", () => {
  const { text, html } = render(OnboardingWizard, { open: true, userName: "Taylor" });
  assert.match(text, /upload or paste/i);
  assert.match(html, /type="file"/);
  assert.match(html, /<textarea/);
  assert.match(text, /4 MB/i);
  assert.match(text, /Build my résumé/i);
  assert.doesNotMatch(text, /Vault|Wizard|master CV/i);
  assert.match(text, /3 AI runs/i);
  assert.doesNotMatch(text, /zero fabrication|verified|RLS|voice|1-click|ATS/i);
});

test("job entry and search use plain labels and explain when an AI run is used", () => {
  const props = { open: true, onOpenLinkedInImport() {}, onOpenLinkedInModal() {}, linkedInQueueCount: 0 };
  for (const Component of [AddJobHubModal, JobSearchModal]) {
    const { text, html } = render(Component, props);
    assert.doesNotMatch(text, /clipper|install (the )?extension|A–H|ATS |\bJD\b|vault/i);
    assert.match(text, /AI run/i);
    assert.match(html, /role="dialog"/);
  }
  const { html } = render(JobSearchModal, props);
  assert.match(html, /(?:aria-label="Role or keyword"|<label[^>]*>Role or keyword)/i);
  assert.match(html, /(?:aria-label="Location"|<label[^>]*>Location)/i);
});

test("the master distinguishes a backup from a tailored download", () => {
  const { text } = render(MasterResumeTab, { master: DEMO_MASTER_RESUME, boardCards: [], aiSettings: {} });
  assert.match(text, /Text backup/);
  assert.match(text, /For a tailored Word or PDF résumé, choose a job and review your draft/);
});
