import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PULLING_PROOF_TITLE,
  titleAfterFailedPull,
  unreadableLinkMessage,
} from "../src/lib/proof-link.ts";

test("a private or mistyped GitHub repo is explained, not just HTTP 404", () => {
  const message = unreadableLinkMessage(
    new URL("https://github.com/someone/private-repo"),
    404
  );
  assert.match(message, /private/);
  assert.match(message, /typo/);
});

test("only github.com itself gets the GitHub message", () => {
  for (const link of ["https://notgithub.com/a/b", "https://a.com/github.com"]) {
    assert.doesNotMatch(unreadableLinkMessage(new URL(link), 404), /GitHub/);
  }
});

test("other failures still name the status", () => {
  const url = new URL("https://example.com/work");
  for (const status of [403, 404, 500]) {
    assert.match(unreadableLinkMessage(url, status), new RegExp(`${status}`));
  }
});

test("a failed pull clears the loading title and keeps the user's own", () => {
  assert.equal(titleAfterFailedPull(PULLING_PROOF_TITLE), "Shipped Proof");
  assert.equal(titleAfterFailedPull("My launch"), "My launch");
});
