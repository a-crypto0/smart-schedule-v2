// src/server/routes/admin/read-usage.ts
// "오늘 읽기량" 카드(관리 › 시스템 › 데이터 `/settings/data`) — Cloud Monitoring 기준 오늘(태평양 자정 이후) Firestore 읽기·쓰기 수.
// 인증 확인에 users 문서 1건만 읽는다. 점검 모드에도 볼 수 있게 점검 플래그는 건너뛴다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminAccessToken, getAdminProjectId, requireAdmin } from "@/server/firebase/admin";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getFirestoreUsageToday } from "@/server/monitoring/firestoreUsage";
import { meterRoute } from "@/server/firebase/readMeter";

export async function GET(request: NextRequest) {
  meterRoute("GET /api/admin/read-usage");
  try {
    await requireAdmin(request.headers.get("authorization"), { allowMaintenance: true, checkRevoked: true });
    // 에뮬레이터(e2e·통합 테스트)에는 Cloud Monitoring이 없다 — 카드를 숨기게 한다.
    const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
    const usage = await getFirestoreUsageToday({
      // 객체 메서드로 부르면 런타임에 따라 this 바인딩 오류가 나므로 감싼다.
      fetch: (input, init) => fetch(input, init),
      getAccessToken: emulator ? async () => null : getAdminAccessToken,
      getProjectId: emulator ? () => null : getAdminProjectId,
    });
    return NextResponse.json(usage, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
