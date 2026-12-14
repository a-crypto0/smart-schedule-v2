// src/server/routes/clients/mine.ts
// 지원인력 본인의 **담당 대상자 요약** — 이름과 서비스 이름만 돌려준다(B5-011).
//
// rules는 필드를 거르지 못한다. 지원인력이 대상자 문서를 직접 읽으면 장기요양 등급·월 금액·바우처·한도까지
// 함께 왔다. 그래서 rules에서 지원인력의 `clients` 읽기를 닫고, 화면이 쓰는 필드만 여기서 골라 준다
// (어떤 필드를 왜 싣는지는 `domain/client/assignedClientSummary.ts`). 범위는 예전 rules worker 분기와 같다 —
// 본인이 담당이고(`assignedStaffIds`에 uid) 활성인 대상자만(B5-012).
//
// 비용: 호출 1회 = 사용자 문서 1 + 담당 활성 대상자 수(보통 한 자릿수). 인덱스 `clients (assignedStaffIds,
// isActive)`는 예전 브라우저 구독이 쓰던 것이다. 브라우저는 화면을 열 때 한 번만 부르고 탭 메모리에 10분
// 남긴다(`services/assigned-clients.service.ts`) — 홈 ↔ 근무표를 오가도 다시 읽지 않는다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { hasRole } from "@/domain/access/roles";
import { toAssignedClientSummary } from "@/domain/client/assignedClientSummary";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { meterRoute } from "@/server/firebase/readMeter";

export async function GET(request: NextRequest) {
  meterRoute("GET /api/clients/mine");
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 담당 배정은 사회복지사·지원인력 모두에게 걸리지만 이 요약이 필요한 것은 지원인력뿐이다
    // (사회복지사·관리자는 rules가 대상자 문서를 직접 열어 준다). 주거코치 전용은 담당이 없다.
    if (!hasRole(user, "worker")) throw new Error("worker-required");

    const snap = await getAdminDb()
      .collection("clients")
      .where("assignedStaffIds", "array-contains", user.uid)
      .where("isActive", "==", true)
      .get();
    const clients = snap.docs
      .map((doc) => toAssignedClientSummary(doc.id, doc.data()))
      .sort((a, b) => a.name.localeCompare(b.name, "ko"));
    return NextResponse.json({ clients });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
