import { NextResponse } from "next/server";
import {
  extractClientIp,
  getFreeQuotaStatus,
  isUnlimitedQuotaUser,
} from "@/lib/rate-limit";

export async function GET(request: Request) {
  const ip = extractClientIp(request.headers);
  const unlimited = await isUnlimitedQuotaUser();
  const quota = getFreeQuotaStatus(ip, unlimited);
  return NextResponse.json(quota);
}
