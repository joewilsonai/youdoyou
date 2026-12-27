import { isUserNote, isVoiceTranscriptNote, type BrainDumpCard } from "./board-sync";
import type { MasterResume } from "./types";

export type CoachDimensionId = "contact" | "positioning" | "impact" | "proof";

export interface CoachDimension {
  id: CoachDimensionId;
  label: string;
  score: number;
  maxScore: number;
  status: "strong" | "good" | "needs_work";
  detail: string;
  targetAnchor: string;
}

export interface CoachActionItem {
  id: string;
  priority: "high" | "medium" | "low";
  title: string;
  detail: string;
  ctaLabel: string;
  targetAnchor: string;
  targetView: "cv" | "board";
  expId?: string;
}

export interface BulletImpactCheck {
  expId: string;
  roleLabel: string;
  bulletIdx: number;
  text: string;
  hasMetric: boolean;
  suggestion: string;
}

export interface MasterHealthReport {
  overallScore: number; // 0 - 100
  readinessLabel:
    | "Interview-Ready Vault"
    | "Strong Foundation"
    | "Needs Proof & Metrics"
    | "Just Getting Started";
  quantifiedBullets: number;
  totalBullets: number;
  quantifiedRatio: number; // 0 - 1
  dimensions: CoachDimension[];
  nextFixes: CoachActionItem[];
  bulletChecks: BulletImpactCheck[];
  weakBulletsByExp: Record<string, number[]>;
}

const CURRENCY_OR_BUDGET_RE =
  /(?:[$€£¥₹]\s*\d[\d,]*(?:\.\d+)?\s*[kKmMbB]?\+?|\b(?:[5-9]|1[0-2]|six|seven|eight|nine)-figure\b|\bmulti-?(?:million|billion)\b)/i;

const PERCENT_OR_BPS_RE =
  /\b\d+(?:\.\d+)?\s*(?:%\+?|percent\b|percentage\s+points?\b|bps\b|basis\s+points?\b)/i;

const MULTIPLIER_RE = /\b[1-9]\d*(?:\.\d+)?x\b/i;

const ZERO_DEFECT_RE =
  /\b(?:zero|0)[-\s]+(?:downtime|outages?|incidents?|regressions?|breaches?|defects?|errors?|bugs?|p0s?|p1s?|sev[- ]?[01]s?|data\s+loss|rollbacks?|missed\s+slas?|critical\s+(?:bugs?|issues?|vulnerabilities))\b/i;

const RANKING_RE = /(?:^|[\s(])#[1-9]\d*\b|\btop\s+[1-9]\d*(?:\.\d+)?%?\b/i;

const COMMA_SCALE_RE = /\b\d{1,3}(?:,\d{3})+\+?\b/;

const MAGNITUDE_SUFFIX_RE =
  /\b(?:\d+\.\d+\s*[kKmMbB]|[1-9]\d*\s*[mMbB]|[1-9]\d+\s*[kK]|[1-9]\d*\s*[kK]\+)\+?(?=\s|$|[.,;:/)\]])/;

const SMALL_K_CONTEXT_RE =
  /\b[1-9]\s*[kK]\s+(?:users?|seats?|customers?|clients?|accounts?|requests?|events?|rows?|records?|docs?|documents?|emails?|messages?|downloads?|views?|visitors?|subscribers?|members?|employees?|sessions?|transactions?|orders?|queries?|tickets?|rps|qps|tps)\b/i;

const PLUS_COUNT_RE = /\b[1-9]\d*\+(?=\s|$|[.,;:/)\]])/;

const TIME_OR_LATENCY_RE =
  /\b\d+(?:\.\d+)?\s*(?:ms|msec|milliseconds?|µs|us|ns|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|quarters?|years?|yrs?)\b/i;

const THROUGHPUT_OR_DATA_RE =
  /\b\d+(?:\.\d+)?\s*(?:rps|qps|tps|fps|req\/s|requests?\/s(?:ec)?|events?\/s(?:ec)?|ops\/s(?:ec)?|mb\/s|gb\/s|tb\/s|mbps|gbps|kbps|kb|mb|gb|tb|pb|petabytes?|terabytes?|gigabytes?|megabytes?)\b/i;

