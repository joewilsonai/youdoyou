import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import dns from "node:dns";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import { db, resetDb } from "./fake-supabase.mjs";
import { POST } from "../src/app/api/company-research/route.ts";

const target = "https://example.com/en-us/about";
const seen = [], actions = [];
let page, address, status;

beforeEach(() => {
  seen.length = actions.length = 0;
  resetDb({ user: { id: "private-user" } });
  status = "active";
  db.preview = (_rpc, args) => {
    actions.push(args.p_action);
    return { data: { status, enabled: true, used: 0, limit: 1, spentMicros: 0 } };
  };
  address = "93.184.216.34";
  page = { body: "Our mission", type: "text/html; charset=UTF-8", code: 200 };
});

// Exercise the real public-only transport without opening a socket.
mock.method(globalThis, "fetch", () => assert.fail("Unexpected fetch"));
mock.method(http, "get", () => assert.fail("Unexpected HTTP"));
mock.method(dns, "lookup", (_host, _options, done) => done(null, [{ address, family: 4 }]));
mock.method(https, "get", (url, opts, receive) => {
  const request = new EventEmitter();
  queueMicrotask(() => opts.lookup(url.hostname, {}, error => {
    if (error) return request.emit("error", error);
    seen.push({ href: url.href, opts });
    if (page.error) return request.emit("error", page.error);
    const stream = Readable.from([Buffer.from(page.body)]);
    stream.statusCode = page.code;
    stream.headers = { "content-type": page.type, location: page.location };
    receive(stream);
  }));
  return request;
});

function makeRequest(input = { url: target }, signal) {
  return new Request("https://app.example/api/company-research", {
    method: "POST", signal,
    headers: {
      "Content-Type": "application/json", Cookie: "private-cookie",
      Authorization: "Bearer private-token", Referer: "https://app.example/private",
    },
    body: typeof input === "string" ? input : JSON.stringify(input),
  });
}

test("requires external access before reading the body, with no outgoing request on denial", async () => {
  for (const [user, access, code] of [[null, "active", 401], [{ id: "u" }, "waiting", 403], [{ id: "u" }, "limit", 429]]) {
    db.user = user;
    status = access;
    const request = makeRequest("incomplete");
    const result = await POST(request);
    assert.equal(result.status, code);
    assert.match(result.headers.get("cache-control"), /no-store/);
    assert.equal(request.bodyUsed, false);
  }
  assert.deepEqual(actions, ["external", "external"]);
  assert.equal(seen.length, 0);
});

test("sends only a public GET and returns cleaned, bounded, uncached text with its source", async () => {
  page.body = "<h1>Research &amp; Design</h1><script>secret</script><!--hidden--><style>css</style>" +
    "<p>Careers</p>" + "x".repeat(30000);
  const response = await POST(makeRequest());
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(actions, ["external"]);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].href, target);
  assert.equal(seen[0].opts.method, "GET");
  assert.ok(seen[0].opts.signal instanceof AbortSignal);
  assert.deepEqual(Object.keys(seen[0].opts.headers).sort(), ["Accept", "Accept-Encoding", "User-Agent"]);
  assert.doesNotMatch(JSON.stringify(seen[0].opts.headers), /private/);
  const data = await response.json();
  assert.deepEqual(Object.keys(data).sort(), ["checkedAt", "text", "url"]);
  assert.equal(data.url, target);
  assert.equal(new Date(data.checkedAt).toISOString(), data.checkedAt);
  assert.equal(data.text.length, 24000);
  assert.match(data.text, /^Research & Design\nCareers\nx/);
  assert.doesNotMatch(data.text, /secret|css|hidden|[<>]/);
});

test("company homepages, localized paths, careers and culture pages work with plain text", async () => {
  page.type = "text/plain";
  for (const path of ["", "/en/", "/en-us/discover/leadership-principles", "/culture", "/careers/", "/company/about-us.html"]) {
    const input = "https://careers.example.com" + path;
    const response = await POST(makeRequest({ url: input }));
    assert.equal(response.status, 200, path);
    const data = await response.json();
    assert.equal(data.url, new URL(input).href);
    assert.equal(data.text, page.body);
  }
});

test("invalid, private and personal URLs or extra applicant data never reach the transport", async () => {
  const urls = [
    null, 42, "company", "http://example.com", "https://localhost", "https://example.internal",
    "https://127.0.0.1", "https://name:password@example.com", "https://example.com:8080",
    "https://login.example.com", target + "?", target + "?id=private", target + "#", target + "#private",
    "https://example.com/user/private", "https://example.com/profile", "https://example.com/me",
    "https://example.com/account/../about", "https://example.com/careers/%2e%2e/about",
    "https://example.com/about/private", "https://example.com/\\about",
  ];
  for (const input of [...urls.map(url => ({ url })), {}, "bad-json", { url: target, resume: "private" }]) {
    const response = await POST(makeRequest(input));
    assert.equal(response.status, 400, JSON.stringify(input));
    assert.doesNotMatch(await response.text(), /private|password|bad-json/);
  }
  assert.equal((await POST(makeRequest({ url: "x".repeat(9000) }))).status, 413);
  assert.equal(seen.length, 0);
});

test("rejects redirects without following them, private DNS and cancelled requests", async () => {
  page.code = 302;
  page.location = "https://example.org/about?secret";
  const response = await POST(makeRequest());
  assert.equal(response.status, 400);
  assert.doesNotMatch(await response.text(), /secret/);
  address = "10.0.0.1";
  assert.equal((await POST(makeRequest())).status, 400);
  const controller = new AbortController();
  controller.abort();
  assert.equal((await POST(makeRequest(undefined, controller.signal))).status, 408);
  assert.equal(seen.length, 1);
});

test("errors, empty pages, oversized streams and unsupported types expose no upstream content", async () => {
  for (const failure of [
    { error: new Error("private provider diagnostic") }, { code: 403 }, { type: "text/html-extra" },
    { type: "application/pdf" }, { type: undefined }, { body: "<script>private</script>" },
    { body: "x".repeat(512 * 1024 + 1) },
  ]) {
    page = { type: "text/html", code: 200, body: "private source", ...failure };
    const response = await POST(makeRequest());
    assert.equal(response.status, 400);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.doesNotMatch(await response.text(), /private|provider|diagnostic/);
  }
});
