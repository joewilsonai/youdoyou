import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { db, resetDb } from "./fake-supabase.mjs";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/components/")) return next(specifier + ".tsx", context);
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

const member = { id: "d923e36d-d963-4d8a-830f-524a39b35242" };
const owner = { id: "a192abf0-894a-4e9e-a2b6-10aa23243829" };
const privateText = "synthetic@example.test Bearer fictional-credential";
const workspaceId = "ws-1798123456789";
const vote = { kind: "resume", workspaceId, useful: true };
const report = { kind: "error", code: "YDY-PAGE-TYPE" };
const access = { status: "active", enabled: true, used: 0, limit: 3, spentMicros: 0 };
const calls = [];
let result;

beforeEach(() => {
  resetDb({ user: member });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
  process.env.YDY_PREVIEW_OPEN = "true";
  process.env.YDY_OWNER_ID = owner.id;
  result = { data: "saved", error: null };
  calls.length = 0;
  db.feedback = async (name, params) => {
    if (name === "ydy_access") return { data: access, error: null };
    calls.push({ name, params });
    return result;
  };
});

async function submit(body, headers) {
  const { POST } = await import("../src/app/api/feedback/route.ts");
  const request = new Request("https://example.test/api/feedback", {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const response = await POST(request);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(await response.clone().text(), /synthetic|Bearer|fictional-credential/);
  return response;
}

test("only active same-origin members can submit votes or error reports", async () => {
  for (const payload of [vote, report]) {
    resetDb();
    assert.equal((await submit(payload)).status, 401);
    resetDb({ user: { ...member, is_anonymous: true } });
    assert.equal((await submit(payload)).status, 401);
    resetDb({ user: member });
    assert.equal((await submit(payload, { origin: "https://elsewhere.test" })).status, 403);
    assert.equal((await submit(payload, { "sec-fetch-site": "cross-site" })).status, 403);
    process.env.YDY_PREVIEW_OPEN = "false";
    assert.equal((await submit(payload)).status, 403);
    process.env.YDY_PREVIEW_OPEN = "true";
  }
  assert.deepEqual(calls, []);
});

test("only a bounded choice or a known error code is accepted", async () => {
  for (const bad of [
    "{", null, [], {}, { ...vote, userId: owner.id }, { ...vote, owner: true },
    { ...vote, useful: "yes" }, { ...vote, useful: null }, { ...vote, workspaceId: "__liz_memory__" },
    { ...vote, workspaceId: "demo-abc" }, { ...vote, workspaceId: "a".repeat(97) },
    { ...vote, workspaceId: privateText }, { ...vote, workspaceId: ["ws-7"] },
    { ...vote, lastRefreshedAt: privateText }, { ...vote, notes: privateText },
    { ...report, code: "toString" }, { ...report, code: privateText }, { ...report, code: ["YDY-PAGE-TYPE"] },
    { ...report, stack: privateText }, { ...report, workspaceId }, { kind: "stats" },
  ]) assert.equal((await submit(bad)).status, 400);
  assert.equal((await submit(vote, { origin: "null" })).status, 403);
  assert.equal((await submit(vote, { "content-type": "text/plain" })).status, 415);
  assert.equal((await submit(vote, { "content-length": "1000000" })).status, 413);
  assert.equal((await submit(" ".repeat(1024) + JSON.stringify(report))).status, 413);
  assert.equal((await submit(" ".repeat(160001) + JSON.stringify(report))).status, 413);
  assert.deepEqual(calls, []);
});

test("votes bind to the verified account and the selected workspace, including regenerated resumes", async () => {
  const lastRefreshedAt = "2026-12-24T10:23:56.991Z";
  assert.deepEqual(await (await submit(vote)).json(), { ok: true });
  assert.deepEqual(await (await submit({ ...vote, useful: false })).json(), { ok: true });
  db.user=owner;
  assert.deepEqual(await (await submit({ ...vote, lastRefreshedAt })).json(), { ok: true });
  assert.deepEqual(calls, [
    { name: "ydy_submit_feedback", params: { p_user: member.id, p_workspace: workspaceId, p_useful: true, p_revision: null } },
    { name: "ydy_submit_feedback", params: { p_user: member.id, p_workspace: workspaceId, p_useful: false, p_revision: null } },
    { name: "ydy_submit_feedback", params: { p_user: owner.id, p_workspace: workspaceId, p_useful: true, p_revision: lastRefreshedAt } },
  ]);
});

test("reports contain no diagnostic text and failed writes never return success or leak details", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  assert.deepEqual(await (await submit(report)).json(), { ok: true });
  assert.deepEqual(calls, [{ name: "ydy_submit_feedback", params: { p_user: member.id, p_code: report.code } }]);
  result = { data: "limit" };
  for (const payload of [report, vote]) assert.equal((await submit(payload)).status, 429);
  result = { data: "missing" };
  assert.equal((await submit(vote)).status, 409);
  for (result of [{ data: privateText }, { data: "saved", error: { message: privateText } }, { data: null }]) {
    assert.equal((await submit(vote)).status, 503);
  }
  db.feedback = async () => { throw new Error(privateText); };
  assert.equal((await submit(report)).status, 503);
  assert.equal(log.mock.callCount(), 0);
});

test("error references depend on boundary and category only, even for hostile thrown values", async () => {
  const { errorCode } = await import("../src/lib/feedback.ts");
  const synthetic = Object.assign(new TypeError(privateText), { stack: privateText, cause: privateText });
  assert.equal(errorCode("PAGE", synthetic), report.code);
  assert.equal(errorCode("PAGE", new TypeError("unrelated")), report.code);
  assert.equal(errorCode("ROOT", synthetic), "YDY-ROOT-TYPE");
  assert.equal(errorCode("ROOT", Object.assign(new Error(privateText), { digest: privateText })), "YDY-ROOT-SERVER");
  assert.equal(errorCode("PAGE", Object.assign(new Error(), { name: "ChunkLoadError" })), "YDY-PAGE-ASSET");
  for (const thrown of [null, privateText, {}, Object.assign(new Error(), { name: privateText }),
    new Proxy({}, { getPrototypeOf() { throw new Error(privateText); } })]) {
    assert.equal(errorCode("PAGE", thrown), "YDY-PAGE-RENDER");
  }
});

test("client sends only the selected fields and waits for explicit acknowledgment", async (t) => {
  const { sendFeedback } = await import("../src/lib/feedback.ts");
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  for (const payload of [report, vote]) {
    assert.equal(await sendFeedback(payload), "saved");
    const [url, options] = request.mock.calls.at(-1).arguments;
    assert.equal(url, "/api/feedback");
    assert.equal(options.method, "POST");
    // no-referrer can also suppress the POST Origin that the access check needs.
    assert.equal(options.referrerPolicy, "strict-origin");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.redirect, "error");
    assert.deepEqual(JSON.parse(options.body), payload);
  }
  for (const [response, state] of [
    [Response.json({ ok: false }), "failed"], [new Response(privateText), "failed"],
    [Response.json({ ok: true }, { status: 500 }), "failed"],
    [Response.json({}, { status: 409 }), "missing"], [Response.json({}, { status: 429 }), "limit"],
    [Response.json({}, { status: 401 }), "denied"],
  ]) {
    request.mock.mockImplementation(async () => response);
    assert.equal(await sendFeedback(vote), state);
  }
  request.mock.mockImplementation(async () => { throw new Error(privateText); });
  assert.equal(await sendFeedback(report), "failed");
});

