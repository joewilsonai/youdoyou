import { getAccess, routeError } from "@/lib/rate-limit";

export async function GET() {
  try {
    return Response.json(await getAccess(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeError(error);
  }
}
