import { NextResponse } from "next/server";
import { readInput, authorizeRun, routeError } from "@/lib/rate-limit";
import { validOptions, type RunOptions } from "@/lib/ai-input";

export async function POST(request: Request) {
  try {
    const body = await readInput<RunOptions>(request);
    if (!validOptions(body)) {
      return NextResponse.json({ error: "Check voice settings." }, { status: 400 });
    }
    const { owner } = await authorizeRun(request, body, "live-session");
    // A token expiry alone cannot limit an already-connected session.
    return NextResponse.json(
      { error: "Voice interviews are paused. You can still add notes by typing." },
      { status: owner ? 503 : 403 }
    );
  } catch (error) {
    return routeError(error);
  }
}
