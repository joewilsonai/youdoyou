import { NextResponse } from "next/server";
import { signInMode } from "@/lib/supabase/sign-in";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function returnUrl(requestUrl: URL) {
  const home = new URL("/", requestUrl.origin);
  const next = requestUrl.searchParams.get("next");
  if (!next?.startsWith("/") || next.startsWith("//") || next.includes("\\")) {
    return home;
  }
  try {
    const target = new URL(next, home);
    // Check the parsed URL too. URL parsing normalizes whitespace and dot segments.
    if (target.origin !== home.origin || /^\/[/\\]/.test(decodeURIComponent(target.pathname))) {
      return home;
    }
    return target;
  } catch {
    return home;
  }
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");

  if (code || requestUrl.searchParams.has("error")) {
    try {
      if (!code || signInMode(request) !== "google") throw new Error("Sign-in unavailable");
      const supabase = await createSupabaseServerClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) throw error;
    } catch {
      const home = new URL("/", requestUrl.origin);
      home.searchParams.set("auth_error", "Sign-in failed. Please try again.");
      return NextResponse.redirect(home);
    }
  }

  return NextResponse.redirect(returnUrl(requestUrl));
}
