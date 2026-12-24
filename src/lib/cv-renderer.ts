import type {
  CvTemplateId,
  MasterResume,
  TailoredResumeResult,
} from "./types";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function cleanFilenameSegment(
  text: string,
  maxLen = 28,
  opts?: { isPersonName?: boolean; stripLegalSuffix?: boolean }
): string {
  let primary = text
    .split(/\s+[|/•–—-]\s+|\s*[|•–—]\s*/)[0]
    .trim();

  if (opts?.stripLegalSuffix) {
    primary = primary
      .replace(/,?\s+\b(inc|llc|ltd|corp|corporation|co|lp|llp|plc)\.?$/i, "")
      .trim();
  }

  const isAllCaps = /[A-Z]/.test(primary) && primary === primary.toUpperCase();
  const words = primary
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);

  let out = "";
  for (const w of words) {
    let formatted: string;
    if (isAllCaps) {
      formatted =
        !opts?.isPersonName && w.length <= 3
          ? w
          : w[0].toUpperCase() + w.slice(1).toLowerCase();
    } else if (w === w.toUpperCase() && w.length <= 5) {
      formatted = w;
    } else if (w === w.toLowerCase()) {
      formatted = w[0].toUpperCase() + w.slice(1);
    } else {
      formatted = w;
    }

    const next = out ? `${out}_${formatted}` : formatted;
    if (next.length > maxLen && out.length > 0) break;
    out = next;
  }
  return out;
}

/**
 * Builds a clean, recruiter-friendly filename stem (no extension), e.g.:
 * "Joe_Wilson_AI_Engineer_Beacon_Hill_Resume"
 */
export function buildResumeFilename(
  fullName?: string,
  job?: { title?: string; company?: string }
): string {
  const nameSeg = cleanFilenameSegment(fullName || "", 28, {
    isPersonName: true,
  });
  const roleSeg = cleanFilenameSegment(job?.title || "", 36);
  const companySeg = cleanFilenameSegment(job?.company || "", 24, {
    stripLegalSuffix: true,
  });
  const parts = [nameSeg, roleSeg, companySeg, "Resume"].filter(Boolean);
  return parts.length > 1 ? parts.join("_") : "Tailored_Resume";
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeAndHighlight(text: string, highlightTerms?: string[]): string {
  const escaped = escapeHtml(text);
  const terms = (highlightTerms || [])
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return escaped;

  const pattern = terms
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRegex(escapeHtml(t)))
    .join("|");
  if (!pattern) return escaped;

  return escaped.replace(
    new RegExp(pattern, "gi"),
    (match) =>
      `<mark class="ydy-flag" title="Flagged by Zero-Fabrication Audit — verify, edit live, or save to Master Resume">${match}</mark>`
  );
}

/**
 * Generates an ATS-safe single-column HTML document faithfully matching
 * career-ops's PDF discipline (static fonts, ligatures disabled, standard headers,
 * zero multi-column traps).
 */
