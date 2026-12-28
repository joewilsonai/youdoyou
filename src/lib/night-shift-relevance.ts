// Match work objects to responsibilities, not applicants to a profession.
// Each pair is directional. E.g. a stock discrepancy may support inventory
// control without proving that the applicant managed a store or its payroll.
type Match = readonly [requirement: RegExp, evidence: RegExp];
const softwareWork: Match = [/\b(?:software|developer|coding|programming|devops|infrastructure|api|engineering tools|data engineer)/i,
    /\b(?:tickets?|software|source code|tests?|logging|structured log|api|programming|onboarding|engineer|coding|bug|deploy|script|cli|command.line|platform|pull request|build pipeline|docker|git|postgres|database|debug|python|javascript|java|typescript|development environment)/i];
const relationships: Match[] = [
  [/\b(?:calendar|scheduling|spreadsheets?|administrative|microsoft office|google suite|client service)/i,
    /\b(?:google sheets|outlook|excel|calendar)\b/i],
  [/\b(?:supply chain|logistics|shipment|freight|carrier|delivery|distribution|warehouse)/i,
    /\b(?:supply|dispatch|delivery|deliveries|freight|shipment|carrier|route|routing|tender|resupply|manifest|parts shortage|materiel|logstat|loading dock|waybill|distribution)/i],
  [/\b(?:procurement|purchasing|sourcing|vendor|supplier|contract)/i,
    /\b(?:contract|tender|negotiat|bid|supplier|supplier terms|vendor|purchase order|purchase request|purchasing)/i],
  [/\b(?:inventory|stock|warehouse|retail|merchandise)/i,
    /\b(?:inventory|stock|shelf|shelves|shrinkage|receiving|reorder|merchandise|restock|cycle count|item code|order fulfill)/i],
  [/\b(?:retail|customer service|customer experience|after.sales|customer support)/i,
    /\b(?:customer|cashier|returns|exchange|checkout|shopper|register|sales floor|payment dispute|warranty|pos\b|point of sale|after.sales|pick(?:ing)? up|order pickup|product care|product instruct|service counter)/i],
  [/\b(?:calls?|call center|contact center|telephony|service desk|phone support)\b/i,
    /\b(?:inbound|outbound|call volume|calls?|phone|service level|sla|telephony|switchboard|routing|queue|support desk|agent training)\b/i],
  [/\b(?:customer|patient|client|public|family).{0,35}\b(?:communicat|schedul|appoint|outreach|support|call|coordinat|service)/i,
    /\b(?:bilingual|multilingual|(?:multiple|both|two|three) languages|interpret|appointments?|reminder|translations?|customer|patient|client|family meeting|introductio|follow.up)/i],
  [/\b(?:staffing|supervis|shift|workforce|staff coverage|scheduling|people operations|management|leadership|manager)/i,
    /\b(?:staffing|schedule|scheduling|overtime|shift|staff coverage|team of \d+|supervis(?:e|ed|ing)\b|timecard|roster|labor|headcount|time sheet)/i],
  [/\b(?:payroll|timekeep|human resources|compensation|benefits)/i,
    /\b(?:payroll|paycheck|overtime|benefits?|wages?|timecards?|timesheets?|compensation|paid leave)/i],
  [/\b(?:coach|mento|train|orient|onboard|guide junior|teach|educat)/i,
    /\b(?:new hires?|apprentice|trainee|orientation|onboarding|workbook|curriculum|teaching|instructional|student|lesson|trainee|classroom|coaching session|training program)/i],
  [/\b(?:interview|schedul|coordinat|screen|outreach|recruit|client service|appointment)/i,
    /\b(?:appointment|interview|calendar|schedule|scheduling|time zone|introductions?|prospects?|screened|follow.up|panelist|speaker|recruit|calendar invitations?)/i],
  [/\b(?:research|insight|qualitative|quantitative|market analysis)/i,
    /\b(?:research|findings|survey|interview|conference|audience|publication|published|sample design|literature review|market data)/i],
  [/\b(?:clinical|nurs|hospital|patient|icu|rn|healthcare|intensive care)\b/i,
    /\b(?:nurs|clinical|medicat|bedside|therap|care plan|home care|patient|icu|pharmac|respiratory|wound|transfer summar|triage|family meeting|diagnos|ventilat|caregiver|discharge|teach.back|admissions?|bls\b|attending\b|charting|prescri)/i],
  [/\b(?:weld|fabricat|machin|assembl|metalwork|maintenance|manufactur)/i,
    /\b(?:fabricat|weld|metal|steel|aluminum|rigging|abrasive|jig|assembly|machin(?:ing|ist|e tools?)|duct|workpiece|wiring|tooling|blueprint|drawing|cutting|manufactur|inspection|calibrat|hatch|shop floor|machinist|labor variance)/i],
  [/\b(?:ship|marine|maritime|naval|offshore|shipyard)\b/i,
    /\b(?:ship|vessel|hatch|rigging|deck|marine|naval|offshore|harbor|shipyard)/i],
  [/\b(?:financ|fp&a|budget|accounting|controller|cash flow|cost|capital|investment)/i,
    /\b(?:financ|budget|fp&a|profit|revenue|accounting|operating review|overhead|gross margin|margin|invest|cost|forecast|variance|audit|ledger|balance sheet|labor rate|cfo\b|sap\b|capital|depreciat|receivable|accrual|cash flow|treasury|p&l|lease)/i],
  [/\b(?:report|data anal|analytic|business intelligence|dashboards?|excel)/i,
    /\b(?:dashboards?|excel|pivot table|google sheets|outlook|statistical|sql|data model|data quality|reporting|trend analysis|forecast|analytics|tableau)/i],
  softwareWork,
  [/\b(?:security|compliance|privacy|audit|controls?|safeguard)/i,
    /\b(?:audit|consent|authentication|access control|privacy|permissions?|vulnerabilit|security|session|role checks?|fraud|risk assessment|remediation)/i],
  [/\b(?:safety|safe work|clean|hygiene|sanitation)/i,
    /\b(?:cleaning|hygiene|contaminat|inspection|protective equipment|steriliz|sanitiz|hazard|incident|safety|ppe|near miss|injury)/i],
  [/\b(?:marketing|growth|brand|campaign|advertising)/i,
    /\b(?:ad spend|brand|campaign|lead generation|conversion|retention|paid search|earned media|click.through|engagement|market research)/i],
  [/\b(?:sales|account executive|business development|partnership)/i,
    /\b(?:sales|renewals?|lead generation|prospect|qualified lead|close rate|forecast|revenue|pipeline|contract negotiation|quota|partners?)/i],
];
const weak = new Set("office staff assistant training improve support client develop assist management project manage team job lead time employee new service includ perform learn general staff plan business maintain report check provide help creat review issu basic system track guid program tools skills us employe employ compani company corporat includ profession advertis".split(" "));

