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
import { parsePeriod } from "@/server/http/requestParams";
import { hasAnyRole } from "@/domain/access/roles";
import type { UserRole } from "@/types";

/**
 * firestore.rules의 `schedules` 읽기 분기가 있는 역할 — admin(전체)·staff(담당 ∪ 팀)·worker(본인 근무 ∩ 담당).
 * 주거코치에게는 분기가 없다(근무는 `/api/schedules/by-clients`의 축소본으로만 본다).
 */
const SCHEDULE_READER_ROLES: UserRole[] = ["admin", "staff", "worker"];

export async function GET(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    const { searchParams } = new URL(request.url);
    const { year, month } = parsePeriod(searchParams);
    // ⚠️ 역할도 rules처럼 본다. 주거코치+지원인력 겸직이 지원인력 역할을 잃어도 서버에는 담당(`assignedStaffIds`)을
    // 치우는 경로가 없어, 토큰 uid·담당만 보면 주거코치 전용 계정에게 남은 담당 대상자의 본인 근무가 메모·대상자 이름까지
    // 원본으로 나갔다(A3-006 리뷰). 거부 대신 빈 목록이고 캐시·담당 조회도 하지 않는다 — 화면은 이 계정으로 부르지 않는다.
    if (!hasAnyRole(user, SCHEDULE_READER_ROLES)) return NextResponse.json({ schedules: [] });

    const db = getAdminDb();
    const schedules = await getOrComputeWorkerMonthSchedules(db, user.uid, year, month, false);

    // firestore.rules의 worker 읽기 조건(`assignedToClient`)과 같은 범위로 좁힌다 —
    // 본인 근무이면서 **현재 담당인 활성 대상자**의 것만. 관리자·사회복지사에게는 rules가 이미 여는 범위
    // (전체·담당 ∪ 팀)의 부분집합이라 같은 거르기로 충분하다. (배정은 캐시 소스가 아니라서
    // 캐시에 섞지 않고 응답 시점에 건다. 담당 대상자는 보통 한 자릿수라 부담이 작다.)
    // ⚠️ 지운(비활성) 대상자도 assignedStaffIds가 남는다 — 활성 조건이 빠지면 rules가 admin에게만 여는 지운 대상자의
    // 근무(메모 포함)가 이 경로로 나갔다(A3-006 · B5-012). 인덱스 `clients (assignedStaffIds, isActive)`는 `/api/clients/mine`과 같다.
    const assignedSnap = await db
      .collection("clients")
      .where("assignedStaffIds", "array-contains", user.uid)
      .where("isActive", "==", true)
      .get();
    const allowed = new Set(assignedSnap.docs.map((doc) => doc.id));
    return NextResponse.json({ schedules: schedules.filter((s) => allowed.has(s.clientId)) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
