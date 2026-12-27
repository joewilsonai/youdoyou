// Run with initdb, pg_ctl and psql from the same PostgreSQL installation on PATH.
// A new socket-only cluster lives for the duration of this check.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const root = await mkdtemp("/tmp/ydy-preview-");
const data = join(root, "pg");
const env = { HOME: root, LANG: "C", PATH: process.env.PATH };
const run = (command, ...args) => promisify(execFile)(command, args, { env, cwd: root });
const client = ["-XqAt", "-v", "ON_ERROR_STOP=1", "-h", root, "-p", "5432", "-U", "tester", "-d", "postgres"];
const sql = async (query) => (await run("psql", ...client, "-c", query)).stdout.trim();
const apply = () => run("psql", ...client, "-f", fileURLToPath(new URL("../sql/preview.sql", import.meta.url)));
const start = () => run("pg_ctl", "-D", data, "-l", join(root, "log"), "-w", "start",
  "-o", `-c listen_addresses='' -p 5432 -k ${root} -c max_connections=96`);
const stop = () => run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop");
const owner = randomUUID();
const users = Array.from({ length: 54 }, () => randomUUID());
const access = async (id, action = "status", cost = 0) =>
  JSON.parse(await sql(`set role service_role; select public.ydy_access('${id}', ${id === owner}, '${action}', ${cost});`));

async function concurrent(ids, action, cost) {
  const results = await Promise.allSettled(ids.map((id) => access(id, action, cost)));
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
  return results.map((r) => r.value.status);
}

