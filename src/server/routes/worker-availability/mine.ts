// src/server/routes/worker-availability/mine.ts
// 지원인력 본인의 '내 근무 불가' — 그 달 근무 불가(사유 포함)와 상시 근무 가능 시간만 잘라 돌려준다(설계 D8-08, 실행 목록 E61).
//
// 근무 불가 문서는 한 달 1건에 전 인력분이 들어 있어(`src/server/routes/worker-availability.ts` 머리 주석) 지원인력에게 rules로
// 열 수 없다 — 남의 사유까지 함께 온다. 그래서 서버가 토큰의 uid 키 하나만 꺼내 준다. 사회복지사가 받아 적은 것이 맞는지 본인이
// 확인하는 읽기 전용 경로라 쓰기는 없다(고칠 것은 담당 사회복지사에게 말한다).
//
// 비용: 호출 1회 = 사용자 문서 1(인증) + 상시 1 + 그 달 1. 화면은 열 때만 부르고 달을 넘길 때마다 다시 부른다(구독·캐시 없음).
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { hasRole } from "@/domain/access/roles";
import { AVAILABILITY_MONTH_KEY_PATTERN } from "@/domain/availability/availability";
import { COLLECTIONS, WEEKLY_AVAILABILITY_DOC_ID } from "@/constants/collections";
import type { MyAvailability, UnavailableBlock, WeeklyWindows } from "@/types";
import { meterRoute } from "@/server/firebase/readMeter";

/** `byWorker`에서 본인 키 하나 — 상속 속성(`__proto__` 등)은 키로 보지 않는다. */
function ownEntry<T>(data: Record<string, unknown> | undefined, uid: string): T | undefined {
  const byWorker = data?.byWorker as Record<string, T> | undefined;
  return byWorker && Object.hasOwn(byWorker, uid) ? byWorker[uid] : undefined;
}

/** GET ?month=YYYY-MM — 본인의 그 달 근무 불가와 상시 시간. `weekly: null`은 미설정(언제든 가능), `{}`는 모든 요일 불가. */
export async function GET(request: NextRequest) {
  meterRoute("GET /api/worker-availability/mine");
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 근무 불가를 적어 두는 대상은 지원인력이다(관리 화면 목록 — 주거코치 전용은 근무 불가 화면에 없다). 겸직은 합집합.
    if (!hasRole(user, "worker")) throw new Error("worker-required");
    const monthKey = request.nextUrl.searchParams.get("month");
    if (monthKey === null || !AVAILABILITY_MONTH_KEY_PATTERN.test(monthKey)) {
      throw new Error("invalid-worker-availability-input");
    }

    const db = getAdminDb();
    const collection = db.collection(COLLECTIONS.WORKER_AVAILABILITY);
    const [weeklySnap, monthSnap] = await db.getAll(collection.doc(WEEKLY_AVAILABILITY_DOC_ID), collection.doc(monthKey));
    const body: MyAvailability = {
      month: monthKey,
      blocks: ownEntry<UnavailableBlock[]>(monthSnap.data(), user.uid) ?? [],
      weekly: ownEntry<WeeklyWindows>(weeklySnap.data(), user.uid) ?? null,
    };
    return NextResponse.json(body);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
