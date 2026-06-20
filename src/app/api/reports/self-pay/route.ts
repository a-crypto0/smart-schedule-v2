import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { getOrComputeSelfPaySummary } from "@/lib/reportCache";

export const runtime = "nodejs";

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "admin-required" || message === "active-user-required") return 403;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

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
    const summary = await getOrComputeSelfPaySummary(getAdminDb(), year, month, forceRefresh);
    return NextResponse.json({ summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}
