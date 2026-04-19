// src/utils/overlap.ts
// Pure functions — no Firebase dependency

export interface TimeSlot {
  startTime: string;  // "HH:MM"
  endTime: string;
  workerId: string;
  clientId: string;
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

export function checkClientOverlap(
  newSlot: TimeSlot,
  existingSlots: TimeSlot[]
): OverlapResult {
  const conflicts = existingSlots.filter(
    (s) =>
      s.id !== newSlot.id &&
      s.clientId === newSlot.clientId &&
      timesOverlap(newSlot.startTime, newSlot.endTime, s.startTime, s.endTime)
  );
  if (conflicts.length === 0) return { hasOverlap: false, message: "" };
  return {
    hasOverlap: true,
    message: `대상자가 ${conflicts[0].startTime}~${conflicts[0].endTime}에 이미 다른 근무가 있습니다.`,
  };
}
