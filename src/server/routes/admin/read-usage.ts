// src/server/routes/admin/read-usage.ts
// "오늘 읽기량" 카드(관리 › 시스템 › 데이터 `/settings/data`) — Cloud Monitoring 기준 오늘(태평양 자정 이후) Firestore 읽기·쓰기 수.
// 인증 확인에 users 문서 1건만 읽는다. 점검 모드에도 볼 수 있게 점검 플래그는 건너뛴다.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/server/firebase/admin";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getAppFirestoreUsageToday } from "@/server/monitoring/adminUsage";
import { meterRoute } from "@/server/firebase/readMeter";

export async function GET(request: NextRequest) {
  meterRoute("GET /api/admin/read-usage");
  try {
    await requireAdmin(request.headers.get("authorization"), { allowMaintenance: true, checkRevoked: true });
    const usage = await getAppFirestoreUsageToday();
    return NextResponse.json(usage, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
