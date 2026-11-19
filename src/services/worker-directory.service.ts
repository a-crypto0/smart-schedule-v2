// src/services/worker-directory.service.ts
// 활성 지원인력 + 주거코치 목록 — 요약 문서 1건(`directories/workers`), 조각이면 재생성 요청(+ 관리자는 users 폴백).
// (예전 `settings.service.ts`에서 인력 디렉터리만 떼어 냈다 — B1-002.)
import {
  collection,
  doc,
  onSnapshot, query, where, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import {
  DIRECTORIES_COLLECTION,
  WORKER_DIRECTORY_DOC_ID,
  isCompleteWorkerDirectory,
  workerDirectoryToWorkers,
} from "@/domain/access/workerDirectory";
import { requestDerivedDocRebuild } from "./directory.service";
import type { Worker } from "@/types";
import { notifySubscriptionError } from "@/utils/subscriptionError";

// 활성 지원인력 + 코치 (겸직 포함 — roles 배열 기준). 요약 문서가 없을 때의 폴백 경로다 — **admin 전용**.
// rules가 users 목록 조회를 admin에게만 연다(B5-003). 다른 역할이 걸면 쿼리 전체가 거부된다.
function subscribeWorkersFromUsers(cb: (workers: Worker[]) => void): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.USERS),
    where("roles", "array-contains-any", ["worker", "coach"]),
    where("isActive", "==", true)
  );
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Worker))); },
    (err) => notifySubscriptionError("subscribeWorkers", err)
  );
}

/**
 * 활성 지원인력 + 주거코치 디렉터리 — **요약 문서 1건**으로 읽는다.
 *
 * 예전에는 users를 낱개로 읽어 ≈150건이었다. 전 센터 뷰어에게 내용이 똑같은 목록이라
 * 인원수만큼 곱해졌다. 요약은 `/api/admin/*` 쓰기와 같은 batch에서 갱신되는 파생본이고,
 * 화면이 쓰는 필드만 담아 무관한 인력의 loginId·email이 더 이상 나가지 않는다.
 *
 * 요약이 아직 없거나 **조각이면**(증분 갱신이 merge로 만들어낸 부분 문서) 서버에 재생성을 요청한다 —
 * 재생성이 끝나면 이 구독이 다시 발화해 목록이 채워진다. `usersFallback`(admin만)이면 그동안과
 * 읽기 실패 때 users 쿼리로 폴백한다. 다른 역할은 users를 읽을 수 없어(B5-003) 기다린다 —
 * 그동안 콜백을 부르지 않는다(조각을 전체로 믿지 않는다).
 */
export function subscribeWorkers(
  cb: (workers: Worker[]) => void,
  options: { usersFallback?: boolean } = {},
): Unsubscribe {
  let fallback: Unsubscribe | null = null;
  const startFallback = () => {
    if (options.usersFallback) fallback ??= subscribeWorkersFromUsers(cb);
  };
  const stopFallback = () => { fallback?.(); fallback = null; };

  const unsubscribe = onSnapshot(
    doc(db, DIRECTORIES_COLLECTION, WORKER_DIRECTORY_DOC_ID),
    (snap) => {
      // 없을 때뿐 아니라 **조각일 때**도 채택하지 않는다. 서버 증분 갱신은 merge라 문서를
      // 만들어버리므로, 표시가 없으면 "한 명만 담긴 조각"이라는 뜻이다 — 그걸 전체로 믿으면
      // 근무 모달의 지원인력 목록이 비어 배정 자체가 막힌다.
      if (!isCompleteWorkerDirectory(snap.data())) {
        startFallback();
        requestDerivedDocRebuild();
        return;
      }
      stopFallback();
      cb(workerDirectoryToWorkers(snap.data()));
    },
    (err) => {
      // ⚠️ 여기서는 재생성을 요청하지 않는다 — rules 미배포/오프라인은 재생성으로 고쳐지지 않는다.
      // admin이 아니면 폴백도 없다 — 안내 토스트가 이 실패를 알린다.
      notifySubscriptionError("subscribeWorkerDirectory", err);
      startFallback();
    },
  );

  return () => {
    unsubscribe();
    stopFallback();
  };
}
