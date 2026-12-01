// src/domain/shared/inQueryChunk.ts
// Firestore `in` 연산자의 값 개수 제한에 맞춰 id 목록을 나눈다.
// 클라이언트 구독(schedule/todo 서비스)과 서버 충돌검사가 같은 규칙을 쓰도록 한 곳에 둔다.

/** Firestore `in` 쿼리 한 번에 넣을 수 있는 값 개수(보수적으로 10 유지). 서버(Admin SDK — rules를 거치지 않는다)가 쓴다. */
export const IN_QUERY_CHUNK_SIZE = 10;

/**
 * rules의 문서 접근 호출(get·exists) 상한 — Firestore 문서 기준 **단건 읽기·쿼리 요청은 10회**다
 * (다건 읽기·트랜잭션·일괄 쓰기는 20회). 같은 경로의 get은 한 번만 센다.
 * ⚠️ 에뮬레이터는 쿼리도 20회까지 통과시킨다(사용자 1 + 대상자 19까지 통과, 2026-11-26 확인) — 에뮬레이터
 * 테스트로는 이 상한을 넘었는지 알 수 없다(B5-024).
 */
export const RULES_QUERY_ACCESS_CALL_LIMIT = 10;

/**
 * 브라우저가 rules 아래서 거는 `in` 쿼리 한 건의 값 개수. 근무·할 일·패턴·신호의 rules는 `in` 값(대상자)마다
 * 대상자 문서를 1번, 요청자 사용자 문서를 1번 더 get한다 → 1 + 9 = 10회. 10명이면 11회라 운영에서 쿼리 전체가
 * 거부될 수 있다. 브라우저 쿼리는 `services/firestore-chunks.ts`의 청크 헬퍼만 쓴다(구조 테스트가 막는다).
 */
export const RULES_CHECKED_IN_CHUNK_SIZE = RULES_QUERY_ACCESS_CALL_LIMIT - 1;

/**
 * 빈 배열이면 빈 결과를 돌려준다 — 호출부가 "조건 없는 전체 조회"로 흘러가지 않도록
 * 반드시 chunk 목록을 순회하는 형태로 쓴다.
 */
export function chunkForInQuery<T>(items: T[], size: number = IN_QUERY_CHUNK_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}
