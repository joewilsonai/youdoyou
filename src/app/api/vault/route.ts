import { NextResponse } from "next/server";
import type { BrainDumpCard } from "@/lib/board-sync";
import { isReservedRowId, LIZ_MEMORY_ROW_ID } from "@/lib/linkedin-queue";
import { sanitizeLizMemory } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  ApplicationWorkspace,
  LizMemoryEntry,
  MasterResume,
} from "@/lib/types";

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ authenticated: false, user: null });
    }

    const [vaultRead, jobsRead] = await Promise.all([
      supabase
        .from("youdoyou_vaults")
        .select("onboarding_completed, master_resume, board_cards, updated_at")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("youdoyou_workspaces")
        .select("id, payload, updated_at")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false }),
    ]);

    // Never answer a failed read with an empty account: the page saves what it
    // loaded, so the emptiness would replace the person's jobs and resume.
    const readError = vaultRead.error || jobsRead.error;
    if (readError) {
      console.error("Vault read failed:", readError.code, readError.message);
      return NextResponse.json(
        {
          authenticated: true,
          error: "We couldn't load your saved career data.",
        },
        { status: 500 }
      );
    }

    const vault = vaultRead.data;
    const allRows = jobsRead.data || [];
    const lizRow = allRows.find((r) => r.id === LIZ_MEMORY_ROW_ID);
    const lizPayload = lizRow?.payload as { entries?: LizMemoryEntry[] } | undefined;
    const lizMemory = Array.isArray(lizPayload?.entries)
      ? sanitizeLizMemory(lizPayload.entries)
      : [];

    const workspaces = allRows
      .filter((r) => !isReservedRowId(r.id as string))
      .map((r) => r.payload as ApplicationWorkspace);

    return NextResponse.json({
      authenticated: true,
      user: {
        id: user.id,
        email: user.email || "",
        name:
          (user.user_metadata?.full_name as string) ||
          (user.user_metadata?.name as string) ||
          user.email?.split("@")[0] ||
          "Member",
        avatarUrl: (user.user_metadata?.avatar_url as string) || "",
      },
      vault: vault
        ? {
            onboardingCompleted: Boolean(vault.onboarding_completed),
            masterResume: vault.master_resume as MasterResume | null,
            boardCards: (vault.board_cards as BrainDumpCard[]) || [],
            updatedAt: vault.updated_at,
          }
        : {
            onboardingCompleted: false,
            masterResume: null,
            boardCards: [],
            updatedAt: null,
          },
      workspaces,
      lizMemory,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not load your vault.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }

    const body = (await request.json()) as {
      onboardingCompleted?: boolean;
      masterResume?: MasterResume | null;
      boardCards?: BrainDumpCard[];
      workspaces?: ApplicationWorkspace[];
      lizMemory?: LizMemoryEntry[];
    };

    const now = new Date().toISOString();

    const vaultPayload: Record<string, unknown> = {
      user_id: user.id,
      updated_at: now,
    };
    if (typeof body.onboardingCompleted === "boolean") {
      vaultPayload.onboarding_completed = body.onboardingCompleted;
    }
    if (body.masterResume !== undefined) {
      vaultPayload.master_resume = body.masterResume;
    }
    if (body.boardCards !== undefined) {
      vaultPayload.board_cards = body.boardCards;
    }

    const { error: vaultErr } = await supabase
      .from("youdoyou_vaults")
      .upsert(vaultPayload, { onConflict: "user_id" });

    if (vaultErr) {
      throw new Error(vaultErr.message);
    }

    if (Array.isArray(body.workspaces)) {
      const nonDemo = body.workspaces.filter(
        (w) => !w.isDemo && !isReservedRowId(w.id)
      );
      const keepIds = nonDemo.map((w) => w.id);

      // Remove deleted workspaces cleanly (never touch Liz memory or saved LinkedIn jobs)
      const { data: existingRows } = await supabase
        .from("youdoyou_workspaces")
        .select("id")
        .eq("user_id", user.id);

      const toDelete = (existingRows || [])
        .map((r) => r.id as string)
        .filter((id) => !isReservedRowId(id) && !keepIds.includes(id));

      if (toDelete.length > 0) {
        await supabase
          .from("youdoyou_workspaces")
          .delete()
          .eq("user_id", user.id)
          .in("id", toDelete);
      }

      if (nonDemo.length > 0) {
        const upserts = nonDemo.map((w) => ({
          id: w.id,
          user_id: user.id,
          payload: w,
          updated_at: w.updatedAt || now,
        }));
        const { error: wsErr } = await supabase
          .from("youdoyou_workspaces")
          .upsert(upserts, { onConflict: "user_id,id" });
        if (wsErr) throw new Error(wsErr.message);
      }
    }

    if (Array.isArray(body.lizMemory)) {
      const cleanMemory = sanitizeLizMemory(body.lizMemory);
      if (cleanMemory.length === 0) {
        await supabase
          .from("youdoyou_workspaces")
          .delete()
          .eq("user_id", user.id)
          .eq("id", LIZ_MEMORY_ROW_ID);
      } else {
        const { error: memErr } = await supabase
          .from("youdoyou_workspaces")
          .upsert(
            {
              id: LIZ_MEMORY_ROW_ID,
              user_id: user.id,
              payload: { entries: cleanMemory },
              updated_at: now,
            },
            { onConflict: "user_id,id" }
          );
        if (memErr) throw new Error(memErr.message);
      }
    }

    return NextResponse.json({ ok: true, savedAt: now });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not save vault.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * 1-click hard wipe of ALL user career data in Supabase (Master CV, YouDoYouCanvas, Pipeline, Usage)
 * while leaving their Google sign-in active if they want a fresh start.
 */
export async function DELETE() {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }

    await Promise.all([
      supabase.from("youdoyou_workspaces").delete().eq("user_id", user.id),
      supabase.from("youdoyou_vaults").delete().eq("user_id", user.id),
      supabase.from("youdoyou_usage").delete().eq("user_id", user.id),
    ]);

    return NextResponse.json({ ok: true, wiped: true });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not wipe career data.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
