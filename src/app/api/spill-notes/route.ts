import { callStructuredJson } from "@/lib/ai-provider";
import { isRecord, isText, validMaster } from "@/lib/ai-input";
import { authorizeRun, getQuota, readInput, requireAccess, routeError } from "@/lib/rate-limit";
import { wrapSpill } from "@/lib/spill-wrap";
import { wrapSpeech } from "@/lib/spill-wrap-speech";

export const maxDuration = 120;
const headers = { "Cache-Control": "private, no-store" };
function fail(status: number, error: string) {
  return Response.json({error},{status,headers});
}

export async function POST(request: Request) {
  try {
    const {userId} = await requireAccess(request);
    const body = await readInput<Record<string,unknown>>(request);
    const {master, text, job, speech} = body;
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
        ["x-byok-key","x-gemini-key","x-openrouter-key"].some(name => request.headers.has(name)) ||
        Object.keys(body).some(key => !["master","text","job","speech"].includes(key)) ||
        (speech !== undefined && typeof speech !== "boolean") ||
        !validMaster(master) || !isText(text,40_000) || !text.trim() || !isText(job,16_000) ||
        master.experience.some(r => !r.id.trim()) ||
        new Set(master.experience.map(r => r.id)).size !== master.experience.length) {
      return fail(400,"Check your notes and résumé, then try again.");
    }
    const receipts: (() => Promise<void>)[] = [];
    // The HTTP boundary allows at most one drafting and one verification pass.
    const review = speech === true ? wrapSpeech : wrapSpill;
    let attempts = 0;
    const lines = await review({master,text,job},async (phase, input) => {
      if (++attempts > 2) throw new MissingAllowance();
      if (request.signal.aborted) throw new Error("The request ended.");
      // Preflight is only a convenience. Each HTTP attempt still needs its
      // own atomic, account-bound reservation through the master route.
      if (phase === "wrap") {
        const q = await getQuota();
        if (!q.hostedKeyAvailable) throw new Error("Review is unavailable.");
        if (Math.min(q.remaining, q.globalRemaining) < 2) {
          throw new MissingAllowance();
        }
      }
      const {apiKey, provider,model,onUsage,userId:owner,byok} =
        await authorizeRun(request,{mode:"free_hosted"},"master-resume");
      if (owner !== userId || byok || !onUsage) throw new Error("Account changed.");
      const {data} = await callStructuredJson<unknown>({
        ...input,apiKey,provider,model,onUsage:{
          ...onUsage,
          record(envelope) {
            if (!isRecord(envelope) || envelope.error || !Array.isArray(envelope.choices) ||
                envelope.choices.length !== 1 || envelope.choices[0]?.error ||
                envelope.choices[0]?.finish_reason !== "stop") throw new Error("Incomplete answer.");
            onUsage.record(envelope);
          },
        },
      });
      receipts.push(onUsage.settle);
      return data;
    });
    await Promise.all(receipts.map(settle => settle()));
    return Response.json({lines},{headers});
  } catch (error) {
    if (error instanceof MissingAllowance) return fail(429,"There’s no room for another review today. Keep your notes and try tomorrow.");
    if (error instanceof RangeError) return fail(413,"Try a shorter section of notes.");
    return routeError(error);
  }
}
class MissingAllowance extends Error {}
