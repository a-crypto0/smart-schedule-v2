// src/domain/schedule/overlap.ts
// Pure functions — no Firebase dependency
import { allowsConcurrentClients, allowsPairSupport, overlapsVisitServices } from "@/domain/service/serviceRegistry";
import { MINUTES_PER_DAY, toMinutes } from "@/domain/schedule/timeMath";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

export interface TimeSlot {
  /**
   * "YYYY-MM-DD" — 필수다(A2-055). 자정 넘김 근무와 다음 날 근무의 겹침은 날짜가 있어야 절대 시각으로 비교된다.
   * 예전에는 선택이라 날짜를 빠뜨린 새 호출처가 야간 겹침을 조용히 놓칠 수 있었다.
   */
  date: string;
  startTime: string;  // "HH:MM"
  endTime: string;
  isOvernightEnd?: boolean;
  workerId: string;
  clientId: string;
  service?: string;
  id?: string;        // existing record id (to exclude self on edit)
  pairSupport?: boolean; // 2인 동시 지원(예외) 표시 — 대상자 축 검사에서만 쓴다
}

/** 저장된(또는 예정된) 근무를 겹침 검사용 슬롯으로. 패턴 적용·자동 배치가 같은 변환을 쓴다. */
export function toTimeSlot(schedule: Schedule): TimeSlot {
  return {
    date: schedule.date,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    isOvernightEnd: schedule.isOvernightEnd,
    workerId: schedule.workerId,
    clientId: schedule.clientId,
    service: schedule.service,
    id: schedule.id,
  };
}

function toDateMinutes(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / (60 * 1000);
}

type TimeRangeSlot = Pick<TimeSlot, "date" | "startTime" | "endTime" | "isOvernightEnd">;

function toAbsoluteRange(slot: TimeRangeSlot): { start: number; end: number } | undefined {
  // 타입은 날짜를 요구한다. 날짜가 빈 깨진 문서만 아래(`rangesShareInstant`)의 같은 날 비교로 떨어진다.
  if (!slot.date) return undefined;

  const dayStart = toDateMinutes(slot.date);
  return {
    start: dayStart + toMinutes(slot.startTime),
    end: dayStart + toMinutes(slot.endTime) + (slot.isOvernightEnd ? MINUTES_PER_DAY : 0),
  };
}

/**
 * 여러 근무가 **동시에** 겹치는 순간이 있는가(모든 구간의 교집합이 비어 있지 않은가).
 * 날짜가 모두 있으면 절대 시각으로, 하나라도 비어 있으면(깨진 문서) 같은 날 시각으로 비교한다(종전 규칙).
 */
function rangesShareInstant(slots: TimeRangeSlot[]): boolean {
  const absolute = slots.map(toAbsoluteRange);
  const ranges = absolute.every((range) => range !== undefined)
    ? (absolute as Array<{ start: number; end: number }>)
    // 날짜가 빈 깨진 문서 — 종전처럼 같은 날 시각으로만 비교한다(자정 넘김은 못 본다).
    : slots.map((slot) => ({ start: toMinutes(slot.startTime), end: toMinutes(slot.endTime) }));
  return Math.max(...ranges.map((range) => range.start)) < Math.min(...ranges.map((range) => range.end));
}

/** 두 근무의 시간이 겹치는가(자정 넘김 포함). */
export function slotsOverlap(a: TimeRangeSlot, b: TimeRangeSlot): boolean {
  return rangesShareInstant([a, b]);
}

interface OverlapResult {
  hasOverlap: boolean;
  message: string;
  /** 2인 동시 지원 정원(2명)을 넘어 막혔을 때만 — 서버가 일반 겹침과 다른 오류 코드로 돌려준다. */
  reason?: "pair-support-full";
}

// ── 서비스 분류 ────────────────────────────────────────────────────────────

/**
 * 근무자 겹침 검사에서 예외로 둘 조합인지 — 같은 기관 서비스를 **서로 다른 대상자**에게
 * 제공하는 경우만 허용한다.
 *
 * - 서비스가 다르면(예: 데이케어 ↔ 활동지원, 데이케어 ↔ 주거코치 근무) 그대로 차단한다.
 *   기관 근무 중에 방문·주거코치 일정을 겹쳐 잡는 것은 여전히 이중배정이다.
 * - 같은 대상자의 같은 서비스 중복은 그대로 차단한다(대상자 겹침 검사와 이중으로 막힌다).
 */
function isConcurrentFacilityPair(a: TimeSlot, b: TimeSlot): boolean {
  const serviceA = a.service ?? "";
  if (!allowsConcurrentClients(serviceA)) return false;
  if (serviceA !== (b.service ?? "")) return false;
  return a.clientId !== b.clientId;
}

/**
 * 같은 지원인력이 그 시간에 다른 근무가 있는가(인력 축).
 *
 * **공백(미배정, `vacant`)은 인력 축 검사를 하지 않는다** — 실제 근무자가 없는 자리표시라 공백끼리 겹쳐도
 * 이중배정이 아니다(대상자 축 `checkClientOverlap`은 그대로 본다). 서버 저장 판정·근무 창·끌기와 계획 경로
 * (지난달 복사·CSV·일괄 작성·패턴·바우처 채우기)가 모두 이 함수를 쓰므로 예외도 여기 한 곳에 둔다 — 예전에는
 * 서버·근무 창만 호출 전에 공백을 빼서, 계획 경로가 서로 다른 대상자의 같은 시간 공백을 "겹침"으로 조용히 건너뛰었다(A5-003).
 */
