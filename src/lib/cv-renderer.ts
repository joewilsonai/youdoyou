import { experienceLayout } from "./resume-layout";
import { cleanText, proofUrl } from "./resume-evidence";
import type {
  CvTemplateId,
  MasterResume,
  TailoredResumeResult,
} from "./types";

function escapeHtml(text: string): string {
  return (text || "")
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

function highlighter(terms: string[] = []) {
  const pattern = terms.slice(0, 60).map(cleanText)
    .filter(t => t.length >= 1 && t.length <= 350)
    .sort((a, b) => b.length - a.length).map(escapeRegex).join("|");
  if (!pattern) return escapeHtml;
  const matcher = new RegExp(pattern, "gi");
  return (text: string) => {
    let output = "";
    let start = 0;
    for (const match of text.matchAll(matcher)) {
      output += escapeHtml(text.slice(start, match.index));
      output += `<mark class="ydy-flag" title="Compare with your original evidence">${escapeHtml(match[0])}</mark>`;
      start = match.index + match[0].length;
    }
    return output + escapeHtml(text.slice(start));
  };
}

function tenure(role: { dates: string; period?: string }) {
  return role.dates || role.period || "";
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
  const renderText = highlighter(options?.highlightTerms);
  const documentTitle = buildResumeFilename(master.fullName, job);
  const accent =
    template === "modern"
      ? "#1D4ED8"
      : template === "executive"
      ? "#0F172A"
      : "#0F766E";
  const fontSize = template === "compact" ? "10pt" : "10.5pt";
  const pageMargin = template === "compact" ? "0.48in" : "0.6in";
  const nameSize = template === "executive" ? "26px" : template === "compact" ? "24px" : "29px";

  const contacts: string[] = [];
  if (master.location) contacts.push(escapeHtml(master.location));
  if (master.email) contacts.push(escapeHtml(master.email));
  if (master.phone) contacts.push(escapeHtml(master.phone));
  if (master.linkedin) contacts.push(escapeHtml(master.linkedin));
  if (master.github) contacts.push(escapeHtml(master.github));
  if (master.website) contacts.push(escapeHtml(master.website));

  const { workFirst, emphasizeLead } = experienceLayout(tailored);
  const experienceHtml = tailored.experience.map((exp, i) => {
    const meta = [tenure(exp), exp.location].filter(Boolean).map(renderText).join(" | ");
    const title = exp.role ? `<span class="role-title">${renderText(exp.role)}</span>` : "";
    const company = exp.company ? `<span class="role-company">${renderText(exp.company)}</span>` : "";
    return `
    <article class="role">
      <div class="role-head">
        <div class="role-title-line">${[title, company].filter(Boolean).join(" | ")}</div>
        ${meta ? `<div class="role-meta">${meta}</div>` : ""}
      </div>
      ${exp.bullets.length ? `<ul>${exp.bullets.map((b, j) => {
        const text = renderText(b);
        return emphasizeLead && i === 0 && j === 0 ? `<li><strong>${text}</strong></li>` : `<li>${text}</li>`;
      }).join("\n")}</ul>` : ""}
    </article>`;
  }).join("\n");

  const projectsHtml = tailored.projects?.length ? `
  <section class="section">
    <h2>Projects</h2>
    ${tailored.projects.map(p => {
      const link = proofUrl(p.link);
      return `
    <div class="project-item">
      <div class="project-title"><strong>${renderText(p.name)}</strong>${
        p.tech.length ? ` <span class="muted">(${renderText(p.tech.join(", "))})</span>` : ""
      }</div>
      ${p.summary ? `<p>${renderText(p.summary)}</p>` : ""}
      ${link ? `<p class="muted">${renderText(link)}</p>` : ""}
    </div>`;
    }).join("\n")}
  </section>` : "";

  const educationHtml = master.education?.length ? `
  <section class="section">
    <h2>Education</h2>
    ${master.education.map(ed => {
      const degree = ed.degree ? `<strong>${escapeHtml(ed.degree)}</strong>` : "";
      const label = [degree, escapeHtml(ed.school)].filter(Boolean).join(" | ");
      return `<div class="edu-line">${label}${ed.year ? ` <span class="muted">(${escapeHtml(ed.year)})</span>` : ""}</div>`;
    }).join("\n")}
  </section>` : "";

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
    overflow-wrap: anywhere;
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
    font-size: 12pt;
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
    font-size: 9.5pt;
    color: #475569;
    margin-top: 5px;
    line-height: 1.5;
  }
  .section {
    margin-top: ${template === "compact" ? "11px" : "15px"};
  }
  h2 {
    font-size: 11pt;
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
  }
  h2, .role-head, .project-title {
    break-after: avoid;
  }
  li, .project-item, .edu-line, .role-head {
    break-inside: avoid;
  }
  .role-head {
    margin-bottom: 4px;
  }
  .role-title {
    font-weight: 700;
    color: #0F172A;
    font-size: 11pt;
  }
  .role-company {
    font-weight: 600;
    color: var(--accent);
    font-size: 10.5pt;
  }
  .role-meta {
    font-size: 9.5pt;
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
    font-size: 9.5pt;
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
    ${tailored.headline ? `<div class="headline">${renderText(tailored.headline)}</div>` : ""}
    <div class="accent-bar"></div>
    <div class="contact">${contacts.join(" | ")}</div>
  </header>

  ${tailored.summary ? `<section class="section">
    <h2>Professional Summary</h2>
    <p class="summary">${renderText(tailored.summary)}</p>
  </section>` : ""}
  ${workFirst ? "" : competenciesHtml}
  ${experienceHtml ? `<section class="section">
    <h2>Work Experience</h2>
    ${experienceHtml}
  </section>` : ""}
  ${workFirst ? competenciesHtml : ""}
  ${projectsHtml}
  ${educationHtml}
  ${certsHtml}
</main>
</body>
</html>`;
}

// Candidate-supplied text stays inside a single Markdown paragraph or YAML scalar.
function markdown(value: string | undefined): string {
  return cleanText(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/([\\`*_[\]<>#!|~])/g, "\\$1");
}

export function masterResumeToMarkdown(cv: MasterResume): string {
  const content = [
    `# ${markdown(cv.fullName)}`,
    cv.headline && `**${markdown(cv.headline)}**`,
    [cv.location, cv.email, cv.phone, cv.linkedin, cv.github, cv.website].filter(Boolean).map(markdown).join(" | "),
  ].filter(Boolean);
  const section = (name: string, lines: string[]) => {
    if (lines.length) content.push("\n## " + name + "\n", ...lines);
  };
  if (cv.summary) section("Professional Summary", [markdown(cv.summary)]);
  if (cv.coreCompetencies.length) section("Core Competencies", [cv.coreCompetencies.map(markdown).join(" · ")]);
  section("Work Experience", cv.experience.map(e => {
    const title = [e.role, e.company].filter(Boolean).map(markdown).join(" | ");
    const meta = [tenure(e), e.location].filter(Boolean).map(markdown).join(" · ");
    return [`### ${title}`, meta && `*${meta}*`, ...e.bullets.map(b => "- " + markdown(b))].filter(Boolean).join("\n");
  }));
  section("Projects", cv.projects.map(p => {
    const title = `**${markdown(p.name)}**`;
    const tech = p.tech.length ? `Stack: ${p.tech.map(markdown).join(", ")}` : "";
    const heading = [title, markdown(proofUrl(p.link))].filter(Boolean).join(" | ");
    return "- " + [heading, markdown(p.summary), tech].filter(Boolean).join("\n  ");
  }));
  section("Education", cv.education.map(ed => "- " + [ed.degree, ed.school, ed.year].filter(Boolean).map(markdown).join(" | ")));
  section("Certifications", cv.certifications.map(c => "- " + markdown(c)));
  return content.join("\n") + "\n";
}

export function profileYamlFromMaster(cv: MasterResume): string {
  const quote = (value: string) => JSON.stringify(cleanText(value));
  const roles = cv.targetRoles.filter(Boolean);
  return `# Generated by YouDoYou (based on MIT-licensed career-ops)
candidate:
  name: ${quote(cv.fullName)}
  email: ${quote(cv.email)}
  location: ${quote(cv.location)}
  target_roles:${roles.length ? roles.map(r => "\n    - " + quote(r)).join("") : " []"}

evaluation:
  apply_threshold: 3.3
  zero_fabrication: true
  auto_submit: false

style:
  template: modern
  ligatures: none
`;
}
