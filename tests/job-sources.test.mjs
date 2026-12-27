import { resetDb } from "./fake-supabase.mjs";
resetDb({user:{id:"test-user"}});
import { mockPublicWeb } from "./fake-public-web.mjs";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  ASHBY_BOARDS,
  GREENHOUSE_BOARDS,
  LEVER_BOARDS,
  SOURCE_COUNT,
  formatPay,
  jobSources,
  readJobSources,
} from "../src/lib/job-sources.ts";
import { needsDirectApplyLookup } from "../src/lib/direct-apply-utils.ts";
import { POST } from "../src/app/api/search-jobs/route.ts";

let reply;
mockPublicWeb((...args) => reply(...args));
beforeEach(() => {
  reply = () => new Response("", { status: 404 });
});

const source = (name) => jobSources("customer success", "customer").find((s) => s.name === name);
const answer = (byHost) => {
  reply = async (url) => {
    const hit = Object.entries(byHost).find(([part]) => String(url).includes(part));
    return hit ? Response.json(hit[1]) : new Response("", { status: 404 });
  };
};

test("no company is listed twice", () => {
  const all = [...GREENHOUSE_BOARDS, ...ASHBY_BOARDS, ...LEVER_BOARDS].map((b) => b.company);
  assert.equal(new Set(all).size, all.length);
  assert.equal(jobSources("a", "a").length, SOURCE_COUNT);
});

test("pay keeps its currency and period", () => {
  assert.equal(formatPay(118500, 197500, "GBP", "yearly"), "£118,500 - £197,500");
  assert.equal(formatPay(15, 16, "USD", "hourly"), "$15 - $16 per hour");
  assert.equal(formatPay(30000, 35000, "PHP", "monthly"), "PHP 30,000 - PHP 35,000 per month");
  assert.equal(formatPay(400, 500, "USD", "daily"), "$400 - $500 per day");
  assert.equal(formatPay(80000, 160000, "USD", "per-year-salary"), "$80,000 - $160,000");
  assert.equal(formatPay(0, 0), "");
  assert.equal(formatPay(null, null, null, "annual"), "");
});

test("a Lever job is read", () => {
  const [job] = source("Palantir").parse([
    {
      id: "a1",
      text: "Success Lead",
      hostedUrl: "https://jobs.lever.co/palantir/a1",
      createdAt: 1786469891368,
      workplaceType: "remote",
      categories: { location: "Denver, CO", allLocations: ["Denver, CO", "New York, NY"] },
      descriptionPlain: "The role",
      lists: [{ text: "What we require", content: "<li>Care</li>" }],
      salaryRange: { min: 80000, max: 160000, currency: "USD", interval: "per-year-salary" },
    },
  ]);
  assert.equal(job.location, "Remote (Denver, CO / New York, NY)");
  assert.equal(job.pay, "$80,000 - $160,000");
  assert.equal(job.publishedAt, "2026-08-11");
  assert.match(job.description, /What we require/);
});

test("a Himalayas job is read, and applying goes through Himalayas", () => {
  const job = (locationRestrictions) =>
    source("Himalayas").parse({
      jobs: [{ guid: "g", title: "CSM", companyName: "Acme", applicationLink: "https://himalayas.app/companies/acme/jobs/csm", locationRestrictions, pubDate: 1795840124 }],
    })[0];
  assert.equal(job(["United States"]).location, "United States");
  assert.equal(job([{ alpha2: "US", name: "United States" }, { name: "Canada" }]).location, "United States, Canada");
  assert.equal(job([]).location, "Worldwide");
  assert.equal(job([]).publishedAt, "2026-11-28");
  assert.equal(needsDirectApplyLookup(job([]).url), false);
});

test("Remote OK's legal notice is not a job", () => {
  const jobs = source("Remote OK").parse([
    { legal: "Please link back" },
    { id: "1", position: "CSM", company: "Acme", url: "https://remoteok.com/remote-jobs/1", date: "2026-12-26T01:00:00+00:00" },
  ]);
  assert.deepEqual(jobs.map((j) => j.title), ["CSM"]);
});

test("sources that fail or answer nonsense are skipped and not counted", async () => {
  answer({ "boards/gitlab/": { jobs: [{ id: 1, title: "CSM", absolute_url: "x" }] }, "job-board/openai": null });
  const seen = [];
  const sources = ["GitLab", "OpenAI", "Reddit"].map(source);
  assert.equal(await readJobSources(sources, (jobs) => seen.push(...jobs)), 2);
  assert.equal(seen.length, 1);
});

test("a search stops at its deadline", async () => {
  reply = (_url, { signal }) =>
    new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  const started = Date.now();
  // An unref'd timeout alone would let the test process exit early.
  const alive = setInterval(() => {}, 20);
  const answered = await readJobSources(jobSources("a", "a"), () => {}, { atOnce: 5, deadlineMs: 100 });
  clearInterval(alive);
  assert.equal(answered, 0);
  assert.ok(Date.now() - started < 2000);
});

test("a search ranks jobs from every kind of source and drops the feed's copy", async () => {
  const about = "You own customer success for our customers. ".repeat(5);
  answer({
    "boards/gitlab/": { jobs: [{ id: 1, title: "Customer Success Manager", absolute_url: "https://gl/1", location: { name: "Remote, US" }, content: `&lt;p&gt;${about}&lt;/p&gt;` }, { id: 2, title: "Chip Designer", absolute_url: "https://gl/2", content: "Silicon" }] },
    "postings/outreach": [{ id: "o", text: "Customer Success Lead", hostedUrl: "https://lv/o", categories: { location: "Seattle, WA" }, descriptionPlain: about }],
    "himalayas.app": { jobs: [{ guid: "h", title: "Customer Success Manager", companyName: "GitLab", applicationLink: "https://himalayas.app/h", description: about }, { guid: "p", title: "Customer Success (part-time)", companyName: "Acme", applicationLink: "https://himalayas.app/p", locationRestrictions: ["Germany"], description: about }] },
  });
  const search = async (body) =>
    (await POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }))).json();

  const all = await search({ query: "customer success" });
  assert.equal(all.sourcesChecked, 3);
  assert.deepEqual(all.jobs.map((j) => j.id).sort(), ["gh-1", "himalayas-p", "lever-o"]);

  const us = await search({ query: "customer success", location: "US" });
  assert.deepEqual(us.jobs.map((j) => j.id).sort(), ["gh-1", "lever-o"]);
});

test("of two equal postings, the newer one is shown", async () => {
  const job = (id, updated_at) => ({ id, title: "Customer Success Manager", absolute_url: "x", updated_at, content: "Same text" });
  answer({ "boards/gitlab/": { jobs: [job(1, "2026-10-01"), job(2, "2026-12-20"), job(3, "2026-11-01")] } });
  const res = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ query: "customer success" }) }));
  assert.deepEqual((await res.json()).jobs.map((j) => j.id), ["gh-2"]);
});
