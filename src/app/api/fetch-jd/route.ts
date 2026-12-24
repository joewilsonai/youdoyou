import { NextResponse } from "next/server";
import { fetchJobFromUrl } from "@/lib/jd-fetcher";

export const maxDuration = 25;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { url?: string };
    if (!body.url || typeof body.url !== "string" || !body.url.trim()) {
      return NextResponse.json(
        { error: "Provide a job posting URL to fetch." },
        { status: 400 }
      );
    }

    const job = await fetchJobFromUrl(body.url);
    return NextResponse.json({ job });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch job posting.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
