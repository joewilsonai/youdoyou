import { mockPublicWeb } from "./fake-public-web.mjs";
// All pages, documents and users in this suite are synthetic.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import JSZip from "jszip";
import { POST as parseResume } from "../src/app/api/parse-resume/route.ts";
import { POST as fetchJd } from "../src/app/api/fetch-jd/route.ts";
import { POST as search } from "../src/app/api/search-jobs/route.ts";
import { fetchJobFromUrl } from "../src/lib/jd-fetcher.ts";
import { htmlToCleanText } from "../src/lib/html-clean.ts";
import { jobSources, readJobSources } from "../src/lib/job-sources.ts";
import { resetDb } from "./fake-supabase.mjs";

const url = "https://jobs.example.test/role";
const sample = "Pat Doe managed a team of 12 support engineers.";
const request = (body, options) => new Request("https://x.test/api", { method: "POST", body, ...options });
const post = (body) => request(JSON.stringify(body));
let calls, reply;
const web = mockPublicWeb(async (url, init) => {
  calls.push(String(url));
  return reply(url, init);
});
beforeEach(() => {
  resetDb({ user: { id: "test-user", email: "test@example.test" } });
  calls = [];
  reply = () => new Response("", { status: 404 });
});

function upload(...files) {
  const body = new FormData();
  for (const [name, contents] of files) body.append("files", new File([contents], name));
  return parseResume(request(body));
}

async function docx(extra = {}) {
  const zip = new JSZip();
  zip.file("word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:r><w:t>' + sample + '</w:t></w:r></w:p></w:body></w:document>');
  for (const [name, bytes] of Object.entries(extra)) zip.file(name, bytes);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

// A small ordinary text PDF with a shared font and content stream.
function pdf(pages) {
  const content = "BT /F1 12 Tf 30 700 Td (" + sample + ") Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count " + pages + " /Kids [" + Array.from({ length: pages }, (_, i) => (5+i) + " 0 R").join(" ") + "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream",
    ...Array(pages).fill("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>"),
  ];
  let output = "%PDF-1.4\n";
  let xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  objects.forEach((o, i) => {
    xref += String(output.length).padStart(10, "0") + " 00000 n \n";
    output += (i+1) + " 0 obj\n" + o + "\nendobj\n";
  });
  return output + xref + "trailer\n<< /Root 1 0 R /Size " + (objects.length+1) + " >>\nstartxref\n" + output.length + "\n%%EOF";
}

test("normal text, DOCX and PDF uploads retain the source labels and text", async () => {
  const res = await upload(["pat.md", sample], ["pat.docx", await docx()], ["pat.pdf", pdf(1)]);
  const data = await res.json();
  assert.equal(res.status, 200, data.error);
  assert.deepEqual(data.files.map(f => f.name), ["pat.md", "pat.docx", "pat.pdf"]);
  assert.equal(data.combinedText.split(sample).length - 1, 3);
});

test("the upload limit includes the entire multipart envelope without a length header", async () => {
  const bytes = new Uint8Array(2 * 1024 * 1024).fill(97);
  assert.equal((await upload(["a.txt", bytes], ["b.txt", bytes])).status, 413);
});

test("extra files are rejected instead of silently losing a source", async () => {
  assert.equal((await upload(...Array(6).fill(["pat.md", sample]))).status, 413);
});

test("all resume text, including source headings, must fit together", async () => {
  const half = "a".repeat(15_000);
  assert.equal((await upload(["a.txt", half], ["b.md", half])).status, 413);
  assert.equal((await upload(["a.txt", half + half])).status, 200);
});

test("DOCX budgets cover the sum of unpacked parts, including attachments", async () => {
  const part = new Uint8Array(3 * 1024 * 1024);
  const bytes = await docx({ "a.bin": part, "b.bin": part, "c.bin": part });
  assert.equal((await upload(["pat.docx", bytes])).status, 413);
});

test("DOCX part count is bounded even for small files", async () => {
  const many = Object.fromEntries(Array.from({ length: 260 }, (_, i) => [i + ".txt", "ok"]));
  assert.equal((await upload(["pat.docx", await docx(many)])).status, 413);
});

test("PDF page count is bounded separately from the file and text sizes", async () => {
  assert.equal((await upload(["pat.pdf", pdf(21)])).status, 413);
});

test("malformed files return a useful message without parser diagnostics", async () => {
  const res = await upload(["pat.docx", "invalid"]);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /paste/i);
});

