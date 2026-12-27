import { NextResponse } from "next/server";
import { readInput, authorizeRun, routeError } from "@/lib/rate-limit";
import { isText, validOptions, type RunOptions } from "@/lib/ai-input";
import { findDirectApplyLinks } from "@/lib/direct-apply";
import {
  titleCloseness,
  type DirectApplySearchResult,
} from "@/lib/direct-apply-utils";
import { fetchJobFromUrl } from "@/lib/jd-fetcher";
import { factsToFill, isMissingFact, type JobFacts } from "@/lib/job-facts";

export const maxDuration = 60;

/** Reads the postings with this title, only when the job lacks something they may have. */
async function factsFromPosting(
  job: JobFacts & { rawText: string },
  result: DirectApplySearchResult
): Promise<Partial<JobFacts>> {
  const best = result.bestMatch;
  if (!best || best.kind === "careers_page" || best.confidence === "low") return {};
  if (!isMissingFact(job.location) && !isMissingFact(job.salaryRange)) return {};
  const sameTitle = result.candidates
    .filter((c) => titleCloseness(best.title, c.title) === 1)
    .slice(0, 3);
  const read = await Promise.allSettled(
    sameTitle.map((c) => fetchJobFromUrl(c.url))
  );
  return factsToFill(
    job,
    read.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))
  );
}

export async function POST(request: Request) {
  try {
    const body = await readInput<RunOptions & {
      title?: string;
      company?: string;
      location?: string;
      salaryRange?: string;
      rawText?: string;
      existingUrl?: string;
    }>(request);
    if (!validOptions(body) ||
        !isText(body.title, 320) || !body.title.trim() ||
        !isText(body.company, 320) || !body.company.trim() ||
        (body.location !== undefined && !isText(body.location, 500)) ||
        (body.salaryRange !== undefined && !isText(body.salaryRange, 500)) ||
        (body.rawText !== undefined && typeof body.rawText !== "string") ||
        (body.existingUrl !== undefined && !isText(body.existingUrl, 4096))) {
      return NextResponse.json(
        { error: "Check the title, company and posting details for this job." },
        { status: 400 }
      );
    }
    const { provider, apiKey, model, quota } = await authorizeRun(request, body, "find-direct-link");
    const result = await findDirectApplyLinks({
      title: body.title.trim(),
      company: body.company.trim(),
      location: body.location,
      salaryRange: body.salaryRange,
      rawText: body.rawText,
      existingUrl: body.existingUrl,
      model,
      geminiApiKey: provider === "gemini" ? apiKey : undefined,
      openRouterApiKey: provider === "openrouter" ? apiKey : undefined,
    });

    const facts = await factsFromPosting(
      {
        location: body.location || "",
        salaryRange: body.salaryRange || "",
        rawText: body.rawText || "",
      },
      result
    );
    return NextResponse.json({ ...result, facts, quota });
  } catch (error) {
    return routeError(error);
  }
}
