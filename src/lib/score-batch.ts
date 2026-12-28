import type { SavedLinkedInJob } from "./types";

// Queue just two independent scores at once. The remaining allowance is a
// UI hint, never an authorization. Each request still reserves on the server.
export async function scoreBatch(
  jobs: SavedLinkedInJob[], allowance: number,
  score: (job:SavedLinkedInJob)=>Promise<boolean>,
  active: ()=>boolean, progress: (complete:number)=>void,
) {
  const pending=[...new Map(jobs.filter(j=>!j.evaluatedWorkspaceId).map(j=>[j.id,j])).values()];
  const cap=Number.isSafeInteger(allowance)?Math.max(0,allowance):0;
  let cursor=0,complete=0,refused=false;
  async function next() {
    while(active() && !refused && cursor<cap && cursor<pending.length) {
      const job=pending[cursor++];
      try {
        if(!await score(job)){refused=true;return;}
        progress(++complete);
      } catch {refused=true;}
    }
  }
  await Promise.all([next(),next()]);
  const reason=!active()?"stopped":refused?"refused":complete<pending.length?"limit":"finished";
  return {complete,reason};
}