test("URL and search payloads have byte limits before any fetch", async () => {
  for (const handler of [fetchJd, search]) {
    const res = await handler(post({ url, query: "engineer", extra: "x".repeat(32_000) }));
    assert.equal(res.status, 413);
  }
  assert.deepEqual(calls, []);
});

test("search refuses invalid or excessive filters before selecting sources", async () => {
  for (const body of [{ query: "q".repeat(300) }, { query: "support", location: "x".repeat(300) },
    { query: "support", skills: [123] }, { query: "support", remoteOnly: "yes" }, { query: "term ".repeat(26) }]) {
    assert.equal((await search(post(body))).status, 400);
  }
  assert.deepEqual(calls, []);
});

test("URL length is checked even for internal callers", async () => {
  await assert.rejects(fetchJobFromUrl(url + "x".repeat(5000)), /long/i);
  assert.deepEqual(calls, []);
});

test("page and ATS reads count incoming bytes even without a length header", async () => {
  const text = sample.repeat(30_000);
  reply = () => new Response(text);
  await assert.rejects(fetchJobFromUrl(url), /large|limit/i);
  reply = () => Response.json({ title: "Support", content: text });
  await assert.rejects(fetchJobFromUrl("https://boards.greenhouse.io/demo/jobs/123"), /large|limit/i);
});

test("redirects are validated before being followed", async () => {
  reply = () => Response.redirect("http://localhost/test");
  await assert.rejects(fetchJobFromUrl(url), /local|private/i);
  assert.deepEqual(calls, [url]);
});

test("job metadata and malformed markup stay bounded and readable", async () => {
  assert.equal(htmlToCleanText("<p>Job</p><script>hidden"), "Job");
  assert.equal(htmlToCleanText("Job < 40 hours per week"), "Job < 40 hours per week");
  reply = () => new Response('<meta content="Support - Demo" property="og:title"><div>' + sample.repeat(10) + "</div>");
  const job = await fetchJobFromUrl(url);
  assert.deepEqual([job.title, job.company], ["Support", "Demo"]);
  reply = () => Response.json({ title: "A".repeat(5000), content: sample });
  assert.ok((await fetchJobFromUrl("https://boards.greenhouse.io/demo/jobs/123")).title.length <= 256);
});

test("search limits both the total number of sites and simultaneous connections", async () => {
  let active = 0, peak = 0;
  reply = async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return Response.json({ jobs: [] });
  };
  const all = jobSources("support", "support");
  await readJobSources([...all, ...all], () => {}, { atOnce: 100 });
  assert.ok(calls.length > 0 && calls.length <= 16, String(calls.length));
  assert.ok(peak <= 4, String(peak));
  calls = [];
  const res = await search(post({ query: "support" }));
  assert.equal(res.status, 200);
  assert.ok(calls.length > 0 && calls.length <= 16);
});

test("large feeds are skipped and ordinary boards still answer", async () => {
  reply = (site) => String(site).includes("remotive")
    ? Response.json({ note: "x".repeat(4 * 1024 * 1024) })
    : Response.json({ jobs: [] });
  assert.equal(await readJobSources(jobSources("support", "support").slice(0, 2), () => {}), 1);
});

test("a feed has a row budget before scoring", async () => {
  const source = jobSources("support", "support").find(s => s.name === "Anthropic");
  const jobs = Array.from({ length: 1000 }, (_, id) => ({ id, title: "Engineer", absolute_url: url }));
  assert.ok(source.parse({ jobs }).length <= 300);
});

test("a source deadline covers the body and cancels a stalled stream", async () => {
  let cancelled = false;
  reply = () => new Response(new ReadableStream({
    start(controller) {
      setTimeout(() => { if (!cancelled) { controller.enqueue(new TextEncoder().encode("{}")); controller.close(); } }, 150);
    },
    cancel() { cancelled = true; },
  }));
  const count = await readJobSources(jobSources("support", "support").slice(0, 1), () => {}, { deadlineMs: 25 });
  assert.equal(count, 0);
  assert.equal(cancelled, true);
});

