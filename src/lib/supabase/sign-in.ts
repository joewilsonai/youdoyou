// Server-side only. Neither the owner's UUID nor the email goes in the guest response.
const userId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function signInMode(request: Request) {
  const origin = process.env.YDY_APP_ORIGIN?.trim();
  const owner = process.env.YDY_OWNER_ID?.trim();
  if (!origin || !owner || !userId.test(owner) ||
      process.env.YDY_DEDICATED_DB !== "true" ||
      process.env.NEXT_PUBLIC_YDY_DEDICATED_DB !== "true" ||
      !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      !process.env.SUPABASE_SERVICE_ROLE_KEY) return;

  // Next may normalize a loopback IP to localhost in request.url.
  const url = new URL(request.url);
  const host = request.headers.get("host")?.toLowerCase() || url.host;
  if (origin !== url.protocol + "//" + host ||
      (url.protocol !== "https:" && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))) return;

  if (process.env.YDY_OWNER_EMAIL_LOGIN === "true") {
    if (process.env.YDY_PREVIEW_OPEN === "false") return "email";
    return;
  }
  return "google";
}
