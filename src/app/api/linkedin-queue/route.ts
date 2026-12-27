import { NextResponse } from "next/server";
import {
  LINKEDIN_ROW_PREFIX,
  linkedInJobKey,
  linkedInRowId,
  MAX_JOBS_PER_SYNC,
  mergeLinkedInQueues,
  sanitizeSavedJob,
  withPay,
} from "@/lib/linkedin-queue";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SavedLinkedInJob } from "@/lib/types";

/**
 * The saved LinkedIn jobs of the signed-in user. The Chrome extension posts here
 * itself on every save, and drops its own copy only for the keys in `saved`.
 */
async function requireUser() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

const notSignedIn = () =>
  NextResponse.json({ error: "Not signed in." }, { status: 401 });

function failed(err: unknown, fallback: string) {
  return NextResponse.json(
    { error: err instanceof Error ? err.message : fallback },
    { status: 500 }
  );
}

export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return notSignedIn();
    const { data, error } = await supabase
      .from("youdoyou_workspaces")
      .select("id, payload")
      .eq("user_id", user.id)
      .like("id", `${LINKEDIN_ROW_PREFIX.replaceAll("_", "\\_")}%`);
    if (error) throw new Error(error.message);
    const jobs = mergeLinkedInQueues(
      [],
      (data || []).map((r) => withPay(r.payload as SavedLinkedInJob))
    );
    return NextResponse.json({ ok: true, jobs });
  } catch (err) {
    return failed(err, "Could not load your saved LinkedIn jobs.");
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return notSignedIn();

    const body = (await request.json().catch(() => null)) as {
      jobs?: unknown;
    } | null;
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

    const rowIds = [
      ...new Set(incoming.map((j) => linkedInRowId(linkedInJobKey(j)))),
    ];
    const { data: rows, error: readErr } = await supabase
      .from("youdoyou_workspaces")
      .select("id, payload")
      .eq("user_id", user.id)
      .in("id", rowIds);
    if (readErr) throw new Error(readErr.message);

    const merged = mergeLinkedInQueues(
      (rows || []).map((r) => r.payload as SavedLinkedInJob),
      incoming
    );
    const { error: writeErr } = await supabase
      .from("youdoyou_workspaces")
      .upsert(
        merged.map((job) => ({
          id: linkedInRowId(linkedInJobKey(job)),
          user_id: user.id,
          payload: job,
          updated_at: now,
        })),
        { onConflict: "user_id,id" }
      );
    if (writeErr) throw new Error(writeErr.message);

    return NextResponse.json({ ok: true, saved: merged.map(linkedInJobKey) });
  } catch (err) {
    return failed(err, "Could not save your LinkedIn jobs.");
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return notSignedIn();
    const body = (await request.json().catch(() => null)) as {
      keys?: unknown;
    } | null;
    const keys = (Array.isArray(body?.keys) ? body.keys : [])
      .filter((k): k is string => typeof k === "string" && k.length > 0)
      .slice(0, 500);
    if (keys.length > 0) {
      const { error } = await supabase
        .from("youdoyou_workspaces")
        .delete()
        .eq("user_id", user.id)
        .in("id", keys.map(linkedInRowId));
      if (error) throw new Error(error.message);
    }
    return NextResponse.json({ ok: true, removed: keys });
  } catch (err) {
    return failed(err, "Could not remove those jobs.");
  }
}
