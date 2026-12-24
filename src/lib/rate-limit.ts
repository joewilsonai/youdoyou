interface RateBucket {
  day: string;
  count: number;
}

const ipBuckets = new Map<string, RateBucket>();
let globalBucket: RateBucket = { day: "", count: 0 };

const MAX_FREE_PER_IP_PER_DAY = Number(process.env.FREE_RUNS_PER_IP_DAY || 3);
const MAX_GLOBAL_PER_DAY = Number(process.env.FREE_RUNS_GLOBAL_DAY || 180);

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

export function getFreeQuotaStatus(ip: string): {
  hostedKeyAvailable: boolean;
  ipLimit: number;
  ipUsed: number;
  ipRemaining: number;
  globalLimit: number;
  globalUsed: number;
  globalRemaining: number;
  allowed: boolean;
} {
  const today = currentUtcDay();
  const hostedKeyAvailable = Boolean(process.env.GEMINI_API_KEY);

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
    ipLimit: MAX_FREE_PER_IP_PER_DAY,
    ipUsed,
    ipRemaining,
    globalLimit: MAX_GLOBAL_PER_DAY,
    globalUsed: globalBucket.count,
    globalRemaining,
    allowed: hostedKeyAvailable && ipRemaining > 0 && globalRemaining > 0,
  };
}

export function consumeFreeQuota(ip: string): {
  ok: boolean;
  reason?: string;
  status: ReturnType<typeof getFreeQuotaStatus>;
} {
  const status = getFreeQuotaStatus(ip);
  if (!status.hostedKeyAvailable) {
    return {
      ok: false,
      reason:
        "Hosted free quota is not enabled on this server. Add your own Anthropic, OpenAI, or Gemini API key in Settings (kept in your browser, never stored).",
      status,
    };
  }
  if (status.globalRemaining <= 0) {
    return {
      ok: false,
      reason:
        "Today's shared community free-run budget is full. Use Instant Demo mode or paste your own API key in Settings for unlimited runs.",
      status,
    };
  }
  if (status.ipRemaining <= 0) {
    return {
      ok: false,
      reason: `You have used all ${status.ipLimit} free hosted runs for today. Paste your own Anthropic, OpenAI, or Gemini API key in Settings (never stored on our server) for unlimited evaluations.`,
      status,
    };
  }

  const today = currentUtcDay();
  globalBucket = { day: today, count: globalBucket.count + 1 };
  ipBuckets.set(ip, { day: today, count: status.ipUsed + 1 });

  return {
    ok: true,
    status: getFreeQuotaStatus(ip),
  };
}
