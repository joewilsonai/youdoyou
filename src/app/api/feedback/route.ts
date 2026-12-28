import { parseFeedback } from "@/lib/feedback";
import { readInput, requireAccess, routeError } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const MAX_BYTES = 1024;
class OversizedFeedback extends Error {}

// Also enforce the feedback limit on chunked bodies. The shared reader
// handles origin checks, the upload deadline, UTF-8 and JSON validation.
function limitBody(request: Request) {
  if (!request.body) return request;
  let received = 0;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > MAX_BYTES) throw new OversizedFeedback();
      controller.enqueue(chunk);
    },
  }));
  const init = { body, duplex: "half" as const };
  return new Request(request, init);
}

function reply(status: number) {
  return Response.json({ ok: status === 200 }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reply(415);
    }
    if (Number(request.headers.get("content-length")) > MAX_BYTES) return reply(413);
    const feedback = parseFeedback(await readInput<Record<string, unknown>>(limitBody(request)));
    if (!feedback) return reply(400);

    const { userId } = await requireAccess(request);
    const params = feedback.kind === "error"
      ? { p_user: userId, p_code: feedback.code }
      : {
          p_user: userId,
          p_workspace: feedback.workspaceId,
          p_useful: feedback.useful,
          p_revision: feedback.lastRefreshedAt ?? null,
        };
    const { data, error } = await createSupabaseAdminClient().rpc("ydy_submit_feedback", params);
    if (error) return reply(503);
    if (data === "limit") return reply(429);
    if (data === "missing") return reply(409);
    return reply(data === "saved" ? 200 : 503);
  } catch (error) {
    return error instanceof OversizedFeedback ? reply(413) : routeError(error);
  }
}
