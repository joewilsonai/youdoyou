import assert from "node:assert/strict";
import { test } from "node:test";
import { GET } from "../src/app/auth/callback/route.ts";

const origin = "https://studio.test";
async function destination(next, code) {
  const url = new URL("/auth/callback", origin);
  if (next != null) url.searchParams.set("next", next);
  if (code) url.searchParams.set("code", code);
  const response = await GET(new Request(url));
  assert.equal(response.status, 307);
  return response.headers.get("location");
}

test("the sign-in callback keeps local paths, search and fragments", async () => {
  assert.equal(await destination(), origin + "/");
  for (const next of ["/", "/jobs/42?mode=edit#notes", "/?import=linkedin&jobId=42"]) {
    assert.equal(await destination(next), origin + next);
  }
});

test("other destinations and malformed paths return to the studio home", async () => {
  for (const next of [
    "//other.test/x", "/\\other.test/x", "/\t/other.test", "/\n\\other.test",
    "https://other.test", "javascript:void(0)", "//[", "///", "/%2Fother.test",
    "/%5cother.test", "/.//other.test", "//studio.test/other", "\\other.test",
  ]) {
    assert.equal(await destination(next), origin + "/", JSON.stringify(next));
  }
});

test("a failed session exchange stays local and omits internal error details", async () => {
  const result = new URL(await destination("//other.test", "fake-code"));
  assert.equal(result.origin, origin);
  assert.equal(result.pathname, "/");
  assert.ok(result.searchParams.has("auth_error"));
  assert.doesNotMatch(result.search, /exchangeCodeForSession|fake-code|TypeError/i);
});
