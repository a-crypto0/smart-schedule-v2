// Firestore `in` 연산자의 값 개수 제한에 맞춰 id 목록을 나눈다.
// 클라이언트 구독(schedule/todo 서비스)과 서버 충돌검사가 같은 규칙을 쓰도록 한 곳에 둔다.

/** Firestore `in` 쿼리 한 번에 넣을 수 있는 값 개수(보수적으로 10 유지). */
export const IN_QUERY_CHUNK_SIZE = 10;

/**
 * 빈 배열이면 빈 결과를 돌려준다 — 호출부가 "조건 없는 전체 조회"로 흘러가지 않도록
 * 반드시 chunk 목록을 순회하는 형태로 쓴다.
 */
export function chunkForInQuery<T>(items: T[], size: number = IN_QUERY_CHUNK_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}
