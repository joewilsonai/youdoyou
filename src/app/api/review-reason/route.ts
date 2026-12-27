import { callStructuredJson } from "@/lib/ai-engine";
import { isText, validOptions, type RunOptions } from "@/lib/ai-input";
import { authorizeRun, readInput, routeError } from "@/lib/rate-limit";
import { buildReasonPrompt, parseReasonReview } from "@/lib/reason-review";

export const maxDuration = 65;

type ReviewRequest = RunOptions & { sentence?: unknown; title?: unknown; company?: unknown };
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  try {
    const body = await readInput<ReviewRequest>(request);
    const { sentence, title, company } = body;
    if (!validOptions(body) || !isText(sentence, 360) || !sentence.trim() ||
        !isText(title, 320) || !isText(company, 320)) {
      return Response.json({ error: "Check the job details and enter a reason of up to 360 characters." },
        { status: 400, headers });
    }

    const { provider, apiKey, model, quota, onUsage } = await authorizeRun(request, body, "review-reason");
    const { systemPrompt, userPrompt } = buildReasonPrompt(sentence, title, company);
    const { data } = await callStructuredJson<unknown>({
      provider, apiKey, model, onUsage, systemPrompt, userPrompt,
      maxTokens: 512, reasoningEffort: "low",
    });
    const review = parseReasonReview(sentence, data);
    if (!review) {
      return Response.json({ error: "The review was incomplete. Your wording is unchanged." },
        { status: 502, headers });
    }
    await onUsage?.settle();
    return Response.json({ review, quota }, { headers });
  } catch (error) {
    return routeError(error);
  }
}
