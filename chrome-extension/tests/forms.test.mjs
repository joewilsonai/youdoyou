import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");

test("only the Chrome side panel can approve a fill", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.equal(manifest.minimum_chrome_version, "116");
  assert.ok(manifest.permissions.includes("sidePanel"));
  assert.equal(manifest.side_panel.default_path, "panel.html");
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.equal(manifest.externally_connectable, undefined);
  assert.doesNotMatch(JSON.stringify(manifest), /myworkdayjobs|greenhouse|ashbyhq|lever\.co/);
  assert.doesNotMatch(read("background.js") + read("popup.js"), /TRIGGER_ATS_AUTOFILL|YDY_RUN_ATS_AUTOFILL/);
  assert.doesNotMatch(read("content-ats.js"), /chrome\.storage|onMessage|postMessage|clipboard|\.submit\(|requestSubmit|fetch\(/);
});

import { offlineDOM } from "./dom.mjs";

test("a saved LinkedIn edit stays queued until the account confirms it", { timeout: 20000 }, async t => {
  const page = await offlineDOM(t);
  if (!page) return;
  await page.load(read("popup.html").replace(/<script[^>]*><\/script>|<link[^>]+>/g, ""));
  // Both surfaces share a fake Chrome API on the same offline blank document.
  await page.run(`
    document.title = "Team Lead | Example | LinkedIn";
    const url = "https://www.linkedin.com/jobs/view/12345/";
    const job = { linkedinJobId: "12345", title: "Team Lead", company: "Example", url };
    const events = [];
    const notify = changes => events.forEach(fn => fn(changes, "local"));
    globalThis.chrome = {
      tabs: { query: async () => [{ id: 7, url }], sendMessage: async () => ({ ok: true, job }) },
      runtime: {
        onMessage: { addListener() {} },
        sendMessage: async m => ({ ok: true, ownerId: "owner", jobs: m.job ? [job] : [] })
      },
      storage: { onChanged: { addListener(fn) { events.push(fn); } } }
    };
    true`);
  await page.run(read("popup.js"));
  await page.run("((location) => {" + read("content-linkedin.js") + "})(new URL(url))");
  const labels = () => page.run(`[
    document.getElementById("btn-save-active").textContent.trim(),
    document.getElementById("youdoyou-linkedin-clipper-host").shadowRoot.getElementById("ydy-save").textContent.trim()
  ]`);
  assert.deepEqual(await labels(), ["+ Save Job", "+ Save Job"]);
  assert.equal(await page.run('document.querySelector("#job-queue").hidden'), true);
  assert.equal(await page.run('document.querySelector("#btn-import-all").hidden'), true);
  await page.press("#btn-save-active");
  assert.equal(await page.run('document.querySelector("#job-queue").hidden'), false);
  assert.equal(await page.run('document.querySelector("#btn-export-json").closest("details").open'), false);
  assert.match(await page.run('document.getElementById("status-banner").textContent'), /Saved in Chrome/);
  await page.run('notify({ydy_saved_jobs:{newValue:[job]},ydy_sync_status:{newValue:{state:"offline"}}})');
  assert.match(await page.run('document.getElementById("queue-list").textContent'), /Reopen this window/);
  await page.run('notify({ydy_synced_jobs:{newValue:[{key:"li:12345"}]}})');
  assert.deepEqual(await labels(), ["✓ Saved in Queue", "✓ Saved"]);
  await page.run('notify({ydy_saved_jobs:{newValue:[]}})');
  assert.deepEqual(await labels(), ["✓ In YouDoYou", "✓ In YouDoYou"]);
  const message = await page.run(`new Promise(resolve => {
    const widget = document.getElementById("youdoyou-linkedin-clipper-host").shadowRoot;
    const observer = new MutationObserver(() => {
      const flash = widget.querySelector(".flash");
      if (flash) { observer.disconnect(); resolve(flash.textContent); }
    });
    observer.observe(widget, { childList: true });
    widget.getElementById("ydy-save").click();
  })`);
  assert.match(message, /Saved in Chrome/);
  await page.run('notify({ydy_saved_jobs:{newValue:[job]}})');
  assert.deepEqual(await labels(), ["✓ Saved in Queue", "✓ Saved"]);
});

const fixture = name => read("tests/fixtures/" + name.toLowerCase() + ".html");
const loadPolicy = () => {
  const context = vm.createContext({ URL });
  vm.runInContext(read("forms-policy.js"), context);
  vm.runInContext(read("form-plan.js"), context);
  return context;
};
const { YDYForms: policy, YDYPlan: plan } = loadPolicy();
const links = {
  Workday: "https://example.wd5.myworkdayjobs.com/en-US/Careers/job/Home/Lead_R2401/apply",
  Greenhouse: "https://job-boards.greenhouse.io/example/jobs/101",
  Lever: "https://jobs.lever.co/example/ab-42/apply",
  Ashby: "https://jobs.ashbyhq.com/example/ab-42/application",
};
const sample = {
  approved: true, workspaceId: "fictional-workspace", title: "Team Lead", company: "Example",
  directApplyUrl: links.Workday, email: "alex@example.test", fullName: "Alex Morgan",
  firstName: "Alex", lastName: "Morgan", phone: "+1 555 0100", location: "Lincoln, NE",
  linkedin: "https://example.test/profile", github: "https://example.test/code", website: "https://example.test/work",
  summary: "Team lead.", coverNote: "Hello team.", coreCompetencies: ["Training", "Research"],
  experience: [
    { company: "Northwind Lab", role: "Team Lead", location: "Lincoln, NE", dates: "Mar 2022 – Present", bullets: ["Led training.", "Wrote guides."] },
    { company: "Tern Studio", role: "Designer", location: "Omaha, NE", dates: "02/2017 - 2022-02", bullets: ["Designed reports."] },
  ],
  education: [{ school: "Example College", degree: "BA", year: "2016" }],
  savedAnswers: [
    { source: "user", question: "Are you authorized to work in the US?", answer: "Yes" },
    { source: "user", question: "Will you need sponsorship?", answer: "No" },
    { source: "user", question: "Notice period?", answer: "Two weeks" },
    { source: "ai", question: "What is your desired salary?", answer: "100000" },
  ],
  applicationQuestions: [{ question: "Why this team?", answer: "Never fill this draft." }],
  resumeFile: { name: "Alex.docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", base64: "UEsDBBQA" },
};
const packet = policy.approvedPacket(sample);

test("only approved, bounded artifacts and work answers saved by the user cross the bridge", () => {
  assert.equal(packet.savedAnswers.length, 3);
  assert.equal(packet.applicationQuestions, undefined);
  assert.equal(packet.coverNote, undefined);
  for (const bad of [null, {}, { ...sample, approved: 1 }, { ...sample, approved: false },
    { ...sample, workspaceId: "" }, { ...sample, directApplyUrl: "https://example.test" },
    { ...sample, resumeFile: { ...sample.resumeFile, name: "../../bad.docx" } },
    { ...sample, resumeFile: { ...sample.resumeFile, base64: "UEsDB" + "A".repeat(4194304) } }]) {
    assert.equal(policy.approvedPacket(bad), null);
  }
  for (const question of ["PIN", "Enter pin for pay", "Password for work authorization", "Pay and gender",
    "Work authorization signature", "Notice of privacy", "Veteran pay?", "API key for salary", "compensation and race", "Birth date", "OTP", "Full Name"]) {
    assert.equal(policy.savedAnswer({ source: "user", question, answer: "anything" }), null, question);
  }
  for (const answer of ["my passcode", "123456789", "https://example.test", "my sEcReT", "123-45-6789"]) {
    assert.equal(policy.savedAnswer({ source: "user", question: "Notice period?", answer }), null, answer);
  }
  assert.equal(policy.approvedPacket({ ...sample, linkedin: "https://example.test/?access_token=ignore" }).linkedin, undefined);
  assert.equal(policy.approvedPacket({ ...sample, apiKey: "omit", private: "omit" }).apiKey, undefined);
});

test("the job identity includes the employer and posting, without tracking or session parameters", () => {
  for (const [board, url] of Object.entries(links)) {
    const target = policy.posting(url + "?token=ignored#fragment");
    assert.equal(target.board, board);
    assert.equal(target.url, url);
    assert.equal(policy.posting(target.id).id, target.id);
    assert.notEqual(policy.posting(url.replace("example", "elsewhere"))?.id, target.id);
    assert.notEqual(policy.posting(url.replace(/42|101|2401/, "1000"))?.id, target.id);
    for (const altered of [url.replace("https:", "http:"), url.replace("https://", "https://name@"),
      url.replace(".com/", ".com.evil.test/").replace(".io/", ".io.evil.test/").replace(".co/", ".co.evil.test/"),
      url + "/%252fexample"]) assert.equal(policy.posting(altered), null, altered);
  }
});

const sendActions = list => list.map(({ index, value, choice, file }) => ({ index, value, choice, file }));
async function setup(page, html) {
  await page.load(html);
  await page.run("delete globalThis.YDYDocument");
  await page.run(read("forms-policy.js"));
  await page.run(read("content-ats.js"));
  await page.run('globalThis.clicks=[];globalThis.submissions=0;document.addEventListener("submit",e=>{e.preventDefault();submissions++});document.addEventListener("click",e=>clicks.push(e.target.textContent.trim() || e.target.type))');
}
const inspect = (page, board) => page.run('YDYDocument.inspect(location.href,' + JSON.stringify(board) + ')');
const apply = (page, view, actions) => page.run("YDYDocument.apply(" + JSON.stringify(view.token) + "," + JSON.stringify(actions) + ")");
const toPlain = data => JSON.parse(JSON.stringify(data));

test("offline Chrome exercises the four synthetic applications and stale-page defenses", { timeout: 30000 }, async t => {
  const page = await offlineDOM(t);
  if (!page) return;
  for (const board of Object.keys(links)) {
    await t.test(board + " previews before changing anything and never continues or submits", async () => {
      await setup(page, fixture(board));
      if (board === "Ashby") await page.run('document.querySelectorAll("[role=option]").forEach(o=>o.addEventListener("click",()=>document.getElementById("sponsor").value=o.textContent));true');
      const view = await inspect(page, board);
      const result = toPlain(plan(view, packet, board));
      assert.equal(await page.run('document.querySelectorAll("input:checked").length'), 0);
      assert.deepEqual(await page.run("clicks"), []);
      assert.ok(result.proposed.length >= 5, JSON.stringify({view,result}));
      const values = result.proposed.map(f => f.value);
      assert.ok(!values.includes("Never fill this draft."));
      if (board === "Workday") {
        assert.equal(view.step, "My Experience");
        assert.deepEqual(result.add.map(a => a.label), ["Add one website row"]);
        assert.deepEqual(result.unchanged, ["Job 1 · Company *", "Job 1 · I currently work here"]);
        for (const value of ["Designer", "Omaha, NE", "2", "2017", "2022-02", "• Designed reports.",
          "Team Lead", "Northwind Lab", "Lincoln, NE", true, "2022-03", "• Led training.\n• Wrote guides.",
          "Example College", "BA", "2016", "Training, Research", sample.linkedin, "Alex.docx"]) {
          assert.ok(values.includes(value), JSON.stringify({ value, values, left: result.manual }));
        }
        assert.equal(result.proposed.find(item => item.value === "• Designed reports.").previous, "Parsed incorrectly");
      } else if (board === "Greenhouse") {
        for (const value of ["Alex", "Morgan", sample.email, sample.phone, sample.linkedin, "Yes", "Alex.docx"]) assert.ok(values.includes(value), JSON.stringify(result));
        assert.ok(!values.includes(sample.coverNote));
        assert.ok(result.manual.some(item => item.label === "Cover letter · Text · Requirement unclear"));
        assert.ok(result.manual.some(item => item.question === "What is your desired salary?"));
        assert.ok(result.manual.some(item => item.label === "Why this team?" && !item.question));
      } else if (board === "Lever") {
        for (const value of [sample.fullName, sample.email, sample.phone, sample.linkedin, sample.github, sample.website, "Northwind Lab", "Two weeks", true]) assert.ok(values.includes(value), JSON.stringify(result));
      } else if (board === "Ashby") {
        for (const value of [sample.fullName, sample.email, sample.location, sample.website, "No"]) assert.ok(values.includes(value), JSON.stringify(result));
        assert.ok(result.manual.some(item => item.question === "Are you authorized to work in Canada?"));
      }
      const writes = sendActions(result.proposed);
      const applied = await apply(page, view, writes);
      assert.equal(applied.stale, false, JSON.stringify(applied));
      assert.equal(applied.results.filter(r => r.status === "filled").length, writes.length, JSON.stringify({ applied, result }));
      assert.equal(await page.run("submissions"), 0);
      assert.doesNotMatch((await page.run("clicks")).join(" "), /Submit|Add|Continue/i);
      assert.equal((await apply(page, view, writes)).stale, true, "cannot replay a decision");
      if (board === "Lever") assert.equal(await page.run('document.querySelector("input:checked").value'), "no");
      if (board === "Greenhouse") {
        assert.equal(await page.run('document.querySelector("#resume").files[0].size'), 6);
        assert.equal(await page.run('document.querySelector("#cover_letter").value'), "");
        assert.equal(await page.run('document.querySelector("select").value'), "true");
        assert.equal(await page.run('document.querySelector("#eeo_name").value'), "");
      }
      if (board === "Workday") {
        assert.equal(await page.run('document.querySelector("#workExperience-2--currentlyWorkHere").checked'), true);
        const second = await inspect(page, board);
        const next = plan(second, packet, board);
        assert.equal(next.proposed.length, 0);
        assert.deepEqual(toPlain(next.add.map(x => x.label)), ["Add one website row"]);
        const missing = plan(second, { ...packet, experience: [...packet.experience,
          { company: "Third", role: "Clerk", dates: "2012 - 2016", bullets: [] }] }, board);
        const add = missing.add.find(x => x.label === "Add one job row");
        assert.ok(add);
        const request = await apply(page, second, [{ index: add.index }]);
        assert.equal(request.results[0].status, "requested");
        assert.equal(await page.run('clicks.filter(c=>c==="Add Another").length'), 1);
      }
    });
  }
  await t.test("Workday split dates use the year first, leave missing years alone and keep school attendance distinct", async () => {
    await setup(page, '<div data-automation-id="progressBarActiveStep-3">My Experience</div>' +
      '<section data-automation-id="workExperienceSection"><button type="button" data-automation-id="add-button">Add</button>' +
      '<input id="92-workExperience-1--startDate-dateSectionMonth-input" aria-label="Month">' +
      '<input id="92-workExperience-1--startDate-dateSectionYear-input" aria-label="Year">' +
      '<input id="92-workExperience-1--endDate-dateSectionMonth-input" aria-label="Month"></section>' +
      '<input id="32-education-1--firstYearAttended-dateSectionYear-input" aria-label="Year">' +
      '<input id="32-education-1--lastYearAttended-dateSectionYear-input" aria-label="Year">');
    await page.run('globalThis.order=[];document.addEventListener("focusout",e=>order.push(e.target.value))');
    const view = await inspect(page, "Workday");
    assert.equal(view.step, "My Experience");
    const result = toPlain(plan(view, { ...packet, experience: [...packet.experience].reverse() }, "Workday"));
    assert.equal(result.add[0].label, "Add one job row");
    assert.deepEqual(result.proposed.map(item => [item.index, item.value]), [[2, "2017"], [1, "2"], [5, "2016"]]);
    assert.equal(result.proposed[1].requiresYear, 2);
    const done = await apply(page, view, sendActions(result.proposed));
    assert.equal(done.stale, false);
    assert.deepEqual(await page.run("order"), ["2017", "2", "2016"]);
    assert.deepEqual(await page.run('[...document.querySelectorAll("input")].map(el=>el.value)'), ["2", "2017", "", "", "2016"]);
  });
  await t.test("Workday shows punctuation edits for opt-in and leaves ambiguous descriptions for the applicant", async () => {
    await setup(page, '<textarea id="workExperience-1--roleDescription" aria-label="Role Description"></textarea>');
    const view = await inspect(page, "Workday");
    const draft = line => plan(view, { ...packet, experience: [{ ...packet.experience[0], bullets: [line] }] }, "Workday");
    for (const line of ['Reduced delays to <5%.', 'Mapped [a] to {b}.', 'Read A\\B.', 'Built a 3" by 4" frame.']) {
      assert.equal(draft(line).proposed.length, 0);
      assert.match(draft(line).manual[0].reason, /punctuation/);
    }
    const candidate = draft('Led the "Launch" team.').proposed[0];
    assert.equal(candidate.value, '• Led the “Launch” team.');
    assert.equal(candidate.original, '• Led the "Launch" team.');
    assert.equal(await page.run('document.querySelector("textarea").value'), "");
  });
  await t.test("Workday review, sign-offs, consent, and controlled disclosures remain manual", async () => {
    await setup(page, '<h1>Example employer</h1><span data-automation-id="progressBarActiveStep">Review</span><label>Email<input></label>');
    assert.equal((await inspect(page, "Workday")).fields.length, 0);
    await setup(page, '<h1>Application Questions</h1><label>Full name<input id="ITAR"></label>' +
      '<label>Full name<input name="typedName"></label><label>Phone<input id="phone-sms-opt-in"></label>');
    assert.equal((await inspect(page, "Workday")).fields.length, 0);
  });
  await t.test("a checked radio sibling is a replacement, never a default write", async () => {
    const html = fixture("lever").replace('value="yes"', 'value="yes" checked');
    await setup(page, html);
    const view = await inspect(page, "Lever");
    const proposed = plan(view, packet, "Lever").proposed;
    const radio = proposed.find(item => item.display === "No");
    assert.equal(radio.previous, "Yes");
    await apply(page, view, sendActions(proposed.filter(item => !item.previous && !item.file)));
    assert.equal(await page.run('document.querySelector("input:checked").value'), "yes");
    await setup(page, html.replace('value="yes" checked', 'value="yes" checked hidden'));
    assert.ok(!plan(await inspect(page, "Lever"), packet, "Lever").proposed.some(item => item.display === "No"));
  });
  await t.test("existing uploads, ambiguous attachments and duplicate resume controls stay manual", async () => {
    const file = '<label>Resume<input type="file" accept=".docx"></label>';
    for (const html of [
      file + file,
      '<label>Attach<input type="file"></label>',
      '<label>Attach supporting materials<input type="file"></label>',
      '<label>Cover letter<input type="file"></label>',
      '<div data-automation-id="resumeUpload"><span data-automation-id="fileName">old.docx</span>' + file + '</div>',
    ]) {
      await setup(page, html);
      const view = await inspect(page, "Workday");
      assert.equal(plan(view, packet, "Workday").proposed.length, 0, html);
    }
  });
  await t.test("explicit work history groups support form array names and signed declarations stay manual", async () => {
    await setup(page, `
      <label>Company<input name="application[work_experience][0][employer]"></label>
      <label>Job title<input name="application[work_experience][0][job_title]"></label>
      <label>Company<input name="application[work_experience][1][employer]"></label>
      <label>Job title<input name="application[work_experience][1][job_title]"></label>
      <section><h3>Applicant signoff</h3><label>Full Name<input></label></section>
      <div><h3>Electronic signature</h3><label>Full Name<input></label></div>
      <label>Full Name<input name="esignature"></label>
      <label>Full Name<input name="attestation"></label>
      <label>Full Name<input name="certificationOfAccuracy"></label>
      <label>Phone<input name="smsConsent"></label>
    `);
    const view = await inspect(page, "Greenhouse");
    const result = plan(view, packet, "Greenhouse");
    assert.deepEqual(toPlain(result.proposed.map(f => f.label)), ["Job 1 · Company","Job 1 · Job title","Job 2 · Company","Job 2 · Job title"]);
    assert.deepEqual(toPlain(result.proposed.map(f => f.value)), ["Northwind Lab", "Team Lead", "Tern Studio", "Designer"]);
  });

  await t.test("cover letters distinguish text, attachments and explicit requirements without filling either", async () => {
    await setup(page, `
      <label>Resume<input type="file" id="resume"></label>
      <label>Cover letter<input type="file" required></label>
      <label>Cover letter<textarea aria-required="true"></textarea></label>
      <label>Cover letter (optional)<input type="file"></label>
      <label>Paste your cover letter<textarea></textarea></label>
      <label>Cover letter required for interns<textarea></textarea></label>
      <label>Cover letter (required)<textarea></textarea></label>
      <label>Cover letter *<input type="file"></label>
      <label>Cover letter (not required)<textarea></textarea></label>
      <label>Resume<input type="file" name="coverLetterUpload"></label>
      <label>Cover letter<input type="file" aria-label="Resume"></label>
      <label>Résumé or cover letter<input type="file" required></label>
      <label>Cover note<textarea aria-required="false"></textarea></label>
      <label>Cover letter<span aria-hidden="true">*</span><textarea></textarea></label>
      <label>Cover letter (optional)<input type="file" required></label>
      <label>Cover letter<textarea hidden></textarea></label>`);
    const view = await inspect(page, "Greenhouse");
    const result = toPlain(plan(view, { ...packet, coverNote: "Old note" }, "Greenhouse"));
    assert.deepEqual(result.proposed.map(f => f.index), [0]);
    assert.deepEqual(result.manual.map(f => f.label), [
      "Cover letter · File upload · Required", "Cover letter · Text · Required",
      "Cover letter · File upload · Optional", "Cover letter · Text · Requirement unclear",
      "Cover letter · Text · Requirement unclear", "Cover letter · Text · Required",
      "Cover letter · File upload · Required", "Cover letter · Text · Optional",
      "Résumé or cover letter · File upload · Check instructions",
      "Résumé or cover letter · File upload · Check instructions",
      "Résumé or cover letter · File upload · Check instructions",
      "Cover note · Text · Optional",
      "Cover letter · Text · Required", "Cover letter · File upload · Requirement unclear",
    ]);
    assert.ok(result.manual.every(item => !item.question));
    const bad = { ...sendActions(result.proposed)[0], index: 1 };
    const result2 = await apply(page, view, [bad]);
    assert.notEqual(result2.results[0]?.status, "filled");
    assert.equal(await page.run('[...document.querySelectorAll("input")].every(f => f.files.length === 0)'), true);
    const fresh = await inspect(page, "Greenhouse");
    await page.run('document.querySelector("textarea").setAttribute("aria-required", "false")');
    assert.equal((await apply(page, fresh, sendActions(result.proposed))).stale, true);
  });
  await t.test("protected controls, hidden ancestors, clipped boxes and disabled fields never enter the plan", async () => {
    await setup(page, fixture("protected"));
    const view = await inspect(page, "Workday");
    assert.deepEqual(view.fields.map(f => f.label), ["Email"], JSON.stringify(view));
    assert.equal(view.fields[0].hints, "ordinary");
    const result = await apply(page, view, sendActions(plan(view, packet, "Workday").proposed));
    assert.equal(result.results[0].status, "filled");
    assert.equal(await page.run('[...document.querySelectorAll("input:not([type=submit])")].filter(e=>e.value && e.type!=="checkbox").length'), 1);
  });
  await t.test("account, review and disclosure steps stay entirely manual", async () => {
    for (const heading of ["Create Account", "Sign in", "Review", "Voluntary Disclosures"]) {
      await setup(page, "<h1>" + heading + '</h1><label>Email<input type="email"></label>');
      const view = await inspect(page, "Workday");
      assert.equal(view.fields.length, 0);
    }
  });
  await t.test("a stale field, label, option, required state, visibility, or document never authorizes any write", async () => {
    for (const change of [
      'input.replaceWith(input.cloneNode(true))', 'input.parentElement.hidden=true',
      'input.style.width="0";input.style.padding="0";input.style.border="0"',
      'input.parentElement.style.opacity="0"', 'input.type="password"', 'input.name="pin"',
      'input.setAttribute("aria-label","Signature")', 'input.value="already typed"', 'input.required=true',
      'document.querySelector("option").value="swapped"', 'document.querySelector("option").textContent="Changed"',
      'window.dispatchEvent(new Event("pagehide"))',
    ]) {
      await setup(page, '<label>Email<input type="email"></label><label>Phone<input type="tel"></label><label>Pay<select><option>Yes</option></select></label>');
      const view = await inspect(page, "Lever");
      await page.run('(()=>{const input=document.querySelector("input[type=tel]");' + change + '})()');
      const outcome = await apply(page, view, sendActions(plan(view, packet, "Lever").proposed));
      assert.deepEqual(outcome, { stale: true, results: [] }, change);
      assert.equal(await page.run('document.querySelector("input").value'), "");
    }
  });
  await t.test("a re-render that changes a matched employer blocks later achievements", async () => {
    await setup(page, fixture("workday"));
    await page.run('document.getElementById("workExperience-1--jobTitle").addEventListener("input",()=>document.getElementById("workExperience-1--companyName").value="Different Employer")');
    const view = await inspect(page, "Workday");
    const changed = await apply(page, view, sendActions(plan(view, packet, "Workday").proposed));
    assert.equal(changed.stale, true);
    assert.equal(await page.run('document.getElementById("workExperience-1--roleDescription").value'), "Parsed incorrectly");
  });
  await t.test("site scripts changing a later control during input stop the remaining writes", async () => {
    await setup(page, '<label>Email<input type="email"></label><label>Phone<input type="tel"></label>');
    await page.run('document.querySelector("input").addEventListener("input",()=>document.querySelector("input[type=tel]").name="pin")');
    const view = await inspect(page, "Lever");
    const changed = await apply(page, view, sendActions(plan(view, packet, "Lever").proposed));
    assert.equal(changed.stale, true);
    assert.equal(changed.results.length, 1);
    assert.equal(await page.run('document.querySelector("input[type=tel]").value'), "");
  });
});

function worker() {
  const local = { ydy_owner_id: "a", ydy_apply_packet: { email: "obsolete" } };
  const session = {};
  const outgoing = [];
  const area = storage => ({
    async get(keys) { return structuredClone(Object.fromEntries(keys.filter(k => k in storage).map(k => [k, storage[k]]))); },
    async remove(keys) { for (const key of [keys].flat()) delete storage[key]; },
    async set(data) { Object.assign(storage, structuredClone(data)); },
  });
  const studio = {
    id: "private", tab: { id: 24, url: "https://youdoyou.joewilson.ai/" }, documentId: "original-studio",
    frameId: 0, url: "https://youdoyou.joewilson.ai/", origin: "https://youdoyou.joewilson.ai",
  };
  const active = { id: 42, url: links.Workday + "?token=omit#also-omit" };
  const panel = { id: "private", url: "chrome-extension://private/panel.html" };
  const event = { addListener() {} };
  let receive;
  const chrome = {
    storage: { local: area(local), session: area(session) },
    action: { async setBadgeBackgroundColor() {}, async setBadgeText() {} },
    tabs: {
      query: async options => options.active && options.lastFocusedWindow ? [active] : [],
      get: async id => id === studio.tab.id ? studio.tab : null,
      async sendMessage(id, message, target) { outgoing.push({ id, message, target }); return { ok: true }; },
    },
    runtime: {
      getManifest: () => JSON.parse(read("manifest.json")),
      id: "private", getURL: filename => "chrome-extension://private/" + filename,
      onInstalled: event, onStartup: event, onMessage: { addListener(fn) { receive = fn; } },
    },
  };
  const context = vm.createContext({ chrome, crypto, URL, setTimeout, AbortController, console });
  context.importScripts = name => vm.runInContext(read(name), context);
  vm.runInContext(read("background.js"), context);
  const send = (message, sender) => new Promise(resolve => receive(message, sender, res => resolve(toPlain(res))));
  const share = (packet, sender = studio) => send({ type: "SET_APPLY_PACKET", ownerId: "a", packet }, sender);
  const ask = (type, options, sender = panel) => send({ type, tabId: active.id, url: active.url, ...options }, sender);
  return { local, session, active, studio, panel, send, ask, share, outgoing };
}

test("the real worker limits session data to the exact panel, owner, job and active tab", async () => {
  const w = worker();
  for (const sender of [w.panel, { ...w.studio, frameId: 1 }, { ...w.studio, id: "unrelated" },
    { ...w.studio, origin: "https://example.test" }, { ...w.studio, url: links.Lever }]) {
    assert.equal((await w.share(sample, sender)).ok, false);
  }
  assert.equal((await w.share({ ...sample, approved: false })).ok, false);
  assert.deepEqual(await w.share(sample), { ok: true, applyPacket: { workspaceId: sample.workspaceId } });
  assert.deepEqual(w.local, { ydy_owner_id: "a" });
  assert.equal(w.session.ydy_form_session.packet.email, sample.email);
  assert.deepEqual(w.outgoing, []);
  for (const sender of [w.studio, {}, { ...w.panel, tab: { id: 23 } }, { ...w.panel, id: "other" },
    { ...w.panel, url: "chrome-extension://private/popup.html" }, { ...w.panel, url: links.Workday }]) {
    const rejected = await w.ask("PANEL_REVIEW", {}, sender);
    assert.equal(rejected.ok, false);
    assert.equal(rejected.packet, undefined);
  }
  for (const type of ["TRIGGER_ATS_AUTOFILL", "GET_APPLY_PACKET", "YDY_RUN_ATS_AUTOFILL"]) {
    assert.equal((await w.ask(type)).ok, false);
  }
  assert.equal((await w.ask("PANEL_REVIEW", { tabId: 56 })).ok, false);
  const url = w.active.url;
  w.active.url = links.Workday.replace("2401", "2402");
  assert.equal((await w.ask("PANEL_REVIEW")).ok, false);
  w.active.url = url;
  const { revision, packet: reviewed } = await w.ask("PANEL_REVIEW");
  assert.equal(reviewed.fullName, sample.fullName);
  assert.equal((await w.ask("PANEL_VALIDATE", { revision })).ok, true);
  await w.share(sample);
  assert.equal((await w.ask("PANEL_VALIDATE", { revision })).ok, false);
  const state = await w.send({ type: "GET_SAVED_JOBS" }, w.panel);
  assert.doesNotMatch(JSON.stringify(state), /alex@example|Northwind|Two weeks/);
  await w.share(null);
  assert.deepEqual(w.session, {});
  assert.equal((await w.ask("PANEL_REVIEW")).ok, false);
});

test("progress and user answers return to the exact Studio document, and logout removes all session state", async () => {
  const w = worker();
  await w.share(sample);
  const { revision } = await w.ask("PANEL_REVIEW");
  assert.equal((await w.ask("PANEL_PROGRESS", { revision, step: "My Experience" })).ok, true);
  const progress = w.session.ydy_form_progress;
  assert.equal(progress.url, links.Workday);
  assert.equal(progress.step, "My Experience");
  assert.equal(w.outgoing[0].id, w.studio.tab.id);
  assert.equal(w.outgoing[0].target.documentId, w.studio.documentId);
  const ready = await w.send({ type: "GET_SAVED_JOBS", ownerId: "a" }, w.studio);
  assert.deepEqual(ready.applicationProgress, progress);
  assert.deepEqual(ready.applyPacket, { workspaceId: sample.workspaceId });
  const reply = await w.ask("PANEL_ANSWER", { revision, question: "Pay PIN?", answer: "No" });
  assert.equal(reply.ok, false);
  assert.equal(w.outgoing.length, 1);
  const sent = await w.ask("PANEL_ANSWER", { revision, question: "Notice period?", answer: "A month" });
  assert.deepEqual(sent, { ok: true, delivered: true });
  assert.equal(w.outgoing[1].message.answerSource, "user");
  assert.equal(w.outgoing[1].message.answer, "A month");
  assert.equal(w.outgoing[1].target.documentId, w.studio.documentId);
  assert.equal((await w.ask("PANEL_VALIDATE", { revision })).ok, false);
  assert.equal((await w.ask("PANEL_REVIEW")).packet.savedAnswers[0].answer, "A month");
  assert.equal((await w.send({ type: "CONNECT_STUDIO", ownerId: "b" }, w.studio)).ok, true);
  assert.deepEqual(w.session, {});
  assert.equal((await w.ask("PANEL_REVIEW")).ok, false);
  assert.equal((await w.share(sample)).ok, false);
  await w.send({ type: "CONNECT_STUDIO", ownerId: "a" }, w.studio);
  await w.share(sample);
  await w.send({ type: "CLEAR_ALL_JOBS", accountWiped: true, ownerId: "a" }, w.studio);
  assert.deepEqual(w.local, { ydy_app_url: w.studio.origin });
  assert.deepEqual(w.session, {});
});

test("Chrome panel requires separate trusted clicks, scopes the document and sends only selected values", { timeout: 20000 }, async t => {
  const page = await offlineDOM(t);
  if (!page) return;
  const html = read("panel.html").replace(/<script[^>]*><\/script>|<link[^>]+>|<img[^>]+>/g, "");
  await page.load(html.replace("</head>", "<style>" + read("panel.css") + "</style></head>"));
  const data = {
    packet: { ...packet, formAnswers: [personalInfo.formAnswers[3]], fullName: '<img onerror="ignored">', directApplyUrl: links.Lever },
    url: links.Lever, fields: [
      { index: 0, kind: "text", label: "Full name", current: "" },
      { index: 1, kind: "text", label: "Email", current: "other@example.test" },
      { index: 2, kind: "file", label: "Resume", accept: ".docx", current: "" },
      { index: 3, kind: "text", label: "Salary?", current: "" },
      { index: 4, kind: "file", label: "Cover letter", letter: { status: "Required" }, current: "" },
      { index: 5, kind: "text", label: personalInfo.formAnswers[3].question, current: "" },
    ],
  };
  await page.run('globalThis.data=' + JSON.stringify(data));
  await page.run('globalThis.commands=[];globalThis.injections=[];globalThis.activeId=5;globalThis.chrome={ ' +
    'storage:{onChanged:{addListener(fn){globalThis.storageChanged=fn}}},' +
    'tabs:{query:async()=>[{id:activeId,url:data.url}],onActivated:{addListener(fn){globalThis.activated=fn}},onUpdated:{addListener(){}}},' +
    'runtime:{async sendMessage(m){ commands.push(m);return m.type==="PANEL_REVIEW"?{ok:true,packet:data.packet,revision:"v1"}:{ok:true}}},' +
    'scripting:{async executeScript(o){injections.push(o);let result=o.files?null:o.args[0]==="token"?{results:[{index:0,status:"filled"}]}:{step:"Application",fields:data.fields,token:"token"};' +
    'return [{documentId:"top-doc",frameId:0,result}]}}};true');
  for (const file of ["forms-policy.js", "form-plan.js", "panel.js"]) await page.run(read(file));
  await page.run('document.getElementById("preview").click()');
  assert.deepEqual(await page.run("commands"), []);
  await page.press("#preview");
  assert.equal(await page.run("injections.length"), 2);
  assert.equal(await page.run('document.querySelectorAll("#details img").length'), 0);
  assert.match(await page.run('document.querySelector("#details").textContent'), /<img onerror/);
  assert.match(await page.run('document.querySelector("#details").textContent'), /Cover letter · File upload · Required/);
  assert.deepEqual(await page.run('[...document.querySelectorAll("input[type=checkbox]")].map(e=>e.checked)'), [true, false, true, false]);
  assert.match(await page.run('document.querySelector("#details").textContent'), /Used Excel to track invoices/);
  await page.run('document.querySelectorAll("input[type=checkbox]")[2].click()');
  await page.run('document.getElementById("fill").click();document.querySelector("#details button").click()');
  assert.equal(await page.run("injections.length"), 2);
  assert.deepEqual(await page.run("commands.map(m=>m.type)"), ["PANEL_REVIEW", "PANEL_VALIDATE", "PANEL_PROGRESS"]);
  await page.press("#fill");
  assert.equal(await page.run("injections.length"), 3);
  assert.deepEqual(await page.run("injections[2].target"), { tabId: 5, documentIds: ["top-doc"] });
  assert.deepEqual(await page.run("injections[2].args"), ["token", [{ index: 0, value: data.packet.fullName }]]);
  assert.match(await page.run('document.querySelector("#status").textContent'), /1 of 1/);
  await page.press("#preview");
  await page.run("activeId=6");
  await page.press("#fill");
  assert.equal(await page.run("injections.length"), 5);
  assert.equal(await page.run('document.querySelector("#fill").hidden'), true);
  await page.press("#preview");
  await page.run('storageChanged({ydy_form_session:{}}, "session")');
  assert.equal(await page.run('document.querySelector("#details").textContent'), "");
  assert.equal(await page.run('document.querySelector("#fill").hidden'), true);
  await page.run("data.url=data.packet.directApplyUrl=" + JSON.stringify(links.Workday) +
    ';data.packet.experience[0].bullets=[\'Led "Launch".\'];data.fields=' + JSON.stringify([
      { index: 0, kind: "textarea", group: "experience", label: "Role description", current: "" },
    ]));
  await page.press("#preview");
  assert.match(await page.run('document.getElementById("job").textContent'), /Workday account/);
  assert.equal(await page.run('document.querySelector("input[type=checkbox]").checked'), false);
  assert.equal(await page.run('document.getElementById("fill").disabled'), true);
  assert.match(await page.run('document.getElementById("details").textContent'), /Led "Launch"/);
  await page.run('data.fields=' + JSON.stringify(["month", "year"].map((dateUnit, index) => ({
    index, dateUnit, group: "experience", row: "1", label: "Start " + dateUnit, kind: "text", current: "",
  }))));
  await page.press("#preview");
  await page.press('input[type=checkbox]');
  const boxes = await page.run('[...document.querySelectorAll("input[type=checkbox]")].map(e=>[e.checked,e.disabled])');
  assert.deepEqual(boxes, [[false, false], [false, true]]);
  assert.equal(await page.run('document.getElementById("fill").disabled'), true);
});

test("prefilled experience and school rows require a unique match on every populated identity field", () => {
  const make = (group, labels) => Object.entries(labels).map(([label, current], index) => ({
    group, label, current, index, row: "1", kind: ["From", "To"].includes(label) ? "month" : "text",
    hints: "", placeholder: "", choices: [], required: false,
  }));
  const jobs = [
    { role: "Data analyst", company: "Elm River Lab", location: "Chicago", dates: "Jan 2021 - Dec 2025", bullets: ["Improved reports by 25%."] },
    { role: "Data analyst", company: "Elm River Lab", location: "Chicago", dates: "Mar 2018 - Sep 2020", bullets: ["Trained peers."] },
  ];
  const experience = { ...packet, experience: jobs };
  const defaults = { Company: "Elm River Lab", "Job title": "Data analyst", Location: "", From: "", To: "", Description: "" };
  const match = (changes, source = experience) => plan({ step: "My Experience", fields: make("experience", { ...defaults, ...changes }) }, source, "Workday");
  for (const changes of [{}, { Company: "Older Antler Inc" }, { "Job title": "Coordinator" }, { Location: "Boston" },
    { From: "2010-03" }, { To: "2019-03" }, { From: "2021-01", To: "2020-09" }]) {
    const result = match(changes);
    assert.equal(result.proposed.length, 0, JSON.stringify({ changes, result }));
    assert.equal(result.add.length, 0);
    assert.ok(!result.manual.some(item => /school|website/i.test(item.label)));
  }
  const old = match({ From: "2018-03", To: "2020-09" });
  assert.ok(old.proposed.some(item => item.value === "• Trained peers."));
  assert.ok(!old.proposed.some(item => String(item.value).includes("25%")));
  assert.equal(match({ Company: "Older Antler Inc" }, { ...experience, experience: [jobs[0]] }).proposed.length, 0);
  const school = (values, education = packet.education) => plan({ step: "My Experience",
    fields: make("education", { School: "Example College", Degree: "", "Graduation year": "", ...values }) },
    { ...packet, education }, "Workday");
  for (const values of [{ School: "Other College" }, { Degree: "BS" }, { "Graduation year": "2000" }]) {
    assert.equal(school(values).proposed.length, 0);
  }
  assert.equal(school({}, [...packet.education, { school: "Example College", degree: "MA", year: "2019" }]).proposed.length, 0);
  const onlySchool = school({});
  assert.deepEqual(toPlain(onlySchool.proposed.map(row => row.value)), ["BA", "2016"]);
  assert.equal(onlySchool.manual.length, 0);
});

const eligible = "Are you legally authorized to work in the United States?";
const sponsor = "Will you now or in the future require visa sponsorship?";
const personalInfo = {
  preferredFirstName: "Lex", city: "Lincoln", state: "Nebraska", postalCode: "68508",
  country: "United States", workCountry: "US",
  formAnswers: [
    { source: "user", question: eligible, answer: "Yes" },
    { source: "user", question: sponsor, answer: "No" },
    { source: "user", question: "When could you start?", answer: "June 1" },
    { source: "resume", question: "Have you used Excel?", answer: "Yes", evidence: "Used Excel to track invoices." },
  ],
};

test("only the exact question and supplied facts can suggest an answer for this posting", () => {
  const answers = personalInfo.formAnswers;
  const invalid = [
    "Are you authorized to work in Canada?", "Are you a US citizen?",
    "Are you authorized to work in the US without restriction?", "Do you need an H-1B visa?",
    "Will you require sponsorship and sign this consent?", "Are you authorized to work or need sponsorship?",
    "Do you have experience leading training?", "Will you require sponsorship only after graduation?",
  ].map(question => ({ source: "user", question, answer: "Yes" }));
  const approved = policy.approvedPacket({ ...sample, ...personalInfo,
    experience: [{ ...sample.experience[0], bullets: ["Used Excel to track invoices.", "Used Python only in training."] }],
    formAnswers: [
    ...answers, ...invalid,
    { ...answers[0], source: "ai" }, { ...answers[1], answer: "Probably not" },
    { ...answers[3], evidence: "I trained 90 people." }, { ...answers[3], answer: "No" },
    { ...answers[3], question: "Do you have military experience?" },
    { ...answers[3], question: "Have you used SQL?" },
    { ...answers[3], question: "Have you used Python?", evidence: "Used Python only in training." },
  ] });
  assert.deepEqual(toPlain(approved.formAnswers), answers);
  assert.equal(policy.approvedPacket({ ...sample, formAnswers: [answers[1]] }).formAnswers.length, 0);
  const labels = ["Preferred First Name", "Preferred Last Name", "Most Recent Employer",
    "What is your current or previous job title?", "What is your current country of residence?",
    "If located in the US, in what city and state do you reside?", "City", "Postal Code", ...answers.map(a => a.question),
    "When could you start work?", "Are you legally authorized to work in Canada?",
    "City where you want to work", "How do you pronounce your name?", "Full name for signature"];
  const fields = labels.map((label,index) => ({ label, index, kind: "text", current: "" }));
  const suggestions = plan({ fields }, approved, "Greenhouse").proposed;
  assert.deepEqual(toPlain(suggestions.map(x => x.value)), ["Lex", "Northwind Lab", "Team Lead", "United States",
    "Lincoln, Nebraska", "Lincoln", "68508", "Yes", "No", "June 1", "Yes"]);
  assert.equal(suggestions.at(-1).evidence, answers.at(-1).evidence);
  const choice = (label, choices, profile = approved) => plan({ fields: [
    { index: 0, kind: "combo", label, choices, current: "" },
  ] }, profile, "Greenhouse").proposed[0]?.value;
  assert.equal(choice("Please select the country where you currently reside.", ["US", "UK"]), "US");
  assert.equal(choice("Country", ["Canada", "United States of America"]), "United States of America");
  assert.equal(choice("Country", ["United States", "US"]), undefined);
  assert.equal(choice("State", ["(US) Iowa", "(US) Nebraska"]), "(US) Nebraska");
  assert.equal(choice("What U.S State do you currently reside in?", ["Iowa", "Nebraska"]), "Nebraska");
  assert.equal(choice("State", ["(US) Nebraska"], { ...approved, country: "Canada" }), undefined);
  assert.equal(choice("State", ["(US) Nebraska", "Nebraska"]), undefined);
  const conflict = policy.approvedPacket({ ...sample, ...personalInfo,
    savedAnswers: [{ ...answers[1], answer: "Yes" }] });
  assert.equal(plan({ fields }, conflict, "Greenhouse").proposed.some(x => x.label === sponsor), false);
});

test("five Workday steps use visible lists, added rows and separate approvals", { timeout: 20000 }, async t => {
  const page = await offlineDOM(t);
  if (!page) return;
  await setup(page, fixture("workday-steps"));
  const approved = policy.approvedPacket({ ...sample, ...personalInfo });
  await page.run(`
    globalThis.showStep = name => {
      for (const el of document.querySelectorAll("[data-step]")) el.hidden = el.dataset.step !== name;
      document.querySelector("[data-automation-id*=progressBarActiveStep]").textContent = name;
      if (name === "Review") document.querySelector("[type=submit]").textContent = "Submit";
    };
    for (const el of document.querySelectorAll("[aria-controls]")) {
      const list = document.getElementById(el.getAttribute("aria-controls"));
      el.addEventListener("click", () => { list.hidden = false; });
      list.addEventListener("click", event => {
        if (el.tagName === "BUTTON") el.textContent = event.target.textContent;
        else el.value = event.target.textContent;
        list.hidden = true;
      });
    }
    const add = document.querySelector('[data-automation-id=workExperienceSection] button');
    let row = 0;
    add.addEventListener("click", () => {
      const item = document.querySelector('template').content.firstElementChild.cloneNode(true);
      item.dataset.automationId = 'workExperience-' + (++row);
      for (const control of item.querySelectorAll("[id]")) control.id = '479-' + item.dataset.automationId + '--' + control.id;
      item.querySelector('[type=checkbox]').addEventListener("change", event => {
        item.querySelector('[data-automation-id=formField-endDate]').hidden = event.target.checked;
      });
      add.before(item);
    });
    true`);
  const preview = async () => {
    const view = await inspect(page, "Workday");
    return { view, ...toPlain(plan(view, approved, "Workday")) };
  };
  const write = async (review, fields = review.proposed) => {
    const result = await apply(page, review.view, sendActions(fields));
    assert.equal(result.stale, false, JSON.stringify(result));
    assert.equal(result.results.filter(x => x.status === "filled").length, fields.length);
  };
  const info = await preview();
  assert.equal(info.view.step, "My Information");
  assert.deepEqual(info.proposed.map(x => x.value), ["Alex", "Morgan", "Lincoln", "68508", sample.phone]);
  await write(info);
  for (const [id, expected] of [["countries", "United States"], ["states", "Nebraska"]]) {
    await page.press('[aria-controls="' + id + '"]');
    const review = await preview();
    assert.deepEqual(review.proposed.map(x => x.value), [expected]);
    await write(review);
  }
  assert.equal(await page.run('document.querySelector("[id$=addressLine1]").value'), "");
  assert.equal(await page.run('document.querySelector("#phone-sms-opt-in").checked'), false);
  await page.run('showStep("My Experience")');
  for (let i=0; i<2; i++) {
    const review = await preview();
    assert.equal(review.view.step, "My Experience");
    assert.equal(review.add.length, 1);
    assert.equal(review.add[0].missing, 2-i);
    const result = await apply(page, review.view, [{index: review.add[0].index}]);
    assert.equal(result.results[0].status, "requested");
  }
  const experience = await preview();
  assert.equal(experience.add.length, 0);
  await write(experience);
  assert.deepEqual(await page.run('[...document.querySelectorAll("[id$=companyName]")].map(e=>e.value)'), ["Northwind Lab", "Tern Studio"]);
  assert.deepEqual(await page.run('[...document.querySelectorAll("[id$=roleDescription]")].map(e=>e.value)'), ["• Led training.\n• Wrote guides.", "• Designed reports."]);
  assert.equal(await page.run('document.querySelector("[type=file]").files[0].name'), "Alex.docx");
  for (const [id, value] of [["degrees","BA"],["skills","Research"]]) {
    await page.press('[aria-controls="' + id + '"]');
    const review = await preview();
    const selected = review.proposed.filter(entry => entry.value === value);
    assert.equal(selected.length, 1, JSON.stringify(review));
    await write(review, selected);
  }
  await page.run('showStep("Application Questions")');
  const questions = await preview();
  assert.equal(questions.view.step, "Application Questions");
  assert.deepEqual(questions.proposed.map(x => x.value), ["Yes", "No"]);
  await write(questions);
  assert.deepEqual(await page.run('[...document.querySelectorAll("[data-step^=Application] input")].map(e=>e.value)'), ["", "", ""]);
  for (const step of ["Voluntary Disclosures","Review"]) {
    await page.run("showStep(" + JSON.stringify(step) + ")");
    const review = await preview();
    assert.equal(review.view.step, step);
    assert.deepEqual(review.view.fields, []);
  }
  assert.equal(await page.run("submissions"), 0);
  assert.doesNotMatch((await page.run("clicks")).join(" "), /Submit|Continue|Back/i);
});
