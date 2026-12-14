// src/server/routes/directories/rebuild.ts
// 파생 요약 문서 자가 치유 — 클라이언트가 "조각이거나 없다"를 감지하면 여기로 요청한다.
//
// 운영자가 CLI 백필을 돌리지 않아도 되게 만드는 경로다. 머지 → rules 배포만 하면
// 첫 사용자가 앱을 여는 순간 요약이 완성되고, 이미 붙어 있는 onSnapshot이 다시 발화해
// 폴백이 자동으로 풀린다.
//
// 비용 상한: 이미 완전하면 `rebuildDerivedDocs`가 요약 문서 몇 건(두 디렉터리 + 올해·요청한 해의 공휴일 색인)만 읽고 끝낸다. 인증된 사용자면
// 누구나 보낼 수 있는 엔드포인트라 완성 후에는 항상 싸야 한다. 그래도 요약이 조각인 동안(또는
// 관리자의 force=1)은 요청마다 users·clients·holidays 전체를 다시 읽으므로 **사용자별 한도**를 둔다(B5-016).
// 화면은 페이지를 열 때 한 번만 부른다(`services/directory.service.ts`) — 한 시간에 5번이면 새로 고침을
// 거듭해도 닿지 않는다. 한도 확인은 읽기 1·쓰기 1이고, 넘은 요청은 읽기 1로 끝난다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { rebuildDerivedDocs } from "@/server/directory/rebuildDerivedDocs";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { hasRole } from "@/domain/access/roles";
import { parseRebuildHolidayYears } from "@/domain/shared/holidayIndex";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { meterRoute } from "@/server/firebase/readMeter";

export const REBUILD_RATE_LIMIT = { maxAttempts: 5, windowMs: 60 * 60 * 1000 } as const;

export async function POST(request: NextRequest) {
  meterRoute("POST /api/directories/rebuild");
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 강제 재생성은 관리자만 — 완전한 문서까지 다시 만든다(원본을 직접 편집해 어긋났을 때의 복구).
    const params = new URL(request.url).searchParams;
    const force = params.get("force") === "1" && hasRole(user, "admin");
    const currentYear = new Date().getFullYear();
    // 달력이 보는 해의 색인 완전성까지 본다(설계 D2-03) — 형식이 틀리면 한도를 쓰기 전에 400.
    const holidayYears = parseRebuildHolidayYears(params.get("holidayYears"), currentYear);
    if (holidayYears === null) throw new Error("invalid-holiday-years");
    const db = getAdminDb();
    await consumeScopedRateLimit(db, "directory-rebuild", user.uid, new Date().toISOString(), REBUILD_RATE_LIMIT);
    const result = await rebuildDerivedDocs(db, { force, currentYear, holidayYears });
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
