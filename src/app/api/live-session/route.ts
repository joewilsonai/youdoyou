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
            "Gemini API key is required for Gemini Live voice interviews. Add your Gemini key in Settings or enable server GEMINI_API_KEY.",
        },
        { status: 400 }
      );
    }

    const resumeSnippet = (body.rawResumeText || "").trim().slice(0, 6000);
    const systemInstruction = `You are the YouDoYou Impact Interviewer — a warm, sharp, no-nonsense career strategist conducting a brisk 3-to-4-minute voice interview to build the candidate's verified Master Resume.

STYLE & RULES:
- Speak naturally, warmly, and concisely (2-3 sentences per turn max). Never sound robotic or give long speeches.
- Ask ONE focused question at a time, listen carefully, and follow up briefly to extract real, concrete proof (numbers, team size, revenue impact, time saved, scale, scope).
- NEVER invent numbers or tell them to exaggerate. Your whole job is uncovering the real accomplishments they forgot to put on their resume.
- Cover 4 beats in natural order:
  1. Proudest measurable win (pull out exact scale, dollars, or time saved).
  2. Hardest technical, operational, or leadership problem they untangled.
  3. Target roles and level they actually want next.
  4. Dealbreakers (location/remote, comp floor, red flags they refuse to tolerate).
- Once you have solid answers across all 4 beats, give a crisp 2-sentence recap and tell them to click "Finish & Build Master Resume" so YouDoYou turns the conversation into their verified Master Resume.

${
  resumeSnippet
    ? `The candidate already pasted this rough resume context — reference specifics from it rather than asking basics they already shared:\n---\n${resumeSnippet}\n---`
    : "The candidate has not pasted a resume yet — start by warmly greeting them and asking what role they have been doing most recently and what their proudest measurable win was."
}`;

    const voice = body.voice || "Fola";

    // Step 1: Create Gemini Live v1beta interaction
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

    // Step 2: Mint interaction-scoped ephemeral auth_token (never expose API key to browser)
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
