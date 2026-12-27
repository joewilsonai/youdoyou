import { NextResponse } from "next/server";
import {
  fallbackParseInboxLocally,
  parseInboxWithAi,
  type WorkspaceMatchCandidate,
} from "@/lib/inbox-agent";
import {
  consumeFreeQuota,
  DEFAULT_OPENROUTER_FAST_MODEL,
  extractClientIp,
  getFreeQuotaStatus,
  isUnlimitedQuotaUser,
  resolveHostedAiConfig,
} from "@/lib/rate-limit";
import type { ByokProvider, TrackerStatus } from "@/lib/types";

export const maxDuration = 60;

const MIN_RAW_TEXT_LEN = 15;
const MAX_RAW_TEXT_LEN = 30_000;

const VALID_PROVIDERS = new Set<ByokProvider>([
  "openrouter",
  "anthropic",
  "openai",
  "gemini",
]);

const VALID_STATUSES = new Set<TrackerStatus>([
  "evaluated",
  "shortlisted",
  "applied",
  "interviewing",
  "offer",
  "rejected",
  "no_answer",
  "skipped",
]);

interface IngestInboxBody {
  rawText?: unknown;
  sourceHint?: unknown;
  senderMeta?: {
    name?: unknown;
    role?: unknown;
    linkedinUrl?: unknown;
    url?: unknown;
  };
  workspaces?: unknown;
  mode?: "free_hosted" | "byok" | "demo";
  provider?: unknown;
  model?: unknown;
}

function sanitizeWorkspaces(raw: unknown): WorkspaceMatchCandidate[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkspaceMatchCandidate[] = [];
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const company = typeof rec.company === "string" ? rec.company.trim() : "";
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    const rawStatus =
      typeof rec.trackerStatus === "string"
        ? (rec.trackerStatus.trim() as TrackerStatus)
        : "evaluated";
    const trackerStatus: TrackerStatus = VALID_STATUSES.has(rawStatus)
      ? rawStatus
      : "evaluated";
    if (id && company) {
      out.push({ id, company, title, trackerStatus });
    }
  }
  return out;
}

function sanitizeOptionalString(value: unknown, maxLen = 400): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

export async function POST(request: Request) {
  try {
    let body: IngestInboxBody;
    try {
      body = (await request.json()) as IngestInboxBody;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const rawTextInput =
      typeof body.rawText === "string" ? body.rawText.trim() : "";
    if (rawTextInput.length < MIN_RAW_TEXT_LEN) {
      return NextResponse.json(
        {
          error: `Paste at least ${MIN_RAW_TEXT_LEN} characters of an email, LinkedIn DM, or job alert to scan.`,
        },
        { status: 400 }
      );
    }

    const rawText = rawTextInput.slice(0, MAX_RAW_TEXT_LEN);
    const sourceHint = sanitizeOptionalString(body.sourceHint, 60);
    const senderMeta =
      body.senderMeta && typeof body.senderMeta === "object"
        ? {
            name: sanitizeOptionalString(body.senderMeta.name, 140),
            role: sanitizeOptionalString(body.senderMeta.role, 160),
            linkedinUrl: sanitizeOptionalString(body.senderMeta.linkedinUrl, 300),
            url: sanitizeOptionalString(body.senderMeta.url, 500),
          }
        : undefined;
    const workspaces = sanitizeWorkspaces(body.workspaces);

    const ip = extractClientIp(request.headers);
    const unlimited = await isUnlimitedQuotaUser();
    const byokKey = request.headers.get("x-byok-key")?.trim() || "";
    const useByok = body.mode === "byok" || Boolean(byokKey);

    const runLocalFallback = (
      quota: ReturnType<typeof getFreeQuotaStatus>,
      fallbackReason?: string
    ) => {
      const items = fallbackParseInboxLocally(rawText, workspaces, {
        sourceHint,
        senderName: senderMeta?.name,
        senderRole: senderMeta?.role,
        senderLinkedinUrl: senderMeta?.linkedinUrl,
        url: senderMeta?.url,
      });
      return NextResponse.json({
        ok: true,
        items,
        usedFallback: true,
        ...(fallbackReason ? { fallbackReason } : {}),
        modelUsed: "local-deterministic",
        providerUsed: "local",
        quota,
      });
    };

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

      const requestedProvider =
        typeof body.provider === "string" &&
        VALID_PROVIDERS.has(body.provider as ByokProvider)
          ? (body.provider as ByokProvider)
          : "openrouter";
      const model = sanitizeOptionalString(body.model, 120);
      const quota = getFreeQuotaStatus(ip, unlimited);

      try {
        const result = await parseInboxWithAi({
          rawText,
          sourceHint,
          senderMeta,
          workspaces,
          provider: requestedProvider,
          apiKey: byokKey,
          model,
        });
        return NextResponse.json({
          ok: true,
          items: result.items,
          modelUsed: result.modelUsed,
          providerUsed: result.providerUsed,
          quota,
        });
      } catch (err) {
        const fallbackReason =
          err instanceof Error
            ? err.message
            : "BYOK AI request failed; parsed locally.";
        return runLocalFallback(quota, fallbackReason);
      }
    }

    // Hosted AI path with graceful local fallback if no hosted key or quota exhausted
    const hosted = resolveHostedAiConfig();
    const preCheck = getFreeQuotaStatus(ip, unlimited);

    if (!hosted) {
      return runLocalFallback(
        preCheck,
        "No hosted AI key configured on this server; parsed with local deterministic inbox engine."
      );
    }

    if (!preCheck.allowed) {
      return runLocalFallback(
        preCheck,
        "Daily hosted AI quota reached; parsed with local deterministic inbox engine."
      );
    }

    const hostedModel =
      hosted.provider === "openrouter"
        ? DEFAULT_OPENROUTER_FAST_MODEL
        : hosted.model;

    try {
      const result = await parseInboxWithAi({
        rawText,
        sourceHint,
        senderMeta,
        workspaces,
        provider: hosted.provider,
        apiKey: hosted.apiKey,
        model: hostedModel,
      });

      const quota = consumeFreeQuota(ip, unlimited).status;

      return NextResponse.json({
        ok: true,
        items: result.items,
        modelUsed: result.modelUsed,
        providerUsed: result.providerUsed,
        quota,
      });
    } catch (err) {
      const fallbackReason =
        err instanceof Error
          ? err.message
          : "Hosted AI parser unavailable; parsed locally.";
      return runLocalFallback(preCheck, fallbackReason);
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to ingest inbox message.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
