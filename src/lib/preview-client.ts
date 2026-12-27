import { clearStudioStorage, openStudioStorage } from "@/lib/storage";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export interface PreviewAccess {
  status: "guest" | "active" | "waiting" | "closed";
  owner: boolean;
  enabled: boolean;
}

export async function readPreviewAccess(): Promise<PreviewAccess> {
  const res = await fetch("/api/access", {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error("Access check failed");
  const data = await res.json();
  if (
    !["guest", "active", "waiting", "closed"].includes(data?.status) ||
    typeof data.owner !== "boolean" ||
    typeof data.enabled !== "boolean" ||
    (data.owner && data.status !== "active")
  ) throw new Error("Invalid access response");

  return { status: data.status, owner: data.owner, enabled: data.enabled };
}

export async function signOutPreview() {
  const client = getSupabaseBrowserClient();
  if (!client) throw new Error("Sign-out unavailable");
  window.dispatchEvent(new CustomEvent("youdoyou:disconnect", { detail: null }));
  openStudioStorage(null);
  clearStudioStorage();
  const { error } = await client.auth.signOut();
  if (error) throw error;
  window.location.replace("/");
}

export async function setPreviewAI(enabled: boolean): Promise<boolean> {
  const res = await fetch("/api/owner", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok || (await res.json())?.enabled !== enabled) {
    throw new Error("AI setting unconfirmed");
  }
  return enabled;
}
