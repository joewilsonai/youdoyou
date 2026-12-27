import { resetDb } from "./fake-supabase.mjs";
resetDb({user:{id:"test-user"}});
import { mockPublicWeb } from "./fake-public-web.mjs";
// Fetching a job from its link, and searching job boards. No test here touches the internet.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { POST as fetchJd } from "../src/app/api/fetch-jd/route.ts";
import { POST as searchJobs } from "../src/app/api/search-jobs/route.ts";
import { isAggregatorOrSocialUrl } from "../src/lib/direct-apply-utils.ts";
import { htmlToCleanText } from "../src/lib/html-clean.ts";
import { fetchJobFromUrl } from "../src/lib/jd-fetcher.ts";

let asked = [];
let answer = () => new Response("", { status: 404 });
mockPublicWeb(async (url) => {
  asked.push(String(url));
  return answer(String(url));
});
beforeEach(() => {
  asked = [];
  answer = () => new Response("", { status: 404 });
});

const LONG = "You will train teams to use AI well. ".repeat(10);

test("a link to a private address is refused before anything is fetched", async () => {
  for (const url of ["http://localhost/x", "http://127.0.0.1", "http://10.0.0.1", "http://192.168.1.1", "http://169.254.169.254/latest", "http://172.16.0.1", "http://[::1]/", "http://db.internal", "file:///etc/passwd", "nonsense"])
    await assert.rejects(fetchJobFromUrl(url), undefined, url);
  assert.deepEqual(asked, []);
});

test("a Greenhouse link is read from Greenhouse", async () => {
  answer = () => Response.json({ title: "AI Trainer", company_name: "Acme", location: { name: "Remote" }, content: `&lt;p&gt;${LONG}Pay: $100,000 - $120,000&lt;/p&gt;` });
  const job = await fetchJobFromUrl("https://boards.greenhouse.io/acme/jobs/123");
  assert.deepEqual(asked, ["https://boards-api.greenhouse.io/v1/boards/acme/jobs/123"]);
  assert.deepEqual([job.title, job.company, job.location, job.salaryRange, job.livenessStatus], ["AI Trainer", "Acme", "Remote", "$100,000 - $120,000", "active"]);
  assert.doesNotMatch(job.rawText, /[<>]|&lt;/);
});

test("a Lever link is read from Lever", async () => {
  answer = () => Response.json({ text: "Coach", categories: { location: "Austin" }, descriptionPlain: LONG, lists: [{ text: "Needs", content: "<li>Patience</li>" }] });
  const job = await fetchJobFromUrl("https://jobs.lever.co/acme-co/abc-123");
  assert.deepEqual([job.title, job.company, job.location, job.sourceAts], ["Coach", "acme co", "Austin", "lever"]);
  assert.match(job.rawText, /Needs\n+- Patience/);
});

test("a company page is read from the data it publishes", async () => {
  const data = { "@type": "JobPosting", title: "Lead", hiringOrganization: { name: "Acme" }, description: LONG, jobLocationType: "TELECOMMUTE" };
  answer = () => new Response(`<title>x</title><script type="application/ld+json">not json</script><script type="application/ld+json">${JSON.stringify(data)}</script>`);
  const job = await fetchJobFromUrl("https://acme.com/jobs/1");
  assert.deepEqual([job.title, job.company, job.location], ["Lead", "Acme", "Remote"]);
});

test("a closed job says so", async () => {
  for (const url of ["https://boards.greenhouse.io/acme/jobs/1", "https://jobs.lever.co/acme/1", "https://acme.com/jobs/1"])
    assert.equal((await fetchJobFromUrl(url)).livenessStatus, "closed", url);
  answer = () => new Response(`<p>This job has expired. ${LONG}</p>`);
  assert.equal((await fetchJobFromUrl("https://acme.com/jobs/1")).livenessStatus, "closed");
});

test("a page with nothing to read asks for the text instead", async () => {
  answer = () => new Response("<div id=root></div>");
  const res = await fetchJd(new Request("https://x.test", { method: "POST", body: JSON.stringify({ url: "https://acme.com/jobs/1" }) }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Paste the job description/);
});

test("a job site is not the company's own page", () => {
  for (const url of ["https://www.linkedin.com/jobs/view/1", "https://indeed.com/x", "", "nonsense"]) assert.ok(isAggregatorOrSocialUrl(url), url);
  for (const url of ["https://acme.com/jobs", "https://boards.greenhouse.io/acme", "https://notlinkedin.com"]) assert.ok(!isAggregatorOrSocialUrl(url), url);
});

test("a page becomes readable text", () => {
  assert.equal(htmlToCleanText("<h2>Role</h2><script>x()</script><ul><li>Lead</li><li>R&amp;amp;D</li></ul>"), "Role\n\n- Lead\n\n- R&D");
  assert.equal(htmlToCleanText(""), "");
});

const search = async (body) => {
  const res = await searchJobs(new Request("https://x.test", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const post = (id, title, location, content = LONG) => ({ id, title, absolute_url: `https://acme.com/${id}`, location: { name: location }, content });
const onBoards = (...jobs) => (answer = (url) => (url.includes("/boards/anthropic/") ? Response.json({ jobs }) : new Response("", { status: 500 })));

test("search finds the role, best match first, even when other boards are down", async () => {
  onBoards(post(1, "Office Manager", "Remote"), post(2, "Program Lead", "Remote", `${LONG} A solutions architect helps. The architect leads.`), post(3, "Solutions Architect", "Remote"));
  const { jobs } = await search({ query: "Solutions Architect" });
  assert.equal(jobs[0].title, "Solutions Architect");
  assert.ok(!jobs.some((j) => j.title === "Office Manager"));
});

test("searching for AI does not find Training", async () => {
  onBoards(post(1, "Training Detail Specialist", "Remote", "Email us about maintenance."), post(2, "AI/ML Engineer", "Remote"));
  assert.deepEqual((await search({ query: "AI" })).jobs.map((j) => j.title), ["AI/ML Engineer"]);
});

test("remote only means remote only, and a repeated job shows once", async () => {
  onBoards(post(1, "AI Trainer", "New York, NY"), post(2, "AI Trainer", "Remote, US"), post(3, "AI Trainer", "Remote, US"));
  const { jobs } = await search({ query: "AI Trainer", remoteOnly: true });
  assert.deepEqual(jobs.map((j) => j.location), ["Remote, US"]);
});

test("an empty search asks for a word and fetches nothing", async () => {
  assert.equal((await search({ query: " the " })).status, 400);
  assert.deepEqual(asked, []);
});
