import { NextResponse } from "next/server";
import { runCareerOpsEvaluationAndTailor } from "@/lib/ai-engine";
import {
  consumeFreeQuota,
  extractClientIp,
  getFreeQuotaStatus,
} from "@/lib/rate-limit";
import type { ByokProvider, JobPosting, MasterResume } from "@/lib/types";

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      masterResume?: MasterResume;
      liveBoardNotes?: string[];
      job?: JobPosting;
      mode?: "free_hosted" | "byok";
      provider?: ByokProvider;
      model?: string;
    };

    if (!body.masterResume || !body.job || !body.job.rawText?.trim()) {
      return NextResponse.json(
        { error: "Master Resume and job description text are required." },
        { status: 400 }
      );
    }

    const ip = extractClientIp(request.headers);
    const byokKey = request.headers.get("x-byok-key")?.trim() || "";
    const useByok = body.mode === "byok" || Boolean(byokKey);

    let provider: ByokProvider = "gemini";
    let apiKey = "";
    let model = body.model?.trim() || undefined;

    if (useByok) {
      if (!byokKey) {
        return NextResponse.json(
          { error: "Add your API key in Settings to run in Bring Your Own Key mode." },
          { status: 400 }
        );
      }
      provider = body.provider || "anthropic";
      apiKey = byokKey;
    } else {
      const check = consumeFreeQuota(ip);
      if (!check.ok) {
        return NextResponse.json(
          { error: check.reason, quota: check.status },
          { status: 429 }
        );
      }
      provider = "gemini";
      apiKey = process.env.GEMINI_API_KEY || "";
      model = "gemini-2.5-flash";
    }

    const result = await runCareerOpsEvaluationAndTailor({
      provider,
      apiKey,
      model,
      masterResume: body.masterResume,
      liveBoardNotes: body.liveBoardNotes,
      job: body.job,
    });

    return NextResponse.json({
      ...result,
      quota: getFreeQuotaStatus(ip),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Evaluation failed unexpectedly.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
