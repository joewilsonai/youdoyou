import { requireAccess, routeError } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { InputError, readJsonObject } from "@/lib/bounded-fetch";
import { fetchJobFromUrl } from "@/lib/jd-fetcher";

export const maxDuration = 25;

export async function POST(request: Request) {
  try { await requireAccess(request, "external"); }
  catch(error) { return routeError(error); }
  try {
    const { url } = await readJsonObject(request, 8192);
    if (typeof url !== "string" || !url.trim()) {
      throw new InputError("Provide a job posting URL to fetch.");
    }

    const job = await fetchJobFromUrl(url, request.signal);
    return NextResponse.json({ job });
  } catch (err) {
    const message = err instanceof InputError
      ? err.message
      : "Could not read this posting. Paste the job description directly instead.";
    return NextResponse.json({ error: message }, { status: err instanceof InputError ? err.status : 400 });
  }
}
