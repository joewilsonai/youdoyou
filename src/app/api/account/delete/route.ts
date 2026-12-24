import { NextResponse } from "next/server";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from "@/lib/supabase/server";

/**
 * Permanently deletes ALL YouDoYou user data from Supabase AND removes the
 * Supabase Auth user record (unless the identity also owns an active profile
 * in another shared app on this Supabase instance, in which case 100% of
 * YouDoYou data is purged and the session is signed out cleanly).
 */
export async function POST() {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }

    const admin = createSupabaseAdminClient();

    // 1. Hard-delete every YouDoYou record immediately
    await Promise.all([
      admin.from("youdoyou_workspaces").delete().eq("user_id", user.id),
      admin.from("youdoyou_vaults").delete().eq("user_id", user.id),
      admin.from("youdoyou_usage").delete().eq("user_id", user.id),
    ]);

    // 2. Check if this auth.users identity belongs to another app before deleting auth row
    let authUserDeleted = false;
    let sharedIdentityPreserved = false;

    const { data: sharedProfile } = await admin
      .from("profiles")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();

    if (!sharedProfile) {
      const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
      if (delErr) {
        throw new Error(`Data purged, but auth deletion returned: ${delErr.message}`);
      }
      authUserDeleted = true;
    } else {
      sharedIdentityPreserved = true;
    }

    // 3. Clear active session cookie
    await supabase.auth.signOut();

    return NextResponse.json({
      ok: true,
      dataPurged: true,
      authUserDeleted,
      sharedIdentityPreserved,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Account deletion failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
