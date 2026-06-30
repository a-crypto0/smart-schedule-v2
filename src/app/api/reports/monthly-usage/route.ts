import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/lib/firebase-admin";
import { getOrComputeMonthlyUsage } from "@/lib/reportCache";
import { canReadAllClients } from "@/utils/roles";

export const runtime = "nodejs";

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "active-user-required" || message === "reader-required") return 403;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

function parseYear(searchParams: URLSearchParams): number {
  const year = Number(searchParams.get("year"));
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    throw new Error("invalid-report-params");
  }
  return year;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 이월 요약은 센터 전체 조회 권한자(admin/staff/coach)만 사용한다(관리자 요약 패널 전용).
    if (!canReadAllClients(user)) throw new Error("reader-required");
    const { searchParams } = new URL(request.url);
    const year = parseYear(searchParams);
    const forceRefresh = searchParams.get("refresh") === "1";
    const usage = await getOrComputeMonthlyUsage(getAdminDb(), year, forceRefresh);
    return NextResponse.json({ usage });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}
