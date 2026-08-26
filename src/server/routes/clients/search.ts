// src/server/routes/clients/search.ts
// 대상자 이름 검색 — **최소 정보만** 돌려준다.
//
// 주거코치는 대상자 명단을 가질 수 없다(firestore.rules에서 `clients` 접근을 뺐다).
// 규칙은 "검색으로 찾았는지"를 판단할 수 없으므로, 열거를 막고 이 서버 경계를 거치게 해서
// 강제한다. 응답에는 이름·팀만 담는다 — 바우처·장기요양 금액·한도는 나가지 않는다.
//
// 비용: 활성 대상자를 매번 훑으면 검색 1회에 ≈100건이다. 서버 전용 요약 문서에서
// 메모리 필터해 **검색 1회 = 읽기 1건**으로 끝낸다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { rebuildDerivedDocs } from "@/server/directory/rebuildDerivedDocs";
import {
  CLIENT_DIRECTORY_DOC_ID,
  isCompleteClientDirectory,
  searchClientDirectory,
} from "@/domain/access/clientDirectory";
import { DIRECTORIES_COLLECTION } from "@/domain/access/workerDirectory";
import { hasAnyRole } from "@/domain/access/roles";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";

export const runtime = "nodejs";

/** 한 번에 돌려줄 결과 수. 목록을 통째로 훑는 통로가 되지 않게 제한한다. */
export const MAX_SEARCH_RESULTS = 20;
/** 너무 짧은 질의는 사실상 전체 열거라 거부한다. */
export const MIN_QUERY_LENGTH = 1;

export async function GET(request: NextRequest) {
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
