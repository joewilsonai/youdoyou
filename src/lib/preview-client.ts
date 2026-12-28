import { clearStudioStorage, openStudioStorage } from "@/lib/storage";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export interface PreviewAccess {
  status: "guest" | "active" | "waiting" | "closed";
  owner: boolean;
  enabled: boolean;
  login?: "email" | "google";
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

  const access: PreviewAccess = { status: data.status, owner: data.owner, enabled: data.enabled };
  if (data.status === "guest" && (data.login === "email" || data.login === "google"))
    access.login = data.login;
  return access;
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

// Return to the extension handoff after Google redirects to the normal
// callback. Keep job IDs in this tab, out of the provider redirect URL.
const returnKey = "ydy.owner-return";
export function ownerLanding(url: URL) {
  const params = new URLSearchParams();
  const mode = url.searchParams.get("import");
  if (mode === "linkedin" || mode === "inbox") {
    params.set("import", mode);
    const jobId = url.searchParams.get("jobId");
    if (mode === "linkedin" && jobId && jobId.length <= 256 && !/[\u0000-\u001f]/.test(jobId))
      params.set("jobId", jobId);
    return "/studio?" + params.toString();
  }
  const path = url.pathname === "/" ? url.searchParams.get("view") : url.pathname.slice(1);
  return path === "studio" || path === "extension" ? "/" + path : "/";
}

export function ownerSignInPath() {
  if (typeof window === "undefined") return "/";
  const destination = new URL(ownerLanding(new URL(window.location.href)), window.location.origin);
  if (destination.pathname === "/") return "/";
  destination.searchParams.set("view", destination.pathname.slice(1));
  return "/" + destination.search;
}

export function rememberOwnerLanding() {
  try {
    sessionStorage.setItem(returnKey, ownerLanding(new URL(location.href)));
  } catch { /* Without session storage, sign-in can still finish at home. */ }
}

export function resumeOwnerLanding() {
  let path = ownerLanding(new URL(location.href));
  try {
    const saved = sessionStorage.getItem(returnKey);
    sessionStorage.removeItem(returnKey);
    if (saved && path === "/") path = ownerLanding(new URL(saved, location.origin));
  } catch { /* Ignore unreadable state. */ }
  if (path === "/") return false;
  location.replace(path);
  return true;
}
