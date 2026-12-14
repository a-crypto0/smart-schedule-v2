// src/server/monitoring/adminUsage.ts
// 앱 서비스 계정으로 부르는 오늘의 Cloud Monitoring 사용량 — 관리자 카드(`/api/admin/read-usage`·`/api/admin/read-meter`)와 일괄 패널의
// 하루 총량(`/api/read-usage`)이 같은 인스턴스 1분 캐시(`getFirestoreUsageToday`)를 나눠 쓴다(Firestore 0).
import { getAdminAccessToken, getAdminProjectId } from "@/server/firebase/admin";
import { getFirestoreUsageToday } from "@/server/monitoring/firestoreUsage";
import type { FirestoreUsageResponse } from "@/domain/shared/firestoreQuota";

export function getAppFirestoreUsageToday(): Promise<FirestoreUsageResponse> {
  // 에뮬레이터(e2e·통합 테스트)에는 Cloud Monitoring이 없다 — 'not-configured'로 돌려 카드는 숨고 패널은 알리지 않는다.
  const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
  return getFirestoreUsageToday({
    // 객체 메서드로 부르면 런타임에 따라 this 바인딩 오류가 나므로 감싼다.
    fetch: (input, init) => fetch(input, init),
    getAccessToken: emulator ? async () => null : getAdminAccessToken,
    getProjectId: emulator ? () => null : getAdminProjectId,
  });
}