export function checkWorkerOverlap(
  newSlot: TimeSlot,
  existingSlots: TimeSlot[]
): OverlapResult {
  if (isVacantWorkerId(newSlot.workerId)) return { hasOverlap: false, message: "" };
  const conflicts = existingSlots.filter(
    (s) =>
      s.id !== newSlot.id &&
      s.workerId === newSlot.workerId &&
      slotsOverlap(newSlot, s) &&
      !isConcurrentFacilityPair(newSlot, s)
  );
  if (conflicts.length === 0) return { hasOverlap: false, message: "" };
  return {
    hasOverlap: true,
    message: `지원인력이 ${conflicts[0].startTime}~${conflicts[0].endTime}에 이미 배정되어 있습니다.`,
  };
}

/**
 * 두 서비스 조합이 중복을 허용하는지 판단
 *
 * 허용 조합: 시니어 ↔ 방문형 서비스 (활동지원, 방문요양, 돌봄코치, 일용근로, 자부담)
 * 차단:
 *   - 시니어 ↔ 기관형 서비스 (주간활동, 데이케어)
 *   - 장기요양 내부 (방문요양 ↔ 방문목욕 ↔ 데이케어)
 *   - 그 외 모든 조합
 */
function isOverlapAllowed(serviceA: string, serviceB: string): boolean {
  const exceptionA = overlapsVisitServices(serviceA);
  const exceptionB = overlapsVisitServices(serviceB);

  if (exceptionA || exceptionB) {
    const other = exceptionA ? serviceB : serviceA;
    // 시니어 ↔ 기관형: 차단
    if (allowsConcurrentClients(other)) return false;
    // 시니어 ↔ 방문형: 허용
    return true;
  }

  return false;
}

// ── 2인 동시 지원(예외) ────────────────────────────────────────────────────

/** 2인 동시 지원은 같은 순간 최대 2명이다(3명째부터 막는다). */
const PAIR_SUPPORT_CAPACITY = 2;

/**
 * 같은 대상자의 겹침을 2인 동시 지원으로 허용할 짝인가.
 *
 * **둘 다** 사람이 체크했고(`pairSupport`) **둘 다** 허용 서비스여야 한다. 한쪽 표시만으로
 * 열면 표시된 근무 하나 옆에 표시 없는 근무가 몇 건이든 붙을 수 있다. 서비스는 서로 달라도
 * 된다(활동지원 + 돌봄코치처럼). 인력 축(`checkWorkerOverlap`)은 이 표시를 보지 않으므로
 * 짝의 두 사람은 그 시간에 다른 대상자를 지원할 수 없다.
 */
function isPairSupportPair(a: TimeSlot, b: TimeSlot): boolean {
  return a.pairSupport === true
    && b.pairSupport === true
    && allowsPairSupport(a.service ?? "")
    && allowsPairSupport(b.service ?? "");
}

/**
 * 짝으로 허용된 근무끼리라도 어느 한 순간 정원(2명)을 넘는가.
 * 새 근무와 겹치는 짝 둘이 새 근무와 **동시에** 겹치면 3명이다 — 교대(10–11 · 11–12)는 2명이라 통과.
 */
function exceedsPairSupportCapacity(newSlot: TimeSlot, partners: TimeSlot[]): TimeSlot | undefined {
  for (let i = 0; i < partners.length; i += 1) {
    for (let j = i + 1; j < partners.length; j += 1) {
      if (rangesShareInstant([newSlot, partners[i], partners[j]])) return partners[j];
    }
  }
  return undefined;
}

function clientConflictMessage(newSlot: TimeSlot, conflict: TimeSlot): string {
  const base = `대상자가 ${conflict.startTime}~${conflict.endTime}에 이미 다른 근무가 있습니다. (${conflict.service ?? ""})`;
  if (!allowsPairSupport(newSlot.service ?? "") || !allowsPairSupport(conflict.service ?? "")) return base;
  // 둘 다 2인 지원이 되는 서비스면 예외가 있다는 것을 알려 준다(어떻게 여는지까지).
  return newSlot.pairSupport
    ? `${base} 2인 동시 지원은 겹치는 근무에도 함께 표시돼 있어야 합니다.`
    : `${base} 두 명이 함께 지원해야 하는 경우에만 근무 창에서 '2인 동시 지원'을 체크하세요.`;
}

export function checkClientOverlap(
  newSlot: TimeSlot,
  existingSlots: TimeSlot[]
): OverlapResult {
  const newSvc = newSlot.service ?? "";
  const pairPartners: TimeSlot[] = [];

  const conflicts = existingSlots.filter((s) => {
    if (s.id === newSlot.id) return false;
    if (s.clientId !== newSlot.clientId) return false;
    if (!slotsOverlap(newSlot, s)) return false;

    const existSvc = s.service ?? "";

    if (isOverlapAllowed(newSvc, existSvc)) return false;

    // 사람이 체크한 2인 동시 지원 짝 — 정원은 아래에서 따로 센다
    if (isPairSupportPair(newSlot, s)) {
      pairPartners.push(s);
      return false;
    }

    // 그 밖의 조합은 모두 충돌이다 — 장기요양 방문 3종(방문요양·방문목욕·데이케어)끼리의 겹침도 여기서 막힌다.
    return true;
  });

  if (conflicts.length > 0) {
    return { hasOverlap: true, message: clientConflictMessage(newSlot, conflicts[0]) };
  }
  const third = exceedsPairSupportCapacity(newSlot, pairPartners);
  if (third) {
    return {
      hasOverlap: true,
      message: `대상자가 ${third.startTime}~${third.endTime}에 이미 2명이 함께 지원하고 있습니다. 2인 동시 지원은 ${PAIR_SUPPORT_CAPACITY}명까지입니다.`,
      reason: "pair-support-full",
    };
  }
  return { hasOverlap: false, message: "" };
}
