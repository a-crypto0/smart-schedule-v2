// src/server/routes/read-usage.ts
// 일괄 패널(지난달 복사·패턴 적용·CSV 가져오기)이 '여러 날에 나눠 하세요'를 판단할 하루 총량 — 오늘(태평양 자정 이후) Firestore 읽기 수 하나만
// (설계 D7-05). 관리자·사회복지사. 관리자 카드의 나머지(시간대·쓰기)는 `admin/read-usage.ts` 그대로 관리자만이다.
// 인증 users 1 + 점검 표시 1, 사용량은 Cloud Monitoring(인스턴스 1분 캐시를 관리자 카드와 나눠 쓴다 — Firestore 0).
import { NextRequest, NextResponse } from "next/server";
import type { TodayReadsResponse } from "@/domain/shared/firestoreQuota";
import { requireScheduleEditor } from "@/server/firebase/admin";
import { meterRoute } from "@/server/firebase/readMeter";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getAppFirestoreUsageToday } from "@/server/monitoring/adminUsage";

export async function GET(request: NextRequest) {
  meterRoute("GET /api/read-usage");
  try {
    await requireScheduleEditor(request.headers.get("authorization"));
    const usage = await getAppFirestoreUsageToday();
    const body: TodayReadsResponse = usage.status === "ok"
      ? { status: "ok", reads: usage.reads.total, fetchedAt: usage.fetchedAt, nextReset: usage.nextReset }
      : { status: "unavailable" };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
