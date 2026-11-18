// src/server/schedules/bulkSaveFixture.ts
// **테스트 전용** — 일괄 저장 계측(`bulkSaveReads.test.ts`)이 쓰는 운영 모양의 센터와 한 달치 일괄 항목. 앱 코드는 import하지 않는다.
// 가짜 DB(`scheduleRouteFakeDb.ts`)의 `docs`에 대상자·인력·공휴일 색인·이미 있는 근무를 심고, 지난달 복사·패턴 적용이 만드는 것과 같은
// **날짜순**(날짜 → 시작 시각 → 대상자 순) 항목을 돌려준다. 근무 모양은 주간 틀이다(대상자 1명 월 ≈30~40건).
//  - sparse(전담): 대상자마다 주 담당 1명(평일 오전), 토요일은 다음 대상자의 주 담당(다른 날이라 시간이 닿지 않는다), 3명에 1명 자부담 저녁,
//    10명에 1명 돌봄코치, 7명에 1명 주간활동(기관 인력 1명이 5명을 같은 시간에), 11명에 1명 일요일 야간(자정 넘김).
//  - shared(같은 날 나눠 맡음): sparse + 인력 1명이 이웃한 두 대상자를 같은 날 오후에 이어 맡고 순서가 날마다 바뀐다.
//  - chained: shared + 둘째 대상자의 저녁을 다음 짝의 인력이 맡는다 — 같은 날 앞뒤가 대상자를 따라 한 방향으로 이어진다.
//  - tangled(최악): 주간활동 없이, 인력 t_j가 대상자 j·j+1을 같은 날 오후에 이어 맡고 순서가 날마다 바뀐다 — 모든 대상자가 서로
//    앞뒤가 엇갈려 하나로 얽힌다(묶음을 나눌 수 없다).
import { calcWork } from "@/domain/schedule/workCalculation";
import { routeFake } from "@/server/schedules/scheduleRouteFakeDb";

export type BulkWorldKind = "sparse" | "shared" | "chained" | "tangled";

export interface BulkShift {
  clientId: string;
  workerId: string;
  service: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd?: boolean;
  note: string;
}

interface WeeklySlot {
  /** 0 = 일요일 */
  weekday: number;
  service: string;
  startTime: string;
  endTime: string;
  overnight?: boolean;
  /** 날짜를 받아 그날 맡는 인력 — 짝수·홀수 날로 순서를 바꿀 때 쓴다. */
  worker: (date: string) => string;
}

const STAMP = { createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z" };
const pad = (value: number, size = 3) => String(value).padStart(size, "0");
export const bulkClientId = (index: number) => `c${pad(index)}`;
const primary = (index: number, total: number) => `p${pad(index % total)}`;

/** 대상자 index의 주간 틀. */
function weeklySlots(kind: BulkWorldKind, index: number, total: number): WeeklySlot[] {
  const own = primary(index, total);
  const dayProgram = kind !== "tangled" && index % 7 === 3;
  const slots: WeeklySlot[] = [];
  for (let weekday = 1; weekday <= 5; weekday += 1) {
    slots.push({ weekday, service: "활동지원", startTime: "09:00", endTime: "13:00", worker: () => own });
    if (dayProgram) {
      slots.push({ weekday, service: "주간활동", startTime: "14:00", endTime: "17:00", worker: () => `f${pad(Math.floor(index / 35), 2)}` });
    }
  }
  slots.push({ weekday: 6, service: "활동지원", startTime: "10:00", endTime: "14:00", worker: () => primary(index + 1, total) });
  if (index % 3 === 0) {
    for (const weekday of [2, 4]) slots.push({ weekday, service: "자부담", startTime: "18:00", endTime: "20:00", worker: () => own });
  }
  if (index % 10 === 0) {
    slots.push({ weekday: 2, service: "돌봄코치", startTime: "20:30", endTime: "22:00", worker: () => `k${pad(Math.floor(index / 10), 2)}` });
  }
  if (index % 11 === 5) {
    slots.push({ weekday: 0, service: "활동지원", startTime: "22:00", endTime: "07:00", overnight: true, worker: () => own });
  }
  if (kind === "tangled") {
    const even = (date: string) => Number(date.slice(8)) % 2 === 0;
    const mine = `t${pad(index)}`;
    const previous = `t${pad((index - 1 + total) % total)}`;
    for (const weekday of [1, 3, 5]) {
      slots.push({ weekday, service: "활동지원", startTime: "14:00", endTime: "16:00", worker: (date) => (even(date) ? mine : previous) });
      slots.push({ weekday, service: "활동지원", startTime: "16:30", endTime: "18:30", worker: (date) => (even(date) ? previous : mine) });
    }
  } else if (kind !== "sparse" && !dayProgram) {
    // 짝(2j, 2j+1)을 인력 s_j가 같은 날 오후에 이어 맡는다 — 짝수 날은 2j가 먼저, 홀수 날은 2j+1이 먼저.
    const pair = Math.floor(index / 2);
    const first = index % 2 === 0;
    const sharer = `s${pad(pair)}`;
    for (const weekday of [1, 3, 5]) {
      slots.push({
        weekday, service: "활동지원", startTime: "14:00", endTime: "16:00",
        worker: (date) => (Number(date.slice(8)) % 2 === 0) === first ? sharer : `x${pad(index)}`,
      });
      slots.push({
        weekday, service: "활동지원", startTime: "16:30", endTime: "18:30",
        worker: (date) => (Number(date.slice(8)) % 2 === 0) !== first ? sharer : `x${pad(index)}`,
      });
    }
    if (kind === "chained" && !first) {
      // 둘째의 저녁은 다음 짝의 인력 — 그 인력의 오후 두 근무보다 늦으니 같은 날 다음 짝 두 대상자 뒤에 와야 한다.
      for (const weekday of [1, 3, 5]) {
        slots.push({ weekday, service: "자부담", startTime: "19:00", endTime: "21:00", worker: () => `s${pad((pair + 1) % Math.ceil(total / 2))}` });
      }
    }
  }
  return slots;
}

function datesOfMonth(year: number, month: number): string[] {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: days }, (_, day) => `${year}-${pad(month, 2)}-${pad(day + 1, 2)}`);
}

