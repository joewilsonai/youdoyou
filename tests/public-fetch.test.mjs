import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import { EventEmitter } from "node:events";
import { fetchPublicPage, validatePublicUrl } from "../src/lib/public-fetch.ts";

let lookups, answers, pages, seen, pins;
const start = "https://example.com/p";
beforeEach(() => {
  lookups = [];
  seen = [];
  pins = [];
  answers = [{ address: "93.184.216.34", family: 4 }];
  pages = [{ code: 200, body: ["one", "two"] }];
});

mock.method(dns, "lookup", (hostname, opts, done) => {
  lookups.push(hostname);
  assert.ok(opts.all);
  done(null, answers);
});
function network(url, opts, callback) {
  const client = new EventEmitter();
  queueMicrotask(() => {
    assert.equal(opts.agent, false);
    assert.equal(opts.autoSelectFamily, false);
    assert.ok(opts.signal instanceof AbortSignal);
    opts.lookup(url.hostname, {}, (err, ip, family) => {
      if (err) return client.emit("error", err);
      pins.push({ address: ip, family });
      seen.push(url.href);
      const page = pages.shift();
      if (!page) return client.emit("error", new Error("Unexpected request"));
      if (page.stalled) {
        const timer = setTimeout(() => client.emit("error", Error("Timed out in test")), 1000);
        opts.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          client.emit("error", opts.signal.reason);
        }, { once: true });
        return;
      }
      const response = Readable.from((page.body ?? []).map(text => Buffer.from(text)));
      response.statusCode = page.code;
      response.headers = page.headers ?? {};
      callback(response);
    });
  });
  return client;
}
mock.method(https, "get", network);
mock.method(http, "get", network);

test("ordinary public links use a single checked DNS lookup", async () => {
  assert.equal((await (await fetchPublicPage(start)).text()), "onetwo");
  assert.deepEqual(pins, answers);
  assert.deepEqual(lookups, ["example.com"]);
});

test("local-only names, literal addresses, credentials and custom ports are refused", () => {
  for (const target of ["https://localhost", "https://127.0.0.1", "https://[::1]", "https://x.local",
    "https://name@example.com", "https://example.com:8080", "file:///work"]) {
    assert.throws(() => validatePublicUrl(target));
  }
  assert.equal(lookups.length, 0);
});

test("all of a hostname's answers must be public", async () => {
  const allowed = answers[0];
  for (const address of ["10.1.2.3", "127.0.0.1", "169.254.0.1", "172.18.0.1", "192.168.1.1",
    "100.64.0.1", "0.0.0.0", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1"]) {
    answers = [allowed, { address, family: address.includes(":") ? 6 : 4 }];
    await assert.rejects(fetchPublicPage(start));
  }
  assert.deepEqual(pins, []);
});

test("each redirect is checked and request count is bounded", async () => {
  pages.unshift({ code: 302, headers: { location: "https://example.net/destination" } });
  const response = await fetchPublicPage(start);
  assert.equal(response.url, "https://example.net/destination");
  assert.deepEqual(lookups, ["example.com", "example.net"]);
  pages = [{ code: 302, headers: { location: "http://localhost/landing" } }];
  await assert.rejects(fetchPublicPage(start));
  pages = [{ code: 302, headers: { location: "/second" } }];
  await assert.rejects(fetchPublicPage(start, { maxRedirects: 0 }));
  assert.equal(seen.length, 4);
});

test("bounds stream bytes without trusting the declared length", async () => {
  await assert.rejects(fetchPublicPage(start, { maxBytes: 4 }));
  pages = [{ code: 200, headers: { "content-encoding": "gzip" } }];
  await assert.rejects(fetchPublicPage(start));
  pages = [{ code: 200, headers: { "content-length": "5000000" } }];
  await assert.rejects(fetchPublicPage(start));
});

test("stalled requests have a deadline", async () => {
  pages = [{ stalled: true }];
  await assert.rejects(fetchPublicPage(start, { timeoutMs: 25 }), { name: "TimeoutError" });
});
