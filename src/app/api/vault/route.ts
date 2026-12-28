import { serializeLiveBoardNotes } from "@/lib/board-sync";
import { membershipDenial } from "@/lib/rate-limit";
import { cancelSpillVoice } from "@/lib/spill-voice-server";
import { NextResponse } from "next/server";
import { careerFailure, deleteCareerData, readCareerBody } from "@/lib/career-data";
import { isReservedRowId } from "@/lib/linkedin-queue";
import { sanitizeLizMemory } from "@/lib/storage";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from "@/lib/supabase/server";
import { VAULT_REQUEST_BYTES, VaultError } from "@/lib/vault-sync";

const uuid = (v: unknown): v is string => typeof v === "string" &&
  /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const invalid = () => new VaultError(400, "Invalid vault update.");
const noStore = { "Cache-Control": "private, no-store" };

async function currentUser() {
  if (process.env.YDY_DEDICATED_DB !== "true") return null;
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  return error ? null : user;
}

export async function GET(request: Request) {
  try {
    const user = await currentUser();
    if (!user) {
      return NextResponse.json({ authenticated: false, user: null }, { headers: noStore });
    }
    const denial=await membershipDenial(user,request);
    if(denial) return denial;
    const query = new URL(request.url).searchParams;
    const offset = Number(query.get("offset") || 0);
    const version = query.get("version");
    if (!Number.isInteger(offset) || offset < 0 || offset > 500 ||
        ((offset || version !== null) && !uuid(version))) throw invalid();

    const { data, error } = await createSupabaseAdminClient().rpc("youdoyou_read_vault", {
      p_user_id: user.id,
      p_offset: offset,
      p_version: version,
    });
    if (error) throw error;
    if (!data?.version || !Array.isArray(data.workspaces) ||
        (!offset && (!data.vault || !Array.isArray(data.lizMemory)))) {
      throw new Error("Incomplete vault page.");
    }

    const root = process.env.YDY_JOB_ALERTS_DIR;
    let morning;
    if (!offset && root && process.env.YDY_JOB_ALERTS_ENABLED === "true" &&
        user.id === process.env.YDY_OWNER_ID?.trim() && data.vault.masterResume) {
      try {
        const { readReadyJobAlerts } = await import("@/lib/job-alerts");
        const { ready } = await readReadyJobAlerts(request, {
          root, ownerId: user.id, masterResume: data.vault.masterResume,
          liveBoardNotes: serializeLiveBoardNotes(data.vault.boardCards ?? []),
        });
        if (Array.isArray(ready) && ready.length <= 5 &&
            Buffer.byteLength(JSON.stringify(ready)) <= 1024 * 1024) {
          morning = { ready, recent: data.recentAlerts };
        }
      } catch {
        // An unavailable inbox must never lock the owner out of their saved board.
        morning = { unavailable: true };
      }
    }

    return NextResponse.json({
      authenticated: true,
      extensionAllowed: process.env.NEXT_PUBLIC_ENABLE_EXTENSION === "true" &&
        (user.id === process.env.YDY_OWNER_ID?.trim() || /^[a-p]{32}$/.test(process.env.YDY_CHROME_STORE_ID?.trim() || "")),
      morning,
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
      version: data.version,
      vaultCreatedAt: data.vaultCreatedAt,
      vault: data.vault,
      workspaces: data.workspaces,
      nextOffset: data.nextOffset,
      lizMemory: !offset ? sanitizeLizMemory(data.lizMemory) : undefined,
    }, { headers: noStore });
  } catch (err) {
    return careerFailure(err, "We couldn't load your saved career data.");
  }
}

function checkOwner(body: Record<string, unknown>, ownerId: string) {
  if (!uuid(body.version) || typeof body.ownerId !== "string") {
    throw new VaultError(428, "Reload your vault before making changes.");
  }
  if (body.ownerId !== ownerId) {
    throw new VaultError(409, "The signed-in account changed. Reload your vault.");
  }
  return body.version;
}

