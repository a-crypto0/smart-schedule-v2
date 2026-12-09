// src/server/access/staffWorkerLink.ts
// 사회복지사가 이 지원인력 계정을 다룰 수 있는지 서버에서 읽어 판정한다 — 술어는 `domain/access/permissions`의 `staffLinkedToWorker`가
// 정본이고, 여기서는 그 술어에 넣을 대상자를 **어떻게 읽어올지**만 다룬다(설계 D3-05).
//
// 읽기: 그 사회복지사의 활성 담당 대상자 1쿼리(담당 건수만큼). 쿼리 모양은 화면 구독·`/api/schedules/mine`과 같아 복합 색인
// `clients (assignedStaffIds, isActive)`를 그대로 쓴다. `isActive == true`를 쿼리에 걸어도 술어가 활성을 다시 본다 — 술어만 바꿔
// 쓰는 경로(테스트 대역 포함)에서도 지운 대상자가 세지지 않게.
import { staffLinkedToWorker } from "@/domain/access/permissions";
import type { Firestore, Transaction } from "@/server/firebase/firestore";

/** 트랜잭션을 주면 그 안에서 읽는다 — 판정과 쓰기가 같은 시점의 담당을 본다. */
export async function readStaffLinkedToWorker(
  db: Firestore,
  staffUid: string,
  workerUid: string,
  transaction?: Transaction,
): Promise<boolean> {
  const query = db.collection("clients")
    .where("assignedStaffIds", "array-contains", staffUid)
    .where("isActive", "==", true);
  const snap = transaction ? await transaction.get(query) : await query.get();
  return staffLinkedToWorker(staffUid, workerUid, snap.docs.map((doc) => doc.data()));
}
