import { NextResponse } from "next/server";
import { runCareerOpsEvaluationAndTailor } from "@/lib/ai-engine";
import { validOptions, validMaster, validJob, strings, type RunOptions } from "@/lib/ai-input";
import { readInput, authorizeRun, routeError } from "@/lib/rate-limit";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const body = await readInput<RunOptions & {
      scoreOnly?: boolean;
      masterResume?: unknown;
      liveBoardNotes?: unknown;
      job?: unknown;
    }>(request);

    if (!validOptions(body) || (body.scoreOnly!==undefined && typeof body.scoreOnly!=="boolean") || !validMaster(body.masterResume) || !validJob(body.job) ||
        (body.liveBoardNotes !== undefined && !strings(body.liveBoardNotes))) {
      return NextResponse.json(
        { error: "Check your master résumé, notes and job description before evaluating." },
        { status: 400 }
      );
    }
    const { provider, apiKey, model, quota, onUsage } = await authorizeRun(request, body, "evaluate");
    const result = await runCareerOpsEvaluationAndTailor({
      provider, apiKey, model, onUsage, scoreOnly:body.scoreOnly===true,
      masterResume: body.masterResume,
      liveBoardNotes: body.liveBoardNotes,
      job: body.job,
      reasoningEffort: body.reasoningEffort,
    });

    await onUsage?.settle();
    return NextResponse.json({ ...result, quota });
  } catch (error) {
    return routeError(error);
  }
}
