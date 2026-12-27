import { callStructuredJson } from "@/lib/ai-provider";
import { isRecord, isText, validMaster } from "@/lib/ai-input";
import { authorizeRun, getQuota, readInput, requireAccess, routeError } from "@/lib/rate-limit";
import { wrapSpill, type SpillJudge } from "@/lib/spill-wrap";
import { SpeechAllowanceExhausted, wrapSpeech } from "@/lib/spill-wrap-speech";

// Six sequential hosted attempts can each take up to 45 seconds.
export const maxDuration = 300;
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
    // Only speech can revise a draft and ask for independent reviews of
    // remaining doubts. The client cannot select models or increase limits.
    const budget = speech === true ? {wrap:2,check:4} : {wrap:1,check:1};
    const verifyAccount = async () => {
      if ((await requireAccess(request)).userId !== userId) throw new Error("Account changed.");
    };
    const reserve = async (required: 1 | 2) => {
      await verifyAccount();
      try {
        // Each attempt still needs its own atomic reservation after preflight.
        const q = await getQuota();
        if (!q.hostedKeyAvailable) throw new Error("Review is unavailable.");
        if (Math.min(q.remaining,q.globalRemaining) < required) {
          throw new SpeechAllowanceExhausted();
        }
        return await authorizeRun(request,{mode:"free_hosted"},"master-resume");
      } catch (error) {
        // Another tab can exhaust the allowance after the preflight. Only
        // an allowance failure may stop optional work and keep checked lines.
        if (routeError(error).status === 429) throw new SpeechAllowanceExhausted();
        throw error;
      }
    };
    let checksSinceDraft = 0;
    let receipt: (() => Promise<void>) | undefined;
    const settle = async () => {
      await receipt?.();
      receipt = undefined;
    };
    const judge: SpillJudge = async (phase,input) => {
      // The wrapper accepted the previous envelope. Settle before checking
      // the next reservation so the shared budget reflects the actual cost.
      await settle();
      if (--budget[phase] < 0 || request.signal.aborted) throw new Error("The request ended.");
      // A draft needs its check. After that check, the two independent
      // reviews of remaining doubts are useful only as a complete pair.
      const required = phase === "wrap" || checksSinceDraft === 1 ? 2 : 1;
      checksSinceDraft = phase === "wrap" ? 0 : checksSinceDraft + 1;
      const {apiKey,provider,model,onUsage,userId:owner,byok} = await reserve(required);
      if (owner !== userId || byok || !onUsage || request.signal.aborted) throw new Error("Account changed.");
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
      receipt = onUsage.settle;
      return data;
    };
    let omitted = 0;
    const input = {master,text,job};
    const lines = speech === true
      ? await wrapSpeech(input,judge,{retry:true,onOmitted:count => { omitted=count; }})
      : await wrapSpill(input,judge);
    await settle();
    await verifyAccount();
    return Response.json(omitted > 0 ? {lines,omitted} : {lines},{headers});
  } catch (error) {
    if (error instanceof SpeechAllowanceExhausted) return fail(429,"There’s no room for another review today. Keep your notes and try tomorrow.");
    if (error instanceof RangeError) return fail(413,"Try a shorter section of notes.");
    return routeError(error);
  }
}
