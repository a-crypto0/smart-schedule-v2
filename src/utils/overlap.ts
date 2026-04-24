// src/utils/overlap.ts
// Pure functions — no Firebase dependency

export interface TimeSlot {
  startTime: string;  // "HH:MM"
  endTime: string;
  workerId: string;
  clientId: string;
  service?: string;
  id?: string;        // existing record id (to exclude self on edit)
}

function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function timesOverlap(
  aStart: string, aEnd: string,
  bStart: string, bEnd: string
): boolean {
  const as = toMinutes(aStart), ae = toMinutes(aEnd);
  const bs = toMinutes(bStart), be = toMinutes(bEnd);
  return as < be && ae > bs;
}

export interface OverlapResult {
  hasOverlap: boolean;
  message: string;
}

export function checkWorkerOverlap(
  newSlot: TimeSlot,
  existingSlots: TimeSlot[]
): OverlapResult {
  const conflicts = existingSlots.filter(
    (s) =>
      s.id !== newSlot.id &&
      s.workerId === newSlot.workerId &&
      timesOverlap(newSlot.startTime, newSlot.endTime, s.startTime, s.endTime)
  );
  if (conflicts.length === 0) return { hasOverlap: false, message: "" };
  return {
    hasOverlap: true,
    message: `지원인력이 ${conflicts[0].startTime}~${conflicts[0].endTime}에 이미 배정되어 있습니다.`,
  };
}

// ── 서비스 분류 ────────────────────────────────────────────────────────────

/** 기관 이용 서비스 — 방문형과 동시 이용 불가 */
const FACILITY_SERVICES = new Set(["주간활동", "주간활동(확장형)", "데이케어"]);

/** 장기요양 방문 서비스 — 상호 간 중복 불가 */
const LTC_VISIT_SERVICES = new Set(["방문요양", "방문목욕", "데이케어"]);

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
  const isSeniorA = serviceA === "시니어";
  const isSeniorB = serviceB === "시니어";

  if (isSeniorA || isSeniorB) {
    const other = isSeniorA ? serviceB : serviceA;
    // 시니어 ↔ 기관형: 차단
    if (FACILITY_SERVICES.has(other)) return false;
    // 시니어 ↔ 방문형: 허용
    return true;
  }

  return false;
}

export function checkClientOverlap(
  newSlot: TimeSlot,
  existingSlots: TimeSlot[]
): OverlapResult {
  const newSvc = newSlot.service ?? "";

  const conflicts = existingSlots.filter((s) => {
    if (s.id === newSlot.id) return false;
    if (s.clientId !== newSlot.clientId) return false;
    if (!timesOverlap(newSlot.startTime, newSlot.endTime, s.startTime, s.endTime)) return false;

    const existSvc = s.service ?? "";

    // 중복 허용 조합이면 충돌 아님
    if (isOverlapAllowed(newSvc, existSvc)) return false;

    // 장기요양 내부: 방문요양·방문목욕·데이케어 상호 중복 차단
    if (LTC_VISIT_SERVICES.has(newSvc) && LTC_VISIT_SERVICES.has(existSvc)) return true;

    return true;
  });

  if (conflicts.length === 0) return { hasOverlap: false, message: "" };
  return {
    hasOverlap: true,
    message: `대상자가 ${conflicts[0].startTime}~${conflicts[0].endTime}에 이미 다른 근무가 있습니다. (${conflicts[0].service ?? ""})`,
  };
}
