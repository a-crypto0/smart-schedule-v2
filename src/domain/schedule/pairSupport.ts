// src/domain/schedule/pairSupport.ts
// 2인 동시 지원(예외) — 짝 찾기와 저장 계획.
//
// 허용·차단 판정의 정본은 `overlap.ts`의 `checkClientOverlap`(서버와 화면이 같은 함수)이다.
// 여기는 그 판정을 통과시키려면 **어떤 근무에 표시를 함께 붙여야 하는지**, 달력이 짝 없는
// 표시를 어떻게 알아보는지만 다룬다. 설계: docs/pair-support-plan-2026-10-27.md
import { allowsPairSupport } from "@/domain/service/serviceRegistry";
import { checkClientOverlap, slotsOverlap, type TimeSlot } from "@/domain/schedule/overlap";

/**
 * 기존 근무를 **다시 저장**할 때 2인 동시 지원 표시를 옮겨 싣는다(일괄 수정·바우처 전환 등).
 * 서버는 문서를 통째로 다시 쓰고 짝 **둘 다** 표시돼 있어야 겹침을 허용하므로, 빠뜨리면
 * 짝이 있는 근무는 겹침으로 거부되고 짝이 지워진 근무는 표시가 조용히 사라진다.
 * 바꾼 서비스가 2인 지원을 허용하지 않으면(예: 장기요양으로 전환) 싣지 않는다.
 * ⚠️ 새 근무를 만드는 복사 경로는 쓰지 않는다 — 2인 지원은 1회성 예외다.
 */
export function carryPairSupport(
  source: { pairSupport?: boolean },
  nextService: string,
): { pairSupport?: true } {
  return source.pairSupport === true && allowsPairSupport(nextService) ? { pairSupport: true } : {};
}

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

export type PairSupportSavePlan<T extends TimeSlot> =
  | { ok: true; partnersToFlag: T[] }
  | { ok: false; message: string };

/**
 * 2인 동시 지원으로 저장할 근무 창의 계획 — 겹치는 허용 서비스 근무 중 아직 표시가 없는 것에
 * 표시를 **함께** 붙인다(사용자가 두 근무를 따로 체크하지 않아도 되게). 붙인 뒤의 모양으로
 * `checkClientOverlap`을 돌려 정원(2명)·다른 서비스 겹침을 그대로 판정한다.
 *
 * `target.pairSupport`가 꺼져 있으면 붙일 것이 없다(판정은 호출부의 일반 겹침 검사가 한다).
 */
export function planPairSupportSave<T extends TimeSlot>(target: TimeSlot, schedules: T[]): PairSupportSavePlan<T> {
  if (!target.pairSupport) return { ok: true, partnersToFlag: [] };
  const partnersToFlag = findPairSupportPartners(target, schedules).filter((partner) => !partner.pairSupport);
  const flaggedIds = new Set(partnersToFlag.map((partner) => partner.id));
  const planned = schedules.map((schedule) =>
    flaggedIds.has(schedule.id) ? { ...schedule, pairSupport: true } : schedule,
  );
  const result = checkClientOverlap(target, planned);
  if (result.hasOverlap) return { ok: false, message: result.message };
  return { ok: true, partnersToFlag };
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
