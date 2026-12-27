import type { SupabaseClient } from "@supabase/supabase-js";

const CAREER_TABLES = [
  "youdoyou_workspaces",
  "youdoyou_vaults",
  "youdoyou_usage",
] as const;

/** Deletes everything YouDoYou stores for one person. Throws if any part of it failed. */
export async function deleteCareerData(
  supabase: Pick<SupabaseClient, "from">,
  userId: string
): Promise<void> {
  const results = await Promise.all(
    CAREER_TABLES.map((table) =>
      supabase.from(table).delete().eq("user_id", userId)
    )
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
}
