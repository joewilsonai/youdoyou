import { NextResponse } from "next/server";
import { buildMasterResumeWithAi } from "@/lib/ai-engine";
import {
  consumeFreeQuota,
  extractClientIp,
  getFreeQuotaStatus,
  isUnlimitedQuotaUser,
  resolveHostedAiConfig,
} from "@/lib/rate-limit";
import type { ByokProvider, MasterResume, ReasoningEffort } from "@/lib/types";

export const maxDuration = 300;

const VALID_REASONING_EFFORTS: ReasoningEffort[] = [
  "minimal",
  "low",
  "medium",
  "high",
];

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      rawResumeText?: string;
      existingMaster?: MasterResume;
      brainDumpNotes?: string[];
      interviewAnswers?: {
        proudestWin: string;
        hardestProblem: string;
        targetRoles: string;
        nonNegotiables: string;
      };
      mode?: "free_hosted" | "byok";
      provider?: ByokProvider;
      model?: string;
      reasoningEffort?: ReasoningEffort;
    };

    const rawLen = (body.rawResumeText || "").trim().length;
    const notesCount = (body.brainDumpNotes || []).filter((n) => n.trim().length > 0).length;
    if (rawLen < 40 && notesCount === 0) {
      return NextResponse.json(
        { error: "Add at least one Brain Dump note or paste a resume/LinkedIn snippet (40+ characters)." },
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
          { error: "Add your API key in Account → AI Settings to run in Bring Your Own Key mode." },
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
          { error: "No hosted AI key configured on this server. Add your OpenRouter key in Account → AI Settings." },
          { status: 503 }
        );
      }
      provider = hosted.provider;
      apiKey = hosted.apiKey;
      model = hosted.model;
    }

    const reasoningEffort =
      body.reasoningEffort &&
      VALID_REASONING_EFFORTS.includes(body.reasoningEffort)
        ? body.reasoningEffort
        : undefined;

    const result = await buildMasterResumeWithAi({
      provider,
      apiKey,
      model,
      rawResumeText: body.rawResumeText || "",
      existingMaster: body.existingMaster,
      brainDumpNotes: body.brainDumpNotes,
      reasoningEffort,
      interviewAnswers: body.interviewAnswers || {
        proudestWin: "",
        hardestProblem: "",
        targetRoles: "",
        nonNegotiables: "",
      },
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
      err instanceof Error ? err.message : "Master Resume extraction failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
