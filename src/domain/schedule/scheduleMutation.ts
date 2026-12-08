// src/domain/schedule/scheduleMutation.ts
// 근무 변경 요청의 공용 상한과 입력 형식 검사 — 서버와 브라우저가 같은 값을 써야 하는 것만 둔다.
//
// 서버만 쓰는 판정은 `server/`에 있다(B1-004): 입구 검사(`server/schedules/scheduleRequestGuards.ts`),
// 락 id(`server/schedules/scheduleTransaction.ts`의 `collectScheduleLockIds`), 레이트리밋 창(`server/security/rateLimit.ts`),
// 오류 코드 → HTTP 상태(`server/http/scheduleMutationErrorStatus.ts`).

// Firestore 트랜잭션 커밋 상한(500 writes)에서 역산한 값.
// 항목 1건당 schedules.set + auditLogs.set = 2 writes가 기본이고, 여기에 형제 가산
// 재배분(건당 2) · 날짜 락 삭제(최대 46) · 캐시 게이트(조직 월 + 근무자·대상자 월마다 1) ·
// 달력 신호(대상자마다 1)가 더해진다. 게이트·신호는 관여한 근무자·대상자 수만큼 늘어 상한이 없으므로
// 커밋 직전에 `assertScheduleTransactionWrites`(서버)로 센다.
// 200이면 기본만으로 400이라 형제가 25건만 넘어도 상한을 넘겨 트랜잭션 전체가
// INVALID_ARGUMENT로 실패하고, 매핑되지 않은 500으로 나갔다.
export const MAX_SCHEDULE_BATCH_SIZE = 150;

/** 커밋 직전 쓰기 수 상한 — 500에서 재시도·여유분을 뺀 보수적 값. 일괄 작업 비용 추정(`bulkOperationCost`)도 이 값을 본다. */
export const MAX_SCHEDULE_TRANSACTION_WRITES = 480;

/**
 * 저장·삭제 트랜잭션이 대상자-월 캐시를 고쳐 쓰는(write-through) 대상자-월 수의 상한 — 이 요청이 저장·삭제하는 근무(수정 전 모습 포함)의
 * (대상자, 시작일의 달)이 이보다 많으면 캐시를 읽지 않고 무효화만 한다(`server/schedules/clientMonthWriteThrough.ts`). 단건 저장은 1~2,
 * 대상자 묶음 일괄 청크(150건 ≈ 대상자 3~5명)도 들어오고, 날짜순 일괄 청크(대상자 수십 명)는 넘는다. 일괄 저장 비용 셈(`chunkedSaveCost`·
 * `bulkOperationCost`)도 이 값을 본다.
 */
export const WRITE_THROUGH_MAX_CLIENT_MONTHS = 8;

/** 한 요청이 걸칠 수 있는 날짜 폭(자정 넘김 익일 포함). CSV 가져오기가 이 폭을 넘는 파일을 미리 거부한다. */
export const MAX_SCHEDULE_BATCH_SPAN_DAYS = 45;

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value;
}

export function isValidTimeString(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** 익일 종료 플래그와 시각 방향이 일치하는지 확인한다. 같은 시각의 24시간 근무는 허용하지 않는다. */
export function isConsistentTimeRange(
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
): boolean {
  return isOvernightEnd ? startTime > endTime : startTime < endTime;
}
