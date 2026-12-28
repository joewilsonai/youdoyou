import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { runAtsLint } from "../src/lib/ats-lint.ts";
import { exportCareerOpsKitZip } from "../src/lib/career-ops-export.ts";
import { renderAtsCvHtml } from "../src/lib/cv-renderer.ts";
import { DEMO_WORKSPACES } from "../src/lib/demo-data.ts";
import { PREVIEW_DEMOS } from "../src/lib/preview-demos.ts";
import { resumeDocument } from "../src/lib/resume-documents.ts";
import { assessResumeEvidence } from "../src/lib/resume-evidence.ts";

test("the sample studio includes the full range of decisions", () => {
  assert.deepEqual(Object.keys(PREVIEW_DEMOS).sort(), ["clinic", "sales", "tech"]);
  assert.deepEqual(PREVIEW_DEMOS.tech.workspaces, DEMO_WORKSPACES);
  assert.deepEqual(DEMO_WORKSPACES.map(w => w.evaluation.verdict), ["strong_apply", "apply_tailored", "skip"]);
});

function checkContent(text, master, tailored) {
  const content = text.replace(/\s+/g, " ");
  for (const field of [
    master.fullName, master.email, tailored.headline, tailored.summary,
    ...tailored.coreCompetencies,
    ...tailored.experience.flatMap(r => [r.role, r.company, r.dates, ...r.bullets]),
    ...tailored.projects.map(p => p.summary),
    ...master.education.map(e => e.school), ...master.certifications,
  ]) {
    assert.ok(content.includes(field), "Missing in exported résumé: " + field);
  }
}

for (const { master, workspaces } of Object.values(PREVIEW_DEMOS)) {
  for (const workspace of workspaces) {
    const { id, evaluation, job, tailored } = workspace;
    test(id + " uses the same master, role and source wording throughout", () => {
      assert.deepEqual(assessResumeEvidence(master, tailored), []);
      assert.equal(workspace.isDemo, true);
      assert.equal(job.url, undefined);
      assert.equal(job.livenessStatus, "unknown");
      assert.equal(evaluation.axes.length, 6);
      const source = master.experience.flatMap(role => role.bullets);
      for (const match of evaluation.blockB_matches) {
        if (match.status === "missing") continue;
        assert.ok(master.experience.some(role => match.sourceRole.includes(role.company) &&
          role.bullets.includes(match.evidenceQuote)), match.evidenceQuote);
      }
      for (const point of evaluation.blockE_tailorPlan.bulletsToLeadWith) {
        assert.ok(source.includes(point), point);
      }
      const bullets = tailored.experience.flatMap(role => role.bullets);
      for (const point of source) {
        const appearances = bullets.filter(b => b === point).length + Number(tailored.summary.includes(point));
        assert.equal(appearances, 1, point);
      }
      if (id === "demo-meridian") assert.match(tailored.summary, /48%/);
      if (id === "demo-lattice") assert.match(tailored.summary, /4\.2M/);
      assert.equal(tailored.integrityAudit.verifiedBulletCount, bullets.length);
      assert.equal(tailored.integrityAudit.reframedBulletCount, 0);
      if (evaluation.verdict === "skip") {
        for (const field of ["summary", "headline", "experience", "coreCompetencies", "projects"]) {
          assert.deepEqual(tailored[field], master[field]);
        }
      } else {
        const before = master.experience[0].bullets[0];
        const after = tailored.experience[0].bullets[0];
        assert.notEqual(after, before);
        assert.ok(tailored.diffs.some(d => d.kind === "reordered" && d.before === before && d.after === after));
      }
      const changed = structuredClone(tailored);
      changed.experience[0].bullets.push("Managed 8,112 direct reports.");
      assert.ok(assessResumeEvidence(master, changed).length);
    });

    test(id + " exports the actual draft in HTML, Word and PDF", async () => {
      const kit = await exportCareerOpsKitZip(master, workspace, "modern");
      const zip = await JSZip.loadAsync(await kit.arrayBuffer(), { checkCRC32: true });
      const [resume] = zip.file(/_Resume\.html$/);
      const html = await resume.async("string");
      assert.equal(html, renderAtsCvHtml(master, tailored, "modern", { title: job.title, company: job.company }));
      assert.equal(runAtsLint(master, tailored, html).score, 100);
      checkContent(html.replace(/<[^>]*>/g, " ").replaceAll("&amp;", "&").replaceAll("&#39;", "'"), master, tailored);
      const word = await resumeDocument(master, tailored, "docx");
      const { value } = await mammoth.extractRawText({ buffer: Buffer.from(await word.arrayBuffer()) });
      checkContent(value, master, tailored);
      const pdf = await getDocumentProxy(await resumeDocument(master, tailored, "pdf"));
      try {
        const { text } = await extractText(pdf);
        checkContent(text.join(" "), master, tailored);
      } finally {
        await pdf.loadingTask.destroy();
      }
    });
  }
}
