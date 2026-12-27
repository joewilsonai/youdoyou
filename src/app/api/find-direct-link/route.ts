import { NextResponse } from "next/server";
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
    const body = (await request.json().catch(() => ({}))) as {
      title?: string;
      company?: string;
      location?: string;
      salaryRange?: string;
      rawText?: string;
      existingUrl?: string;
    };

    const title = (body.title || "").trim();
    const company = (body.company || "").trim();

    if (!title || !company) {
      return NextResponse.json(
        { error: "Job title and company name are required to search for a direct apply link." },
        { status: 400 }
      );
    }

    const byokGemini = request.headers.get("x-gemini-key")?.trim() || "";
    const byokOpenRouter = request.headers.get("x-openrouter-key")?.trim() || "";

    const result = await findDirectApplyLinks({
      title,
      company,
      location: body.location,
      salaryRange: body.salaryRange,
      rawText: body.rawText,
      existingUrl: body.existingUrl,
      geminiApiKey: byokGemini || process.env.GEMINI_API_KEY || "",
      openRouterApiKey: byokOpenRouter || process.env.OPENROUTER_API_KEY || "",
    });

    const facts = await factsFromPosting(
      {
        location: body.location || "",
        salaryRange: body.salaryRange || "",
        rawText: body.rawText || "",
      },
      result
    );
    return NextResponse.json({ ...result, facts });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Could not search for a direct company apply link.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
