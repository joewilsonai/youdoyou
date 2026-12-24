import { createSupabaseServerClient } from "./supabase/server";
import type { ByokProvider } from "./types";

interface RateBucket {
  day: string;
  count: number;
}

const ipBuckets = new Map<string, RateBucket>();
let globalBucket: RateBucket = { day: "", count: 0 };

const MAX_FREE_PER_IP_PER_DAY = Number(process.env.FREE_RUNS_PER_IP_DAY || 15);
const MAX_GLOBAL_PER_DAY = Number(process.env.FREE_RUNS_GLOBAL_DAY || 250);

export const DEFAULT_OPENROUTER_MODEL =
  process.env.OPENROUTER_MODEL?.trim() || "google/gemini-4-neon";

export const DEFAULT_OPENROUTER_FAST_MODEL =
  process.env.OPENROUTER_FAST_MODEL?.trim() || "google/gemini-helium";

export async function isUnlimitedQuotaUser(): Promise<boolean> {
  const raw = process.env.UNLIMITED_QUOTA_EMAILS?.trim();
  if (!raw) return false;
  const allowlist = new Set(
    raw
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
  if (allowlist.size === 0) return false;
  try {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    const email = data.user?.email?.trim().toLowerCase();
    return Boolean(email && allowlist.has(email));
  } catch {
    return false;
  }
}

export function resolveHostedAiConfig(): {
  provider: ByokProvider;
  apiKey: string;
  model: string;
} | null {
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    return {
      provider: "openrouter",
      apiKey: openRouterKey,
      model: DEFAULT_OPENROUTER_MODEL,
    };
  }
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return {
      provider: "gemini",
      apiKey: geminiKey,
      model: "gemini-2.5-flash",
    };
  }
  return null;
}

function currentUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || "local-visitor";
}

export function getFreeQuotaStatus(
  ip: string,
  unlimited = false
): {
  hostedKeyAvailable: boolean;
  hostedProvider: ByokProvider | null;
  ipLimit: number;
  ipUsed: number;
  ipRemaining: number;
  globalLimit: number;
  globalUsed: number;
  globalRemaining: number;
  allowed: boolean;
  unlimited: boolean;
} {
  const today = currentUtcDay();
  const hosted = resolveHostedAiConfig();
  const hostedKeyAvailable = Boolean(hosted);

  if (unlimited) {
    return {
      hostedKeyAvailable,
      hostedProvider: hosted?.provider || null,
      ipLimit: 9999,
      ipUsed: 0,
      ipRemaining: 9999,
      globalLimit: 9999,
      globalUsed: 0,
      globalRemaining: 9999,
      allowed: hostedKeyAvailable,
      unlimited: true,
    };
  }

  if (globalBucket.day !== today) {
    globalBucket = { day: today, count: 0 };
    ipBuckets.clear();
  }

  const existing = ipBuckets.get(ip);
  const ipUsed = existing && existing.day === today ? existing.count : 0;
  const ipRemaining = Math.max(0, MAX_FREE_PER_IP_PER_DAY - ipUsed);
  const globalRemaining = Math.max(0, MAX_GLOBAL_PER_DAY - globalBucket.count);

  return {
    hostedKeyAvailable,
    hostedProvider: hosted?.provider || null,
    ipLimit: MAX_FREE_PER_IP_PER_DAY,
    ipUsed,
    ipRemaining,
    globalLimit: MAX_GLOBAL_PER_DAY,
    globalUsed: globalBucket.count,
    globalRemaining,
    allowed: hostedKeyAvailable && ipRemaining > 0 && globalRemaining > 0,
    unlimited: false,
  };
}

export function consumeFreeQuota(
  ip: string,
  unlimited = false
): {
  ok: boolean;
  reason?: string;
  status: ReturnType<typeof getFreeQuotaStatus>;
} {
  const status = getFreeQuotaStatus(ip, unlimited);
  if (!status.hostedKeyAvailable) {
    return {
      ok: false,
      reason:
        "Hosted free quota is not enabled on this server. Add your own OpenRouter, Anthropic, OpenAI, or Gemini API key in Account → AI Settings (kept strictly in your browser).",
      status,
    };
  }
  if (unlimited) {
    return { ok: true, status };
  }
  if (status.globalRemaining <= 0) {
    return {
      ok: false,
      reason:
        "Today's shared community free-run budget is full. Paste your own OpenRouter, Anthropic, OpenAI, or Gemini API key in Account → AI Settings for unlimited runs.",
      status,
    };
  }
  if (status.ipRemaining <= 0) {
    return {
      ok: false,
      reason: `You have used all ${status.ipLimit} free hosted runs for today. Paste your own OpenRouter, Anthropic, OpenAI, or Gemini API key in Account → AI Settings for unlimited evaluations.`,
      status,
    };
  }

  const today = currentUtcDay();
  globalBucket = { day: today, count: globalBucket.count + 1 };
  ipBuckets.set(ip, { day: today, count: status.ipUsed + 1 });

  return {
    ok: true,
    status: getFreeQuotaStatus(ip, false),
  };
}
