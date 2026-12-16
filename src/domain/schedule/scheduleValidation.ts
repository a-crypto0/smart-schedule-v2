// src/domain/schedule/scheduleValidation.ts
// 근무 쓰기 입력(ScheduleWriteInput) 검증 — 순수 로직 (api/schedules POST가 사용).
// 검증 실패 시 던지는 Error 메시지는 서버의 getScheduleMutationErrorStatus(`server/http/scheduleMutationErrorStatus.ts`)가 HTTP 상태로 매핑한다.

import {
  isConsistentTimeRange,
  isValidDateString,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import type { Schedule, ScheduleWriteInput } from "@/types";
import { isValidFreeText } from "@/domain/shared/inputLimits";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { allowsPairSupport, isServiceName } from "@/domain/service/serviceRegistry";
import { isContentKey } from "@/domain/schedule/undoPrecondition";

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
    !isValidFreeText(item.note) ||
    !isServiceName(item.service) ||
    !isValidDateString(item.date) ||
    !isValidTimeString(item.startTime) ||
    !isValidTimeString(item.endTime) ||
    !isValidFirestoreDocumentId(item.clientId) ||
    !isValidFirestoreDocumentId(item.workerId) ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id))) ||
    (item.isOvernightEnd !== undefined && typeof item.isOvernightEnd !== "boolean") ||
    (item.pairSupport !== undefined && typeof item.pairSupport !== "boolean") ||
    (item.undo !== undefined && item.undo !== true) ||
    // 실행 취소의 전제는 되돌리는 저장(고치는 근무)에만 — 새 근무에는 견줄 문서가 없다.
    (item.ifCurrent !== undefined && (!isContentKey(item.ifCurrent) || item.undo !== true || item.id === undefined))
  ) {
    throw new Error("invalid-schedule-input");
  }
  if (!isConsistentTimeRange(item.startTime, item.endTime, item.isOvernightEnd === true)) {
    throw new Error("invalid-time-range");
  }
  // 2인 동시 지원은 허용 서비스에만 — 장기요양·기관·시니어에는 표시 자체를 받지 않는다.
  if (item.pairSupport === true && !allowsPairSupport(item.service)) {
    throw new Error("invalid-pair-support");
  }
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
    ...(item.pairSupport && { pairSupport: true }),
    ...(item.undo && { undo: true }),
    ...(item.ifCurrent !== undefined && { ifCurrent: item.ifCurrent }),
  };
}

/** 월별 사용량 합계에는 인력·실제 시각이 없다. 배정 계산에만 쓰고 근무 학습에서 제외한다(2인 동시 지원도). */
export function isScheduleLearningSource(schedule: Schedule): boolean {
  if (schedule.isPublicHolidaySession || isVacantWorkerId(schedule.workerId)) return false;
  // 2인 동시 지원은 그때그때 사람이 정한 1회성 예외다 — 평소 근무 모양으로 배우지 않는다.
  if (schedule.pairSupport) return false;
  try {
    // 메모는 학습 근거가 아니다. 메모가 없던 옛 근무도 인력·날짜·시간이 유효하면 쓴다.
    validateScheduleInput({ ...schedule, note: "" });
    return true;
  } catch {
    return false;
  }
}
