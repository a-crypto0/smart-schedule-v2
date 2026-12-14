// src/server/routes/clients/search.ts
// 대상자 이름 검색 — 주거코치가 대상자에 닿는 유일한 경로라 **최소 정보만** 돌려준다(`{id,name,team}`, 최대 20건 —
// 바우처·장기요양 금액·한도는 나가지 않는다). 왜 rules가 아니라 이 서버 경계인가는 CLAUDE.md Firestore Rules의 주거코치 항목.
// 여기서는 **대량 열거를 어렵게** 한다 — 질의는 2글자 이상, 사용자별 호출 한도. 부분일치라 완전히 막지는 못한다(A3-011).
//
// 비용: 서버 전용 요약 문서(`directories/clients`)에서 메모리 필터해 **검색 1회 = 읽기 1건**이다(호출 한도가 읽기 1·쓰기 1을 더한다).
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { rebuildDerivedDocs } from "@/server/directory/rebuildDerivedDocs";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import {
  CLIENT_DIRECTORY_DOC_ID,
  CLIENT_SEARCH_MIN_QUERY_LENGTH,
  isCompleteClientDirectory,
  searchClientDirectory,
} from "@/domain/access/clientDirectory";
import { DIRECTORIES_COLLECTION } from "@/domain/access/workerDirectory";
import { hasAnyRole } from "@/domain/access/roles";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { meterRoute } from "@/server/firebase/readMeter";

/** 한 번에 돌려줄 결과 수. 목록을 통째로 훑는 통로가 되지 않게 제한한다. */
const MAX_SEARCH_RESULTS = 20;
/** 너무 짧은 질의는 사실상 전체 열거라 빈 결과로 돌려준다(읽기·한도 소모 없음). */
export const MIN_QUERY_LENGTH = CLIENT_SEARCH_MIN_QUERY_LENGTH;
/**
 * 사용자별 검색 한도 — 10분에 60회. 검색창은 입력이 멈춘 뒤(250ms)에만 부르므로 대상자 하나를 찾는 데
 * 2~3회다. 정상 사용은 닿지 않고, 초성 2글자 조합(수백 개)을 훑는 열거는 한 시간 단위로 늘어진다.
 */
export const SEARCH_RATE_LIMIT = { maxAttempts: 60, windowMs: 10 * 60 * 1000 } as const;

export async function GET(request: NextRequest) {
  meterRoute("GET /api/clients/search");
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // ⚠️ 이 응답은 **활성 대상자 전원의 이름**을 담을 수 있다. 그래서 열거를 못 하는 역할
    // (주거코치)과 어차피 전체를 읽는 역할(관리자)에게만 연다. 사회복지사에게 열면
    // rules가 담당 ∪ 팀으로 좁혀 놓은 열람 범위를 이름 축에서 우회하는 통로가 되고,
    // 지원인력은 담당 대상자만 보면 되며 그건 rules가 직접 허용한다.
    if (!hasAnyRole(user, ["coach", "admin"])) throw new Error("editor-required");

    const queryText = (new URL(request.url).searchParams.get("q") ?? "").trim();
    if (queryText.length < MIN_QUERY_LENGTH) return NextResponse.json({ clients: [] });

    const db = getAdminDb();
    await consumeScopedRateLimit(db, "client-search", user.uid, new Date().toISOString(), SEARCH_RATE_LIMIT);
    const ref = db.collection(DIRECTORIES_COLLECTION).doc(CLIENT_DIRECTORY_DOC_ID);
    let data = (await ref.get()).data();
    if (!isCompleteClientDirectory(data)) {
      // 조각이거나 없으면 원본에서 다시 만든다(자가 치유) — 검색이 조용히 비지 않게.
      await rebuildDerivedDocs(db, { currentYear: new Date().getFullYear() });
      data = (await ref.get()).data();
    }
    return NextResponse.json({ clients: searchClientDirectory(data, queryText, MAX_SEARCH_RESULTS) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
