import { NextResponse } from "next/server";
import { deleteCareerData } from "@/lib/career-data";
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

    // 1. Does this login also belong to another app? Ask before anything is
    //    deleted, and stop if the answer can't be read.
    const { data: sharedProfile, error: profileErr } = await admin
      .from("profiles")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (profileErr) throw new Error(profileErr.message);

    // 2. Hard-delete every YouDoYou record
    await deleteCareerData(admin, user.id);

    // 3. Remove the login itself, unless another app uses it
    let authUserDeleted = false;
    let sharedIdentityPreserved = false;

    if (!sharedProfile) {
      const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
      if (delErr) {
        throw new Error(`Data purged, but auth deletion returned: ${delErr.message}`);
      }
      authUserDeleted = true;
    } else {
      sharedIdentityPreserved = true;
    }

    // 4. Clear active session cookie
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
