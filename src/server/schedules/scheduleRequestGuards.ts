// src/server/schedules/scheduleRequestGuards.ts
// /api/schedules 입구 검사 — 배치 크기·기간, 트랜잭션 쓰기 상한, 저장할 수 있는 대상자.
//
// 서버만 쓰는 판정이라 `domain/schedule/scheduleMutation.ts`에서 옮겼다(B1-004). 상한 **값**
// (`MAX_SCHEDULE_BATCH_SIZE`·`MAX_SCHEDULE_BATCH_SPAN_DAYS`·`MAX_SCHEDULE_TRANSACTION_WRITES`)은 브라우저가 같은 단위로
// 나눠 보내고 일괄 작업 비용을 미리 세야 해서 domain에 남는다 — 값과 검사가 갈라지지 않게 검사는 그 값을 import한다.
import {
  MAX_SCHEDULE_BATCH_SIZE,
  MAX_SCHEDULE_BATCH_SPAN_DAYS,
  MAX_SCHEDULE_TRANSACTION_WRITES,
} from "@/domain/schedule/scheduleMutation";
import { shiftDate } from "@/domain/shared/dateHelpers";
import type { Client } from "@/types";

interface ScheduleBatchDateItem {
  date: string;
  isOvernightEnd?: boolean;
}

/**
 * 트랜잭션이 Firestore 쓰기 상한을 넘기 전에 막는다.
 * 형제 재배분 건수는 사전에 알 수 없으므로 배치 크기 제한만으로는 부족하다.
 * 넘으면 불투명한 500 대신 사용자가 이해할 수 있는 409로 나간다.
 */
export function assertScheduleTransactionWrites(writeCount: number): void {
  if (writeCount > MAX_SCHEDULE_TRANSACTION_WRITES) {
    throw new Error("schedule-batch-writes-exceeded");
  }
}

function diffDaysInclusive(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split("-").map(Number);
  const [toYear, toMonth, toDay] = to.split("-").map(Number);
  const fromMs = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const toMs = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.floor((toMs - fromMs) / 86_400_000) + 1;
}

export function assertScheduleBatchSize(size: number): void {
  if (size < 1 || size > MAX_SCHEDULE_BATCH_SIZE) {
    throw new Error("invalid-schedule-batch-size");
  }
}

export function assertScheduleBatchDateSpan(items: ScheduleBatchDateItem[]): void {
  const dates = items.flatMap((item) => (
    item.isOvernightEnd ? [item.date, shiftDate(item.date, 1)] : [item.date]
  ));
  if (dates.length === 0) return;
  const sorted = dates.sort();
  const spanDays = diffDaysInclusive(sorted[0], sorted.at(-1)!);
  if (spanDays > MAX_SCHEDULE_BATCH_SPAN_DAYS) {
    throw new Error("invalid-schedule-batch-span");
  }
}

export function isSchedulableClient(client: Client | undefined): client is Client {
  return client?.isActive === true;
}