export function renderAtsCvHtml(
  master: MasterResume,
  tailored: TailoredResumeResult,
  template: CvTemplateId = "modern",
  job?: { title?: string; company?: string },
  options?: { highlightTerms?: string[] }
): string {
  const highlightTerms = options?.highlightTerms;
  const renderText = (text: string) => escapeAndHighlight(text, highlightTerms);
  const documentTitle = buildResumeFilename(master.fullName, job);
  const accent =
    template === "modern"
      ? "#1D4ED8"
      : template === "executive"
      ? "#0F172A"
      : "#0F766E";
  const fontSize = template === "compact" ? "9.8px" : "10.5px";
  const pageMargin = template === "compact" ? "0.48in" : "0.6in";
  const nameSize = template === "executive" ? "26px" : template === "compact" ? "24px" : "29px";

  const contacts: string[] = [];
  if (master.location) contacts.push(escapeHtml(master.location));
  if (master.email) contacts.push(escapeHtml(master.email));
  if (master.phone) contacts.push(escapeHtml(master.phone));
  if (master.linkedin) contacts.push(escapeHtml(master.linkedin));
  if (master.github) contacts.push(escapeHtml(master.github));
  if (master.website) contacts.push(escapeHtml(master.website));

  const experienceHtml = tailored.experience
    .map(
      (exp) => `
    <article class="role">
      <div class="role-head">
        <div class="role-title-line">
          <span class="role-title">${escapeHtml(exp.role)}</span>
          <span class="role-company"> | ${escapeHtml(exp.company)}</span>
        </div>
        <div class="role-meta">${escapeHtml(exp.dates)}${
        exp.location ? ` | ${escapeHtml(exp.location)}` : ""
      }</div>
      </div>
      <ul>
        ${exp.bullets
          .map((b) => `<li>${renderText(b)}</li>`)
          .join("\n        ")}
      </ul>
    </article>`
    )
    .join("\n");

  const projectsHtml =
    tailored.projects && tailored.projects.length > 0
      ? `
  <section class="section">
    <h2>Projects</h2>
    ${tailored.projects
      .map(
        (p) => `
    <div class="project-item">
      <div class="project-title"><strong>${renderText(p.name)}</strong>${
          p.tech.length > 0
            ? ` <span class="muted">(${renderText(p.tech.join(", "))})</span>`
            : ""
        }</div>
      <p>${renderText(p.summary)}</p>
    </div>`
      )
      .join("\n")}
  </section>`
      : "";

  const educationHtml =
    master.education && master.education.length > 0
      ? `
  <section class="section">
    <h2>Education</h2>
    ${master.education
      .map(
        (ed) => `
    <div class="edu-line">
      <strong>${escapeHtml(ed.degree)}</strong> | ${escapeHtml(ed.school)} <span class="muted">(${escapeHtml(ed.year)})</span>
    </div>`
      )
      .join("\n")}
  </section>`
      : "";

  const certsHtml =
    master.certifications && master.certifications.length > 0
      ? `
  <section class="section">
    <h2>Certifications</h2>
    <p class="inline-list">${master.certifications
      .map((c) => escapeHtml(c))
      .join(" | ")}</p>
  </section>`
      : "";

  const competenciesHtml =
    tailored.coreCompetencies && tailored.coreCompetencies.length > 0
      ? `
  <section class="section">
    <h2>Core Competencies</h2>
    <p class="inline-list">${tailored.coreCompetencies
      .map((c) => renderText(c))
      .join(" | ")}</p>
  </section>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(documentTitle)}</title>
<style>
  :root {
    --accent: ${accent};
    --font-family: "Liberation Sans", "Helvetica Neue", Arial, sans-serif;
    --font-size: ${fontSize};
    --page-margin: ${pageMargin};
  }
  @page {
    size: letter;
    margin: var(--page-margin);
  }
  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "clig" 0, "dlig" 0;
  }
  html {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    font-family: var(--font-family);
    font-size: var(--font-size);
    line-height: ${template === "compact" ? "1.38" : "1.48"};
    color: #16181d;
    background: #ffffff;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "clig" 0, "dlig" 0;
  }
  .page {
    max-width: 760px;
    margin: 0 auto;
    padding: ${template === "compact" ? "20px 24px" : "28px 32px"};
    background: #ffffff;
  }
  @media print {
    .page {
      max-width: none;
      padding: 0;
    }
  }
  header {
    margin-bottom: ${template === "compact" ? "12px" : "16px"};
    border-bottom: ${template === "executive" ? "2px solid #0F172A" : "1px solid #E2E8F0"};
    padding-bottom: 10px;
  }
  h1 {
    font-size: ${nameSize};
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #0F172A;
    line-height: 1.08;
  }
  .headline {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--accent);
    margin-top: 3px;
  }
  .accent-bar {
    width: 44px;
    height: 3px;
    background: var(--accent);
    margin: 7px 0;
    display: ${template === "modern" ? "block" : "none"};
  }
  .contact {
    font-size: 9.3px;
    color: #475569;
    margin-top: 5px;
    line-height: 1.5;
  }
  .section {
    margin-top: ${template === "compact" ? "11px" : "15px"};
  }
  h2 {
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
    border-bottom: 1px solid #E2E8F0;
    padding-bottom: 3px;
    margin-bottom: 7px;
    letter-spacing: 0.02em;
  }
  .summary {
    color: #1E293B;
    ${
      template === "modern"
        ? "background: #F8FAFC; border-left: 3px solid var(--accent); padding: 8px 11px;"
        : ""
    }
  }
  .inline-list {
    color: #1E293B;
    line-height: 1.5;
  }
  .role {
    margin-bottom: ${template === "compact" ? "9px" : "12px"};
    break-inside: avoid;
  }
  .role-head {
    margin-bottom: 4px;
  }
  .role-title {
    font-weight: 700;
    color: #0F172A;
    font-size: 11px;
  }
  .role-company {
    font-weight: 600;
    color: var(--accent);
    font-size: 10.5px;
  }
  .role-meta {
    font-size: 9.2px;
    color: #64748B;
    margin-top: 1px;
  }
  ul {
    padding-left: 15px;
  }
  li {
    margin-bottom: 3px;
    color: #1E293B;
  }
  .project-item {
    margin-bottom: 6px;
  }
  .project-title {
    margin-bottom: 2px;
  }
  .edu-line {
    margin-bottom: 3px;
  }
  .muted {
    color: #64748B;
    font-size: 9.5px;
  }
  mark.ydy-flag {
    background: #FEF3C7;
    color: #92400E;
    padding: 0 3px;
    border-radius: 3px;
    box-shadow: inset 0 -1.5px 0 #F59E0B;
  }
  @media print {
    mark.ydy-flag {
      background: transparent;
      color: inherit;
      padding: 0;
      box-shadow: none;
    }
  }
</style>
</head>
<body>
<main class="page">
  <header>
    <h1>${escapeHtml(master.fullName)}</h1>
    <div class="headline">${renderText(tailored.headline || master.headline)}</div>
    <div class="accent-bar"></div>
    <div class="contact">${contacts.join(" | ")}</div>
  </header>

  <section class="section">
    <h2>Professional Summary</h2>
    <p class="summary">${renderText(tailored.summary)}</p>
  </section>
  ${competenciesHtml}
  <section class="section">
    <h2>Work Experience</h2>
    ${experienceHtml}
  </section>
  ${projectsHtml}
  ${educationHtml}
  ${certsHtml}
</main>
</body>
</html>`;
}

