// src/domain/schedule/scheduleValidation.ts
// 근무 쓰기 입력(ScheduleWriteInput) 검증 — 순수 로직 (api/schedules POST가 사용).
// 검증 실패 시 던지는 Error 메시지는 getScheduleMutationErrorStatus가 HTTP 상태로 매핑한다.

import { SERVICES } from "@/constants";
import { isValidDateString, isValidFirestoreDocumentId, isValidTimeString } from "@/domain/schedule/scheduleMutation";
import type { ScheduleWriteInput } from "@/types";

export function validateScheduleInput(value: unknown): ScheduleWriteInput {
  const item = value as Partial<ScheduleWriteInput>;
  if (
    !item ||
    typeof item.date !== "string" ||
    typeof item.clientId !== "string" ||
    typeof item.service !== "string" ||
    typeof item.workerId !== "string" ||
    typeof item.startTime !== "string" ||
    typeof item.endTime !== "string" ||
    typeof item.note !== "string" ||
    !SERVICES.includes(item.service as (typeof SERVICES)[number]) ||
    !isValidDateString(item.date) ||
    !isValidTimeString(item.startTime) ||
    !isValidTimeString(item.endTime) ||
    !isValidFirestoreDocumentId(item.clientId) ||
    !isValidFirestoreDocumentId(item.workerId) ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id))) ||
    (item.isOvernightEnd !== undefined && typeof item.isOvernightEnd !== "boolean")
  ) {
    throw new Error("invalid-schedule-input");
  }
  if (!item.isOvernightEnd && item.startTime >= item.endTime) throw new Error("invalid-time-range");
  return {
    ...(typeof item.id === "string" && { id: item.id }),
    date: item.date,
    clientId: item.clientId,
    service: item.service,
    workerId: item.workerId,
    startTime: item.startTime,
    endTime: item.endTime,
    note: item.note,
    ...(item.isOvernightEnd && { isOvernightEnd: true }),
  };
}
