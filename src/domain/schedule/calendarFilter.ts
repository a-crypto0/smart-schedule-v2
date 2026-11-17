// src/domain/schedule/calendarFilter.ts
// 달력 "화면 필터" 3축 술어 — 대상자(고른 대상자만)·지원인력(비면 전체)·바우처(비면 전체).
//
// 이 술어가 정한 근무를 화면 목록(`filteredSchedules` → 인쇄·CSV·일괄 수정 대상)·이달 삭제·지난달 복사가 **같이** 쓴다
// (A5-007 — 예전에는 세 곳이 같은 식을 각자 적어, 축을 하나 늘리면 한 곳이 빠져 화면에 없는 근무가 지워지거나
// 복사될 수 있었다). 축을 늘리면 여기 하나만 고친다.
// 시나리오 복제는 대상자 축만 본다 — 반영이 선택 대상자의 월 전체를 대체하므로 복제도 그 전체를 담아야 한다(의도된 예외).
// "팀"은 축이 아니라 대상자 선택기다(팀을 고르면 대상자 목록이 채워진다 — helpers/teamGroups).
import type { Schedule } from "@/types";

export interface CalendarFilter {
  /** 고른 대상자 — 비어 있으면 아무것도 고르지 않은 것이다(전체가 아니다). */
  clientIds: readonly string[];
  /** 지원인력 필터 — 비어 있으면 전체 */
  workerIds: readonly string[];
  /** 바우처(서비스) 필터 — 비어 있으면 전체 */
  services: readonly string[];
}

/** 화면 필터의 지원인력·바우처 두 축 — 대상자를 고르지 않은 지원인력 본인 화면도 이 둘은 적용한다. */
export function matchesWorkerAndServiceFilter(
  schedule: Pick<Schedule, "workerId" | "service">,
  filter: Pick<CalendarFilter, "workerIds" | "services">,
): boolean {
  return (filter.workerIds.length === 0 || filter.workerIds.includes(schedule.workerId))
    && (filter.services.length === 0 || filter.services.includes(schedule.service));
}

/** 근무가 화면 필터 3축을 모두 통과하는가. */
export function matchesCalendarFilter(
  schedule: Pick<Schedule, "clientId" | "workerId" | "service">,
  filter: CalendarFilter,
): boolean {
  return filter.clientIds.includes(schedule.clientId) && matchesWorkerAndServiceFilter(schedule, filter);
}
