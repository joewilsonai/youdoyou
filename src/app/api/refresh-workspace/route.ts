import { NextResponse } from "next/server";
import { runIncrementalWorkspaceRefresh } from "@/lib/ai-engine";
import {
  isText, strings, validOptions, validMaster, validJob, validEvaluation, validTailored,
  type RunOptions,
} from "@/lib/ai-input";
import { readInput, localRun, authorizeRun, routeError } from "@/lib/rate-limit";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const body = await readInput<RunOptions & {
      scope?: unknown;
      scoreOnly?: boolean;
      masterResume?: unknown;
      liveBoardNotes?: unknown;
      job?: unknown;
      existingEvaluation?: unknown;
      existingTailored?: unknown;
      userNote?: unknown;
    }>(request);
    if (!validOptions(body) || !validMaster(body.masterResume) || !validJob(body.job) ||
        !validEvaluation(body.existingEvaluation) || !validTailored(body.existingTailored) ||
        (body.liveBoardNotes !== undefined && !strings(body.liveBoardNotes)) ||
        (body.userNote !== undefined && !isText(body.userNote, 8_000)) ||
        (body.scope !== undefined && body.scope !== "resume_only" && body.scope !== "delta_rescore")) {
      return NextResponse.json(
        { error: "Check the résumé, job posting, prior scorecard and previous draft before refreshing." },
        { status: 400 }
      );
    }
    const { provider, apiKey, model, quota, onUsage } = body.scope==="resume_only" ? await localRun(request) : await authorizeRun(request, body, "refresh-workspace");
    const result = await runIncrementalWorkspaceRefresh({
      scope: body.scope ?? "delta_rescore",
      scoreOnly:body.scoreOnly===true && body.scope!=="resume_only",
      provider, apiKey, model, onUsage,
      masterResume: body.masterResume,
      liveBoardNotes: body.liveBoardNotes,
      job: body.job,
      existingEvaluation: body.existingEvaluation,
      existingTailored: body.existingTailored,
      userNote: body.userNote,
      reasoningEffort: body.reasoningEffort,
    });

    await onUsage?.settle();
    return NextResponse.json({ ...result, quota });
  } catch (error) {
    return routeError(error);
  }
}
