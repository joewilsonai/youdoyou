import { importLines } from "@/lib/resume-import";
import { NextResponse } from "next/server";
import { buildMasterResumeWithAi } from "@/lib/ai-engine";
import { isRecord, isText, strings, validMaster, validOptions, type RunOptions } from "@/lib/ai-input";
import { readInput, localRun, authorizeRun, routeError } from "@/lib/rate-limit";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const body = await readInput<RunOptions & {
      rawResumeText?: unknown;
      existingMaster?: unknown;
      brainDumpNotes?: unknown;
      interviewAnswers?: unknown;
    }>(request);
    if (!validOptions(body) ||
        (body.rawResumeText !== undefined && typeof body.rawResumeText !== "string") ||
        (body.existingMaster !== undefined && !validMaster(body.existingMaster)) ||
        (body.brainDumpNotes !== undefined && !strings(body.brainDumpNotes)) ||
        (body.interviewAnswers !== undefined && !isRecord(body.interviewAnswers))) {
      return NextResponse.json({ error: "Check your résumé and notes." }, { status: 400 });
    }
    const rawResumeText = body.rawResumeText ?? "";
    if (rawResumeText.trim().length < 40 && !body.brainDumpNotes?.some(note => note.trim())) {
      return NextResponse.json(
        { error: "Add at least one Brain Dump note or paste 40 or more characters from your résumé." },
        { status: 400 }
      );
    }
    const interviewAnswers = {
      proudestWin: "", hardestProblem: "", targetRoles: "", nonNegotiables: "",
    };
    for (const key of Object.keys(interviewAnswers) as (keyof typeof interviewAnswers)[]) {
      const answer = body.interviewAnswers?.[key];
      if (answer === undefined) continue;
      if (!isText(answer, 8_000)) {
        return NextResponse.json({ error: "Check your interview answers." }, { status: 400 });
      }
      interviewAnswers[key] = answer;
    }
    const { provider, apiKey, model, quota, onUsage } = !importLines(rawResumeText).length ? await localRun(request) : await authorizeRun(request, body, "master-resume");
    const result = await buildMasterResumeWithAi({
      provider, apiKey, model, onUsage, rawResumeText, interviewAnswers,
      existingMaster: body.existingMaster,
      brainDumpNotes: body.brainDumpNotes,
      reasoningEffort: body.reasoningEffort,
    });
    await onUsage?.settle();
    return NextResponse.json({ ...result, quota });
  } catch (error) {
    return routeError(error);
  }
}
