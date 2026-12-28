// These are the only diagnostics that can leave a boundary. Never send the
// exception, its digest, the current URL, or a hash derived from private text.
export const reportLabels = {
  "YDY-PAGE-RENDER": "Page render",
  "YDY-PAGE-TYPE": "Page type error",
  "YDY-PAGE-ASSET": "Page download",
  "YDY-PAGE-SERVER": "Page server render",
  "YDY-ROOT-RENDER": "App layout",
  "YDY-ROOT-TYPE": "Layout type error",
  "YDY-ROOT-ASSET": "Layout download",
  "YDY-ROOT-SERVER": "Layout server render",
} as const;

type ReportCode = keyof typeof reportLabels;

export function isReportCode(value: unknown): value is ReportCode {
  return typeof value === "string" && Object.hasOwn(reportLabels, value);
}

export function errorCode(scope: "PAGE" | "ROOT", error: unknown): ReportCode {
  try {
    if (error instanceof Error) {
      if ("digest" in error) return `YDY-${scope}-SERVER`;
      if (error instanceof TypeError) return `YDY-${scope}-TYPE`;
      if (error.name === "ChunkLoadError") return `YDY-${scope}-ASSET`;
    }
  } catch {
    // Any value, including a proxy with throwing traps, can reach a boundary.
  }
  return `YDY-${scope}-RENDER`;
}

export function isWorkspaceId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(id) && !id.startsWith("demo-");
}

type Feedback =
  | { kind: "error"; code: ReportCode }
  | { kind: "resume"; workspaceId: string; useful: boolean; lastRefreshedAt?: string };

export function parseFeedback(input: Record<string, unknown>): Feedback | null {
  const { kind, code, workspaceId, useful, lastRefreshedAt } = input;
  const fields = Object.keys(input).length;
  if (kind === "error" && fields === 2 && isReportCode(code)) return { kind, code };
  if (kind !== "resume" || !isWorkspaceId(workspaceId) || typeof useful !== "boolean") return null;
  if (fields === 3) return { kind, workspaceId, useful };
  if (fields === 4 && typeof lastRefreshedAt === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(lastRefreshedAt)) {
    return { kind, workspaceId, useful, lastRefreshedAt };
  }
  return null;
}

export type FeedbackStatus = "saved" | "denied" | "missing" | "limit" | "failed";

export async function sendFeedback(feedback: Feedback): Promise<FeedbackStatus> {
  try {
    const payload = parseFeedback(feedback);
    if (!payload) return "failed";
    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      mode: "same-origin",
      redirect: "error",
      referrerPolicy: "strict-origin",
      keepalive: feedback.kind === "error",
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify(payload),
    });
    if (response.status === 401 || response.status === 403) return "denied";
    if (response.status === 409) return "missing";
    if (response.status === 429) return "limit";
    return response.ok && (await response.json())?.ok === true ? "saved" : "failed";
  } catch {
    return "failed";
  }
}
