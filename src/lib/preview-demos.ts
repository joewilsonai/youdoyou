import { DEMO_MASTER_RESUME, DEMO_WORKSPACES, demoDraft } from "./demo-data";
import type { ApplicationWorkspace, MasterResume, StarStory } from "./types";

export type PreviewDemoId = "clinic" | "sales" | "tech";

interface PreviewDemo {
  label: string;
  master: MasterResume;
  workspaces: ApplicationWorkspace[];
  match: string;
  question: string;
}

const clinic: MasterResume = {
  fullName: "Jordan Ellis",
  headline: "Clinic office manager",
  email: "jordan.ellis@example.com",
  phone: "(314) 555-0141",
  location: "St. Louis, MO",
  targetRoles: ["Clinic office manager"],
  summary:
    "Clinic office manager with a background in patient scheduling and front desk supervision. Leads a team of five, coordinates coverage for four providers and trains new hires on appointment booking and patient check-in.",
  coreCompetencies: [
    "Patient scheduling", "Front desk supervision", "Staff training",
    "Appointment reminders", "Insurance eligibility checks", "Referral coordination",
  ],
  experience: [
    {
      id: "clinic-manager",
      role: "Office Manager",
      company: "Willow Ridge Family Medicine",
      location: "St. Louis, MO",
      dates: "2022 - Present",
      bullets: [
        "Review unfilled appointments with the front desk team each Friday and adjust reminder calls for the following week.",
        "Filled 38 canceled visits in the first month by calling patients on the waitlist.",
        "Trained new hires to book appointments, check patients in and flag missing insurance information before each visit.",
        "Supervise five front desk staff and coordinate daily schedules for four providers across morning and evening shifts.",
      ],
    },
    {
      id: "clinic-coordinator",
      role: "Patient Services Coordinator",
      company: "Cedar Grove Pediatrics",
      location: "St. Louis, MO",
      dates: "2018 - 2022",
      bullets: [
        "Booked follow-up appointments and made reminder calls to families before annual checkups.",
        "Checked insurance eligibility before visits and contacted families to resolve changes in coverage.",
        "Coordinated referrals with specialty offices and kept parents informed about records needed for their appointments.",
      ],
    },
  ],
  education: [{ school: "St. Louis Community College", degree: "A.A. in Business Administration", year: "2018" }],
  projects: [],
  certifications: [],
};

const sales: MasterResume = {
  fullName: "Devon Patel",
  headline: "Sales team lead",
  email: "devon.patel@example.com",
  phone: "(312) 555-0168",
  location: "Chicago, IL",
  targetRoles: ["Sales manager"],
  summary:
    "Sales team lead in wholesale distribution. Coaches new representatives through their first month, works with purchasing teams on renewals and helps regional sales managers spot deals that need attention before the end of the quarter.",
  coreCompetencies: [
    "Sales coaching", "Call reviews", "Account renewals",
    "Sales forecasting", "Product demonstrations", "Territory planning",
  ],
  experience: [
    {
      id: "sales-lead",
      role: "Sales Team Lead",
      company: "North Pier Supply",
      location: "Chicago, IL",
      dates: "2023 - Present",
      bullets: [
        "Prepare a weekly sales forecast for the regional manager and flag deals that need help from the pricing team.",
        "Coached 6 new sales reps through their first month by reviewing calls and giving feedback every Friday.",
        "Manage renewals for 42 wholesale accounts and review upcoming orders with purchasing teams before contracts expire.",
        "Pair new representatives with experienced sellers for product demonstrations and follow up on questions from customers.",
      ],
    },
    {
      id: "sales-rep",
      role: "Account Representative",
      company: "Orchard Industrial Goods",
      location: "Chicago, IL",
      dates: "2019 - 2023",
      bullets: [
        "Planned territory visits around customer reorder schedules and demonstrated new products to store buyers.",
        "Worked with the warehouse team to resolve delayed orders and give customers updated delivery dates.",
        "Reviewed seasonal orders with buyers to identify stock shortages before the next purchasing cycle.",
      ],
    },
  ],
  education: [{ school: "City Colleges of Chicago", degree: "A.A. in Business", year: "2019" }],
  projects: [],
  certifications: [],
};

interface SamplePosting {
  id: "clinic" | "sales";
  master: MasterResume;
  company: string;
  pay: string;
  requirements: [string, string];
  score: number;
  match: string;
  question: string;
  gap: string;
  reason: string;
  evidence: [number, number];
  story: Omit<StarStory, "sourceRole">;
}

