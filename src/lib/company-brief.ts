import type { ApplicationWorkspace, MasterResume } from "./types";
import { extractCompanyTopics, type CompanyTopic } from "./company-topics";
import { navigationUrl } from "./direct-apply-utils";
import { fact } from "./resume-evidence";

const knownPages = new Map([
  ["amazon", "https://atoz.amazon/en-us/discover/leadership-principles"],
  ["netflix", "https://jobs.netflix.com/culture"],
  ["microsoft", "https://www.microsoft.com/en-us/about"],
  ["hubspot", "https://careers.hubspot.com/en/"],
  ["anthropic", "https://www.anthropic.com/careers"],
  ["openai", "https://openai.com/careers/"],
]);
export function suggestedCompanyPage(company: string) {
  return knownPages.get(company?.trim().toLowerCase()) ?? "";
}
export type CompanyPage = NonNullable<ApplicationWorkspace["companyPage"]>;

export function checkedPage(company: string, page?: CompanyPage) {
  if (!company || !page || page.company !== company || !Array.isArray(page.excerpts) ||
      typeof page.checkedAt !== "string" || !/^\d{4}-\d\d-\d\dT/.test(page.checkedAt) ||
      !Number.isFinite(Date.parse(page.checkedAt))) return;
  const url = navigationUrl(page.url);
  if (!url || url.search || url.hash) return;
  // Reclassify saved excerpts. Never trust a stored question, topic or score.
  const topics = extractCompanyTopics(page.excerpts.slice(0,3)
    .filter(line => typeof line === "string" && line.length <= 200).join("\n"));
  return topics.length ? { url, checkedAt: page.checkedAt, topics } : undefined;
}

export function companyBrief(workspace: Pick<ApplicationWorkspace,"job" | "companyPage">) {
  const page = checkedPage(workspace.job.company,workspace.companyPage);
  const posting = extractCompanyTopics(workspace.job.rawText);
  return { page, posting, topics: [...(page?.topics ?? []), ...posting.filter(p =>
    !page?.topics.some(t => t.topic === p.topic))].slice(0,3) };
}

// A shared word can suggest an example to discuss. It never proves a skill,
// increases a score, or adds any company text to an application.
export function relatedLine(line: string, topic: CompanyTopic) {
  const words = new Set(line.toLowerCase().match(/[a-z]+/g));
  return topic.terms.some(word => words.has(word));
}
export function companyExample(master: MasterResume, topics: CompanyTopic[]) {
  for (const topic of topics) {
    for (const role of master.experience) {
      const line = role.bullets.find(b => fact(b) && relatedLine(b, topic));
      if (line) return { topic, role, line };
    }
  }
}

// Only fixed local questions cross into coaching. No employer excerpts,
// URLs or candidate statements are included in this instruction.
export function companyCoaching(posting: string, page?: CompanyPage) {
  const item = checkedPage(page?.company ?? "", page)?.topics[0] ?? extractCompanyTopics(posting)[0];
  return item ? "The employer’s description is a starting point. Ask for a real example before suggesting any change. " + item.question : "";
}
