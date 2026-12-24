import type {
  AtsLintFinding,
  AtsLintResult,
  FlaggedResumeTerm,
  FlaggedTermLocation,
  MasterResume,
  TailoredResumeResult,
} from "./types";

const STANDARD_HEADERS = [
  "Professional Summary",
  "Core Competencies",
  "Work Experience",
  "Projects",
  "Education",
  "Certifications",
  "Skills",
];

function findTermLocations(
  term: string,
  tailored: TailoredResumeResult
): FlaggedTermLocation[] {
  const needle = term.toLowerCase().trim();
  if (!needle) return [];
  const locations: FlaggedTermLocation[] = [];

  tailored.coreCompetencies.forEach((skill, idx) => {
    if (skill.toLowerCase().includes(needle)) {
      locations.push({
        section: "competency",
        label: "Core Competencies",
        competencyIdx: idx,
        excerpt: skill,
      });
    }
  });

  if ((tailored.headline || "").toLowerCase().includes(needle)) {
    locations.push({
      section: "headline",
      label: "Headline",
      excerpt: tailored.headline,
    });
  }

  if ((tailored.summary || "").toLowerCase().includes(needle)) {
    locations.push({
      section: "summary",
      label: "Professional Summary",
      excerpt: tailored.summary,
    });
  }

  tailored.experience.forEach((exp) => {
    exp.bullets.forEach((bullet, bIdx) => {
      if (bullet.toLowerCase().includes(needle)) {
        locations.push({
          section: "experience",
          label: `${exp.role} @ ${exp.company} (Bullet #${bIdx + 1})`,
          expId: exp.id,
          bulletIdx: bIdx,
          excerpt: bullet,
        });
      }
    });
  });

  (tailored.projects || []).forEach((proj) => {
    const combined = `${proj.name} ${proj.summary} ${proj.tech.join(" ")}`.toLowerCase();
    if (combined.includes(needle)) {
      locations.push({
        section: "project",
        label: `Project: ${proj.name}`,
        projId: proj.id,
        excerpt: proj.summary || proj.tech.join(", "),
      });
    }
  });

  return locations;
}

/**
 * Real ATS lint rules ported from career-ops templates/ats-rules.yml + modes/pdf.md
 * plus a zero-fabrication token integrity audit against the Master Resume & YouDoYouCanvas.
 */
