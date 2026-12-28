// A posting can describe the employer's wishes, but only the current
// application route can tell an applicant what its controls require.
export const letterFields = {
  unknown: "I haven’t checked the form",
  upload: "File upload required",
  paste: "Text box required",
  optional: "Optional on the form",
  none: "No letter field",
  own: "I need to write it myself",
} as const;
export type LetterField = keyof typeof letterFields;

export function letterRequirements(posting: unknown, field: LetterField = "unknown") {
  const text = typeof posting === "string" ? posting.slice(0, 40000).normalize("NFKC").toLowerCase() : "";
  const sentences = text.split(/[.!?\n]+/).map(s => s.replace(/\s+/g, " ").trim());
  const mentioned = sentences.filter(s => /\bcover(?:ing)?[ -]letter[s]?\b/.test(s));
  const omit = mentioned.some(s => !/\b(?:do not|don['’]t) (?:need|require)\b/.test(s) && /\b(?:do not|don['’]t|must not|please refrain from|instead of|in lieu of)\b.{0,38}\bcover(?:ing)?[ -]letters?\b|\bno cover letters? (?:please|accepted|permitted|allowed)|^no cover letters?$|cover letters? (?:are |is )?(?:not accepted|prohibited)\b/.test(s)
    && !/\b(?:ai|chatgpt|artificial intelligence)\b/.test(s));
  const optional = (s: string) => /\b(?:optional|no cover(?:ing)?[ -]letter (?:is )?(?:required|needed)|not (?:required|mandatory|necessary)|no need|(?:do not|don['’]t) (?:need|require)|if (?:you wish|desired))\b/.test(s);
  const requested = mentioned.some(s => !optional(s) && !/\b(?:do not|don['’]t|must not|instead of|in lieu of)\b/.test(s) &&
    /\b(?:required|mandatory|must (?:include|submit|provide|attach|send|upload)|please (?:include|submit|provide|attach|upload|send)|applications? without .{0,18}cover letter|(?:upload|submit|attach|include|send) (?:a |your )?(?:short |brief )?cover letter)\b/.test(s));
  const own = field === "own" || sentences.some(s =>
    /\b(?:ai|chatgpt|artificial intelligence|generative tools?)\b/.test(s) &&
    /\b(?:do not|don['’]t|no (?:generative )?ai|prohibited|not (?:permitted|allowed|accepted)|refrain from|without (?:using )?ai|must not)\b/.test(s) &&
    /\b(?:cover.?letter|application|applicant|candidate|writing|write|draft|submission|answers?)s?\b/.test(s));
  const required = field === "upload" || field === "paste";
  const conflict = (omit && (requested || required)) || (requested && field === "none");
  const message = conflict ? "The instructions conflict. Check the employer’s application before attaching anything."
    : omit ? "The posting asks you to skip the letter. Leave it out."
    : own ? "Write this letter yourself. Check the employer’s rules before using any writing tools."
    : field === "none" ? "No letter slot. Check for separate questions or an email instruction."
    : field === "upload" ? "Upload required. Check accepted file types and size before attaching your letter."
    : field === "paste" ? "Text required. Copy your letter and check the field’s character limit."
    : requested ? "The posting requests a letter. Check where to send it, even if the form says optional."
    : field === "optional" ? "Optional here. Include a letter if it helps explain your fit."
    : mentioned.some(optional) ? "Optional in the posting. Check whether the application form requires it."
    : "Check the application form. It may require a letter even when the posting is silent.";
  return { message, allowDraft: !(conflict || omit || own || field === "none"), requested, required, conflict, own };
}
