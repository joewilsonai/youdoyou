import { hostedCeiling, previewAction } from "./preview-allowance";
import { hostedUsage } from "./hosted-request";
import {defaultModel} from "./provider-models";
import { createSupabaseAdminClient, createSupabaseServerClient } from "./supabase/server";
import type { ByokProvider } from "./types";

type AIRequest = "evaluate" | "master-resume" | "refresh-workspace" | "ingest-inbox" | "fetch-proof" | "find-direct-link" | "live-session" | "review-reason";
type Action = "status" | "hosted" | "byok" | "search" | "external" | "metrics" | "enable" | "disable";
type Identity = {userId: string; owner: boolean};
type Entry = {
  status: "active" | "waiting" | "closed" | "limit" | "budget" | "paused";
  used: number; limit: number; enabled: boolean; people: number;
  waiting: number; runs: number; spentMicros: number; budgetMicros: number;
  reservationId?: string;
  members?: {id:string;admittedAt:string;runs:number;spentMicros:number}[];
};

class PreviewError extends Error {
  status: number;
  constructor(status:number, message:string) {
    super(message);
    this.status=status;
  }
}

export function routeError(error:unknown) {
  const known = error instanceof PreviewError;
  return Response.json({error: known ? error.message : "That request could not be completed. Please try again."},
    {status:known ? error.status : 503, headers:{"Cache-Control":"no-store"}});
}

function checkOrigin(request: Request) {
  const origin=request.headers.get("origin");
  const site=request.headers.get("sec-fetch-site");
  // Next normalizes numeric loopback hosts in request.url. Match the
  // received host and exact protocol, or the canonical application origin.
  const url=new URL(request.url);
  const host=request.headers.get("host");
  const expected=host ? url.protocol+"//"+host.toLowerCase() : url.origin;
  const canonical=process.env.YDY_APP_ORIGIN?.trim();
  if ((origin && origin !== (canonical||expected)) || (site && site!=="same-origin" && site!=="none")) {
    throw new PreviewError(403,"Use this page from the application.");
  }
}

const tooLarge=()=>new PreviewError(413,"Please shorten the text or remove large attachments and try again.");
const invalid=()=>new PreviewError(400,"Please check the information you entered.");

export async function readInput<T>(request:Request):Promise<T> {
  checkOrigin(request);
  const max=160_000;
  if(Number(request.headers.get("content-length"))>max) throw tooLarge();
  const reader=request.body?.getReader();
  if(!reader) throw invalid();
  const buffer=new Uint8Array(max);
  let size=0;
  let timer:ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline=new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>{reject(new PreviewError(408,"Upload timed out."));void reader.cancel().catch(()=>{});},12_000);
    });
    while(true){
      const {done,value}=await Promise.race([reader.read(),deadline]);
      if(done) break;
      if(size+value.length>max) {void reader.cancel().catch(()=>{});throw tooLarge();}
      buffer.set(value,size); size+=value.length;
    }
  } finally { clearTimeout(timer); reader.releaseLock(); }
  let data:unknown;
  try { data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,size))); }
  catch {throw invalid();}
  if(!data||typeof data!=="object"||Array.isArray(data)) throw invalid();
  let nodes=0;
  const check=(v:unknown,d:number):void=>{
    if(d>16||++nodes>8000) throw tooLarge();
    if(typeof v==="string" && (v.length>40_000||Buffer.byteLength(v)>80_000)) throw tooLarge();
    if(v && typeof v==="object") {
      if(Array.isArray(v)&&v.length>512) throw tooLarge();
      for(const [key,child] of Object.entries(v)) {
        if(key.length>128||key==="__proto__"||key==="constructor"||key==="prototype") throw invalid();
        check(child,d+1);
      }
    }
  };
  check(data,0);
  return data as T;
}

async function identity():Promise<Identity|null> {
  if(!process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.YDY_DEDICATED_DB!=="true") return null;
  const client=await createSupabaseServerClient();
  const {data,error}=await client.auth.getUser();
  const user=data?.user;
  if(error||!user?.id||user.is_anonymous) return null;
  return {userId:user.id,owner:user.id===process.env.YDY_OWNER_ID?.trim()};
}

const closed=()=>new PreviewError(403,"The preview is closed.");
const unavailable=()=>new PreviewError(503,"Preview access is temporarily unavailable. Please try again.");
async function verified(ownerOnly=false) {
  const who=await identity();
  if(!who) throw new PreviewError(401,"Sign in to use this feature.");
  if(!who.owner && (ownerOnly || process.env.YDY_PREVIEW_OPEN!=="true")) throw closed();
  return who;
}

