// The reviewer chooses a diagnosis and an optional tightening. Only words
// the applicant already wrote can be quoted, never free-form model text.
export const feedback = {
  generic: ["Make it about this job", "If you swapped in another company’s name, would this still work? Name one part of the job you actually want to do."],
  evidence: ["Give the reader something concrete", "What real experience made this matter to you? Add a small example you could explain in an interview."],
  wordy: ["Get to your reason sooner", "Keep the part that explains why you care. The letter already says you’re applying."],
  tone: ["Make it sound like you", "Try saying this to the hiring manager out loud. Replace any phrase you wouldn’t normally use."],
  check: ["Read it out loud", "Does this tell a hiring manager why you chose this particular job? Keep a detail you can explain and drop any filler."],
  unclear: ["Clarify the connection", "What’s the link between this team’s work and what you want to do next? Say it in one sentence."],
  specific: ["Keep the detail", "This gives the reader a reason you chose this job. Check the detail against the posting and keep your voice."],
} as const;
export type ReasonReview = { focus: keyof typeof feedback; quote: string; suggestion?: string };

function choices(sentence: string) {
  if (!sentence || sentence.length > 360 || /["“”\n<>]|\b(?:not|never|no|only|unless|if|but|except|without|might|could|would|wish|hope|cannot|[a-z]+n['’]t)\b/i.test(sentence)) return [];
  // Operate on complete introductory phrases. Leave the applicant's reason,
  // verbs, numbers, degree of responsibility and proper names alone.
  const text = sentence
    .replace(/^I am writing to (?:express|share) my interest in (?:this|the) (role|position|opportunity) because /i, "I’m interested in this $1 because ")
    .replace(/^I am (?:really |very )?excited about the opportunity to /i, "I’m excited to ")
    .replace(/^I['’]m (?:really |very )?excited about the opportunity to /i, "I’m excited to ")
    .replace(/^I (?:am )?(?:really|very) (excited|interested|eager) /i, "I’m $1 ")
    .replace(/^The reason (I (?:want|chose|like) (?:this (?:job|role|position)|to apply)) is (?:because|that) /i,"$1 because ")
    .replace(/^I want to work (here|with you) due to the fact that /i,"I want to work $1 because ")
    .replace(/\s+([.!?])$/,"$1");
  const result = /^[a-z]/.test(text) && /^i\b/.test(text) ? "I" + text.slice(1) : text;
  if (result === sentence) return [];
  return [/[.!?]$/.test(result) ? result : result + "."];
}

export function buildReasonPrompt(sentence: string, title: string, company: string) {
  return {
    systemPrompt: [
      "Review one applicant-written sentence about why they want this job. The application already names the role.",
      "Choose the single most helpful focus. generic = interchangeable praise, evidence = a claim that needs an example, wordy = excess setup, tone = stiff or salesy, unclear = no clear link to the work, specific = a concrete credible reason already stands out.",
      "Do not assume any employer or applicant fact is true. Never invent a reason. Quote the shortest useful span from the sentence exactly, or use an empty quote. Maximum 120 characters.",
      "Choose option 0 to preserve their words. Choose option 1 only if supplied and it tightens the sentence without changing meaning, certainty, tone or scope.",
      'Return JSON only with keys focus, quote and option. Do not generate a replacement sentence.',
    ].join(" "),
    userPrompt: JSON.stringify({title,company,sentence,options:choices(sentence)}),
  };
}

export function parseReasonReview(sentence: string, data: unknown): ReasonReview | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const {focus,quote,option} = data as Record<string,unknown>;
  if (typeof focus !== "string" || !Object.hasOwn(feedback,focus) || focus === "check" ||
      typeof quote !== "string" || quote.length > 120 || !sentence.includes(quote) ||
      (option !== 0 && option !== 1)) return null;
  const suggestion = option === 1 ? choices(sentence)[0] : undefined;
  return { focus: focus as ReasonReview["focus"], quote, ...(suggestion ? {suggestion} : {}) };
}

export function demoReasonReview(sentence: string): ReasonReview {
  const suggestion = choices(sentence)[0];
  if (suggestion) return {focus:"wordy",quote:"",suggestion};
  const generic = sentence.match(/\b(?:great (?:company|opportunity|team)|perfect fit|dream job|innovative company|amazing team)\b/i);
  if (generic) return {focus:"generic",quote:generic[0]};
  if (sentence.split(/\s+/).length > 35) return {focus:"wordy",quote:""};
  return {focus:"check",quote:""};
}
