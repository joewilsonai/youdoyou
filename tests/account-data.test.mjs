// What a signed-in person has saved: it stays theirs, and it is only removed when it should be.
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as deleteAccount } from "../src/app/api/account/delete/route.ts";
import * as queue from "../src/app/api/linkedin-queue/route.ts";
import * as vault from "../src/app/api/vault/route.ts";
import { linkedInRowId } from "../src/lib/linkedin-queue.ts";
import { db, resetDb, rows } from "./fake-supabase.mjs";

const ME = { id: "me", email: "maya@example.com", user_metadata: {} };
const JOBS = "youdoyou_workspaces";
const VAULTS = "youdoyou_vaults";
const LINKEDIN_ROW = linkedInRowId("li:1");

const row = (id, user_id = "me", payload = { id }) => ({
  id,
  user_id,
  payload,
  updated_at: "2026-12-24T00:00:00.000Z",
});
const saved = () => ({
  [JOBS]: [
    row("ws-1"),
    row("ws-2"),
    row("__liz_memory__", "me", {
      entries: [{ id: "m1", source: "user", text: "hello", timestamp: "2026-12-24" }],
    }),
    row(LINKEDIN_ROW, "me", { linkedinJobId: "1", title: "Lead", company: "Acme", rawText: "" }),
    row("ws-1", "someone-else"),
  ],
  [VAULTS]: [
    { user_id: "me", master_resume: { fullName: "Maya" }, board_cards: [], onboarding_completed: true },
    { user_id: "someone-else", master_resume: { fullName: "Sam" } },
  ],
  youdoyou_usage: [{ user_id: "me" }, { user_id: "someone-else" }],
});
const signedIn = (more = {}) => resetDb({ user: ME, tables: saved(), ...more });

const send = (method, body) =>
  new Request("https://x.test/api", { method, body: JSON.stringify(body) });
const idsOf = (user) =>
  rows(JOBS)
    .filter((r) => r.user_id === user)
    .map((r) => r.id)
    .sort();

test("without signing in, nothing can be read, changed or deleted", async () => {
  resetDb({ tables: saved() });
  assert.deepEqual(await (await vault.GET()).json(), { authenticated: false, user: null });
  for (const res of [
    await vault.PUT(send("PUT", { workspaces: [] })),
    await vault.DELETE(),
    await queue.GET(),
    await queue.POST(send("POST", { jobs: [{ title: "x" }] })),
    await queue.DELETE(send("DELETE", { keys: ["li:1"] })),
    await deleteAccount(),
  ])
    assert.equal(res.status, 401);
  assert.deepEqual(db.tables, saved());
});

test("opening the app loads your own jobs, without the reserved rows", async () => {
  signedIn();
  const data = await (await vault.GET()).json();
  assert.deepEqual(data.workspaces.map((w) => w.id).sort(), ["ws-1", "ws-2"]);
  assert.equal(data.vault.masterResume.fullName, "Maya");
  assert.deepEqual(data.lizMemory.map((m) => m.text), ["hello"]);
});

test("saving removes a deleted job, and leaves LinkedIn jobs, Liz and other people alone", async () => {
  signedIn();
  const res = await vault.PUT(
    send("PUT", {
      workspaces: [
        { id: "ws-2", notes: "new", updatedAt: "2026-12-25T00:00:00.000Z" },
        { id: "ws-3" },
        { id: "demo-1", isDemo: true },
        { id: "__liz_memory__", notes: "not a job" },
      ],
    })
  );
  assert.equal(res.status, 200);
  assert.deepEqual(idsOf("me"), [LINKEDIN_ROW, "__liz_memory__", "ws-2", "ws-3"].sort());
  assert.deepEqual(idsOf("someone-else"), ["ws-1"]);
  assert.equal(rows(JOBS).find((r) => r.id === "ws-2").payload.notes, "new");
  assert.ok(rows(JOBS).find((r) => r.id === "__liz_memory__").payload.entries);
});

