import { readInput, requireAccess, routeError } from "@/lib/rate-limit";
import { controlVoice, reserveVoice, voiceBinding, voiceInstructions, voiceMode } from "@/lib/spill-voice-server";

const reply = (data:unknown, status=200) => Response.json(data,{
  status, headers:{"Cache-Control":"private, no-store"},
});
const off = () => reply({mode:"off"});
const paused = () => reply({error:"Voice is unavailable. You can still type below."},503);

export async function GET(request:Request) {
  const mode=voiceMode();
  if (!mode || !voiceBinding(request)) return off();
  try {
    const who=await requireAccess(request);
    const relay=await controlVoice({op:"status"});
    const expected=new URL(request.url).protocol+"//"+request.headers.get("host");
    if (!relay?.ws || relay.origin!==expected) return off();
    return reply({mode,ws:relay.ws,owner:who.userId});
  } catch { return off(); }
}

export async function POST(request:Request) {
  try {
    const mode=voiceMode();
    if (!mode) return paused();
    const origin=request.headers.get("origin"), binding=voiceBinding(request);
    if (!origin || !binding || !request.headers.get("content-type")?.startsWith("application/json")) {
      return reply({error:"Open Spill It in your signed-in tab."},403);
    }
    const data=await readInput<Record<string,unknown>>(request);
    const who=await requireAccess(request);
    if (data.owner!==who.userId || data.mode!==mode) return reply({error:"Reload before starting a call."},409);
    if (typeof data.challenge!=="string" || !/^[a-f0-9-]{36}$/.test(data.challenge) ||
        Object.keys(data).some(k=>!["challenge","owner","mode","name","master","job"].includes(k))) {
      return reply({error:"Please try again."},400);
    }
    let instructions="", hasJob=false;
    if (mode==="paid") {
      if (typeof data.name!=="string" || typeof data.master!=="string" || typeof data.job!=="string" ||
          data.name.length>120 || !data.master.trim()) return reply({error:"Add your résumé first."},400);
      const text=await voiceInstructions(data.name,data.master,data.job);
      if (!text) return reply({error:"That’s too much to read in one call. You can still type below."},413);
      instructions=text;
      hasJob=!!data.job.trim();
    }
    const grant={challenge:data.challenge, owner:who.userId, binding, origin};
    // Claim a specific open socket once, before touching the money. Replays,
    // expired sockets, cross-account attempts and duplicate tabs stop here.
    if (!(await controlVoice({...grant,op:"hold"}))?.ok) {
      return reply({error:"Close any other call, then try again."},409);
    }
    const reservation=mode==="paid" ? await reserveVoice(who.userId,who.owner) : null;
    if (mode==="paid" && !reservation) return reply({error:"Voice is out of time today. You can still type below."},429);
    if (request.signal.aborted || !(await controlVoice({
      ...grant,op:"start",reservation,instructions,hasJob,
    }))?.ok) return paused();
    return reply({ok:true});
  } catch (error) { return routeError(error); }
}