async function accessRecord(who:Identity,action:Action,micros=0):Promise<Entry> {
  const {data,error}=await createSupabaseAdminClient().rpc("ydy_access",{
    p_user:who.userId,p_owner:who.owner,p_action:previewAction(who.owner,action),p_micros:micros
  });
  if(error || !data || typeof data.enabled!=="boolean" ||
     ![data.used,data.limit,data.spentMicros].every(n=>Number.isSafeInteger(n)&&n>=0)) throw unavailable();
  // A missing cap (including an older RPC) must not lock users out of their saved work.
  // Only positive PostgreSQL integer amounts can authorize hosted requests.
  const budgetMicros=Number.isSafeInteger(data.budgetMicros) && data.budgetMicros>0 &&
    data.budgetMicros<=2_147_483_647 ? data.budgetMicros : 0;
  switch(data.status){
    case "active": case "waiting": return {...data,budgetMicros};
    case "closed": throw closed();
    case "paused": throw new PreviewError(503,"AI is paused. Your saved work is still available.");
    case "limit": throw new PreviewError(429,"Your daily allowance is used up. It resets at midnight Central time.");
    case "budget":
      if(!budgetMicros) throw new PreviewError(503,"Hosted AI is unavailable.");
      throw new PreviewError(429,"Today's shared AI allowance is used up. Try again tomorrow.");
    default: throw unavailable();
  }
}

// Call only after getUser verifies the session. The displayed account is
// checked separately on writes so a tab cannot act for a subsequent login.
export async function membershipDenial(user:{id:string;is_anonymous?:boolean},request:Request,operation:"vault"|"queue"|"close"="vault"){
  try {
    if(process.env.YDY_DEDICATED_DB!=="true") throw unavailable();
    if(user.is_anonymous) throw closed();
    const who={userId:user.id,owner:user.id===process.env.YDY_OWNER_ID?.trim()};
    const extension=request.headers.get("origin")?.startsWith("chrome-extension://");
    if(operation==="queue" && extension){
      const store=process.env.YDY_CHROME_STORE_ID?.trim();
      const allowed=store&&/^[a-p]{32}$/.test(store)&&request.headers.get("origin")==="chrome-extension://"+store;
      if(process.env.NEXT_PUBLIC_ENABLE_EXTENSION!=="true"||(!who.owner&&!allowed))throw closed();
    } else checkOrigin(request);
    if(operation!=="close"&&!who.owner&&process.env.YDY_PREVIEW_OPEN!=="true") throw closed();
    const record=await accessRecord(who,"status");
    if(operation!=="close") ensureMember(record);
    return null;
  }catch(error){return routeError(error);}
}

export async function requireAccess(request:Request,action:"search"|"external"|"status"="status"){
  checkOrigin(request);
  const who=await verified();
  ensureMember(await accessRecord(who,action));
  return who;
}

function ensureMember(row:Entry) {
  if(row.status!=="active") throw new PreviewError(403,"You're on the waiting list. Your place is saved.");
}

export async function getAccess() {
  const who=await identity();
  if(!who) return {status:"guest",owner:false,enabled:false};
  if(!who.owner&&process.env.YDY_PREVIEW_OPEN!=="true") return {status:"closed",owner:false,enabled:false};
  const row=await accessRecord(who,"status");
  return {status:row.status,owner:who.owner,enabled:row.enabled&&row.status==="active"};
}

export async function getOwnerMetrics() {
  const who=await identity();
  if(!who?.owner) return null;
  const row=await accessRecord(who,"metrics");
  ensureMember(row);
  const {people,waiting,runs,spentMicros,budgetMicros,enabled,members=[]}=row;
  return {people,waiting,runs,spentMicros,budgetMicros,enabled,members};
}

export async function changeAiAccess(request:Request) {
  if(!request.headers.get("content-type")?.startsWith("application/json")) throw invalid();
  const {enabled}=await readInput<{enabled:unknown}>(request);
  if(typeof enabled!=="boolean") throw invalid();
  const who=await verified(true);
  const row=await accessRecord(who,enabled?"enable":"disable");
  ensureMember(row);
  if(row.enabled!==enabled) throw unavailable();
  return {enabled};
}

// A reservation survives a transport failure. Provider price and token bounds are
// applied again to the outgoing request, independently of anything in the UI.
const RESERVE_MICROS=180_000;
function quotaFor(row?:Entry) {
  const available=Boolean(row?.enabled && row.status==="active" && row.budgetMicros>=RESERVE_MICROS && process.env.OPENROUTER_API_KEY?.trim());
  const remaining=row&&available?Math.max(0,row.limit-row.used):0;
  const globalRemaining=row&&available?Math.max(0,Math.floor((row.budgetMicros-row.spentMicros)/RESERVE_MICROS)):0;
  return {hostedKeyAvailable:available,hostedProvider:available?"openrouter" as const:null,
    dailyLimit:row?.limit??3,remaining,globalRemaining,allowed:available&&remaining>0&&globalRemaining>0};
}
export type QuotaStatus = ReturnType<typeof quotaFor>;
export async function getQuota(){
  const who=await identity();
  if(!who||(!who.owner&&process.env.YDY_PREVIEW_OPEN!=="true")) return quotaFor();
  const row=await accessRecord(who,"status");
  return quotaFor({...row,limit:Math.min(row.limit,hostedCeiling(who.owner))});
}

