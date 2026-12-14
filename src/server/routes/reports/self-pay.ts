// src/server/routes/reports/self-pay.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { getOrComputeSelfPaySummary } from "@/server/cache/reportCache";
import { parsePeriod } from "@/server/http/requestParams";
import { meterRoute } from "@/server/firebase/readMeter";

export async function GET(request: NextRequest) {
  meterRoute("GET /api/reports/self-pay");
  try {
    await requireAdmin(request.headers.get("authorization"));
    const { searchParams } = new URL(request.url);
    const { year, month } = parsePeriod(searchParams);
    const forceRefresh = searchParams.get("refresh") === "1";
    const summary = await getOrComputeSelfPaySummary(getAdminDb(), year, month, forceRefresh);
    return NextResponse.json({ summary });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
