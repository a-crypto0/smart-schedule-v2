import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { getOrComputeMonthlyUsage } from "@/server/cache/monthlyUsageCache";
import { canEditScheduling, canReadAllClients, hasRole } from "@/domain/access/roles";
import { readStaffVisibleClientIds } from "@/server/access/staffClientScope";
import { isValidPeriodYear } from "@/domain/shared/inputLimits";

function parseYear(searchParams: URLSearchParams): number {
  const year = Number(searchParams.get("year"));
  if (!isValidPeriodYear(year)) throw new Error("invalid-report-params");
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
 * (admin은 전체, staff는 담당 ∪ 팀 — 달력 가시성 규칙과 동일. 주거코치·지원인력은 받지 않는다.)
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 이월·연간 한도 요약은 근무를 짜는 사람(admin·staff)의 운영 지표다. 달력(`useCalendarData`)도
    // **같은 술어**로 이 요청을 보낼지 정한다 — 어긋나면 주거코치·지원인력이 현황을 열 때마다 403과
    // '지난 근무를 불러오지 못해…' 토스트를 봤다(A3-003).
    if (!canEditScheduling(user)) throw new Error("editor-required");

    const { searchParams } = new URL(request.url);
    const year = parseYear(searchParams);
    // 강제 재계산은 관리자만. staff에게 열어두면 아무나 13개월 재스캔을 반복 유발할 수 있고,
    // 그 비용은 무료 한도(읽기 50,000/일)에서 그대로 나간다. payroll·self-pay는 이미 admin 전용이다.
    const forceRefresh = searchParams.get("refresh") === "1" && hasRole(user, "admin");
    const throughMonth = parseThroughMonth(searchParams);

    const db = getAdminDb();
    // `pendingMonths`가 비어 있지 않으면 요청당 재계산 예산(A3-004)에 걸려 그 달이 빠진 **부분 결과**다.
    // 그대로 실어 보낸다 — 달력은 이것으로 이월을 계산하지 않고 다시 요청해 이어 받는다.
    const { entries, pendingMonths } = await getOrComputeMonthlyUsage(db, year, forceRefresh, throughMonth);

    if (canReadAllClients(user)) return NextResponse.json({ entries, pendingMonths });

    // staff — 담당 ∪ 팀. ⚠️ 예전에는 담당만 봤다. 달력은 팀 대상자도 그리므로,
    // 그 대상자의 이월이 0으로 비어 오는 상태였다(화면에는 근무가 보이는데 이월만 없음).
    const allowed = await readStaffVisibleClientIds(db, user);
    return NextResponse.json({ entries: entries.filter((entry) => allowed.has(entry.clientId)), pendingMonths });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
