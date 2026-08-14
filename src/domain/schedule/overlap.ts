// src/domain/schedule/overlap.ts
// Pure functions — no Firebase dependency

export interface TimeSlot {
  date?: string;       // "YYYY-MM-DD"; needed for overnight cross-date checks
  startTime: string;  // "HH:MM"
  endTime: string;
  isOvernightEnd?: boolean;
  workerId: string;
  clientId: string;
  service?: string;
  id?: string;        // existing record id (to exclude self on edit)
}

function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function toDateMinutes(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / (60 * 1000);
}

function toAbsoluteRange(slot: TimeSlot): { start: number; end: number } | undefined {
  if (!slot.date) return undefined;

  const dayStart = toDateMinutes(slot.date);
  return {
    start: dayStart + toMinutes(slot.startTime),
    end: dayStart + toMinutes(slot.endTime) + (slot.isOvernightEnd ? 24 * 60 : 0),
  };
}

function timesOverlap(
  a: TimeSlot,
  b: TimeSlot,
): boolean {
  const absoluteA = toAbsoluteRange(a);
  const absoluteB = toAbsoluteRange(b);
  if (absoluteA && absoluteB) {
    return absoluteA.start < absoluteB.end && absoluteA.end > absoluteB.start;
  }

  // Date-scoped legacy callers can still compare ordinary same-day intervals.
  const as = toMinutes(a.startTime), ae = toMinutes(a.endTime);
  const bs = toMinutes(b.startTime), be = toMinutes(b.endTime);
  return as < be && ae > bs;
}

export interface OverlapResult {
  hasOverlap: boolean;
  message: string;
}

// ── 서비스 분류 ────────────────────────────────────────────────────────────

/** 기관 이용 서비스 — 방문형과 동시 이용 불가 */
const FACILITY_SERVICES = new Set(["주간활동", "데이케어"]);

/** 장기요양 방문 서비스 — 상호 간 중복 불가 */
const LTC_VISIT_SERVICES = new Set(["방문요양", "방문목욕", "데이케어"]);

/**
 * 같은 지원인력이 여러 대상자를 **동시에** 담당할 수 있는 서비스인지.
 *
 * 주간활동·데이케어는 센터에 모인 이용자를 한 인력이 함께 돌보는 기관 서비스라
 * "한 사람은 한 번에 한 명만"이라는 방문형 전제가 성립하지 않는다.
 */
export function allowsConcurrentClients(service: string): boolean {
  return FACILITY_SERVICES.has(service);
}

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

export function checkWorkerOverlap(
  newSlot: TimeSlot,
  existingSlots: TimeSlot[]
): OverlapResult {
  const conflicts = existingSlots.filter(
    (s) =>
      s.id !== newSlot.id &&
      s.workerId === newSlot.workerId &&
      timesOverlap(newSlot, s) &&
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
    if (!timesOverlap(newSlot, s)) return false;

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
