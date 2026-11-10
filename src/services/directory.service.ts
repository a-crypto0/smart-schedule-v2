// src/services/directory.service.ts
// 파생 요약 문서(공휴일 색인·인력 디렉터리) 자가 치유 요청.
//
// 요약이 없거나 조각이면 공휴일과 관리자의 인력 목록은 원본 폴백으로 이미 정상 동작한다 —
// 그쪽에서 이 요청은 **다음 세션부터 싸지게** 만드는 것이 목적이다. 다만 사회복지사·주거코치의
// 인력 목록은 users를 읽을 수 없어(B5-003) 폴백이 없고, 재생성이 끝나 요약 구독이 다시 발화할
// 때 채워진다. 실패는 콘솔에만 남긴다(관리자는 폴백이 살아 있어 토스트가 오해만 낳는다).
import { getRequiredIdToken } from "./api-client";

// 세션당 1회. 요약이 완성되면 구독이 조각을 더 보지 않으므로 자연히 다시 부르지 않지만,
// rules 미배포처럼 완성돼도 못 읽는 상황에서 매 구독마다 요청이 나가는 것을 막는다.
let requested = false;

/** 테스트 전용 — 모듈 수준 1회 플래그를 되돌린다. */
export function resetDerivedDocRebuildRequest(): void {
  requested = false;
}

/**
 * 서버에 요약 재생성을 요청한다. 이미 완전하면 서버가 문서 2건만 읽고 즉시 끝낸다.
 *
 * ⚠️ **`permission-denied`(rules 미배포)에서는 부르지 말 것.** 재생성으로 고쳐지지 않는데
 * 매 세션 요청이 나가면 절감하려던 읽기를 오히려 더 태운다. 호출부는 "읽기는 성공했는데
 * 표시가 없다"일 때만 부른다.
 */
export function requestDerivedDocRebuild(): void {
  if (requested) return;
  requested = true;
  void (async () => {
    try {
      const token = await getRequiredIdToken();
      await fetch("/api/directories/rebuild", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (error) {
      // 콘솔에만 남긴다(머리말 참고 — 다음 세션이 다시 요청한다).
      console.error("파생 요약 재생성 요청 실패:", error);
    }
  })();
}
