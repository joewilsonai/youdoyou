import { NextResponse } from "next/server";
import { extractClientIp, getFreeQuotaStatus } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const ip = extractClientIp(request.headers);
  const quota = getFreeQuotaStatus(ip);
  return NextResponse.json(quota);
}
