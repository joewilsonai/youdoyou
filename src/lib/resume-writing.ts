// Preserve the whole sentence. Change person only for conventional résumé
// action verbs. Joint work, fragments and quoted language keep their subject.
export const actions = new Set((
  "achieved advised analyzed architected arranged assisted audited automated built carried coached collaborated collected completed coordinated created cut delivered designed developed documented drove established evaluated expanded facilitated founded grew handled helped implemented improved increased introduced launched led maintained managed mentored migrated monitored negotiated onboarded operated optimized organized oversaw owned partnered performed planned prepared processed produced provided raised ran reconciled reduced reported researched resolved reviewed saved scheduled scoped served shipped sold spearheaded supervised supported taught took trained tested tracked updated verified won worked wrote"
).split(" "));
const present = new Map([
  ["assists", "assist"], ["builds", "build"], ["coordinates", "coordinate"],
  ["maintains", "maintain"], ["manages", "manage"], ["prepares", "prepare"],
  ["supports", "support"], ["tracks", "track"], ["works", "work"],
  ["fabricate", "fabricate"], ["prepare", "prepare"], ["coordinate", "coordinate"],
  ["organize", "organize"], ["supervise", "supervise"], ["maintain", "maintain"],
]);

export function sentence(value: string) {
  const line = /[.!?]$/.test(value) ? value : value + ".";
  if (/^Responsible for [a-z]+\.$/i.test(line)) return line.replace(/^Responsible for /i, "I was responsible for ");
  // Limit ambiguous openings to recognisable actions. "Review board" or
  // "Filled positions report" may simply name a committee or a document.
  if (/^(?:Review (?:unfilled|open|incoming|pending|new) (?:appointments|requests|orders|cases)|Filled \d+ (?:canceled |cancelled |open )?(?:visits|appointments|shifts|vacancies))\b/i.test(line))
    return "I " + line[0].toLowerCase() + line.slice(1);
  const word = line.match(/^[A-Za-z]+(?=\s)/)?.[0]?.toLowerCase() ?? "";
  const verb = actions.has(word) ? word : present.get(word);
  return verb ? "I " + verb + line.slice(word.length) : line;
}

// Rebuild allowable edits from a complete, single source sentence each time.
// A generated candidate, saved diff or approval flag cannot authorize a claim.
const tasks: Record<string, string> = {
  scheduling: "Scheduled", training: "Trained", coordinating: "Coordinated",
  preparing: "Prepared", processing: "Processed", maintaining: "Maintained",
  writing: "Wrote", building: "Built", developing: "Developed", creating: "Created",
  updating: "Updated", managing: "Managed", handling: "Handled", tracking: "Tracked",
  providing: "Provided", reviewing: "Reviewed", organizing: "Organized",
  analyzing: "Analyzed", designing: "Designed", answering: "Answered",
  supporting: "Supported", testing: "Tested", assisting: "Assisted",
};