test("public page reads stop at the byte boundary, including split UTF-8", async () => {
  const { fetchBounded } = await import("../src/lib/bounded-fetch.ts");
  const data = new TextEncoder().encode("café");
  let cancelled = false;
  reply = () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(data.slice(0, 4));
      controller.enqueue(data.slice(4));
    },
    cancel() { cancelled = true; },
  }), { headers: { "Content-Length": "3" } });
  await assert.rejects(fetchBounded(url, { maxBytes: 4 }), { status: 413 });
  assert.equal(cancelled, true);
  reply = () => new Response(data);
  assert.equal(await (await fetchBounded(url, { maxBytes: 5 })).text(), "café");
});

test("a declared oversize request is cancelled before parsing", async () => {
  let cancelled = false;
  const stream = new ReadableStream({ cancel() { cancelled = true; } });
  const res = await parseResume(request(stream, {
    duplex: "half",
    headers: { "Content-Type": "multipart/form-data; boundary=boundary", "Content-Length": "9999999" },
  }));
  assert.equal(res.status, 413);
  assert.equal(cancelled, true);
});

test("the incoming request can cancel a page read after headers", async () => {
  const controller = new AbortController();
  let cancelled = false;
  reply = () => new Response(new ReadableStream({
    start() { setImmediate(() => controller.abort()); },
    cancel() { cancelled = true; },
  }));
  await assert.rejects(fetchJobFromUrl(url, controller.signal));
  assert.equal(cancelled, true);
});

test("job data has a nesting budget independent of its byte size", async () => {
  let notes = { note: "ordinary" };
  for (let i = 0; i < 70; i++) notes = { notes };
  reply = () => Response.json({ jobs: [], notes });
  assert.equal(await readJobSources(jobSources("role", "role").slice(0, 1), () => {}), 0);
  reply = () => Response.json({ jobs: [], notes: '[{"nested": "string"}]'.repeat(80) });
  assert.equal(await readJobSources(jobSources("role", "role").slice(0, 1), () => {}), 1);
});

test("multiple PDFs share one page budget", async () => {
  const res = await upload(["one.pdf", pdf(10)], ["two.pdf", pdf(11)]);
  assert.equal(res.status, 413);
});

test("a named employer is included within the normal site budget", () => {
  const sites = jobSources("Support at Wealthfront", "support");
  assert.ok(sites.some(s => s.name === "Wealthfront"));
  assert.equal(new Set(sites.map(s => s.url)).size, sites.length);
  assert.ok(sites.length <= 16);
});

test("job links reject loopback at connection lookup before reading a page", async () => {
  web.answers.set("jobs.example.test", [{ address: "127.0.0.1", family: 4 }]);
  reply = () => new Response(sample.repeat(10));
  await assert.rejects(fetchJobFromUrl(url), /public address/i);
  assert.deepEqual(web.lookups, ["jobs.example.test"]);
  assert.deepEqual(web.connected, []);
  assert.deepEqual(calls, []);
});

test("redirects must pass a fresh connection lookup even with a public first address", async () => {
  const next = "https://next.example.test/job";
  web.answers.set("next.example.test", [
    { address: "93.184.216.34", family: 4 },
    { address: "::1", family: 6 },
  ]);
  reply = site => site === url ? Response.redirect(next) : new Response(sample.repeat(10));
  await assert.rejects(fetchJobFromUrl(url), /public address/i);
  assert.deepEqual(web.lookups, ["jobs.example.test", "next.example.test"]);
  assert.deepEqual(web.connected, [{ url, address: "93.184.216.34", family: 4 }]);
  assert.deepEqual(calls, [url]);
});

test("board feeds use the checked connection and skip a non-public answer", async () => {
  const sources = jobSources("support", "support").slice(0, 2);
  web.answers.set("remotive.com", [{ address: "127.0.0.1", family: 4 }]);
  reply = () => Response.json({ jobs: [] });
  assert.equal(await readJobSources(sources, () => {}), 1);
  assert.deepEqual(calls, [sources[1].url]);
});