function trackUsage(who: Identity, row: Entry, quota: QuotaStatus) {
  const reservation = row.reservationId;
  return hostedUsage(RESERVE_MICROS, async micros => {
    // Older databases still book the entire cost and have no receipt.
    if (typeof reservation !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservation)) return;
    const { data, error } = await createSupabaseAdminClient().rpc("ydy_settle_hosted", {
      p_user: who.userId, p_reservation: reservation, p_micros: micros,
    });
    if (error || !data || typeof data.enabled !== "boolean" ||
        ![data.spentMicros, data.used, data.budgetMicros].every(n => Number.isSafeInteger(n) && n >= 0) ||
        data.used < row.used || data.spentMicros < micros) return;
    // The response carries only the same public quota shape as before.
    Object.assign(quota, quotaFor({ ...row, used: data.used, enabled: data.enabled,
      spentMicros: data.spentMicros, budgetMicros: data.budgetMicros }));
  });
}

interface Mode {mode?:unknown; provider?:unknown; model?:unknown;}
const providers=new Set(["openai","gemini","anthropic","openrouter"]);
export async function authorizeRun(request:Request,input:unknown,route:AIRequest) {
  checkOrigin(request);
  const who=await verified(route==="live-session");
  if(route==="live-session") throw new PreviewError(503,"Voice is paused for this preview.");
  const {mode,provider:inputProvider,model:inputModel}=input as Mode;
  const direct=route==="find-direct-link";
  for(const name of ["x-byok-key","x-gemini-key","x-openrouter-key"]){
    if(request.headers.has(name)&&!request.headers.get(name)?.trim()) throw invalid();
  }
  const personal=request.headers.get("x-byok-key")?.trim();
  const gemini=request.headers.get("x-gemini-key")?.trim();
  const router=request.headers.get("x-openrouter-key")?.trim();
  if([personal,gemini,router].filter(Boolean).length>1||(!direct&&(router||gemini))) throw invalid();
  const key=personal||gemini||router;
  const byok=Boolean(key)||mode==="byok";
  if(mode!==undefined&&mode!=="byok"&&mode!=="free_hosted") throw invalid();
  const provider=byok?(gemini?"gemini":router?"openrouter":inputProvider??"openrouter"):"openrouter";
  if(typeof provider!=="string"||!providers.has(provider)||
    (direct&&provider!=="gemini"&&provider!=="openrouter")) throw invalid();
  if(byok&&(!key||key.length>512||/[^!-~]/.test(key)||key===process.env.OPENROUTER_API_KEY?.trim())) throw invalid();
  const apiKey=byok?key:process.env.OPENROUTER_API_KEY?.trim();
  if(!apiKey) throw new PreviewError(503,"Hosted AI is unavailable.");
  const fast=direct||route==="ingest-inbox"||route==="fetch-proof"||route==="review-reason";
  const model=byok?((typeof inputModel==="string"?inputModel.trim():"") || defaultModel(provider as ByokProvider)):
    ((fast&&process.env.OPENROUTER_FAST_MODEL?.trim())||process.env.OPENROUTER_MODEL?.trim());
  if(typeof model!=="string"||(!byok&&!model)||model.length>128||!/^[a-zA-Z0-9_.:/-]*$/.test(model)) throw invalid();
  const state=await accessRecord(who,byok?"byok":"hosted",byok?0:RESERVE_MICROS);
  ensureMember(state);
  // A successful hosted reservation includes this attempt in the post-transaction count.
  if(!byok&&(state.used<1||state.used>state.limit||state.limit>hostedCeiling(who.owner))) throw unavailable();
  if(!state.enabled||(!byok&&(state.spentMicros<RESERVE_MICROS || state.spentMicros>state.budgetMicros))) throw unavailable();
  const quota = byok ? await getQuota() : quotaFor(state);
  const onUsage = byok || direct ? undefined : trackUsage(who, state, quota);
  return { ...who, apiKey, provider: provider as ByokProvider, model, byok, quota, onUsage };
}


// An empty credential cannot start a provider request. Local operations
// still need the same verified account, including when AI is paused.
export async function localRun(request: Request) {
  await requireAccess(request);
  return { provider:"openrouter" as const, apiKey:"",model:"local-evidence",quota:await getQuota(),onUsage:undefined };
}
