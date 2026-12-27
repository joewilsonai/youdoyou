import { realpath } from "node:fs/promises";
import { isAbsolute, sep } from "node:path";
import { isRecord, strings, validMaster } from "@/lib/ai-input";
import { serializeLiveBoardNotes, type BrainDumpCard } from "@/lib/board-sync";
import { navigationUrl } from "@/lib/direct-apply-utils";
import { prepareJobAlerts } from "@/lib/job-alerts";
import type { WorkdayBoard } from "@/lib/job-alerts-employers";
import { newAlertJobs } from "@/lib/morning-jobs";
import { membershipDenial, routeError } from "@/lib/rate-limit";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import type { ApplicationWorkspace } from "@/lib/types";

function reply(status: string, code: number, ready = 0, reservedMicros = 0) {
  return Response.json({ status, ready, reservedMicros }, {
    status: code, headers: { "Cache-Control": "private, no-store" },
  });
}

function workdayBoard(board: unknown): board is WorkdayBoard {
  if (!isRecord(board) || typeof board.company !== "string" || !board.company.trim()) return false;
  const site = navigationUrl(board.site);
  if (!site || !/^[\w-]+\.wd\d+\.myworkdayjobs\.com$/.test(site.hostname) ||
      !/^\/[\w-]+\/?$/.test(site.pathname) || site.search || site.hash) return false;
  return board.postings === undefined || (strings(board.postings) &&
    board.postings.every(posting => navigationUrl(posting)?.origin === site.origin));
}

function configuration() {
  const ownerId = process.env.YDY_OWNER_ID?.trim();
  const root = process.env.YDY_JOB_ALERTS_DIR;
  if (process.env.YDY_JOB_ALERTS_ENABLED !== "true" || !ownerId || !root || !isAbsolute(root)) return;
  try {
    const nearby: unknown = JSON.parse(process.env.YDY_JOB_ALERTS_NEARBY ?? "");
    const workday: unknown = JSON.parse(process.env.YDY_JOB_ALERTS_WORKDAY ?? "[]");
    if (!strings(nearby) || !nearby.length || nearby.some(place => !/^[\p{L}\p{M}.'’ -]+, *[A-Za-z]{2}$/u.test(place.trim())) ||
        !Array.isArray(workday) || !workday.every(workdayBoard)) return;
    return { root, ownerId, nearby, workday };
  } catch {
    return;
  }
}

type VaultPage = {
  version: string;
  vault?: { masterResume: unknown; boardCards: BrainDumpCard[] };
  workspaces: ApplicationWorkspace[];
  nextOffset: number | null;
  recentAlerts?: string[];
};

// A partial or mixed-revision list could cause a paid score for an already saved job.
async function ownerVault(ownerId: string) {
  const client = createSupabaseAdminClient();
  const existingWorkspaces: ApplicationWorkspace[] = [];
  const ids = new Set<string>();
  let version: string | null = null;
  let evidence;
  for (;;) {
    const offset = existingWorkspaces.length;
    const { data, error }: { data: VaultPage | null; error: unknown } = await client.rpc("youdoyou_read_vault", {
      p_user_id: ownerId, p_version: version, p_offset: offset,
    });
    if (error || !data || typeof data.version !== "string" || !data.version ||
        (version && data.version !== version) || !Array.isArray(data.workspaces) ||
        (offset && !data.workspaces.length) || offset + data.workspaces.length > 500) {
      throw new Error("Incomplete vault page.");
    }
    if (!offset) {
      version = data.version;
      const recent = data.recentAlerts ?? [];
      if (!data.vault || !validMaster(data.vault.masterResume) || !Array.isArray(data.vault.boardCards) ||
          !strings(recent)) return;
      evidence = {
        masterResume: data.vault.masterResume,
        liveBoardNotes: serializeLiveBoardNotes(data.vault.boardCards),
        recent,
      };
    }
    for (const workspace of data.workspaces) {
      if (typeof workspace?.id !== "string" || !workspace.id || ids.has(workspace.id) ||
          typeof workspace.job?.id !== "string" || !workspace.job.id) {
        throw new Error("Incomplete saved job.");
      }
      ids.add(workspace.id);
      existingWorkspaces.push(workspace);
    }
    if (data.nextOffset === null) return evidence && { ...evidence, existingWorkspaces };
    if (data.nextOffset !== existingWorkspaces.length || !data.workspaces.length) {
      throw new Error("Incomplete saved jobs.");
    }
  }
}

// Next can expose an empty stream even for a POST with no payload.
async function emptyPost(request: Request) {
  if (new URL(request.url).search || request.headers.has("transfer-encoding") ||
      (request.headers.get("content-length") ?? "0") !== "0") return false;
  if (!request.body) return true;
  const reader = request.body.getReader();
  const { done } = await reader.read();
  if (!done) void reader.cancel().catch(() => {});
  return done;
}

export async function POST(request: Request) {
  const config = configuration();
  if (!config) return reply("disabled", 404);
  const { root, ownerId } = config;
  try {
    const headers = request.headers;
    if (request.method !== "POST" ||
        (!headers.get("origin") && headers.get("x-ydy-prepare-alerts") !== "true") ||
        ["x-byok-key", "x-gemini-key", "x-openrouter-key"].some(name => headers.has(name))) {
      return reply("denied", 403);
    }
    if (!await emptyPost(request)) return reply("invalid", 400);
    // A status check can admit a preview member. Reject other accounts before it.
    const session = await createSupabaseServerClient();
    const { data, error } = await session.auth.getUser();
    const user = data?.user;
    if (error || !user?.id || user.is_anonymous) return reply("denied", 401);
    if (user.id !== ownerId) return reply("denied", 403);
    // This also verifies any supplied origin, even with the explicit header.
    const denial = await membershipDenial(user, request);
    if (denial) return reply("denied", denial.status);

    const directory = await realpath(root).catch(() => null);
    const app = await realpath(/*turbopackIgnore: true*/ process.cwd());
    if (!directory || directory === app || directory.startsWith(app + sep)) return reply("disabled", 404);

    const vault = await ownerVault(ownerId);
    if (!vault) return reply("incomplete", 409);
    const { existingWorkspaces, recent, masterResume, liveBoardNotes } = vault;
    const result = await prepareJobAlerts(request, {
      ...config, existingWorkspaces, masterResume, liveBoardNotes,
    });
    if (result.status === "denied") return reply("denied", 403);
    const ready = newAlertJobs(existingWorkspaces, result.ready, recent);
    return reply(result.status, 200, ready.length, result.reservedMicros);
  } catch (error) {
    const code = routeError(error).status;
    return reply(code === 403 || code === 401 ? "denied" : "unavailable", code);
  }
}