/**
 * Exports MasterResume to clean career-ops compatible cv.md
 */
export function masterResumeToMarkdown(cv: MasterResume): string {
  const contactParts = [
    cv.location,
    cv.email,
    cv.phone,
    cv.linkedin,
    cv.github,
    cv.website,
  ].filter(Boolean);

  const expSection = cv.experience
    .map(
      (e) =>
        `### ${e.role} | ${e.company}\n*${e.dates}${e.location ? ` · ${e.location}` : ""}*\n\n${e.bullets
          .map((b) => `- ${b}`)
          .join("\n")}`
    )
    .join("\n\n");

  const projSection =
    cv.projects.length > 0
      ? `\n\n## Projects\n\n${cv.projects
          .map(
            (p) =>
              `- **${p.name}**${p.tech.length ? ` (${p.tech.join(", ")})` : ""}: ${p.summary}`
          )
          .join("\n")}`
      : "";

  const eduSection =
    cv.education.length > 0
      ? `\n\n## Education\n\n${cv.education
          .map((ed) => `- **${ed.degree}**, ${ed.school} (${ed.year})`)
          .join("\n")}`
      : "";

  const certSection =
    cv.certifications.length > 0
      ? `\n\n## Certifications\n\n${cv.certifications
          .map((c) => `- ${c}`)
          .join("\n")}`
      : "";

  return `# ${cv.fullName}
**${cv.headline}**

${contactParts.join(" | ")}

## Professional Summary

${cv.summary}

## Core Competencies

${cv.coreCompetencies.join(" · ")}

## Work Experience

${expSection}${projSection}${eduSection}${certSection}
`;
}

export function profileYamlFromMaster(cv: MasterResume): string {
  const roles =
    cv.targetRoles.length > 0 ? cv.targetRoles : [cv.headline || "Senior Role"];
  return `# Generated by YouDoYou (based on MIT-licensed career-ops)
candidate:
  name: "${cv.fullName.replaceAll('"', '\\"')}"
  email: "${cv.email.replaceAll('"', '\\"')}"
  location: "${cv.location.replaceAll('"', '\\"')}"
  target_roles:
${roles.map((r) => `    - "${r.replaceAll('"', '\\"')}"`).join("\n")}

evaluation:
  apply_threshold: 3.3
  zero_fabrication: true
  auto_submit: false

style:
  template: modern
  ligatures: none
`;
}
