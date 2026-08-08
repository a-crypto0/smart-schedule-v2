import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { getOrComputeMonthlyUsage } from "@/server/cache/reportCache";
import { canReadAllClients, hasAnyRole } from "@/domain/access/roles";

export const runtime = "nodejs";

function parseYear(searchParams: URLSearchParams): number {
  const year = Number(searchParams.get("year"));
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("invalid-report-params");
  return year;
}

/**
 * 이월 계산용 월별 사용량 요약.
 *
 * 캐시는 조직 전체 기준으로 1건만 계산하고, 응답은 호출자가 볼 수 있는 대상자로 좁힌다.
 * (admin·coach는 전체, staff는 담당 대상자만 — 달력 가시성 규칙과 동일.)
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 이월·연간 한도 요약은 대상자 운영 지표라 편집자/전체 조회 권한자만 받는다.
    if (!canReadAllClients(user) && !hasAnyRole(user, ["staff"])) throw new Error("editor-required");

    const { searchParams } = new URL(request.url);
    const year = parseYear(searchParams);
    const forceRefresh = searchParams.get("refresh") === "1";

    const db = getAdminDb();
    const entries = await getOrComputeMonthlyUsage(db, year, forceRefresh);

    if (canReadAllClients(user)) return NextResponse.json({ entries });

    // staff — 담당 대상자만. clients 조회는 담당 건수만큼이라 부담이 작다.
    const assignedSnap = await db
      .collection("clients")
      .where("assignedStaffIds", "array-contains", user.uid)
      .get();
    const allowed = new Set(assignedSnap.docs.map((doc) => doc.id));
    return NextResponse.json({ entries: entries.filter((entry) => allowed.has(entry.clientId)) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