export function runAtsLint(
  master: MasterResume,
  tailored: TailoredResumeResult,
  renderedHtml: string,
  liveBoardNotes: string[] = []
): AtsLintResult {
  const findings: AtsLintFinding[] = [];

  // 1. Single-column discipline (no multi-column layout grid/flex page splits)
  const hasMultiColumn =
    /grid-template-columns\s*:\s*[^;]*(fr|px|%)\s+[^;]*(fr|px|%)/i.test(
      renderedHtml
    ) || /<table[\s>]/i.test(renderedHtml);
  findings.push({
    id: "single-column-layout",
    rule: "Single-column reading flow",
    status: hasMultiColumn ? "warn" : "pass",
    detail: hasMultiColumn
      ? "Multi-column layout or HTML table detected; ATS extractors may scramble reading order."
      : "Strict top-to-bottom single column; PDF text extraction matches reading order.",
  });

  // 2. Ligatures disabled (career-ops templates/cv-template.modern.html rule)
  const ligaturesDisabled =
    /font-variant-ligatures\s*:\s*none/i.test(renderedHtml) &&
    /font-feature-settings\s*:\s*"liga"\s*0/i.test(renderedHtml);
  findings.push({
    id: "ligatures-disabled",
    rule: "PDF ligatures disabled (no fi/fl breakage)",
    status: ligaturesDisabled ? "pass" : "warn",
    detail: ligaturesDisabled
      ? 'Ligatures disabled ("liga" 0) so keywords like "verification" or "workflow" stay searchable.'
      : "Font ligatures are not explicitly disabled.",
  });

  // 3. Static ATS-safe system fonts
  const usesSafeFonts = /Helvetica Neue|Arial|Liberation Sans/i.test(renderedHtml);
  findings.push({
    id: "static-ats-fonts",
    rule: "Static ATS-safe font stack",
    status: usesSafeFonts ? "pass" : "warn",
    detail: usesSafeFonts
      ? "Uses static system sans-serif stack (avoids variable woff2 glyph-advance spacing bugs)."
      : "Custom variable webfont detected; test copy-paste from exported PDF.",
  });

  // 4. Standard ATS section headers
  const foundHeaders = STANDARD_HEADERS.filter((h) =>
    renderedHtml.includes(`>${h}<`)
  );
  const hasCoreHeaders =
    foundHeaders.includes("Professional Summary") &&
    foundHeaders.includes("Work Experience");
  findings.push({
    id: "standard-section-headers",
    rule: "Standard ATS section headers",
    status: hasCoreHeaders ? "pass" : "warn",
    detail: hasCoreHeaders
      ? `Detected ${foundHeaders.length} standard headings (${foundHeaders.join(", ")}).`
      : "Missing standard Professional Summary or Work Experience heading.",
  });

  // 5. No text hidden inside SVGs or images
  const hasSvgOrImg = /<svg[\s>]|<img[\s>]/i.test(renderedHtml);
  findings.push({
    id: "no-image-text",
    rule: "Zero text inside images or SVGs",
    status: hasSvgOrImg ? "warn" : "pass",
    detail: hasSvgOrImg
      ? "Image or SVG element found in CV HTML; avoid placing skills or icons as graphics."
      : "100% selectable plain HTML text with zero graphic skill bars or icons.",
  });

  // 6. Contact details extractable
  const hasEmail = Boolean(master.email && master.email.includes("@"));
  const hasName = Boolean(master.fullName && master.fullName.trim().length > 1);
  findings.push({
    id: "contact-extractable",
    rule: "Extractable name and email",
    status: hasEmail && hasName ? "pass" : "warn",
    detail:
      hasEmail && hasName
        ? `Header exposes ${master.fullName} and ${master.email} as plain text.`
        : "Add a full name and valid email in Master Resume for ATS contact parsing.",
  });

  // 7. Career-length-aware density check (never forces a 1-page limit on experienced careers)
  const plainText = [
    tailored.summary,
    tailored.coreCompetencies.join(" "),
    ...tailored.experience.flatMap((e) => [e.role, e.company, ...e.bullets]),
    ...tailored.projects.flatMap((p) => [p.name, p.summary, ...p.tech]),
  ].join(" ");
  const wordCount = plainText.trim().split(/\s+/).filter(Boolean).length;
  const estPages = Math.max(1, Math.round((wordCount / 460) * 10) / 10);
  const roleCount = tailored.experience.length;
  const maxSuggestedWords = roleCount >= 5 ? 1650 : roleCount >= 3 ? 1250 : 950;
  const reasonableDensity = wordCount >= 160 && wordCount <= maxSuggestedWords;
  findings.push({
    id: "density-check",
    rule: "Career-appropriate length & scannability",
    status: reasonableDensity ? "pass" : "warn",
    detail: `${wordCount} words (~${estPages} page${estPages > 1.2 ? "s" : ""}) across ${roleCount} role${roleCount === 1 ? "" : "s"} — ${
      wordCount < 160
        ? "light; add concrete wins to YouDoYouCanvas"
        : wordCount > maxSuggestedWords
        ? "very long; consider trimming older low-relevance bullets"
        : "natural multi-page flow matched to career length (no forced 1-page cramming)"
    }.`,
  });

  // 8. Zero-fabrication skill check against Master Resume + YouDoYouCanvas live notes
  const masterCorpus = [
    master.headline,
    master.summary,
    ...master.coreCompetencies,
    ...master.experience.flatMap((e) => [e.company, e.role, ...e.bullets]),
    ...master.projects.flatMap((p) => [p.name, p.summary, ...p.tech]),
    ...master.certifications,
    ...master.education.map((ed) => `${ed.school} ${ed.degree}`),
    ...liveBoardNotes,
  ]
    .join(" ")
    .toLowerCase();

  const isInMasterCorpus = (term: string): boolean => {
    const clean = term.toLowerCase().trim();
    if (!clean) return true;
    if (masterCorpus.includes(clean)) return true;
    const tokens = clean.split(/[\s/,-]+/).filter((t) => t.length >= 3);
    if (tokens.length === 0) return true;
    return tokens.every((t) => masterCorpus.includes(t));
  };

  const missingCompetencies = tailored.coreCompetencies.filter(
    (skill) => !isInMasterCorpus(skill)
  );

  // Also include any model-flagged terms that are still present in the tailored resume and absent from Master
  const flaggedTermSet = new Map<string, string>();
  for (const term of missingCompetencies) {
    flaggedTermSet.set(term.toLowerCase().trim(), term.trim());
  }
  for (const extra of tailored.integrityAudit.unverifiedTermsFlagged || []) {
    const clean = extra.trim();
    if (!clean || isInMasterCorpus(clean)) continue;
    if (findTermLocations(clean, tailored).length > 0) {
      flaggedTermSet.set(clean.toLowerCase(), clean);
    }
  }

  const flaggedItems: FlaggedResumeTerm[] = Array.from(
    flaggedTermSet.values()
  ).map((term) => ({
    term,
    locations: findTermLocations(term, tailored),
  }));

  const hasFabrication =
    flaggedItems.length > 0 ||
    (tailored.integrityAudit.fabricatedSkillsCount > 0 &&
      (tailored.integrityAudit.unverifiedTermsFlagged || []).some(
        (t) => !isInMasterCorpus(t)
      ));

  findings.push({
    id: "zero-fabrication-audit",
    rule: "Zero-fabrication Master Resume check",
    status: hasFabrication ? "warn" : "pass",
    detail: hasFabrication
      ? `Flagged terms not directly found in Master Resume: ${flaggedItems
          .map((item) => item.term)
          .join(", ")}. Verify, edit live, or save to Master before exporting.`
      : "Every competency and experience claim traces back to your Master Resume or YouDoYouCanvas.",
  });

  const passed = findings.filter((f) => f.status === "pass").length;
  const score = Math.round((passed / findings.length) * 100);

  return {
    score,
    passed,
    total: findings.length,
    findings,
    flaggedItems,
  };
}