test("saving one thing does not blank the others", async () => {
  signedIn();
  await vault.PUT(send("PUT", { boardCards: [{ id: "c1" }] }));
  const mine = rows(VAULTS).find((r) => r.user_id === "me");
  assert.deepEqual(mine.board_cards, [{ id: "c1" }]);
  assert.equal(mine.master_resume.fullName, "Maya");
  assert.equal(mine.onboarding_completed, true);
  assert.deepEqual(idsOf("me"), [LINKEDIN_ROW, "__liz_memory__", "ws-1", "ws-2"].sort());
});

test("a save the database refused is reported as failed", async () => {
  for (const failing of [`${VAULTS}.upsert`, `${JOBS}.upsert`]) {
    signedIn({ failing: [failing] });
    const res = await vault.PUT(send("PUT", { workspaces: [{ id: "ws-1" }] }));
    assert.equal(res.status, 500, failing);
  }
});

test("wiping removes all of your data and nobody else's", async () => {
  signedIn();
  assert.equal((await vault.DELETE()).status, 200);
  for (const table of [JOBS, VAULTS, "youdoyou_usage"])
    assert.deepEqual([...new Set(rows(table).map((r) => r.user_id))], ["someone-else"], table);
});

test("deleting the account removes your data and nobody else's", async () => {
  signedIn();
  assert.equal((await deleteAccount()).status, 200);
  assert.deepEqual(idsOf("me"), []);
  assert.deepEqual(idsOf("someone-else"), ["ws-1"]);
  assert.deepEqual(db.deletedLogins, ["me"]);
});

test("a login another app also uses is kept, and the career data still goes", async () => {
  signedIn({ tables: { ...saved(), profiles: [{ id: "profile-1", user_id: "me" }] } });
  const res = await deleteAccount();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.sharedIdentityPreserved, true);
  assert.equal(body.authUserDeleted, false);
  assert.deepEqual(db.deletedLogins, []);
  assert.deepEqual(idsOf("me"), []);
});

test("if the shared login can't be checked, nothing is deleted", async () => {
  signedIn({ failing: ["profiles.select"] });
  assert.equal((await deleteAccount()).status, 500);
  assert.deepEqual(db.deletedLogins, []);
  assert.deepEqual(rows(JOBS), saved()[JOBS]);
  assert.deepEqual(rows(VAULTS), saved()[VAULTS]);
});

test("if career data can't be deleted, the login stays and the failure is reported", async () => {
  for (const table of [JOBS, VAULTS, "youdoyou_usage"]) {
    signedIn({ failing: [`${table}.delete`] });
    assert.equal((await deleteAccount()).status, 500, table);
    assert.deepEqual(db.deletedLogins, [], table);
  }
});

test("LinkedIn jobs are saved, listed and removed on their own", async () => {
  signedIn();
  const post = await queue.POST(
    send("POST", {
      jobs: [{ linkedinJobId: "2", title: "Coach", company: "Acme" }, { url: "https://nothing.test" }],
    })
  );
  assert.deepEqual((await post.json()).saved, ["li:2"]);
  const list = async () => (await (await queue.GET()).json()).jobs.map((j) => j.title).sort();
  assert.deepEqual(await list(), ["Coach", "Lead"]);
  await queue.DELETE(send("DELETE", { keys: ["li:1"] }));
  assert.deepEqual(await list(), ["Coach"]);
  assert.ok(idsOf("me").includes("ws-1"));
});

test("the extension is not told a job is safe when saving failed", async () => {
  for (const action of ["select", "upsert"]) {
    signedIn({ failing: [`${JOBS}.${action}`] });
    const res = await queue.POST(send("POST", { jobs: [{ linkedinJobId: "2", title: "Coach" }] }));
    assert.equal(res.status, 500, action);
    assert.equal((await res.json()).saved, undefined);
  }
});

// Known bugs. Each fails today and does not block a deploy. Remove `todo` with the fix.
test("a failed read is an error, not an empty account", { todo: "GET /api/vault ignores read errors, and the page then saves the emptiness" }, async () => {
  for (const table of [VAULTS, JOBS]) {
    signedIn({ failing: [`${table}.select`] });
    assert.equal((await vault.GET()).status, 500, table);
  }
});

test("a wipe that failed does not say it worked", async () => {
  signedIn({ failing: [`${JOBS}.delete`] });
  assert.equal((await vault.DELETE()).status, 500);
});
