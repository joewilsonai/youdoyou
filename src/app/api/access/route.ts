import { getAccess, routeError } from "@/lib/rate-limit";
import { signInMode } from "@/lib/supabase/sign-in";

export async function GET(request: Request) {
  try {
    const access = await getAccess();
    const login = access.status === "guest" ? signInMode(request) : undefined;
    return Response.json({ ...access, login }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeError(error);
  }
}
