// src/server/routes/schedules/mine.ts
// 지원인력 본인 월 근무 조회 — 서버 집계 캐시로 돌려준다.
//
// 목표 규모(175명)에서 지원인력이 150명이다. 달력 진입마다 본인 월 근무를 낱개로
// 구독하면(1인 ≈40건) 이 계층 하나가 무료 한도의 상당분을 먹는다. 캐시가 맞으면
// 버전 3건 + 캐시 1건 + 담당 대상자 조회로 끝난다.
//
// 캐시는 **본인 근무가 바뀔 때만** 식는다(`schedulesWorker-{uid}-{YYYY-MM}` 버전) —
// 관리자가 다른 사람 근무를 종일 입력해도 히트를 유지한다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { getOrComputeWorkerMonthSchedules } from "@/server/cache/reportCache";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";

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
    const user = await requireActiveUser(request.headers.get("authorization"));
    const { searchParams } = new URL(request.url);
    const { year, month } = parsePeriod(searchParams);

    const db = getAdminDb();
    const schedules = await getOrComputeWorkerMonthSchedules(db, user.uid, year, month, false);

    // firestore.rules의 worker 읽기 조건과 같은 범위로 좁힌다 —
    // 본인 근무이면서 **현재 담당인 대상자**의 것만. (배정은 캐시 소스가 아니라서
    // 캐시에 섞지 않고 응답 시점에 건다. 담당 대상자는 보통 한 자릿수라 부담이 작다.)
    const assignedSnap = await db
      .collection("clients")
      .where("assignedStaffIds", "array-contains", user.uid)
      .get();
    const allowed = new Set(assignedSnap.docs.map((doc) => doc.id));
    return NextResponse.json({ schedules: schedules.filter((s) => allowed.has(s.clientId)) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
