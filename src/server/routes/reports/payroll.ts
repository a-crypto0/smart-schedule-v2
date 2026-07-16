import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { getOrComputePayrollSummary } from "@/server/cache/reportCache";

export const runtime = "nodejs";

function parsePeriod(searchParams: URLSearchParams): { year: number; month: number } {
  const year = Number(searchParams.get("year"));
  const month = Number(searchParams.get("month"));
  if (
    !Number.isInteger(year) || year < 2020 || year > 2100 ||
    !Number.isInteger(month) || month < 1 || month > 12
  ) {
    throw new Error("invalid-report-params");
  }
  return { year, month };
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request.headers.get("authorization"));
    const { searchParams } = new URL(request.url);
    const { year, month } = parsePeriod(searchParams);
    const forceRefresh = searchParams.get("refresh") === "1";
    const summary = await getOrComputePayrollSummary(getAdminDb(), year, month, forceRefresh);
    return NextResponse.json({ summary });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