// Keep the fictional posting separate from the source résumé.
function makeDemo(sample: SamplePosting): PreviewDemo {
  const { id, master, company, pay, requirements, score, match, question, gap } = sample;
  const label = master.targetRoles[0];
  const [current] = master.experience;
  const tailored = demoDraft(master, { lead: 3, reason: sample.reason });
  const [lead, result] = tailored.experience[0].bullets;
  const sourceRole = `${current.role} at ${current.company}`;
  const date = "2026-12-24T09:00:00.000Z";
  const workspace: ApplicationWorkspace = {
    id: `demo-${id}`,
    isDemo: true,
    trackerStatus: "evaluated",
    updatedAt: date,
    notes: question,
    aiMeta: { provider: "demo", model: "Fictional sample", mode: "demo" },
    checklist: {
      reviewedScorecard: false,
      verifiedZeroFabrications: false,
      checkedAtsLint: false,
      reviewedCoverNote: false,
      readyToPressSubmitMyself: false,
    },
    job: {
      id: `sample-${id}`,
      title: label,
      company,
      location: master.location,
      salaryRange: pay,
      sourceAts: "pasted",
      fetchedAt: date,
      livenessStatus: "unknown",
      rawText: [`${label} at ${company}`, master.location, pay, ...requirements, gap].join("\n"),
    },
    evaluation: {
      overallScore: score,
      verdict: score >= 4 ? "strong_apply" : "apply_tailored",
      verdictHeadline: score >= 4 ? "Strong fit" : "Worth a look",
      verdictSummary: match,
      applyThresholdMet: true,
      axes: [
        { label: "Role fit", score, note: match },
        { label: "Day-to-day work", score: 4.5, note: lead },
        { label: "Skills", score: 4.5, note: master.coreCompetencies.slice(0, 3).join(" · ") },
        { label: "Open question", score: score - 1, note: gap },
        { label: "Location", score: 5, note: `The posting and résumé both list ${master.location}.` },
        { label: "Pay information", score: 4, note: `The posting lists ${pay}. Ask about benefits.` },
      ],
      blockB_matches: requirements.map((requirement, index) => ({
        requirement,
        status: "verified",
        evidenceQuote: current.bullets[sample.evidence[index]],
        sourceRole,
      })),
      blockC_gaps: [{ gap, severity: "medium", honestStrategy: question, canBridge: false }],
      blockD_compLevel: {
        targetLevel: label,
        candidateCalibration: master.headline,
        compAssessment: `The sample posting lists ${pay}.`,
        titleSignal: question,
      },
      blockE_tailorPlan: {
        summaryAngle: match,
        keywordsToGround: [...master.coreCompetencies],
        bulletsToLeadWith: [lead, result],
        doNotClaim: [gap],
      },
      blockF_interview: {
        starStories: [{ ...sample.story, sourceRole }],
        redFlagQuestionsToAsk: [question],
        likelyPushback: [gap],
      },
      blockG_legitimacy: {
        trustLevel: "caution",
        signals: ["Fictional posting for practice. There is no opening to apply for."],
        promptInjectionDetected: false,
      },
      blockH_application: {
        coverNote: `Dear ${company} team,\n\nI’m interested in your ${label.toLowerCase()} role. At ${current.company}, I ${result[0].toLowerCase() + result.slice(1)}\n\nI’d welcome the chance to discuss how I could support your team.\n\n${master.fullName}`,
        outreachMessage: `Hello, I’m interested in the ${label.toLowerCase()} role at ${company}. ${question}`,
        applicationQuestions: [{ question: sample.story.question, answer: result }],
      },
    },
    tailored,
  };
  return { label, master, workspaces: [workspace], match, question };
}

export const PREVIEW_DEMOS: Record<PreviewDemoId, PreviewDemo> = {
  clinic: makeDemo({
    id: "clinic",
    master: clinic,
    company: "Hawthorn Family Care",
    pay: "$58,000 – $68,000",
    requirements: ["Fill canceled appointments from a waitlist.", "Supervise the front desk team."],
    score: 4.5,
    match: "The clinic wants fewer empty appointments. Your waitlist calls filled 38 canceled visits in a month, and you already supervise a front desk team.",
    gap: "Saturday coverage is required.",
    question: "How often would I cover Saturday shifts, and would I get a weekday off?",
    evidence: [1, 3],
    reason: "Open with the size of the front desk team and the schedule you manage. Follow with the result of your waitlist calls.",
    story: {
      question: "How have you kept a clinic schedule full?",
      situation: "Cancellations left openings in the schedule.",
      task: "Fill the open visits.",
      action: "I called patients on the waitlist when appointments opened up.",
      result: "I filled 38 canceled visits in the first month.",
    },
  }),
  sales: makeDemo({
    id: "sales",
    master: sales,
    company: "Westfield Supply",
    pay: "$80,000 – $95,000",
    requirements: ["Coach new sales reps through call reviews.", "Manage wholesale account renewals."],
    score: 3.6,
    match: "The job calls for coaching new sales reps. You’ve coached 6, but your résumé doesn’t say whether anyone reported to you.",
    gap: "Two years of direct management experience preferred.",
    question: "Would you consider someone who has coached sales reps but hasn’t listed direct reports?",
    evidence: [1, 2],
    reason: "Westfield asks about coaching. Put both examples of training new representatives ahead of forecasting.",
    story: {
      question: "How did you help new sales reps get started?",
      situation: "New reps were learning to handle sales calls.",
      task: "Support the reps through their first month.",
      action: "I reviewed their calls and gave feedback every Friday.",
      result: "I coached 6 new reps through their first month.",
    },
  }),
  tech: {
    label: "AI solutions architect",
    master: DEMO_MASTER_RESUME,
    workspaces: DEMO_WORKSPACES,
    match: "The job calls for software that serves over 10,000 people. Your team rolled out an assistant across 14 accounts with over 42,000 active seats.",
    question: "How much time would I spend building software compared with joining sales calls?",
  },
};
