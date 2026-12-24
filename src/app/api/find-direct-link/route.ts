import { NextResponse } from "next/server";
import { findDirectApplyLinks } from "@/lib/direct-apply";

export const maxDuration = 45;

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

    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Could not search for a direct company apply link.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