const KPI_TERM_RE =
  /\b(?:SLA|SLO|SLI|ARR|MRR|ACV|TCV|GMV|AOV|LTV|CAC|ROI|ROAS|NPS|CSAT|CES|CTR|CVR|MAU|DAU|WAU|NRR|GRR|MTTR|MTTD|RTO|RPO|p99|p95|p90|p50|EBITDA|CAGR|YoY|QoQ|MoM)\b/i;

const CONTEXTUAL_COUNT_RE =
  /\b[1-9]\d*(?:\.\d+)?\s+(?:[a-z][a-z0-9&'/-]*\s+){0,3}(?:patients?|appointments?|visits?|clinics?|hospitals?|beds?|claims?|referrals?|students?|classrooms?|lessons?|guests?|orders?|units?|shipments?|drivers?|routes?|residents?|engineers?|developers?|devs?|designers?|pms?|managers?|reps?|aes?|sdrs?|analysts?|scientists?|researchers?|architects?|consultants?|contractors?|reports?|people|members?|teammates?|employees?|staff|teams?|squads?|orgs?|organizations?|departments?|stakeholders?|executives?|directors?|interns?|hires?|candidates?|users?|seats?|customers?|clients?|accounts?|enterprises?|companies|brands?|merchants?|vendors?|partners?|buyers?|prospects?|leads?|deals?|opportunities|contracts?|deployments?|rollouts?|implementations?|installations?|migrations?|integrations?|launches?|releases?|products?|features?|apps?|applications?|platforms?|systems?|services?|microservices?|apis?|endpoints?|pipelines?|models?|datasets?|databases?|tables?|clusters?|nodes?|pods?|servers?|containers?|repos?|repositories?|campaigns?|experiments?|tests?|markets?|countries|regions?|zones?|cities|states|locations?|stores?|branches?|warehouses?|facilities|offices?|verticals?|industries|segments?|portfolios?|programs?|initiatives?|projects?|workstreams?|tickets?|cases?|issues?|incidents?|outages?|alerts?|audits?|reviews?|interviews?|sessions?|workshops?|trainings?|demos?|pocs?|povs?|pilots?|patents?|papers?|publications?|talks?|requests?|events?|transactions?|orders?|queries?|messages?|emails?|documents?|docs?|records?|rows?|files?|pages?|workflows?|dollars?|euros?|pounds?|million|billion|thousand|points?|stars?|downloads?|subscribers?|visitors?|views?)\b/i;

const NUMERIC_RANGE_DELTA_RE =
  /\bfrom\s+\d+(?:\.\d+)?\b[^.]{0,30}\bto\s+\d+(?:\.\d+)?\b/i;

const SCORE_RATIO_RE =
  /\b(?!24\/7\b)\d+(?:\.\d+)?\s*(?:\/|out\s+of)\s*(?:5|10|100)\b/i;

function stripNonMetricNumbers(text: string): string {
  return text
    .replace(/\b4K\s+(?:video|display|screen|resolution|monitor|tv|uhd|streaming)\b/gi, " ")
    .replace(/\b(?:Q[1-4]|H[12]|FY)\s*['’]?(?:19\d\d|20\d\d|\d{2})\b/gi, " ")
    .replace(/\bQ[1-4]\b/g, " ")
    .replace(/\b(?:19\d\d|20\d\d)\b(?!\+)/g, " ")
    .replace(/\bSOC\s*[123](?:\s+Type\s+(?:I{1,3}|[12]))?\b/gi, " ")
    .replace(/\bISO\s*\d{4,5}(?:[-:]\d+)?\b/gi, " ")
    .replace(
      /\b(?:WCAG|OAuth|TLS|SSL|HTTP|PCI[- ]?DSS|NIST|HTML|CSS|ECMAScript|ES|Web)\s*[-/v]?\s*\d+(?:\.\d+)*\b/gi,
      " "
    )
    .replace(
      /\b(?:Python|Node(?:\.js)?|React|Next(?:\.js)?|Vue|Angular|TypeScript|Java|PHP|Ruby|Go|Rails|Django|Postgres(?:QL)?|MySQL|Kubernetes|K8s|Docker|Terraform|Swift|Kotlin|GPT|Claude|Gemini|Llama|CUDA)\s*[-/v]?\s*\d+(?:\.\d+)*\b/gi,
      " "
    )
    .replace(/\b(?:Fortune|Global|S&P|Inc\.?)\s*\d+\b/gi, " ")
    .replace(/\b(?:B2B|B2C|D2C|P2P|C2C|EC2|S3|K8s|i18n|a11y|l10n|2D|3D|4G|5G)\b/gi, " ")
    .replace(/\b(?:Tier\s*[1-4]|L[1-8]|P[0-4]|Sev[- ]?[0-4])\b/gi, " ");
}

/**
 * Detects genuine quantitative proof/scale in a resume bullet while avoiding
 * false positives on bare calendar years, quarters, compliance standards, and
 * framework version numbers.
 */
export function bulletHasMetric(text: string): boolean {
  const raw = (text || "").trim();
  if (!raw) return false;

  // High-confidence quantitative patterns evaluated before stripping years/tags
  if (
    CURRENCY_OR_BUDGET_RE.test(raw) ||
    PERCENT_OR_BPS_RE.test(raw) ||
    MULTIPLIER_RE.test(raw) ||
    ZERO_DEFECT_RE.test(raw) ||
    RANKING_RE.test(raw) ||
    COMMA_SCALE_RE.test(raw)
  ) {
    return true;
  }

  const cleaned = stripNonMetricNumbers(raw);

  if (
    MAGNITUDE_SUFFIX_RE.test(cleaned) ||
    SMALL_K_CONTEXT_RE.test(cleaned) ||
    PLUS_COUNT_RE.test(cleaned) ||
    TIME_OR_LATENCY_RE.test(cleaned) ||
    THROUGHPUT_OR_DATA_RE.test(cleaned) ||
    CONTEXTUAL_COUNT_RE.test(cleaned) ||
    NUMERIC_RANGE_DELTA_RE.test(cleaned) ||
    SCORE_RATIO_RE.test(cleaned)
  ) {
    return true;
  }

  // KPI acronyms (SLA, ARR, ACV, NPS, CSAT, p99, p95, etc.) count only when
  // accompanied by at least one real measurement digit outside p95/p99 itself.
  if (KPI_TERM_RE.test(cleaned)) {
    const withoutPercentiles = cleaned.replace(/\bp(?:99|95|90|50)\b/gi, " ");
    if (/\b\d+(?:\.\d+)?\b/.test(withoutPercentiles)) {
      return true;
    }
  }

  return false;
}

/**
 * Returns a short, crisp coaching prompt tailored to the bullet's domain so
 * candidates know what real-world proof to add without fabricating numbers.
 */
export function suggestMetricPrompt(text: string): string {
  const raw = (text || "").trim();

  if (/\b(?:clinic|patient|care|intake|referral|insurance|appointment|scheduling|billing)s?\b/i.test(raw)) {
    return "How many people did you serve, or what changed in wait times, missed visits or billing accuracy?";
  }

  if (
    /\b(customer|customers|client|clients|sales|revenue|deal|deals|account|accounts|quota|renewal|renewals|upsell|churn|prospect|prospects|gmv|arr|acv|mrr|sales\s+pipeline)\b/i.test(
      raw
    )
  ) {
    return "Add commercial impact? e.g. ARR, win rate, accounts, or cycle time";
  }

  if (
    /\b(latency|throughput|deploy|deployment|deployments|ci\/cd|build|builds|pipeline|pipelines|cache|caching|scaling|scalable|traffic|endpoint|endpoints|api|apis|microservice|microservices|query|queries|performance)\b/i.test(
      raw
    )
  ) {
    return "Add scale or speed? e.g. latency cut, deploy frequency, or traffic volume";
  }

  if (
    /\b(cost|costs|budget|spend|spending|savings|migrat\w*|legacy|monolith|infrastructure|infra|cloud\s+bill|vendor|procurement)\b/i.test(
      raw
    )
  ) {
    return "Add cost or migration scope? e.g. dollars saved, systems moved, or zero downtime";
  }

  if (
    /\b(security|compliance|audit|audits|soc\s*2|incident|incidents|outage|outages|reliability|uptime|sla|slo|postmortem|on-call|vulnerability|vulnerabilities|threat)\b/i.test(
      raw
    )
  ) {
    return "Add reliability proof? e.g. uptime %, MTTR cut, or audit scope";
  }

  if (
    /\b(team|teams|mentored|mentoring|coached|coaching|managed|managing|direct\s+reports|hired|hiring|recruited|org|orgs|cross-functional|stakeholder|stakeholders|aligned|led)\b/i.test(
      raw
    )
  ) {
    return "Add team scope? e.g. team size, orgs aligned, or delivery timeline";
  }

  if (
    /\b(automat\w*|workflow|workflows|manual|process|processes|support|ticket|tickets|triage|internal\s+tool|script|scripts|ops)\b/i.test(
      raw
    )
  ) {
    return "Add time or volume saved? e.g. hours saved/wk, tickets cut, or error drop";
  }

  if (
    /\b(launch\w*|shipped|feature|features|roadmap|onboarding|retention|adoption|conversion|funnel|growth|redesign\w*|ux|ui|experiment|experiments)\b/i.test(
      raw
    )
  ) {
    return "Add adoption or funnel proof? e.g. active users, conversion lift, or rollout speed";
  }

  if (
    /\b(data|dataset|datasets|analytics|dashboard|dashboards|model|models|llm|rag|eval|evals|ml|ai|forecast|reporting)\b/i.test(
      raw
    )
  ) {
    return "Add data or model proof? e.g. record volume, accuracy gain, or review time cut";
  }

  return "What changed because of your work? Give a specific example or a number you can verify.";
}

function getDimensionStatus(
  score: number,
  maxScore: number
): "strong" | "good" | "needs_work" {
  const ratio = maxScore > 0 ? score / maxScore : 0;
  if (ratio >= 0.8) return "strong";
  if (ratio >= 0.5) return "good";
  return "needs_work";
}

function getReadinessLabel(
  overallScore: number
): MasterHealthReport["readinessLabel"] {
  if (overallScore >= 82) return "Interview-Ready Vault";
  if (overallScore >= 62) return "Strong Foundation";
  if (overallScore >= 35) return "Needs Proof & Metrics";
  return "Just Getting Started";
}

function formatRoleLabel(role: string, company: string): string {
  const r = role.trim();
  const c = company.trim();
  if (r && c) return `${r} @ ${c}`;
  if (r) return r;
  if (c) return c;
  return "Untitled Role";
}

function isLiveUserCard(card: BrainDumpCard): boolean {
  if (!isUserNote(card)) return false;
  return Boolean(
    card.text?.trim() ||
      card.title?.trim() ||
      card.metricValue?.trim() ||
      card.linkUrl?.trim()
  );
}

/**
 * Pure, deterministic health analysis of the candidate's canonical Master Resume
 * and YouDoYouCanvas evidence cards. Never uses clocks or randomness.
 */
export function analyzeMasterResumeHealth(
  master: MasterResume,
  boardCards: BrainDumpCard[] = []
): MasterHealthReport {
  const cards = Array.isArray(boardCards) ? boardCards : [];

  // 1. Contact & Links (max 20)
  const hasName = Boolean(master.fullName?.trim());
  const hasEmail = Boolean(
    master.email?.trim() && master.email.trim().includes("@")
  );
  const hasLocation = Boolean(master.location?.trim());
  const hasPhone = Boolean(master.phone?.trim());
  const hasLinkedin = Boolean(master.linkedin?.trim());
  const hasPortfolio = Boolean(
    master.github?.trim() || master.website?.trim()
  );

  const contactScore =
    (hasName ? 4 : 0) +
    (hasEmail ? 4 : 0) +
    (hasLocation ? 4 : 0) +
    (hasPhone ? 2 : 0) +
    (hasLinkedin ? 3 : 0) +
    (hasPortfolio ? 3 : 0);

  const missingContact: string[] = [];
  if (!hasName) missingContact.push("full name");
  if (!hasEmail) missingContact.push("email");
  if (!hasLocation) missingContact.push("location");
  if (!hasPhone) missingContact.push("phone");
  if (!hasLinkedin) missingContact.push("LinkedIn");
  if (!hasPortfolio) missingContact.push("GitHub/portfolio");

  const contactDetail =
    missingContact.length === 0
      ? "Contact basics, LinkedIn, and portfolio/GitHub links are ready for recruiters."
      : `Missing ${missingContact.slice(0, 3).join(", ")}${
          missingContact.length > 3 ? ` (+${missingContact.length - 3} more)` : ""
        }.`;

  // 2. Positioning & Target Roles (max 20)
  const headlineTrim = (master.headline || "").trim();
  const hasHeadline = headlineTrim.length >= 3;
  const summary = (master.summary || "").trim();
  const summaryLen = isVoiceTranscriptNote(summary) ? 0 : summary.length;
  const cleanTargetRoles = (master.targetRoles || [])
    .map((r) => r.trim())
    .filter(Boolean);

  const headlinePts = hasHeadline ? 5 : 0;
  const summaryPts =
    summaryLen >= 80 ? 8 : summaryLen >= 25 ? 4 : summaryLen > 0 ? 2 : 0;
  const targetRolePts =
    cleanTargetRoles.length >= 2 ? 7 : cleanTargetRoles.length === 1 ? 4 : 0;
  const positioningScore = headlinePts + summaryPts + targetRolePts;

  const missingPositioning: string[] = [];
  if (!hasHeadline) missingPositioning.push("headline");
  if (summaryLen < 80) missingPositioning.push("80+ char summary");
  if (cleanTargetRoles.length < 2) missingPositioning.push("2+ target roles");

  const positioningDetail =
    missingPositioning.length === 0
      ? `Headline, Master Summary, and ${cleanTargetRoles.length} target roles are locked in.`
      : `Still needs ${missingPositioning.join(", ")}.`;

  // 3. Quantified Impact Density (max 35)
  const experience = Array.isArray(master.experience) ? master.experience : [];
  const validExperience = experience.filter(
    (exp) =>
      Boolean(exp.company?.trim()) ||
      Boolean(exp.role?.trim()) ||
      (exp.bullets || []).some((b) => b.trim().length > 0)
  );

  const bulletChecks: BulletImpactCheck[] = [];
  const weakBulletsByExp: Record<string, number[]> = Object.create(null);
  let totalBullets = 0;
  let quantifiedBullets = 0;

  for (const exp of experience) {
    const expId = exp.id || formatRoleLabel(exp.role || "", exp.company || "");
    const roleLabel = formatRoleLabel(exp.role || "", exp.company || "");
    const bullets = Array.isArray(exp.bullets) ? exp.bullets : [];

    bullets.forEach((rawBullet, bulletIdx) => {
      const text = (rawBullet || "").trim();
      if (!text) return;

      const hasMetric = bulletHasMetric(text);
      totalBullets += 1;
      if (hasMetric) {
        quantifiedBullets += 1;
      } else if (text.length > 15) {
        if (!weakBulletsByExp[expId]) {
          weakBulletsByExp[expId] = [];
        }
        weakBulletsByExp[expId].push(bulletIdx);
      }

      bulletChecks.push({
        expId,
        roleLabel,
        bulletIdx,
        text,
        hasMetric,
        suggestion: hasMetric ? "" : suggestMetricPrompt(text),
      });
    });
  }

  const quantifiedRatio =
    totalBullets > 0
      ? Math.round((quantifiedBullets / totalBullets) * 1000) / 1000
      : 0;

  const rolePts =
    validExperience.length >= 2 ? 5 : validExperience.length === 1 ? 3 : 0;
  const bulletDepthPts =
    totalBullets >= 6
      ? 6
      : totalBullets >= 4
        ? 4
        : totalBullets >= 2
          ? 2
          : totalBullets === 1
            ? 1
            : 0;
  const volumeFactor = Math.min(1, totalBullets / 3);
  const ratioPts =
    totalBullets > 0
      ? Math.round(Math.min(1, quantifiedRatio / 0.6) * volumeFactor * 24)
      : 0;
  const impactScore = Math.min(35, rolePts + bulletDepthPts + ratioPts);

  const quantifiedPct = Math.round(quantifiedRatio * 100);
  const impactDetail =
    validExperience.length === 0
      ? "No verified roles added yet—add your experience to unlock honest tailoring."
      : totalBullets === 0
        ? `${validExperience.length} ${
            validExperience.length === 1 ? "role" : "roles"
          } logged, but no impact bullets yet.`
        : `${quantifiedBullets}/${totalBullets} bullets (${quantifiedPct}%) carry concrete numbers or scale (target: 60%+).`;

  // 4. Skills & Proof Depth (max 25)
  const cleanSkills = (master.coreCompetencies || [])
    .map((s) => s.trim())
    .filter(Boolean);
  const skillsPts =
    cleanSkills.length >= 8
      ? 9
      : cleanSkills.length >= 4
        ? 5
        : cleanSkills.length >= 1
          ? 2
          : 0;

  const validProjects = (master.projects || []).filter(
    (p) => Boolean(p.name?.trim()) || Boolean(p.summary?.trim())
  );
  const hasProject = validProjects.length >= 1;
  const hasProjectWithLink = validProjects.some((p) => Boolean(p.link?.trim()));
  const projectPts = (hasProject ? 6 : 0) + (hasProjectWithLink ? 2 : 0);

  const hasEducation = (master.education || []).some(
    (e) => Boolean(e.school?.trim()) || Boolean(e.degree?.trim())
  );
  const hasCertification = (master.certifications || []).some(
    (c) => c.trim().length > 0
  );
  const credentialsPts = hasEducation || hasCertification ? 4 : 0;

  const liveProofCards = cards.filter(
    (c) =>
      isLiveUserCard(c) &&
      (c.tag === "project" ||
        c.tag === "metric" ||
        c.tag === "win" ||
        c.tag === "dealbreaker")
  );
  const hasDealbreakerCard = cards.some(
    (c) => isLiveUserCard(c) && c.tag === "dealbreaker"
  );
  const boardProofPts = liveProofCards.length > 0 ? 4 : 0;

  const proofScore = skillsPts + projectPts + credentialsPts + boardProofPts;

  const missingProof: string[] = [];
  if (cleanSkills.length < 8) missingProof.push("8+ verified skills");
  if (!hasProject) missingProof.push("a shipped project");
  else if (!hasProjectWithLink) missingProof.push("a project proof link");
  if (!hasEducation && !hasCertification)
    missingProof.push("education or certification");
  if (liveProofCards.length === 0) missingProof.push("Canvas proof/dealbreaker card");

  const proofDetail =
    missingProof.length === 0
      ? `${cleanSkills.length} verified skills, linked project proof, credentials, and live Canvas notes.`
      : `Boost depth by adding ${missingProof.slice(0, 2).join(" and ")}.`;

  const dimensions: CoachDimension[] = [
    {
      id: "contact",
      label: "Contact & Links",
      score: contactScore,
      maxScore: 20,
      status: getDimensionStatus(contactScore, 20),
      detail: contactDetail,
      targetAnchor: "vault-identity",
    },
    {
      id: "positioning",
      label: "Positioning & Target Roles",
      score: positioningScore,
      maxScore: 20,
      status: getDimensionStatus(positioningScore, 20),
      detail: positioningDetail,
      targetAnchor: "vault-targets",
    },
    {
      id: "impact",
      label: "Quantified Impact Density",
      score: impactScore,
      maxScore: 35,
      status: getDimensionStatus(impactScore, 35),
      detail: impactDetail,
      targetAnchor: "vault-experience",
    },
    {
      id: "proof",
      label: "Skills & Proof Depth",
      score: proofScore,
      maxScore: 25,
      status: getDimensionStatus(proofScore, 25),
      detail: proofDetail,
      targetAnchor: "vault-projects",
    },
  ];

  const overallScore = Math.max(
    0,
    Math.min(
      100,
      dimensions.reduce((sum, dim) => sum + dim.score, 0)
    )
  );
  const readinessLabel = getReadinessLabel(overallScore);

  // Build prioritized, actionable next fixes (max 5, high -> medium -> low)
  const candidateFixes: CoachActionItem[] = [];

  if (validExperience.length === 0) {
    candidateFixes.push({
      id: "add-first-role",
      priority: "high",
      title: "Add your first verified role",
      detail:
        "Add at least one real role with concrete outcomes so fit scoring and honest tailoring have grounded proof.",
      ctaLabel: "Add a role",
      targetAnchor: "vault-experience",
      targetView: "cv",
    });
  } else if (totalBullets === 0) {
    const firstExp = validExperience[0];
    candidateFixes.push({
      id: "add-role-bullets",
      priority: "high",
      title: "Add verified impact bullets to your roles",
      detail:
        "Your experience entries need concrete bullets before YouDoYou can tailor resumes without fabricating.",
      ctaLabel: "Add bullets",
      targetAnchor: firstExp?.id
        ? `vault-role-${firstExp.id}`
        : "vault-experience",
      targetView: "cv",
      expId: firstExp?.id,
    });
  } else {
    // Pick the single role with the most metric-free bullets (most recent breaks ties)
    let topWeakExp: (typeof experience)[number] | undefined;
    let topWeakCount = 0;
    let otherWeakCount = 0;

    for (const exp of experience) {
      const expId = exp.id || formatRoleLabel(exp.role || "", exp.company || "");
      const count = weakBulletsByExp[expId]?.length ?? 0;
      if (count > topWeakCount) {
        otherWeakCount += topWeakCount;
        topWeakCount = count;
        topWeakExp = exp;
      } else {
        otherWeakCount += count;
      }
    }

    if (topWeakExp && topWeakCount > 0) {
      const place =
        topWeakExp.company?.trim() || topWeakExp.role?.trim() || "your role";
      const targetExpId =
        topWeakExp.id ||
        formatRoleLabel(topWeakExp.role || "", topWeakExp.company || "");
      const firstWeakCheck = bulletChecks.find(
        (c) => c.expId === targetExpId && !c.hasMetric && c.text.length > 15
      );
      const priority: CoachActionItem["priority"] =
        quantifiedRatio < 0.6 || topWeakCount >= 3 ? "high" : "medium";

      candidateFixes.push({
        id: `weak-bullets-${targetExpId}`,
        priority,
        title: `${topWeakCount} ${
          topWeakCount === 1 ? "bullet" : "bullets"
        } at ${place} ${topWeakCount === 1 ? "lacks" : "lack"} measurable outcomes`,
        detail: `${
          firstWeakCheck?.suggestion ||
          "Add real scale, time saved, revenue, or reliability numbers."
        }${
          otherWeakCount > 0
            ? ` (${otherWeakCount} more across other roles.)`
            : ""
        }`,
        ctaLabel: "Jump & add numbers",
        targetAnchor: `vault-role-${targetExpId}`,
        targetView: "cv",
        expId: targetExpId,
      });
    }
  }

  if (cleanTargetRoles.length < 2) {
    candidateFixes.push({
      id: "set-target-roles",
      priority: "high",
      title: "Set 2–3 target job titles",
      detail:
        cleanTargetRoles.length === 0
          ? "Target titles anchor job search ranking, level calibration, and honest fit scoring."
          : `You have "${cleanTargetRoles[0]}"—add 1–2 adjacent target titles so role matching stays accurate.`,
      ctaLabel: "Set target roles",
      targetAnchor: "vault-targets",
      targetView: "cv",
    });
  }

  if (!hasName || !hasEmail || !hasLocation) {
    const missingBasics: string[] = [];
    if (!hasName) missingBasics.push("name");
    if (!hasEmail) missingBasics.push("email");
    if (!hasLocation) missingBasics.push("location");
    candidateFixes.push({
      id: "complete-contact-basics",
      priority: "high",
      title: `Complete contact header (${missingBasics.join(", ")})`,
      detail:
        "Recruiters and exported PDFs need clean identity and location details at the top of your resume.",
      ctaLabel: "Update identity",
      targetAnchor: "vault-identity",
      targetView: "cv",
    });
  }

  if (summaryLen < 80) {
    candidateFixes.push({
      id: "sharpen-summary",
      priority: "medium",
      title: "Sharpen your Master Summary",
      detail:
        summaryLen === 0
          ? "Write 2–3 tight sentences covering your domain, seniority scope, and headline proof."
          : "Expand your summary past 80 characters with specific scope and verified outcomes.",
      ctaLabel: "Edit summary",
      targetAnchor: "vault-identity",
      targetView: "cv",
    });
  } else if (!hasHeadline) {
    candidateFixes.push({
      id: "add-headline",
      priority: "medium",
      title: "Add a crisp positioning headline",
      detail:
        "A 1-line headline makes your exact role level and specialty unmistakable in 3 seconds.",
      ctaLabel: "Add headline",
      targetAnchor: "vault-identity",
      targetView: "cv",
    });
  }

  if (!hasLinkedin || !hasPortfolio) {
    candidateFixes.push({
      id: "add-profile-links",
      priority: "medium",
      title: "Add LinkedIn & portfolio links",
      detail:
        !hasLinkedin && !hasPortfolio
          ? "Add LinkedIn plus GitHub or a portfolio URL so hiring managers can verify your work fast."
          : !hasLinkedin
            ? "Add your LinkedIn URL so recruiters can cross-check your career history."
            : "Add a GitHub, portfolio, or public work link to back up your resume claims.",
      ctaLabel: "Add links",
      targetAnchor: "vault-identity",
      targetView: "cv",
    });
  }

  if (!hasProject || !hasProjectWithLink) {
    candidateFixes.push({
      id: "pin-project-proof",
      priority: "medium",
      title: "Pin 1 shipped project with a link",
      detail: !hasProject
        ? "A real shipped repo, case study, or live product gives hiring managers verifiable proof."
        : "Attach a live URL or repo link to at least one project so proof is one click away.",
      ctaLabel: !hasProject ? "Add a project" : "Add project link",
      targetAnchor: "vault-projects",
      targetView: "cv",
    });
  }

  if (cleanSkills.length < 6) {
    candidateFixes.push({
      id: "add-verified-skills",
      priority: "medium",
      title: "Add verified tools & domain skills",
      detail:
        cleanSkills.length === 0
          ? "List 8+ skills, systems, and tools you can defend in an interview to ground ATS matching."
          : `You have ${cleanSkills.length} listed—aim for 8+ verified skills backed by your real work.`,
      ctaLabel: "Add skills",
      targetAnchor: "vault-skills",
      targetView: "cv",
    });
  }

  if (!hasDealbreakerCard) {
    candidateFixes.push({
      id: "pin-canvas-dealbreakers",
      priority: "low",
      title: "Pin your hard dealbreakers on Canvas",
      detail:
        "Capture your comp floor, remote/hybrid rules, or non-negotiables on YouDoYouCanvas so bad-fit jobs get filtered early.",
      ctaLabel: "Open YouDoYouCanvas",
      targetAnchor: "vault-canvas",
      targetView: "board",
    });
  }

  const priorityRank: Record<CoachActionItem["priority"], number> = {
    high: 0,
    medium: 1,
    low: 2,
  };

  const nextFixes = candidateFixes
    .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority])
    .slice(0, 5);

  return {
    overallScore,
    readinessLabel,
    quantifiedBullets,
    totalBullets,
    quantifiedRatio,
    dimensions,
    nextFixes,
    bulletChecks,
    weakBulletsByExp,
  };
}

/**
 * Produces a compact plain-text coaching brief (< 800 chars) for Real-Talk Liz
 * summarizing vault readiness, metric density, roles needing numbers, and top 3 fixes.
 */
export function buildMasterResumeCoachSummaryForLiz(
  master: MasterResume,
  report: MasterHealthReport
): string {
  // Keep freeform names, job titles and notes out of the voice prompt.
  const pct = Math.round(report.quantifiedRatio * 100);

  const dimById = new Map(report.dimensions.map((d) => [d.id, d]));
  const contact = dimById.get("contact");
  const positioning = dimById.get("positioning");
  const impact = dimById.get("impact");
  const proof = dimById.get("proof");

  const lines: string[] = [
    `Master Vault Health: ${report.overallScore}/100 - ${report.readinessLabel}.`,
    report.totalBullets > 0
      ? `Quantified bullets: ${report.quantifiedBullets}/${report.totalBullets} (${pct}%).`
      : `Quantified bullets: 0 bullets logged across ${
          (master.experience || []).length
        } roles.`,
    `Dimensions: Contact ${contact?.score ?? 0}/${contact?.maxScore ?? 20}, Positioning ${
      positioning?.score ?? 0
    }/${positioning?.maxScore ?? 20}, Impact ${impact?.score ?? 0}/${
      impact?.maxScore ?? 35
    }, Proof ${proof?.score ?? 0}/${proof?.maxScore ?? 25}.`,
  ];

  const priorities = master.experience
    .map((exp, i) => ({
      position: i + 1,
      count: report.weakBulletsByExp[exp.id || formatRoleLabel(exp.role, exp.company)]?.length ?? 0,
    }))
    .filter(item => item.count)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  for (const { position, count } of priorities) {
    lines.push(`Role ${position} has ${count} bullets without a measured outcome.`);
  }
  const needs = report.dimensions.filter(dim => dim.status !== "strong").map(dim => dim.id);
  if (needs.length) lines.push("Focus on " + needs.join(", ") + ". Ask for concrete examples or a result the candidate can confirm.");
  const combined = lines.join("\n");
  if (combined.length <= 790) {
    return combined;
  }
  return `${combined.slice(0, 787).trimEnd()}...`;
}
