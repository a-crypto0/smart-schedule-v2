// src/server/routes/holidays/api-key.ts
// 공휴일 API 키가 **저장돼 있는지만** 알려 준다(B5-027).
//
// 키는 `settings/apiConfig`에 있고 이 서버만 읽는다(월별 공휴일 조회 `GET /api/holidays`가 외부 API에 실어 보낸다).
// 예전에는 관리자 브라우저가 그 문서를 직접 읽어 키 원문이 화면 입력칸·브라우저 메모리에 올라왔다 — 확장 프로그램이나
// 스크립트 주입이 있으면 그대로 새어 나간다. 지금은 rules가 브라우저 읽기를 막고, 화면은 "저장됨" 여부만 받는다.
// 저장은 그대로 `PUT /api/holidays`(서버 경계·감사 기록)다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { meterRoute } from "@/server/firebase/readMeter";

export async function GET(request: NextRequest) {
  meterRoute("GET /api/holidays/api-key");
  try {
    await requireAdmin(request.headers.get("authorization"));
    const apiConfig = await getAdminDb().collection("settings").doc("apiConfig").get();
    const key = apiConfig.data()?.holidayApiKey;
    // 키 자체는 절대 돌려주지 않는다 — 길이·앞자리도 싣지 않는다.
    return NextResponse.json({ configured: typeof key === "string" && key.trim().length > 0 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
