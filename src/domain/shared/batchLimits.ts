// src/domain/shared/batchLimits.ts
// 한 요청에 담는 항목 수 상한 — 서버가 거부하는 값과 브라우저가 나눠 보내는 값이 같아야 해서 한 곳에 둔다.
// 근무 저장(150건)·트랜잭션 쓰기(480)는 쓰기 수 산식이 달라 `schedule/scheduleMutation`에 따로 있다.
// Firestore `in` 쿼리 한 번의 id 수는 `shared/inQueryChunk`의 `IN_QUERY_CHUNK_SIZE`다.

/**
 * 일괄 쓰기·삭제 API 한 요청의 항목 상한 — 대상자·패턴·할 일·단가·근태·공휴일·주거코치 근무.
 * 주거코치 근무 저장은 같은 트랜잭션에서 지울 항목(`deleteIds`)까지 합쳐 이 값을 넘지 않는다.
 */
export const MAX_WRITE_BATCH_ITEMS = 200;

/** `/api/schedules/by-clients` 한 번에 보낼 수 있는 대상자 수(읽기 예산 — 브라우저가 이 단위로 나눠 보낸다). */
export const BY_CLIENTS_MAX_PER_REQUEST = 30;

/** `/api/schedules/by-workers`가 한 번에 받는 인력 수. by-clients의 30명과 같은 이유(읽기 예산). */
export const MAX_WORKERS_PER_REQUEST = 30;