test("the browser refuses extra report data before making a request", async (t) => {
  const { sendFeedback } = await import("../src/lib/feedback.ts");
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  for (const bad of [{ ...report, stack: privateText }, { ...report, code: privateText }, { ...vote, text: privateText }]) {
    assert.equal(await sendFeedback(bad), "failed");
  }
  assert.equal(request.mock.callCount(), 0);
});

test("fallback pages render recovery actions, safe references and a standalone root document", async () => {
  const { default: Page } = await import("../src/app/error.tsx");
  const { default: Root } = await import("../src/app/global-error.tsx");
  for (const [Boundary, scope] of [[Page, "PAGE"], [Root, "ROOT"]]) {
    const html = renderToStaticMarkup(createElement(Boundary, { error: new TypeError(privateText), retry() {} }));
    assert.match(html, /Try again/);
    assert.match(html, /YouDoYou/);
    assert.match(html, /unsaved/i);
    assert.match(html, new RegExp("YDY-" + scope + "-TYPE"));
    assert.doesNotMatch(html, /synthetic|Bearer|fictional-credential/);
    if (scope === "ROOT") assert.match(html, /<html lang="en">.*<body/s);
  }
});

test("each generated resume offers two accessible choices without embedding a workspace ID", async () => {
  const { ResumeFeedback } = await import("../src/components/ResumeFeedback.tsx");
  const html = renderToStaticMarkup(createElement(ResumeFeedback, { workspaceId }));
  assert.match(html, /Was this useful\?/);
  assert.match(html, /Yes/);
  assert.match(html, /No/);
  assert.equal((html.match(/aria-pressed="false"/g) ?? []).length, 2);
  assert.doesNotMatch(html, new RegExp(workspaceId));
  assert.equal(renderToStaticMarkup(createElement(ResumeFeedback, { workspaceId: "demo-example" })), "");
});

