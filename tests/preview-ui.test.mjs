import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Exercise actual JSX with the app's test runner. Never load a database client.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/components/OwnerFeedback") return next(specifier+".tsx",context);
    if (specifier === "@/lib/rate-limit") {
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const getOwnerMetrics = async () => globalThis.previewMetrics",
      };
    }
    if (specifier === "next/cache" || specifier === "next/navigation" || specifier === "next/link") return next(specifier + ".js", context);
    if (specifier.startsWith("./") && context.parentURL?.endsWith(".tsx")) {
      return next(specifier + ".tsx", context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

test("access checks reject outages and ambiguous identities without entering the studio", async (t) => {
  const { readPreviewAccess } = await import("../src/lib/preview-client.ts");
  const request = t.mock.method(globalThis, "fetch");
  for (const body of [
    { status: "guest", owner: false, enabled: false },
    { status: "waiting", owner: false, enabled: false },
    { status: "active", owner: true, enabled: true },
    { status: "closed", owner: false, enabled: false },
  ]) {
    request.mock.mockImplementation(async (url, options) => {
      assert.equal(url, "/api/access");
      assert.equal(options.cache, "no-store");
      return Response.json(body);
    });
    assert.deepEqual(await readPreviewAccess(), body);
  }
  for (const response of [
    Response.json({ status: "member", owner: false, enabled: true }),
    Response.json({ status: "guest", owner: true, enabled: true }),
    Response.json({ status: "active", owner: "false", enabled: true }),
    Response.json({ status: "active", owner: true, enabled: true }, { status: 500 }),
    new Response("service unavailable"),
  ]) {
    request.mock.mockImplementation(async () => response);
    await assert.rejects(readPreviewAccess());
  }
});

test("AI control requires explicit server confirmation of the requested state", async (t) => {
  const { setPreviewAI } = await import("../src/lib/preview-client.ts");
  const request = t.mock.method(globalThis, "fetch");
  for (const enabled of [false, true]) {
    request.mock.mockImplementation(async (url, options) => {
      assert.equal(url, "/api/owner");
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(options.body), { enabled });
      return Response.json({ enabled });
    });
    assert.equal(await setPreviewAI(enabled), enabled);
    for (const response of [
      Response.json({ enabled }, { status: 403 }),
      Response.json({ enabled: !enabled }),
      Response.json({}),
    ]) {
      request.mock.mockImplementation(async () => response);
      await assert.rejects(setPreviewAI(enabled));
    }
  }
});

test("a waiting account sees how to check again and sign out, never the studio", async () => {
  const { PreviewView } = await import("../src/components/PreviewAccess.tsx");
  function render(status, owner = false) {
    return renderToStaticMarkup(
      createElement(PreviewView, { access: { status, owner, enabled: true } }, "studio-content")
    );
  }
  const waiting = render("waiting");
  assert.match(waiting, /waitlist/i);
  assert.match(waiting, /check again/i);
  assert.match(waiting, /sign out/i);
  for (const status of ["waiting", "closed"]) {
    assert.doesNotMatch(render(status), /studio-content|href="\/owner"/);
  }
  assert.match(render("guest"), /Private workspace/);
  assert.doesNotMatch(render("guest"), /studio-content|href="\/owner"|sign up|try a sample/i);
  assert.match(render("active"), /studio-content/);
  assert.doesNotMatch(render("active"), /href="\/owner"/);
  assert.match(render("active", true), /href="\/owner"/);
});

test("owner metrics require server authorization and show reserved USD in Central time", async (t) => {
  const { default: Page } = await import("../src/app/owner/page.tsx");
  t.after(() => { delete globalThis.previewMetrics; });
  async function render(metrics) {
    globalThis.previewMetrics = metrics;
    const errors = [];
    const stream = await renderToReadableStream(createElement(Page), {
      onError(error) { errors.push(error); },
    });
    await stream.allReady;
    return { html: await new Response(stream).text(), errors };
  }
  const denied = await render(null);
  assert.match(denied.errors[0]?.digest ?? "", /404/);
  assert.doesNotMatch(denied.html, /reserved|hosted runs|AI access/i);

  const owner = await render({
    people: 1, waiting: 4, runs: 7, spentMicros: 2_350_001, budgetMicros: 12_750_000, enabled: true,
    members: [{ id: "01234567-89ab", admittedAt: "2026-12-25T02:00:00Z", runs: 7, spentMicros: 2_350_000 }],
  });
  assert.deepEqual(owner.errors, []);
  assert.match(owner.html, /\$2\.35/);
  assert.match(owner.html, /reserved/i);
  assert.match(owner.html, /\$10\.40 of \$12\.75/);
  assert.doesNotMatch(owner.html, /\$2\.350001/);
  assert.match(owner.html, /<progress[^>]*max="12\.75"/);
  assert.match(owner.html, /Dec 24/);
  assert.match(owner.html, /01234567/);
  assert.doesNotMatch(owner.html, /01234567-89ab/);
  assert.match(owner.html, /role="switch" aria-checked="true"/);

  const paused = await render({
    people: 1, waiting: 0, runs: 0, spentMicros: 0, budgetMicros: 0, enabled: true, members: [],
  });
  assert.deepEqual(paused.errors, []);
  assert.match(paused.html, /hosted runs are off/i);
  assert.match(paused.html, /role="switch" aria-checked="true"/);
  assert.doesNotMatch(paused.html, /<progress|NaN|\$10/);

  const reduced = await render({
    people: 1, waiting: 0, runs: 3, spentMicros: 540_000, budgetMicros: 360_000, enabled: true, members: [],
  });
  assert.match(reduced.html, /\$0\.00 of \$0\.36/);
  assert.match(reduced.html, /\$0\.54/);
  assert.match(reduced.html, /<progress[^>]*value="0\.36"/);
});

test("owner sign-in restores the intended Studio handoff with only recognized parameters", async () => {
  const {ownerLanding} = await import("../src/lib/preview-client.ts");
  const destination = raw => ownerLanding(new URL(raw, "https://app.example.test"));
  assert.equal(destination("/?import=linkedin&jobId=li%3A1234&other=x"),"/studio?import=linkedin&jobId=li%3A1234");
  assert.equal(destination("/studio?import=inbox&jobId=j"),"/studio?import=inbox");
  assert.equal(destination("/?view=studio"),"/studio");
  assert.equal(destination("/?view=extension"),"/extension");
  assert.equal(destination("/?view=//example.test&import=something"),"/");
  assert.equal(destination("/?next=https://example.test"),"/");
});
