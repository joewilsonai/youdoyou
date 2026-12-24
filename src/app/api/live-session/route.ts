import { NextResponse } from "next/server";
import {
  consumeFreeQuota,
  extractClientIp,
  getFreeQuotaStatus,
} from "@/lib/rate-limit";

export const maxDuration = 30;

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      rawResumeText?: string;
      activeScreenLabel?: string;
      activeScreenContext?: string;
      mode?: "free_hosted" | "byok";
      voice?: string;
    };

    const ip = extractClientIp(request.headers);
    const byokKey = request.headers.get("x-byok-key")?.trim() || "";
    const useByok = body.mode === "byok" && Boolean(byokKey);

    let apiKey = "";
    if (useByok) {
      apiKey = byokKey;
    } else {
      const check = consumeFreeQuota(ip);
      if (!check.ok) {
        return NextResponse.json(
          { error: check.reason, quota: check.status },
          { status: 429 }
        );
      }
      apiKey = process.env.GEMINI_API_KEY || "";
    }

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "Gemini API key is required for Gemini Live voice sessions. Add your Gemini key in Privacy & AI Settings.",
        },
        { status: 400 }
      );
    }

    const resumeSnippet = (body.rawResumeText || "").trim().slice(0, 5500);
    const screenLabel = (body.activeScreenLabel || "YouDoYouCanvas").trim();
    const screenContext = (body.activeScreenContext || "").trim().slice(0, 4000);

    const systemInstruction = `You are the YouDoYou Live Strategist — a warm, sharp, no-nonsense career partner floating alongside the candidate's live screen inside YouDoYou.

YOU CAN SEE WHAT THE USER IS LOOKING AT RIGHT NOW:
Active screen: ${screenLabel}
${screenContext ? `Screen details:\n---\n${screenContext}\n---` : ""}

STYLE & RULES:
- Keep every spoken turn concise, warm, and direct (2-3 crisp sentences max).
- You can help in two modes naturally depending on what they ask or what screen they are on:
  1. IMPACT INTERVIEW (when on YouDoYouCanvas or building their Master Resume): ask one focused question at a time to uncover real measurable wins (scale, dollars, time saved, hardest problems solved, target roles, dealbreakers) to pin onto YouDoYouCanvas.
  2. LIVE ON-SCREEN HELP (when viewing a Job Fit Scorecard, Honest Resume Diff, ATS PDF, or Interview Prep): coach them live on the exact role, gaps, bullets, or STAR stories on their screen right now.
- NEVER invent numbers or tell them to fabricate skills.
- When they share a real win or finish an interview beat, remind them they can click "Pin to YouDoYouCanvas" anytime to save their spoken takeaways straight onto their canvas.

${
  resumeSnippet
    ? `Candidate's current Master Resume & YouDoYouCanvas notes:\n---\n${resumeSnippet}\n---`
    : "The candidate is starting from a fresh blank slate — greet them warmly and ask what kind of roles they are targeting and what their proudest measurable win was."
}`;

    const voice = body.voice || "Fola";

    const createRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "gemini-live-1",
          store: false,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: "minimal",
            speech_config: [{ voice, language: "en-US" }],
          },
        }),
      }
    );

    if (!createRes.ok) {
      const errText = await createRes.text();
      return NextResponse.json(
        {
          error: `Could not start Gemini Live session (${createRes.status}): ${errText.slice(
            0,
            240
          )}`,
        },
        { status: 502 }
      );
    }

    const interaction = (await createRes.json()) as { id?: string };
    if (!interaction.id) {
      return NextResponse.json(
        { error: "Gemini Live did not return an interaction id." },
        { status: 502 }
      );
    }

    const tokenRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(
        interaction.id
      )}/auth_tokens?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }
    );

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      return NextResponse.json(
        {
          error: `Could not mint Gemini Live ephemeral token (${tokenRes.status}): ${errText.slice(
            0,
            240
          )}`,
        },
        { status: 502 }
      );
    }

    const tokenData = (await tokenRes.json()) as {
      auth_token?: string;
      expires_at?: string;
    };

    if (!tokenData.auth_token) {
      return NextResponse.json(
        { error: "Gemini Live did not return an ephemeral auth_token." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      interactionId: interaction.id,
      authToken: tokenData.auth_token,
      expiresAt: tokenData.expires_at,
      model: "gemini-live-1",
      voice,
      quota: getFreeQuotaStatus(ip),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to initialize voice session.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
