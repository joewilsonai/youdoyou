import { NextResponse } from "next/server";
import { buildMasterResumeWithAi } from "@/lib/ai-engine";
import {
  consumeFreeQuota,
  extractClientIp,
  getFreeQuotaStatus,
} from "@/lib/rate-limit";
import type { ByokProvider, MasterResume } from "@/lib/types";

export const maxDuration = 60;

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

    const result = await buildMasterResumeWithAi({
      provider,
      apiKey,
      model,
      rawResumeText: body.rawResumeText || "",
      existingMaster: body.existingMaster,
      brainDumpNotes: body.brainDumpNotes,
      interviewAnswers: body.interviewAnswers || {
        proudestWin: "",
        hardestProblem: "",
        targetRoles: "",
        nonNegotiables: "",
      },
    });

    return NextResponse.json({
      ...result,
      quota: getFreeQuotaStatus(ip),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Master Resume extraction failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
