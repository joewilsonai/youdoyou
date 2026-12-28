import { createServerClient } from "@supabase/ssr";
import { createClient, type User } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { readInput } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { signInMode } from "@/lib/supabase/sign-in";

const headers = { "Cache-Control": "private, no-store" };
const sent = () => Response.json({ ok: true }, { headers });
const refused = (status = 400) => Response.json({ ok: false }, { headers, status });

export async function POST(request: NextRequest) {
  if (signInMode(request) !== "email") return refused(404);
  if (request.headers.get("origin") !== process.env.YDY_APP_ORIGIN?.trim()) return refused(403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    return refused(415);

  let body: { email?: unknown; code?: unknown };
  try {
    body = await readInput(request);
  } catch {
    return refused();
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const { code } = body;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      (code !== undefined && (typeof code !== "string" || !/^\d{6,10}$/.test(code)))) return refused();

  const id = process.env.YDY_OWNER_ID!.trim();
  const isOwner = (user?: User | null) =>
    user?.id === id && !user.is_anonymous && !!user.email_confirmed_at && user.email?.toLowerCase() === email;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  try {
    // Only the provisioned account can receive a code. Give the same response
    // for other addresses, delivery errors and Supabase's send cooldown.
    const { data, error } = await createSupabaseAdminClient().auth.admin.getUserById(id);
    if (error || !isOwner(data.user)) return code === undefined ? sent() : refused();
    if (code === undefined) {
      const client = createClient(url, key, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      });
      await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
      return sent();
    }

    // Supabase writes cookies before verifyOtp resolves. Stage them on a fresh
    // response and discard that response unless both identities match the owner.
    const verified = NextResponse.json({ ok: true }, { headers });
    const client = createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookies, cacheHeaders) {
          for (const { name, value, options } of cookies)
            verified.cookies.set(name, value, { ...options, secure: request.nextUrl.protocol === "https:" });
          for (const [name, value] of Object.entries(cacheHeaders)) verified.headers.set(name, value);
        },
      },
    });
    const result = await client.auth.verifyOtp({ email, token: code, type: "email" });
    if (result.error || !isOwner(result.data.user) || !isOwner(result.data.session?.user) ||
        !result.data.session?.access_token || !result.data.session.refresh_token ||
        !verified.cookies.getAll().some(cookie => cookie.value)) return refused();
    return verified;
  } catch {
    return code === undefined ? sent() : refused();
  }
}
