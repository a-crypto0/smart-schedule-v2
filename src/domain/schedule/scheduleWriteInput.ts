// src/domain/schedule/scheduleWriteInput.ts
// 화면이 서버로 보내는 근무 한 건 — 쓰기 계약(`ScheduleWriteInput`) 필드만 뽑는다. 시간·가산·이름·작성자·시각은 서버가
// 다시 정하므로 보내지 않는다(A5-053 — 예전 일괄 패널은 `Omit<Schedule, "id">`로 서버가 버리는 필드까지 만들어 보냈다).
//
// ⚠️ 2인 동시 지원 표시: 같은 근무를 **다시 저장**하는 경로(끌기 이동·짝 표시·일괄 수정)는 실어야 한다 — 빠지면 짝과 겹쳐 거부된다.
// **새 근무**를 만드는 경로(끌기 복사·지난달 복사·패턴·CSV)는 싣지 않는다 — 1회성 예외라 사람이 근무 창에서 다시 체크한다.
import { allowsPairSupport } from "@/domain/service/serviceRegistry";
import type { ScheduleWriteInput } from "@/types";

/** 쓰기 계약을 만들 수 있는 근무 모양 — 저장된 근무·패턴·CSV 행이 모두 이 필드를 가진다. */
interface ScheduleWriteSource {
  clientId: string;
  service: string;
  workerId: string;
  startTime: string;
  endTime: string;
  note?: string;
  isOvernightEnd?: boolean;
  pairSupport?: boolean;
}

function baseWriteInput(source: ScheduleWriteSource, date: string): ScheduleWriteInput {
  return {
    date,
    clientId: source.clientId,
    service: source.service,
    workerId: source.workerId,
    startTime: source.startTime,
    endTime: source.endTime,
    // 메모 없는 옛 문서도 보낼 수 있게 — 서버는 문자열만 받는다.
    note: source.note ?? "",
    ...(source.isOvernightEnd && { isOvernightEnd: true }),
  };
}

/** 새 근무(복사·패턴·CSV) — 2인 동시 지원 표시는 싣지 않는다. */
export function newScheduleWriteInput(source: ScheduleWriteSource, date: string): ScheduleWriteInput {
  return baseWriteInput(source, date);
}

/** 같은 근무를 다시 저장(끌기 이동·일괄 수정 등) — 2인 동시 지원 표시를 그대로 싣는다. 날짜를 바꾸면 `date`를 준다. */
export function resavedScheduleWriteInput(
  schedule: ScheduleWriteSource & { date: string },
  date: string = schedule.date,
): ScheduleWriteInput {
  return {
    ...baseWriteInput(schedule, date),
    ...(schedule.pairSupport && { pairSupport: true }),
  };
}

/**
 * 서비스만 바꿔 다시 저장(바우처 제안의 자부담 전환·여유 바우처 재배치) — 2인 동시 지원 표시는 **바꿀 서비스도 2인 지원이
 * 되는 서비스일 때만** 싣는다(A2-006). 표시를 지닌 채 방문요양 같은 서비스로 보내면 서버가 `invalid-pair-support`로 배치
 * 전체를 거부한다. ⚠️ 표시된 **짝이 있는** 근무를 2인 지원이 없는 서비스로 바꾸면 표시 없이도 짝과 겹쳐 거부되므로,
 * 계획(`buildVoucherFillPlan`)은 2인 동시 지원 근무를 애초에 바꾸지 않는다.
 */
export function serviceChangedWriteInput(
  schedule: ScheduleWriteSource & { date: string },
  service: string,
): ScheduleWriteInput {
  return resavedScheduleWriteInput({
    ...schedule,
    service,
    pairSupport: schedule.pairSupport === true && allowsPairSupport(service),
  });
}