function jobId(id: unknown) {
  if (typeof id !== "string" || !id.trim() || id.length > 256) throw invalid();
  return !isReservedRowId(id);
}

function vaultPatch(body: Record<string, unknown>, last: boolean) {
  const { workspaces, deletedIds, onboardingCompleted, masterResume, boardCards, lizMemory } = body;
  if (workspaces !== undefined && !Array.isArray(workspaces)) throw invalid();
  const jobs = (workspaces ?? []).filter((w) => jobId(w?.id) && !w.isDemo);
  for (const job of jobs) {
    if (job.updatedAt !== undefined) {
      if (typeof job.updatedAt !== "string" || !Number.isFinite(Date.parse(job.updatedAt))) {
        throw invalid();
      }
      job.updatedAt = new Date(job.updatedAt).toISOString();
    }
  }
  const ids = new Set(jobs.map((w) => w.id));
  if (ids.size !== jobs.length) throw invalid();
  if (jobs.length > 500 || jobs.some((w) => Buffer.byteLength(JSON.stringify(w)) > 512 * 1024)) {
    throw new VaultError(413, "Too many jobs or a job is too large to save.");
  }
  const patch: Record<string, unknown> = { workspaces: jobs };
  if (deletedIds !== undefined) {
    if (!Array.isArray(deletedIds) || deletedIds.length > 500 ||
        deletedIds.some((id) => ids.has(id))) throw invalid();
    patch.deletedIds = deletedIds.filter(jobId);
  }
  if (onboardingCompleted !== undefined) {
    if (typeof onboardingCompleted !== "boolean") throw invalid();
    patch.onboardingCompleted = onboardingCompleted;
  }
  if (masterResume !== undefined) {
    if (typeof masterResume !== "object" || Array.isArray(masterResume)) throw invalid();
    patch.masterResume = masterResume;
  }
  if (boardCards !== undefined) {
    if (!Array.isArray(boardCards)) throw invalid();
    patch.boardCards = boardCards;
  }
  if (lizMemory !== undefined) {
    if (!Array.isArray(lizMemory)) throw invalid();
    patch.lizMemory = sanitizeLizMemory(lizMemory);
  }
  if (!last && (!jobs.length || Object.keys(patch).length > 1)) throw invalid();
  return patch;
}

export async function PUT(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

    const denial=await membershipDenial(user,request);
    if(denial) return denial;
    const body = await readCareerBody(request, VAULT_REQUEST_BYTES);
    const version = checkOwner(body, user.id);
    const { batch = null, part = 0, last = true } = body;
    if (typeof part !== "number" || !Number.isInteger(part) || part < 0 || part > 8 ||
        typeof last !== "boolean" || (!last && part === 8) ||
        ((part || !last || batch !== null) && !uuid(batch))) {
      throw invalid();
    }
    const { data, error } = await createSupabaseAdminClient().rpc("youdoyou_save_vault", {
      p_user_id: user.id,
      p_version: version,
      p_batch: batch,
      p_part: part,
      p_last: last,
      p_patch: vaultPatch(body, last),
    });
    if (error) throw error;
    if (!last && data?.staged) return NextResponse.json({ staged: true }, { status: 202 });
    if (!last || !data?.version || !data.savedAt) throw new Error("Unconfirmed save.");
    return NextResponse.json({ ok: true, version: data.version, savedAt: data.savedAt });
  } catch (err) {
    return careerFailure(err, "Could not save vault.");
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    const denial=await membershipDenial(user,request);
    if(denial) return denial;
    const version = checkOwner(await readCareerBody(request, 1024), user.id);
    await cancelSpillVoice(user.id);
    await deleteCareerData(createSupabaseAdminClient(), user.id, version);
    return NextResponse.json({ ok: true, wiped: true });
  } catch (err) {
    return careerFailure(err, "Could not wipe career data.");
  }
}
