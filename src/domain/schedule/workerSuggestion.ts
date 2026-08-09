// src/domain/schedule/workerSuggestion.ts
// 자동 배치 추천 — 순수 함수 (Firebase 의존성 없음)
//
// 근무 생성 시 "어떤 지원인력을 배정할지"를 추천한다.
// 우선순위:
//   1) 해당 시간에 다른 근무와 겹치지 않는 인력 (가능 여부)
//   2) 해당 날짜에 이미 배정된 시간이 적은 인력 (부하 분산)
//   3) 이름 가나다순 (결정적 정렬)
//
// 대상자 적격성(담당 인력)은 호출 측에서 candidates를 미리 필터링해 전달한다.

import type { Schedule, Worker } from "@/types";
import { checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";

export interface SuggestionTarget {
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  clientId: string;
  service: string;
  /** 수정 중인 근무 id (자기 자신은 충돌·부하 계산에서 제외) */
  excludeScheduleId?: string;
}

export interface WorkerSuggestion {
  worker: Worker;
  /** 해당 시간대에 다른 근무와 겹치지 않으면 true */
  available: boolean;
  /** 해당 날짜에 이미 배정된 실근무 시간 합계(가산 제외) */
  dailyHours: number;
  /** 해당 날짜 배정 건수 */
  dailyCount: number;
}

/**
 * 후보 지원인력을 추천 우선순위로 정렬해 반환한다.
 *
 * @param candidates    추천 대상 지원인력 (이미 대상자 담당 기준으로 필터링됨)
 * @param daySchedules  대상 날짜 전후(±1일)의 모든 근무 — 겹침·부하 계산용
 * @param target        배정하려는 근무 정보
 */
export function suggestWorkers(
  candidates: Worker[],
  daySchedules: Schedule[],
  target: SuggestionTarget,
): WorkerSuggestion[] {
  const existingSlots: TimeSlot[] = daySchedules
    .filter((s) => s.id !== target.excludeScheduleId)
    .map((s) => ({
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      isOvernightEnd: s.isOvernightEnd ?? false,
      workerId: s.workerId,
      clientId: s.clientId,
      service: s.service,
      id: s.id,
    }));

  return candidates
    .map((worker) => {
      const newSlot: TimeSlot = {
        date: target.date,
        startTime: target.startTime,
        endTime: target.endTime,
        isOvernightEnd: target.isOvernightEnd,
        workerId: worker.id,
        clientId: target.clientId,
        service: target.service,
        id: target.excludeScheduleId,
      };
      const available = !checkWorkerOverlap(newSlot, existingSlots).hasOverlap;

      const sameDay = daySchedules.filter(
        (s) =>
          s.workerId === worker.id &&
          s.date === target.date &&
          s.id !== target.excludeScheduleId,
      );
      const dailyHours = sameDay.reduce((sum, s) => sum + (s.hours ?? 0), 0);

      return { worker, available, dailyHours, dailyCount: sameDay.length };
    })
    .sort((a, b) => {
      if (a.available !== b.available) return a.available ? -1 : 1; // 가능 인력 우선
      if (a.dailyHours !== b.dailyHours) return a.dailyHours - b.dailyHours; // 부하 적은 순
      return a.worker.name.localeCompare(b.worker.name);
    });
}
