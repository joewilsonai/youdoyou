import { NextResponse } from "next/server";
import {
  fallbackParseInboxLocally,
  parseInboxWithAi,
  type WorkspaceMatchCandidate,
} from "@/lib/inbox-agent";
import { readInput, authorizeRun, routeError } from "@/lib/rate-limit";
import { isRecord, validOptions, type RunOptions } from "@/lib/ai-input";
import type { TrackerStatus } from "@/lib/types";

export const maxDuration = 60;

const MIN_RAW_TEXT_LEN = 15;
const MAX_RAW_TEXT_LEN = 30_000;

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

type IngestInboxBody = RunOptions & {
  rawText?: unknown;
  sourceHint?: unknown;
  senderMeta?: {
    name?: unknown;
    role?: unknown;
    linkedinUrl?: unknown;
    url?: unknown;
  };
  workspaces?: unknown;
};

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
    const body = await readInput<IngestInboxBody>(request);
    if (!validOptions(body) ||
        (body.workspaces !== undefined && !Array.isArray(body.workspaces)) ||
        (body.senderMeta !== undefined && !isRecord(body.senderMeta))) {
      return NextResponse.json({ error: "Check the message and job list." }, { status: 400 });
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

    const { provider, apiKey, model, quota, onUsage } = await authorizeRun(request, body, "ingest-inbox");
    try {
      const result = await parseInboxWithAi({
        rawText, sourceHint, senderMeta, workspaces, provider, apiKey, model, onUsage,
      });
      await onUsage?.settle();
      return NextResponse.json({
        ok: true,
        items: result.items,
        modelUsed: result.modelUsed,
        providerUsed: result.providerUsed,
        quota,
      });
    } catch {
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
        fallbackReason: "AI could not read this message. Check the extracted details before saving.",
        modelUsed: "local-deterministic",
        providerUsed: "local",
        quota,
      });
    }
  } catch (error) {
    return routeError(error);
  }
}
