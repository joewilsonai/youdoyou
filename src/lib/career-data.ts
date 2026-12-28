import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { VaultError } from "./vault-sync";

/** Bound the actual request stream, including requests without Content-Length. */
export async function readCareerBody(request: Request, limit: number) {
  const tooLarge = new VaultError(413, "This update is too large. Try a smaller batch.");
  const invalid = new VaultError(400, "Expected a JSON object.");
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge;
  const reader = request.body?.getReader();
  if (!reader) throw invalid;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => undefined);
        throw tooLarge;
      }
      text += decoder.decode(value, { stream: true });
    }
    const body: unknown = JSON.parse(text + decoder.decode());
    if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid;
    return body as Record<string, unknown>;
  } catch (err) {
    throw err === tooLarge ? tooLarge : invalid;
  } finally {
    reader.releaseLock();
  }
}

export function careerFailure(err: unknown, fallback: string) {
  let status = 500;
  let error = fallback;
  const code = (err as { code?: string } | null)?.code;
  if (err instanceof VaultError) {
    status = err.status;
    error = err.message;
  } else if (code === "PT409") {
    status = 409;
    error = "Your saved data changed. Reload before making more changes.";
  } else if (code === "PT413") {
    status = 413;
    error = "Storage limit reached. Remove saved jobs or shorten this update and try again.";
  } else if (code === "PT400" || code === "22023") {
    status = 400;
    error = "Invalid update.";
  }
  return NextResponse.json({ authenticated: true, error }, { status });
}

/** The server supplies the verified user ID. A user-initiated wipe also needs
 * the exact revision displayed in the tab. Account closure uses the admin path. */
export async function deleteCareerData(
  admin: Pick<SupabaseClient, "rpc">,
  userId: string,
  version?: string
): Promise<void> {
  const { data, error } = await admin.rpc("youdoyou_clear_career_data", {
    p_user_id: userId,
    p_version: version ?? null,
  });
  if (error) throw error;
  if (data !== true) throw new Error("Could not clear career data.");
  const root = process.env.YDY_JOB_ALERTS_DIR;
  if (root && userId === process.env.YDY_OWNER_ID?.trim()) {
    const { alertFiles } = await import("./job-alerts-files");
    const files = await alertFiles(root, userId, false);
    await files.clearGeneratedFiles();
  }
}