/** 대상자 index들의 그 달 근무 — 날짜 → 시작 시각 → 대상자 순(일괄 계획이 보내는 순서). */
export function monthShifts(kind: BulkWorldKind, clients: number[], total: number, year: number, month: number): BulkShift[] {
  const shifts: BulkShift[] = [];
  for (const date of datesOfMonth(year, month)) {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    for (const index of clients) {
      for (const slot of weeklySlots(kind, index, total)) {
        if (slot.weekday !== weekday) continue;
        shifts.push({
          clientId: bulkClientId(index), workerId: slot.worker(date), service: slot.service, date,
          startTime: slot.startTime, endTime: slot.endTime, ...(slot.overnight && { isOvernightEnd: true }), note: "",
        });
      }
    }
  }
  return shifts.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}

/** 센터를 심는다 — 대상자 `total`명(담당 인력은 틀에서 모은다)·인력·공휴일 색인(2027: 3/1). 근무는 `seedShifts`로. */
export function seedBulkWorld(kind: BulkWorldKind, total: number): void {
  routeFake.docs.clear();
  routeFake.committed.length = 0;
  routeFake.reads.length = 0;
  routeFake.writeCounts.length = 0;
  routeFake.autoId = 0;
  routeFake.billedReads = 0;
  routeFake.applyCommits = true;
  const workers = new Set<string>();
  for (let index = 0; index < total; index += 1) {
    const assigned = new Set<string>();
    for (const month of [2, 3]) {
      for (const shift of monthShifts(kind, [index], total, 2027, month)) assigned.add(shift.workerId);
    }
    assigned.forEach((id) => workers.add(id));
    routeFake.docs.set(`clients/${bulkClientId(index)}`, {
      name: `대상자-${index}`, assignedStaffIds: [...assigned], isActive: true, createdAt: STAMP.createdAt,
      ...(index % 13 === 0 && { splitBonusAtMidnight: true }),
    });
  }
  for (const id of workers) {
    routeFake.docs.set(`users/${id}`, { name: `인력-${id}`, role: "worker", roles: ["worker"], isActive: true, createdAt: STAMP.createdAt });
  }
  routeFake.docs.set("holidayIndex/2027", { year: "2027", dates: { "2027-03-01": "삼일절" }, complete: true });
}

/** 이미 저장돼 있는 근무로 심는다 — 시간·가산은 근무 1건만 보고 계산한다(일괄 저장의 읽기 수에는 영향이 없다). */
export function seedShifts(shifts: BulkShift[], prefix: string): void {
  shifts.forEach((shift, index) => {
    const work = calcWork({
      date: shift.date, startTime: shift.startTime, endTime: shift.endTime, service: shift.service,
      isOvernightEnd: shift.isOvernightEnd ?? false,
    }, new Set(["2027-03-01"]));
    const { isOvernightEnd, ...rest } = shift;
    routeFake.docs.set(`schedules/${prefix}${index}`, {
      ...rest, ...(isOvernightEnd && { isOvernightEnd: true }),
      clientName: `대상자-${shift.clientId}`, workerName: `인력-${shift.workerId}`,
      hours: work.effectiveHours, ...(work.bonusHours > 0 && { bonusHours: work.bonusHours }), ...STAMP,
    });
  });
}