export const interfaceWork = /\b(?:interfaces?|front[- ]?end|back[- ]?end|web apps?|web applications?)\b/i;

// Negative evidence only for a terse duty with a clear, different work
// object. An unknown topic or an ambiguous connection is not a conflict.
export function distinctDutyObjects(requirement: string, quote: string) {
  const wanted = relationships.filter(([need]) => need.test(requirement));
  // Infer the software context only when no known duty already explains
  // the wording (for example, business development belongs to sales).
  if (!wanted.length && (interfaceWork.test(requirement) || /^\S+ development\b/i.test(requirement))) {
    wanted.push(softwareWork);
  }
  const shown = relationships.filter(([,work]) => work.test(quote));
  return wanted.length === 1 && shown.length === 1 && wanted[0] !== shown[0] &&
    !wanted[0][0].test(quote) && !shown[0][1].test(requirement);
}

export function dutyMatch(requirements: string, terms: Set<string>) {
  const description = requirements.toLowerCase();
  const relevant = relationships.filter(([requirement]) => requirement.test(requirements));
  return (text: string, tokens: Set<string>) => {
    const groups = relevant.flatMap(([,evidence],i) => evidence.test(text) ? [i] : []);
    const matches = [...tokens].filter(word=>terms.has(word) && !weak.has(word));
    const adjacent = matches.some((word,i)=>i>0 && description.includes(matches[i-1]+" "+word));
    const concrete = /\b(?:\d+[,.]?\d*|[a-z]{2,}ed|built|found|made|wrote|led|ran|taught|set up|kept|grew|cut)\b/i.test(text);
    // Maintenance or translation needs a shared object. General phrases
    // such as "manufacturing" and "employee" cover too many unrelated duties.
    const needsObject=/^(?:maintain(?:ed)?|repair(?:ed)?|translat(?:e|ed)|fix(?:ed)?)\b/i.test(text);
    const namedObject=matches.some(w=>!/^(?:maintain|repair|translat|fix|employ|offic|provid|work|team|company)/.test(w));
    const supported = needsObject&&!namedObject ? false : groups.length > 0 || matches.length >= 2 || (matches.length===1 && tokens.size === 1);
    return {
      supported,groups,
      score: (concrete ? 2 : 0) + (adjacent ? 2 : 0) + Math.min(groups.length,3)*2 + Math.min(matches.length,8),
    };
  };
}
