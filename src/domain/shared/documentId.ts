// src/domain/shared/documentId.ts
// API가 받는 문서 id 검증 — 대상자·근무·패턴·할 일·코치 근무 등 거의 모든 라우트가 쓴다.
// 예전에는 domain/schedule/scheduleMutation 안에 있어 근무와 무관한 라우트도 그 파일을 import했다(A3-056).

/** Firestore 문서 id로 쓸 수 있는가 — 비어 있지 않고 `/`가 없고 예약 형식(`__x__`)이 아니다. */
export function isValidFirestoreDocumentId(value: string): boolean {
  return value.length > 0 && !value.includes("/") && !/^__.*__$/.test(value);
}

/** 사람·대상자 id의 길이 상한 — Firebase Auth uid 상한(128자)이고, 자동 id(20자)도 그 안이다. */
export const MAX_ENTITY_ID_LENGTH = 128;

/**
 * 조회 쿼리로 받은 사람·대상자 id가 쓸 만한가. 문서 id 규칙(`/` 없음·`__x__` 아님·`.`/`..` 아님)에
 * 길이 상한을 더한다. 이 id는 캐시·버전 문서 id에 그대로 들어가므로(`workerMonth-{id}-…`),
 * 거르지 않으면 `a/b/c`가 하위 경로 문서를 만들고 `a/b`·2000자는 SDK 원문 500이 됐다(B5-006).
 */
export function isValidEntityId(value: string): boolean {
  return value.length <= MAX_ENTITY_ID_LENGTH && value !== "." && value !== ".." && isValidFirestoreDocumentId(value);
}