let running = false;
try {
  await run("initdb", "-U", "tester", "-D", data, "-A", "trust", "--no-locale", "-E", "UTF8");
  await start();
  running = true;
  assert.equal(await sql("show listen_addresses"), "");
  await sql(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ${[owner, ...users].map((id) => "('" + id + "')").join(",")};
  `);
  await apply();
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(sql(`set role ${role}; select public.ydy_access('${owner}', true, 'enable')`), /permission denied/);
    await assert.rejects(sql(`set role ${role}; select * from ydy_preview.members`), /permission denied/);
  }

  assert.equal((await access(randomUUID())).status, "closed");
  assert.equal((await access(users[0], "enable")).status, "closed");
  assert.equal((await access(users[0], "metrics")).members, undefined);
  assert.equal((await access(owner)).people, 0);
  assert.equal((await access(owner)).enabled, false);
  assert.equal((await access(owner, "metrics")).budgetMicros, 0);
  await assert.rejects(sql("update ydy_preview.control set budget_micros = -1"), /check constraint/);
  await assert.rejects(sql("set role service_role; update ydy_preview.control set budget_micros = 1"), /permission denied/);
  const admission = await concurrent(users.slice(0, 52), "status", 0);
  const members = users.filter((_, i) => admission[i] === "active");
  const queued = users.filter((_, i) => admission[i] === "waiting");
  assert.equal(members.length, 50);
  assert.equal(queued.length, 2);
  assert.equal((await access(users[52])).status, "waiting");
  const first = members[0];
  assert.equal((await access(first, "hosted", 10)).status, "paused");
  assert.equal((await access(first, "byok")).status, "paused");
  assert.equal((await access(owner, "enable")).enabled, true);
  assert.equal((await access(queued[0], "hosted", 10)).status, "waiting");
  assert.equal((await access(first, "hosted", 1)).status, "budget");
  assert.equal((await access(owner, "hosted", 1)).status, "budget");
  assert.equal((await access(owner, "metrics")).runs, 0);
  assert.equal((await access(owner, "byok")).status, "active");
  assert.equal((await access(owner, "disable")).enabled, false);
  assert.equal((await access(owner, "byok")).status, "paused");
  assert.equal((await access(owner, "enable")).enabled, true);
  assert.equal((await access(first)).budgetMicros, 0);
  // The shared limit here belongs to the test fixture only.
  await sql("update ydy_preview.control set budget_micros = 10000000");
  assert.equal((await access(first)).budgetMicros, 10_000_000);
  assert.equal((await access(first, "hosted", 0)).status, "closed");
  assert.equal((await access(first, "hosted", -1)).status, "closed");
  assert.equal((await access(first, "hosted", 2147483647)).status, "budget");
  assert.equal((await access(first)).used, 0);
  console.log("PASS roles, controls, 50 admissions, waitlist and input checks");

  const raced = await concurrent(Array(40).fill(first), "hosted", 100_000);
  assert.equal(raced.filter((s) => s === "active").length, 3);
  assert.equal(raced.filter((s) => s === "limit").length, 37);
  assert.equal((await access(owner, "hosted", 200_000)).spentMicros, 500_000);
  const site = await concurrent(members.slice(1, 41), "hosted", 500_000);
  assert.equal(site.filter((s) => s === "active").length, 19);
  assert.equal(site.filter((s) => s === "budget").length, 21);
  assert.equal((await access(owner, "hosted", 1)).status, "budget");
  console.log("PASS concurrent per-account and site reservations");

  for (const [action, cap] of [["search", 12], ["external", 60], ["byok", 30]]) {
    const rows = await sql(`set role service_role;
      select public.ydy_access('${first}', false, '${action}') from generate_series(1,${cap + 1})`);
    const responses = rows.split("\n").map((r) => JSON.parse(r));
    assert.equal(responses.filter((r) => r.status === "active").length, cap);
    assert.equal(responses.at(-1).status, "limit");
    assert.equal(responses.at(-1).used, cap);
    assert.equal(responses.at(-1).limit, cap);
    assert.equal((await access(members[1], action)).used, 1);
  }

  await stop();
  running = false;
  await start();
  running = true;
  await apply();
  const metrics = await access(owner, "metrics");
  assert.equal(metrics.people, 50);
  assert.equal(metrics.waiting, 3);
  assert.equal(metrics.runs, 23);
  assert.equal(metrics.spentMicros, 10_000_000);
  assert.equal(metrics.budgetMicros, 10_000_000);
  assert.equal(metrics.enabled, true);
  assert.equal(metrics.members.length, 50);
  assert.equal(metrics.members.find((m) => m.id === first).spentMicros, 300_000);
  assert.equal(metrics.members.find((m) => m.id === first).runs, 3);
  assert.equal((await access(first)).members, undefined);
  assert.equal((await access(first, "disable")).status, "closed");
  assert.equal((await access(owner, "disable")).enabled, false);
  assert.equal((await access(first, "byok")).status, "paused");
  assert.equal((await access(owner, "hosted", 10)).status, "paused");
  console.log("PASS daily category limits, persistence, owner dashboard and pause");

  await sql(`delete from auth.users where id = '${first}'`);
  assert.equal((await access(first)).status, "closed");
  assert.equal((await access(users[53])).status, "waiting");
  const promoted = await access(owner, "metrics");
  assert.equal(promoted.people, 50);
  assert.equal(promoted.spentMicros, 10_000_000);
  assert.equal(promoted.members.some((m) => m.id === first), false);
  assert.equal(promoted.members.some((m) => queued.includes(m.id)), true);
  assert.equal(await sql(`select count(*) from ydy_preview.usage where user_id = '${first}'`), "0");
  assert.equal(await sql("select day = (clock_timestamp() at time zone 'America/Chicago')::date from ydy_preview.daily"), "t");
  // Move the recorded day back, leaving the machine clock untouched.
  await sql("update ydy_preview.daily set day = day - 1; update ydy_preview.usage set day = day - 1");
  await access(owner, "enable");
  const tomorrow = await access(owner, "hosted", 25);
  assert.equal(tomorrow.status, "active");
  assert.equal(tomorrow.spentMicros, 25);
  assert.equal(tomorrow.used, 1);
  assert.equal(tomorrow.runs, 1);
  assert.equal((await access(members[1], "external")).used, 1);
  console.log("PASS account removal, seat assignment and day rollover");

  // A change never resets the daily ledger. A lower cap blocks hosted work only.
  await sql("update ydy_preview.control set budget_micros = 12750000");
  const larger = await access(members[1], "hosted", 12_749_975);
  assert.equal(larger.status, "active");
  assert.equal(larger.spentMicros, larger.budgetMicros);
  assert.equal((await access(owner, "hosted", 1)).status, "budget");
  await sql("update ydy_preview.control set budget_micros = 0");
  assert.equal((await access(owner, "hosted", 1)).status, "budget");
  for (const operation of ["external", "search", "byok"]) {
    assert.equal((await access(owner, operation)).status, "active");
  }
  const lowered = await access(owner, "metrics");
  assert.equal(lowered.budgetMicros, 0);
  assert.equal(lowered.spentMicros, 12_750_000);
  assert.equal(lowered.runs, 2);
  console.log("PASS zero default and changing hosted budgets without resetting reservations");
} finally {
  if (running) await stop();
  await rm(root, { recursive: true, force: true });
}
