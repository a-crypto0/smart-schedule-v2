// src/domain/schedule/pairSupport.ts
// 2인 동시 지원(예외) — 짝 찾기와 달력의 "짝 없음" 판정.
//
// 허용·차단 판정의 정본은 `overlap.ts`의 `checkClientOverlap`(서버와 화면이 같은 함수)이다.
// 저장할 때 **어느 짝에 표시를 함께 붙이고 어떤 순서로 보낼지**는 `scheduleSaveValidation.ts`의
// `validateScheduleSave`가 정한다(짝을 먼저 넣어 서버와 같은 저장 판정을 돌린다). 여기는 짝 후보를 찾는 것과,
// 달력이 짝 없는 표시를 어떻게 알아보는지만 다룬다. 설계: docs/pair-support-plan-2026-10-27.md
import { allowsPairSupport } from "@/domain/service/serviceRegistry";
import { slotsOverlap, type TimeSlot } from "@/domain/schedule/overlap";

/**
 * 같은 대상자·같은 시간에 겹치는 허용 서비스 근무 — 이미 짝이거나 짝이 될 후보.
 * 표시 여부는 보지 않는다(호출부가 `pairSupport`로 나눈다).
 */
export function findPairSupportPartners<T extends TimeSlot>(target: TimeSlot, schedules: T[]): T[] {
  if (!allowsPairSupport(target.service ?? "")) return [];
  return schedules.filter((schedule) =>
    schedule.id !== target.id
    && schedule.clientId === target.clientId
    && allowsPairSupport(schedule.service ?? "")
    && slotsOverlap(target, schedule),
  );
}

/**
 * 표시된 근무에 **표시된 짝**이 실제로 있는가. 짝을 지우거나 옮기면 표시만 남는다 —
 * 달력은 그런 근무를 "짝 없음"으로 따로 보여 준다(보이는 데이터로 판정, 읽기 없음).
 */
export function hasPairSupportPartner(target: TimeSlot, schedules: TimeSlot[]): boolean {
  if (!target.pairSupport) return false;
  return findPairSupportPartners(target, schedules).some((partner) => partner.pairSupport === true);
}

/**
 * 2인 동시 지원 표시가 있는데 **표시된 짝이 없는** 근무 id — 달력이 "짝 없음"으로 따로 보여 준다.
 * 대상자별로 묶어 비교하므로 표시된 근무가 많지 않은 한 비용이 작다.
 *
 * ⚠️ 넘기는 목록에 그 대상자의 근무가 **다 들어 있어야** 한다. 지원인력·서비스 필터로 짝이
 * 화면에서 빠진 목록을 넘기면 멀쩡한 짝도 "짝 없음"이 된다.
 */
export function findLonePairSupportIds(schedules: Array<TimeSlot & { id: string }>): Set<string> {
  const marked = schedules.filter((schedule) => schedule.pairSupport);
  if (marked.length === 0) return new Set();
  const byClient = new Map<string, TimeSlot[]>();
  for (const schedule of schedules) {
    const bucket = byClient.get(schedule.clientId);
    if (bucket) bucket.push(schedule);
    else byClient.set(schedule.clientId, [schedule]);
  }
  return new Set(marked
    .filter((schedule) => !hasPairSupportPartner(schedule, byClient.get(schedule.clientId) ?? []))
    .map((schedule) => schedule.id));
}
