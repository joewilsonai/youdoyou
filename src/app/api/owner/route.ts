import { changeAiAccess, routeError } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    return Response.json(await changeAiAccess(request), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeError(error);
  }
}
