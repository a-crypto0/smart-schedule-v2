// src/domain/schedule/vacantWorker.ts
// "공백"(미배정) 지원인력 센티넬 — 실제 근무자 계정 없이 근무 시간만 자리표시자로 올려둘 때 쓴다.
// 클라이언트·서버가 공유하는 순수 모듈(프레임워크 의존성 없음).

// isValidFirestoreDocumentId를 통과하는 값이어야 한다(비어있지 않고 "/" 없고 __x__ 패턴 아님).
// users 컬렉션에 이 id의 문서는 존재하지 않으며, 서버가 근무자 존재 검증을 건너뛴다.
export const VACANT_WORKER_ID = "vacant";
export const VACANT_WORKER_NAME = "공백";

export function isVacantWorkerId(id: string | undefined | null): boolean {
  return id === VACANT_WORKER_ID;
}
