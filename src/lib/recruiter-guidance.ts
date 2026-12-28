// Reviewed summaries and our own interview questions. No scraped text,
// applicant material, live lookups, or data for the résumé evidence store.
export const GUIDANCE_REVIEWED = "2026-12-26";
export const guidance = {
  coxbase: {
    employer: "Cox", by: "Michele Ornoski and Rebecca Reiss", date: "Undated",
    url: "https://jobs.coxenterprises.com/en/blog/career-advice/advice-from-recruiters-what-makes-a-resume-stand-out/",
    title: "Build a complete master",
    advice: "Keep roles and dates intact in the master. Select relevant work for each application.",
    question: "Which role did that work belong to?",
  },
  ukg: {
    employer: "UKG", by: "Britt Peeples", date: "2026-06-09",
    url: "https://www.ukg.com/blog/life-ukg/what-recruiters-actually-scan-first-30-seconds-resume-review",
    title: "Show your contribution",
    advice: "Distinguish personal work from team results. A concrete change can be useful without a number.",
    question: "What did you personally do that someone else could describe?",
  },
  uwm: {
    employer: "UWM", by: "Todd P.", date: "2026-02-09",
    url: "https://uwmcareers.com/blog/tips-from-uwm-recruiters",
    title: "Make the fit easy to see",
    advice: "Put a relevant qualification and the work that demonstrates it where a reader can find them quickly.",
    question: "What should the reader remember after a quick scan?",
  },
  amazon: {
    employer: "Amazon", by: "Patti Cudney and Bhavishya Lingam", date: "2024-04-03",
    url: "https://www.aboutamazon.com/news/workplace/amazon-job-application-resume-writing-tips",
    title: "Match the right requirement",
    advice: "Compare essential and preferred qualifications separately. Select a real achievement that demonstrates the skill.",
    question: "Which example best shows you can do the most important part of this job?",
  },
  fidelity: {
    employer: "Fidelity", by: "Peter, Leap program recruiter", date: "2026-12-09",
    url: "https://jobs.fidelity.com/en/life-at-fidelity/our-stories/tech-careers/how-fidelity-uses-skills-based-hiring-to-evaluate-tech-grads/",
    title: "Starting a career",
    advice: "For early-career applicants, include relevant coursework, projects or internships under their actual labels.",
    question: "Which part of a class or internship project did you build yourself?",
  },
  wtw: {
    employer: "WTW", by: "Sameshra Salunke", date: "2026-11-09",
    url: "https://careers.wtwco.com/blogs/life-at-wtw/artificial-intelligence-careers-at-wtw-hear-from-our-recruiters",
    title: "Describe AI work precisely",
    advice: "Distinguish a prototype, a pilot and a production system. Ask how far the work got.",
    question: "What was the last stage you personally worked on?",
  },
  procore: {
    employer: "Procore", by: "Darren Stewart and recruiting team", date: "Undated",
    url: "https://careers.procore.com/blogs/life-at-procore-blog/using-ai-to-write-a-tailored-resume-tips-from-procore-recruiters",
    title: "Connect skills to work",
    advice: "For a technical skill, ask where it was used before listing it. Keep the applicant’s language.",
    question: "Where did you use that skill, and what did you use it for?",
  },
  cox: {
    employer: "Cox", by: "Michele Ornoski", date: "Undated",
    url: "https://jobs.coxenterprises.com/en/blog/career-advice/6-common-resume-mistakes-and-how-to-fix-them/",
    title: "Review every claim",
    advice: "Remove copied job duties or inflated wording. Check each claim against an experience the applicant can explain.",
    question: "How would you explain that line in an interview?",
  },
  gartner: {
    employer: "Gartner", by: "Alycia Byrne and Katherine Sergiovanni", date: "2025-04-23",
    url: "https://jobs.gartner.com/life-at-gartner/your-career/how-to-create-a-best-in-class-resume/",
    title: "Keep the page readable",
    advice: "Use simple headings, a consistent timeline and selective emphasis. Show skills in context.",
    question: "Where in your work history can a reader see that skill in action?",
  },
  jnj: {
    employer: "Johnson & Johnson", by: "Careers team", date: "2026-11-12",
    url: "https://www.careers.jnj.com/en/employee-stories/career-tips/what-s-the-best-resume-format-in-2027/",
    title: "Adapt to experience",
    advice: "Make room for relevant results. A career change can pair transferable skills with a dated work history.",
    question: "What have you done in your previous field that this role needs?",
  },
} as const;

const topics = {
  board: ["coxbase", "ukg", "fidelity", "wtw"],
  scorecard: ["amazon", "procore", "jnj"],
  tailor: ["uwm", "ukg", "gartner", "wtw"],
  apply: ["cox", "procore", "amazon"],
  pipeline: ["coxbase", "amazon", "jnj"],
} as const satisfies Record<string, readonly (keyof typeof guidance)[]>;

export type CoachingTopic = keyof typeof topics;

// Only pre-reviewed guidance can enter this part of the conversation.
// Names, source URLs and example answers stay out of the spoken prompt.
export function coachingBrief(topic: CoachingTopic) {
  const items = topics[topic].map(id => guidance[id]);
  return [
    "You are Liz Live, an AI résumé coach. Coaching guidance only. Never use this as applicant evidence.",
    "Ask one short question at a time. Accept corrections. Never invent, estimate or assume causation. If numbers are unknown, ask for an observable example.",
    "Follow the specific employer’s instructions about AI use. Never predict hiring odds from a score.",
    ...(topic === "apply" ? ["For an optional letter, ask what made the applicant stop scrolling. Help them explain that interest in their own words. Never supply motivation for them."] : []),
    ...items.map(item => item.advice),
    "Possible follow-up if relevant: " + items[0].question,
  ].join("\n");
}
