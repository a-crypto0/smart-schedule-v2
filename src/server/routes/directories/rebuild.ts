// src/server/routes/directories/rebuild.ts
// 파생 요약 문서 자가 치유 — 클라이언트가 "조각이거나 없다"를 감지하면 여기로 요청한다.
//
// 운영자가 CLI 백필을 돌리지 않아도 되게 만드는 경로다. 머지 → rules 배포만 하면
// 첫 사용자가 앱을 여는 순간 요약이 완성되고, 이미 붙어 있는 onSnapshot이 다시 발화해
// 폴백이 자동으로 풀린다.
//
// 비용 상한: 이미 완전하면 `rebuildDerivedDocs`가 문서 2건만 읽고 끝낸다. 인증된 사용자면
// 누구나 보낼 수 있는 엔드포인트라 완성 후에는 항상 싸야 한다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { rebuildDerivedDocs } from "@/server/directory/rebuildDerivedDocs";
import { hasRole } from "@/domain/access/roles";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 강제 재생성은 관리자만 — 완전한 문서까지 다시 만든다(원본을 직접 편집해 어긋났을 때의 복구).
    const force = new URL(request.url).searchParams.get("force") === "1" && hasRole(user, "admin");
    const result = await rebuildDerivedDocs(getAdminDb(), {
      force,
      currentYear: new Date().getFullYear(),
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
