import { membershipDenial } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { careerFailure, readCareerBody } from "@/lib/career-data";
import {
  LINKEDIN_ROW_PREFIX,
  linkedInJobKey,
  linkedInRowId,
  MAX_JOBS_PER_SYNC,
  mergeLinkedInQueues,
  sanitizeSavedJob,
  withPay,
} from "@/lib/linkedin-queue";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import type { SavedLinkedInJob } from "@/lib/types";

/**
 * The saved LinkedIn jobs of the signed-in user. The Chrome extension posts here
 * itself on every save, and drops its own copy only for the keys in `saved`.
 */
async function requireUser() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user }, error,
  } = await supabase.auth.getUser();
  return { supabase, user: error ? null : user };
}

const notSignedIn = () =>
  NextResponse.json({ error: "Not signed in." }, { status: 401 });

// The browser's cookie can change while an extension job waits offline.
// The owner header is only a precondition. Supabase still supplies the identity.
function ownerChanged(request: Request | undefined, userId: string) {
  const owner = request?.headers.get("X-YouDoYou-Owner");
  const extension = request?.headers.get("Origin")?.startsWith("chrome-extension://");
  if (extension && process.env.NEXT_PUBLIC_ENABLE_EXTENSION !== "true") return true;
  return (owner != null || extension) && owner !== userId;
}

const differentOwner = () =>
  NextResponse.json({ error: "Reopen Studio to reconnect." }, { status: 409 });

async function updateQueue(userId: string, jobs: SavedLinkedInJob[], remove: string[]) {
  const { data, error } = await createSupabaseAdminClient().rpc("youdoyou_update_queue", {
    p_user_id: userId,
    p_jobs: jobs.map((job) => ({ id: linkedInRowId(linkedInJobKey(job)), payload: job })),
    p_remove: remove,
  });
  if (error) throw error;
  if (data !== true) throw new Error("Unconfirmed queue update.");
}

export async function GET(request: Request) {
  try {
    const { user } = await requireUser();
    if (!user) return notSignedIn();
    if (ownerChanged(request, user.id)) return differentOwner();
    const denial=await membershipDenial(user,request,"queue");
    if(denial) return denial;
    const { data, error } = await createSupabaseAdminClient()
      .from("youdoyou_workspaces")
      .select("id, payload")
      .eq("user_id", user.id)
      .like("id", `${LINKEDIN_ROW_PREFIX.replaceAll("_", "\\_")}%`);
    if (error) throw new Error(error.message);
    const jobs = mergeLinkedInQueues(
      [],
      (data || []).map((r) => withPay(r.payload as SavedLinkedInJob))
    );
    return NextResponse.json({ ok: true, jobs }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return careerFailure(err, "Could not load your saved LinkedIn jobs.");
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireUser();
    if (!user) return notSignedIn();
    if (ownerChanged(request, user.id)) return differentOwner();
    const denial=await membershipDenial(user,request,"queue");
    if(denial) return denial;

    const body = await readCareerBody(request, 4 * 1024 * 1024);
    if (!Array.isArray(body?.jobs)) {
      return NextResponse.json({ error: "Send a jobs list." }, { status: 400 });
    }

    const now = new Date().toISOString();
    const incoming = body.jobs
      .slice(0, MAX_JOBS_PER_SYNC)
      .map((raw) => sanitizeSavedJob(raw, now))
      .filter((j): j is SavedLinkedInJob => Boolean(j));
    if (incoming.length === 0) {
      return NextResponse.json({ ok: true, saved: [] });
    }

    const rowIds = new Set(incoming.map((j) => linkedInRowId(linkedInJobKey(j))));
    const { data: rows, error: readErr } = await createSupabaseAdminClient()
      .from("youdoyou_workspaces")
      .select("id, payload")
      .eq("user_id", user.id)
      .like("id", `${LINKEDIN_ROW_PREFIX.replaceAll("_", "\\_")}%`);
    if (readErr) throw readErr;

    const merged = mergeLinkedInQueues(
      (rows || []).filter((r) => rowIds.has(r.id)).map((r) => r.payload as SavedLinkedInJob),
      incoming
    );
    await updateQueue(user.id, merged, []);

    return NextResponse.json({ ok: true, saved: merged.map(linkedInJobKey) });
  } catch (err) {
    return careerFailure(err, "Could not save your LinkedIn jobs.");
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requireUser();
    if (!user) return notSignedIn();
    if (ownerChanged(request, user.id)) return differentOwner();
    const denial=await membershipDenial(user,request,"queue");
    if(denial) return denial;
    const body = await readCareerBody(request, 1024 * 1024);
    const keys = (Array.isArray(body?.keys) ? body.keys : [])
      .filter((k): k is string => typeof k === "string" && k.length > 0)
      .slice(0, 500);
    if (keys.length > 0) await updateQueue(user.id, [], keys.map(linkedInRowId));
    return NextResponse.json({ ok: true, removed: keys });
  } catch (err) {
    return careerFailure(err, "Could not remove those jobs.");
  }
}
