import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { getOrComputeMonthlyUsage } from "@/server/cache/reportCache";
import { canReadAllClients, hasAnyRole, hasRole } from "@/domain/access/roles";

export const runtime = "nodejs";

function parseYear(searchParams: URLSearchParams): number {
  const year = Number(searchParams.get("year"));
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("invalid-report-params");
  return year;
}

/**
 * `through`(1~12)는 "이 달 **이전**까지만 필요하다"는 뜻이다. 이월은 전월까지만 쓰므로
 * 이 값을 주면 편집 중인 당월이 조립 대상에서 빠져 저장이 응답 캐시를 깨지 않는다.
 */
function parseThroughMonth(searchParams: URLSearchParams): number | undefined {
  const raw = searchParams.get("through");
  if (raw === null) return undefined;
  const month = Number(raw);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error("invalid-report-params");
  return month;
}

/**
 * 이월 계산용 월별 사용량 요약.
 *
 * 캐시는 조직 전체 기준으로 월별 1건씩 계산하고, 응답은 호출자가 볼 수 있는 대상자로 좁힌다.
 * (admin·coach는 전체, staff는 담당 대상자만 — 달력 가시성 규칙과 동일.)
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 이월·연간 한도 요약은 대상자 운영 지표라 편집자/전체 조회 권한자만 받는다.
    if (!canReadAllClients(user) && !hasAnyRole(user, ["staff"])) throw new Error("editor-required");

    const { searchParams } = new URL(request.url);
    const year = parseYear(searchParams);
    // 강제 재계산은 관리자만. staff에게 열어두면 아무나 13개월 재스캔을 반복 유발할 수 있고,
    // 그 비용은 무료 한도(읽기 50,000/일)에서 그대로 나간다. payroll·self-pay는 이미 admin 전용이다.
    const forceRefresh = searchParams.get("refresh") === "1" && hasRole(user, "admin");
    const throughMonth = parseThroughMonth(searchParams);

    const db = getAdminDb();
    const entries = await getOrComputeMonthlyUsage(db, year, forceRefresh, throughMonth);

    if (canReadAllClients(user)) return NextResponse.json({ entries });

    // 주거코치는 센터 전체 집계를 받지 않는다 — **명시한 대상자만**.
    // (대상자를 검색으로 하나씩 여는 역할이라 전체 합계를 줄 이유가 없다.)
    if (hasRole(user, "coach") && !hasAnyRole(user, ["staff"])) {
      const requested = new Set(
        (searchParams.get("clientIds") ?? "").split(",").map((id) => id.trim()).filter(Boolean),
      );
      return NextResponse.json({ entries: entries.filter((entry) => requested.has(entry.clientId)) });
    }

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