export function editLine(original: string): string {
  if (!original || original.length > 440 || /["“”<>]|\b(?:neither|no longer|not|never|didn['’]t|would|might|could|planned|expected|proposed|aspiring|pending|goal|if|without)\b/i.test(original)) return original;
  const text = original
    .replace(/\b(?:did|handled) a\s*lot of the (scheduling|billing|reporting|filing|ordering|training)\b/gi, "handled much of the $1")
    .replace(/\bresponsib(?:el|ile) for\b/gi, "responsible for")
    .replace(/^(?:I )?was in charge of /i, "Oversaw ")
    .replace(/^Responsible for (billing|scheduling|payroll|intake|inventory|bookkeeping|dispatch|reception|filing) and other duties as assigned\.?$/i, "Responsible for $1")
    .replace(/^(?:I )?(helped|assisted|supervised|managed|processed|coordinated|developed|built|supported|maintained|scheduled|trained|prepared|worked|handled|wrote|created|updated|ran|led|designed|organized|reduced|answered|improved|oversaw|tracked|tested)\s/i, (_, verb: string) =>
      verb[0].toUpperCase() + verb.slice(1).toLowerCase() + " ")
    .replace(/^Supervised (\d+) (?:people|employees|girls|guys|staff) at (?:the )?front desk\b/i, "Supervised $1 front desk staff")
    .replace(/, (no[- ]shows|wait times|errors|missed appointments|complaints) went from (\d+(?:\.\d+)?%?) to (\d+(?:\.\d+)?%?)(?= after |[.!]?$)/i,
      (whole, subject: string, from: string, to: string) => {
        if (from.endsWith("%") !== to.endsWith("%") || parseFloat(from) === parseFloat(to)) return whole;
        const name = subject.replace(/^no shows$/i, "no-shows");
        const direction = parseFloat(from) > parseFloat(to) ? "fell" : "rose";
        return ". " + name[0].toUpperCase() + name.slice(1) + " " + direction + " from " + from + " to " + to;
      })
    .replace(/\bafter I started texting people\b/gi, "after I began sending texts")
    .replace(/\bin order to\b/gi, "to")
    .replace(/\bon a daily basis\b/gi, "daily")
    .replace(/\bon a weekly basis\b/gi, "weekly");
  if (text === original) return original;
  return /[.!?]$/.test(text) ? text : text + ".";
}

// A writer can choose a tighter version where the applicant explicitly did
// the work. "Helped", "responsible for" and a team subject do not qualify.
export function writingOptions(original: string): string[] {
  const primary = editLine(original);
  const options = new Set([primary, original]);
  const did = original.match(/^(?:I )?(?:did the work of) ([a-z]+) (.+)$/i);
  if (did && !/[:;!?“”"]|\b(?:helped|assisted|attempted|testing|not|never|no|without|training|under|planned|could|would|partial|team|pending|tried|incomplete|unfinished|before|until|if|but|although|while|proposed|unsuccessful\w*|failed|\w+n['’]t)\b/i.test(did[2])) {
    const verb = tasks[did[1].toLowerCase()];
    if (typeof verb === "string") {
      const result = verb + " " + did[2];
      options.add(result.endsWith(".") ? result : result + ".");
    }
  }
  if (/^Oversaw /i.test(primary)) options.add(primary.replace(/^Oversaw /, "Was in charge of "));
  return [...options];
}

export function genericIntro(text: string) {
  return /^(?:i(?: am|['’]m) )?(?:a )?(?:hard[ -]?working(?: professional)?|hard worker|team player|motivated (?:professional|individual)|dedicated professional)(?: (?:looking for|seeking) (?:a |an )?(?:good fit|new opportunity|new challenge|challenging position))?[.!]?$/i.test(text);
}

export function roleIntro(role: { role: string; company: string }, bullet: string) {
  const label = [role.role, role.company].filter(Boolean).join(" at ");
  return label ? label + ". " + bullet : bullet;
}

// Save a choice, not a model-authored résumé. Revalidate against the exact
// current role, source text and allowed edits on every subsequent rendering.
export interface EditChoice { id: string; roleId: string; before: string; after: string }

export function acceptedEdits(
  roles: {id: string; bullets: string[]}[], proposals: unknown, replay = false
): EditChoice[] {
  if (!Array.isArray(proposals)) return [];
  const accepted = new Map<string, EditChoice>();
  for (const proposal of proposals.slice(0, 8)) {
    if (typeof proposal?.id !== "string" || typeof proposal.after !== "string") continue;
    const match = /^b(\d{1,3})\.(\d{1,3})$/.exec(proposal.id);
    if (!match || accepted.has(proposal.id)) continue;
    const role = roles[Number(match[1])];
    const before = role?.bullets[Number(match[2])];
    if (!before || before.length > 440 || !role.id ||
        (replay && (proposal.before !== before || proposal.roleId !== role.id))) continue;
    const after = writingOptions(before).find(line => line === proposal.after);
    if (after && after !== before) accepted.set(proposal.id, {id: proposal.id, roleId: role.id, before, after});
  }
  return [...accepted.values()];
}