test("only the verified owner sees aggregate counts, with safe empty and offline states", async () => {
  const { OwnerFeedback } = await import("../src/components/OwnerFeedback.tsx");
  const render = async () => renderToStaticMarkup(await OwnerFeedback());
  assert.equal(await render(), "");
  db.user=null;
  assert.equal(await render(), "");
  assert.deepEqual(calls, []);
  db.user=owner;
  result = { data: { useful: 17, notUseful: 5, reports: { [report.code]: 3 }, detail: privateText } };
  const html = await render();
  assert.match(html, /17/);
  assert.match(html, /5/);
  assert.match(html, /YDY-PAGE-TYPE/);
  assert.match(html, /3/);
  assert.doesNotMatch(html, /synthetic|Bearer|fictional-credential/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "ydy_feedback_stats");
  result = { data: { useful: 0, notUseful: 0, reports: {} } };
  assert.match(await render(), /No (responses|ratings)/);
  for (result of [
    { data: { useful: 0, notUseful: 0, reports: { [privateText]: 6 } } },
    { data: { useful: -1, notUseful: 0, reports: {} } },
    { data: { useful: 0, notUseful: 0, reports: { [report.code]: privateText } } },
    { data: null, error: { message: privateText } },
  ]) {
    const unavailable = await render();
    assert.match(unavailable, /unavailable/);
    assert.doesNotMatch(unavailable, /synthetic|Bearer|fictional-credential/);
  }
});

test("the SQL contract restricts writes, ownership, error categories and grants", async () => {
  const { reportLabels } = await import("../src/lib/feedback.ts");
  const sql = readFileSync(new URL("../sql/feedback.sql", import.meta.url), "utf8")
    .replace(/--[^\n]*/g, "").replace(/\s+/g, " ").toLowerCase();
  assert.deepEqual(sql.match(/ydy-(?:page|root)-[a-z]+/g).sort(), Object.keys(reportLabels).map(code => code.toLowerCase()).sort());
  assert.match(sql, /foreign key \(user_id, workspace_id\) references public\.youdoyou_workspaces\s*\(user_id, id\) on delete cascade/);
  assert.match(sql, /where w\.user_id = p_user and w\.id = p_workspace/);
  assert.match(sql, /lastrefreshedat/);
  assert.match(sql, /on conflict \(user_id, workspace_id, revision\) do update set useful = excluded.useful/);
  assert.match(sql, /on conflict \(user_id\) do update .*?where .*?votes .*? and .*?reports .*?if not found then return 'limit'/);
  assert.match(sql, /revoke all on all tables in schema ydy_feedback from public, anon, authenticated, service_role/);
  for (const name of ["ydy_submit_feedback", "ydy_feedback_stats"]) {
    assert.match(sql, new RegExp("revoke all on function public\\." + name + "\\([^)]*\\) from public, anon, authenticated"));
    assert.match(sql, new RegExp("grant execute on function public\\." + name + "\\([^)]*\\) to service_role"));
  }
});
