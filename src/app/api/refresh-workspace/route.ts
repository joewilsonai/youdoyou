import { NextResponse } from "next/server";
import { runIncrementalWorkspaceRefresh } from "@/lib/ai-engine";
import {
  consumeFreeQuota,
  extractClientIp,
  getFreeQuotaStatus,
  isUnlimitedQuotaUser,
  resolveHostedAiConfig,
} from "@/lib/rate-limit";
import type {
  ByokProvider,
  EvaluationReport,
  JobPosting,
  MasterResume,
  ReasoningEffort,
  TailoredResumeResult,
  WorkspaceRefreshScope,
} from "@/lib/types";

export const maxDuration = 300;

const VALID_EFFORTS = new Set<ReasoningEffort>(["minimal", "low", "medium", "high"]);

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      scope?: WorkspaceRefreshScope;
      masterResume?: MasterResume;
      liveBoardNotes?: string[];
      job?: JobPosting;
      existingEvaluation?: EvaluationReport;
      existingTailored?: TailoredResumeResult;
      userNote?: string;
      mode?: "free_hosted" | "byok";
      provider?: ByokProvider;
      model?: string;
      reasoningEffort?: ReasoningEffort;
    };

    const scope: WorkspaceRefreshScope =
      body.scope === "resume_only" ? "resume_only" : "delta_rescore";

    if (
      !body.masterResume ||
      !body.job ||
      !body.existingEvaluation ||
      !body.existingTailored
    ) {
      return NextResponse.json(
        {
          error:
            "Master Resume, job posting, existing evaluation, and existing tailored resume are required.",
        },
        { status: 400 }
      );
    }

    const ip = extractClientIp(request.headers);
    const unlimited = await isUnlimitedQuotaUser();
    const byokKey = request.headers.get("x-byok-key")?.trim() || "";
    const useByok = body.mode === "byok" || Boolean(byokKey);

    let provider: ByokProvider = "openrouter";
    let apiKey = "";
    let model = body.model?.trim() || undefined;

    if (useByok) {
      if (!byokKey) {
        return NextResponse.json(
          {
            error:
              "Add your API key in Account → AI Settings to run in Bring Your Own Key mode.",
          },
          { status: 400 }
        );
      }
      provider = body.provider || "openrouter";
      apiKey = byokKey;
    } else {
      const preCheck = getFreeQuotaStatus(ip, unlimited);
      if (!preCheck.allowed) {
        const check = consumeFreeQuota(ip, unlimited);
        return NextResponse.json(
          { error: check.reason, quota: check.status },
          { status: 429 }
        );
      }
      const hosted = resolveHostedAiConfig();
      if (!hosted) {
        return NextResponse.json(
          {
            error:
              "No hosted AI key configured on this server. Add your OpenRouter key in Account → AI Settings.",
          },
          { status: 503 }
        );
      }
      provider = hosted.provider;
      apiKey = hosted.apiKey;
      model = hosted.model;
    }

    const reasoningEffort =
      body.reasoningEffort && VALID_EFFORTS.has(body.reasoningEffort)
        ? body.reasoningEffort
        : undefined;

    const result = await runIncrementalWorkspaceRefresh({
      scope,
      provider,
      apiKey,
      model,
      masterResume: body.masterResume,
      liveBoardNotes: body.liveBoardNotes,
      job: body.job,
      existingEvaluation: body.existingEvaluation,
      existingTailored: body.existingTailored,
      userNote: body.userNote,
      reasoningEffort,
    });

    const quota = useByok
      ? getFreeQuotaStatus(ip, unlimited)
      : consumeFreeQuota(ip, unlimited).status;

    return NextResponse.json({
      ...result,
      quota,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Incremental refresh failed unexpectedly.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
