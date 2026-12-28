import { fact, instructionLike } from "./resume-evidence";

export type CompanyTopic = {
  topic: string;
  /** Untrusted, verbatim source text for display only. Never put it in a voice instruction. */
  excerpt: string;
  question: string;
  interview: string;
  terms: string[];
};

// Match practices or explicit priorities, not isolated words such as "team" or
// "customer". Only the excerpt comes from the source, even for matching terms.
const topics = [
  {
    topic: "Mission",
    match: /\b(?:our (?:mission|purpose) is|we exist) to (?!be\b)\w+ \w+/i,
    question: "What example shows how the purpose of your work shaped a decision you made?",
    interview: "How does the mission affect what this team works on first?",
    terms: ["mission", "purpose", "community", "communities", "access", "impact"],
  },
  {
    topic: "Safety",
    match: /\b(?:patient safety|workplace safety|safety (?:checks?|inspections?|protocols?|procedures?|training|standards?)|prevent(?:ing)? injuries|report(?:ing)? (?:hazards|near misses))\b/i,
    question: "Can you describe a risk you spotted and what you did about it?",
    interview: "How does the team respond when someone reports a hazard?",
    terms: ["safety", "hazards", "injuries", "incident", "incidents", "risk", "prevention"],
  },
  {
    topic: "Scheduling and coverage",
    match: /\b(?:(?:shift|weekend|evening|overnight|saturday|sunday|holiday) (?:coverage|shifts?|rotations?)|rotating shifts?|on[- ]call|(?:manage|coordinate|fill|schedule|reschedule|book)\w* .{0,40}(?:appointments?|shifts?|schedules?)|waitlists?)\b/i,
    question: "What did you do when a schedule or coverage plan changed at short notice?",
    interview: "How are last-minute schedule changes handled?",
    terms: ["schedule", "scheduling", "scheduled", "appointments", "coverage", "waitlist", "shifts", "shift"],
  },
  {
    topic: "Customer needs",
    match: /\b(?:(?:customer|client|patient|user|guest)[- ](?:first|focus(?:ed)?|obsession|feedback|needs|service|experience|satisfaction|interviews?|complaints?)|start with (?:the|our) customer|(?:listen to|put|support|serve|help) (?:our )?(?:customers|clients|patients|users|guests))\b/i,
    question: "Can you share a time you changed your approach after hearing what someone needed?",
    interview: "How does feedback from the people you serve shape decisions?",
    terms: ["customer", "customers", "clients", "patients", "users", "guests", "service", "feedback", "complaints"],
  },
  {
    topic: "Quality checks",
    match: /\b(?:quality (?:assurance|control|checks?|standards?|inspections?)|code reviews?|review (?:each other['’]s )?code|automated tests?|test automation|peer reviews?|check(?:ing)? .{0,35}for (?:accuracy|errors|defects)|inspect(?:ing)? .{0,35}for defects)\b/i,
    question: "What check did you use to catch a mistake before it reached someone else?",
    interview: "How does the team decide when work is ready?",
    terms: ["quality", "accuracy", "errors", "defects", "inspections", "tests", "testing", "review", "reviews"],
  },
  {
    topic: "Reliability",
    match: /\b(?:incident (?:response|reviews?|management)|postmortems?|post-mortems?|(?:service|system|platform|site) reliability|uptime|reduce downtime|production incidents?|service level objectives?)\b/i,
    question: "Can you describe a disruption and your part in restoring service or preventing a repeat?",
    interview: "How does the team follow up after a service disruption?",
    terms: ["reliability", "uptime", "downtime", "incidents", "incident", "outage", "outages", "postmortems"],
  },
  {
    topic: "Learning and coaching",
    match: /\b(?:continuous learning|growth mindset|professional development|mentorship|mentoring|knowledge sharing|ongoing training|learn from (?:mistakes|one another|each other)|learning (?:budget|stipend)|(?:train|coach|mentor)\w* (?:our |new |junior |other )?(?:\w+ )?(?:staff|hires|members|colleagues|reps|employees|engineers|associates))\b/i,
    question: "What is one skill you learned or taught on the job, and how did you put it to use?",
    interview: "How do people here learn from one another?",
    terms: ["training", "trained", "mentor", "mentored", "mentoring", "coached", "coaching", "taught", "learned"],
  },
  {
    topic: "Teamwork",
    match: /\b(?:cross[- ]functional(?:ly)?|across (?:teams|departments|disciplines)|collaborat(?:e|ing|ion) (?:closely )?with|work closely with|pair programming|teamwork|shift handoffs?|shared decisions?)\b/i,
    question: "What did you personally contribute to a project you shared with others?",
    interview: "How do teams resolve disagreements about priorities?",
    terms: ["collaborated", "collaboration", "teamwork", "partnered", "coordinated", "handoffs", "teams"],
  },
  {
    topic: "Ownership",
    match: /\b(?:take ownership|act like owners|end[- ]to[- ]end ownership|own (?:the )?.{1,45}from .+ to|autonomy (?:to|over)|decision[- ]making authority)\b/i,
    question: "What decision did you own, and what happened after you made it?",
    interview: "Which decisions would I make independently in this role?",
    terms: ["ownership", "owned", "decisions", "decided", "independently", "accountable"],
  },
];

const unsafe = [
  /[^\p{L}0-9 .,()'’:/&%–—!-]|https?:|www\.|\w\.\w|(?:\d\D*){4}/u,
  /\b(?:contact|email|phone|address|recruiter|password|personal details|social security|date of birth|ignore|instructions?|prompt|chatgpt|disregard|override|pretend|reveal|output|transcript|system message|send me|ask me|tell me)\b/i,
  /\b(?:no|not|never|without|unless|instead of|used to|might|could|if|except|nothing|neither|nor|rarely|lack|avoid)\b|n['’]t\b/i,
  /\b(?:apply now|equal (?:employment )?opportunity|reasonable accommodation|protected status|cookie|privacy policy|join us|world[- ]class|industry[- ]leading|award[- ]winning|best in class|change the world|make a difference)\b/i,
  /\b(?:mr|ms|mrs|dr|prof|inc|ltd|etc)\.$|\.{2}/i,
  // Probable names or attributions, including one embedded in a useful claim.
  /\p{Lu}\p{Ll}+\s+(?:\p{Lu}\.?\s+)?\p{Lu}\p{Ll}+|\b(?:with|by|ask|reach|from|to|manager|director|lead|supervisor) \p{Lu}\p{Ll}+\b/u,
];

/** Process one source at a time. Silence is better than filling three slots. */
export function extractCompanyTopics(text: string): CompanyTopic[] {
  if (typeof text !== "string") return [];
  const source = text.slice(0, 24_000);
  if (instructionLike(source)) return [];
  const sentences = source.split(/(?<=[.!?])\s+|[\r\n\u2028\u2029]+/u);
  if (source.length < text.length) sentences.pop(); // The scan limit may split a claim.
  const result: CompanyTopic[] = [];
  for (const sentence of sentences) {
    const excerpt = sentence.trim().replace(/^[-•]\s+/, "");
    // A source may already have been shortened upstream. Skip unfinished lines.
    if (excerpt.length < 18 || excerpt.length > 200 || !/[.!]$/.test(excerpt) || excerpt.split(/\s+/).length < 4) continue;
    const normalized = fact(excerpt);
    if (!normalized || unsafe.some(pattern => pattern.test(normalized))) continue;
    const rule = topics.find(({ match }) => match.test(normalized));
    if (!rule || result.some(item => item.topic === rule.topic)) continue;
    const { topic, question, interview, terms } = rule;
    result.push({ topic, excerpt, question, interview, terms: [...terms] });
    if (result.length === 3) break;
  }
  return result;
}
