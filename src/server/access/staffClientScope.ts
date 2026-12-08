// src/server/access/staffClientScope.ts
// 사회복지사가 볼 수 있는 대상자 id를 서버에서 읽어온다 — `담당 ∪ 팀`.
//
// Firestore는 `담당 OR 팀`을 한 쿼리로 못 하므로 축마다 따로 읽고 합친다(화면 구독과 같은
// 구조다). 술어 자체는 `domain/access/permissions`의 `staffCanViewClient`가 정본이고,
// 여기서는 **그 술어를 만족하는 문서를 어떻게 읽어올지**만 다룬다.
//
// ⚠️ 읽기 예산: 담당 축 1회 + 팀 축 ⌈팀수/10⌉회다. 담당 건수·팀 대상자 수만큼만 읽으므로
// 조직 전체 스캔이 아니다.
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import type { Firestore } from "@/server/firebase/firestore";

/**
 * 활성 대상자 중 담당 ∪ 팀인 것의 id 집합.
 * 팀이 설정돼 있지 않으면 담당 축만 읽는다 — 쿼리를 괜히 늘리지 않는다.
 *
 * `isActive == true`를 함께 건다. 지운(soft-delete) 대상자도 assignedStaffIds·team이 남아 이 쿼리에
 * 걸려, 이전 담당·팀 사회복지사가 그 대상자의 월별 사용량(현황 이월)을 계속 받았다 — rules는
 * 비활성 대상자를 admin에게만 보여 준다(B5-012). 화면 구독(`subscribeScopedClients`)과 같은
 * 쿼리 모양이라 복합 색인(assignedStaffIds+isActive·team+isActive)을 그대로 쓴다.
 */
export async function readStaffVisibleClientIds(
  db: Firestore,
  user: { uid: string; teams?: string[] },
): Promise<Set<string>> {
  const teams = user.teams ?? [];
  const queries = [
    db.collection("clients")
      .where("assignedStaffIds", "array-contains", user.uid)
      .where("isActive", "==", true)
      .get(),
    ...chunkForInQuery(teams).map((chunk) =>
      db.collection("clients").where("team", "in", chunk).where("isActive", "==", true).get()),
  ];

  const allowed = new Set<string>();
  for (const snap of await Promise.all(queries)) {
    snap.docs.forEach((doc) => allowed.add(doc.id));
  }
  return allowed;
}
