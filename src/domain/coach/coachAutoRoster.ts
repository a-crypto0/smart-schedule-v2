// src/domain/coach/coachAutoRoster.ts
// 주거코치 연차 자동배치 — 근무표 초안 + 연차 사용 날짜를 넣으면, 연차로 비는 근무를
// "같은 조(team) 안에서" 다른 코치에게 자동 배정해 공백을 메운다.
//
// 규칙(사용자 확정):
//  - 대체는 같은 teamId 코치끼리만 가능(2주택 × 2조, 각 조 남/녀 2명).
//  - 아무도 주 52시간(실근로)을 넘기면 안 된다.
//  - 대체자 우선순위: 그 주 근로시간이 가장 적은 코치 → (동률) 전날 야간 근무자 회피 → 이름순.
//  - 연차 날 코치의 기존 근무는 삭제하고 연차 마커를 추가한다(서버 마커충돌 회피).
//  - 아무도 못 넣으면 uncovered(빈칸)로 남겨 수기 개입을 유도한다.
//
// 순수 함수 — Firebase 의존 없음. calcCoachShiftHours로 주 실근로시간을 합산한다.
// 주는 월~일(weekKey)이고, 서버(/api/house-coach-shifts)도 같은 weekKey·assertCoachWeeklyHourLimit로
// 저장마다 주 52시간을 강제한다. 그래서 계획 입력은 **이번 달만으로는 모자란다** — 달 경계 주는
// 전월 말·익월 초의 근무까지 더해야 서버와 같은 판정이 된다(A2-003, coachBackfillAdjacentRanges).
// (격일제 전용 주 기준은 후속.)

import { calcCoachShiftHours, coachShiftDayType } from "@/domain/payroll/coachPayroll";
import { checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import type { HouseCoachPayParams, HouseCoachShift } from "@/types";
import { getMonthRange, pad2, shiftDate } from "@/domain/shared/dateHelpers";

/** 주 52시간(실근로) 한도 — 분 단위 */
export const COACH_WEEKLY_HOUR_LIMIT_MINUTES = 52 * 60;

type NewShift = Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt">;

export interface CoachBackfillInput {
  /**
   * 기준 근무표 — work 근무 + 주휴/연차/교육 마커. 이번 달 근무에 더해
   * `coachBackfillAdjacentRanges`의 앞뒤 날 근무까지 넣어야 달 경계 주의 52시간·전날 야간 겹침이
   * 서버 판정과 같아진다. 이번 달만 넣으면 계획은 통과하는데 저장이 거부된다(A2-003).
   */
  shifts: HouseCoachShift[];
  /** 연차 사용 요청 (코치 × 날짜) */
  leaveRequests: Array<{ coachId: string; date: string }>;
  /** 코치별 파라미터 (teamId 포함) */
  coachParams: Record<string, HouseCoachPayParams>;
  /** 코치 디렉터리 (id → 이름) */
  coaches: Array<{ id: string; name: string }>;
  holidaySet: Set<string>;
  /** 주 한도(분) — 기본 52h */
  weeklyLimitMinutes?: number;
  /** 저장 시각(감사·정렬용, 선택) */
  now?: string;
}

export interface UncoveredSlot {
  date: string;
  coachId: string; // 원래 근무자(연차)
  coachName: string;
  startTime: string;
  endTime: string;
  reason: string;
}

export interface CoachBackfillPlan {
  /** 대체 배정 (신규 work 근무) */
  assignments: NewShift[];
  /** 연차 마커 (연차 낸 코치) */
  leaveMarkers: NewShift[];
  /** 삭제할 원래 근무 (연차 낸 코치의 그날 work) */
  removals: HouseCoachShift[];
  /** 대체자를 못 찾은 빈 근무 */
  uncovered: UncoveredSlot[];
  /** 배정 후 주 52시간을 넘는 코치 경고 */
  weeklyWarnings: Array<{ coachId: string; coachName: string; weekKey: string; minutes: number }>;
}


/** 날짜가 속한 주(월~일)의 월요일 날짜 키 "yyyy-MM-dd" */
export function weekKey(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  const day = d.getDay(); // 0=일 ... 6=토
  const diff = day === 0 ? -6 : 1 - day; // 월요일로 이동
  d.setDate(d.getDate() + diff);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * 연차 자동배치 계획이 이번 달 근무 **밖에서** 더 읽어야 하는 날짜 범위(앞·뒤).
 * 서버 저장 경로와 같은 범위다 — 주 52시간은 저장 날짜가 속한 월~일 주 전체(weekKey ~ +6일),
 * 겹침은 전날 시작한 야간 근무 때문에 ±1일을 읽는다(`house-coach-shifts.ts`).
 * 연차 날짜는 이번 달 안이므로, 이번 달 첫 주의 월요일(또는 전날)부터와 마지막 주의 일요일
 * (또는 다음 날)까지면 어떤 연차 날짜를 골라도 서버가 보는 근무를 모두 덮는다.
 */
export function coachBackfillAdjacentRanges(year: number, month: number): Array<{ from: string; to: string }> {
  const { from: first, to: last } = getMonthRange(year, month);
  const before = { from: [weekKey(first), shiftDate(first, -1)].sort()[0], to: shiftDate(first, -1) };
  const after = { from: shiftDate(last, 1), to: [shiftDate(weekKey(last), 6), shiftDate(last, 1)].sort().at(-1)! };
  return [before, after];
}

function prevDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y, m - 1, d - 1);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function workMinutesOf(shift: HouseCoachShift, holidaySet: Set<string>): number {
  return calcCoachShiftHours(shift, holidaySet).workMinutes;
}

/** 코치별·주별 실근로시간(분) 합계 — key: `${coachId}|${weekKey}` */
export function buildWeeklyLoad(
  shifts: Array<Pick<HouseCoachShift, "coachId" | "date" | "startTime" | "endTime" | "isOvernightEnd" | "breakMinutes" | "nightBreakMinutes" | "dayType">>,
  holidaySet: Set<string>,
): Map<string, number> {
  const load = new Map<string, number>();
  for (const shift of shifts) {
    if (coachShiftDayType(shift) !== "work") continue;
    const minutes = calcCoachShiftHours(shift, holidaySet).workMinutes;
    if (minutes <= 0) continue;
    const key = `${shift.coachId}|${weekKey(shift.date)}`;
    load.set(key, (load.get(key) ?? 0) + minutes);
  }
  return load;
}

/** 저장하려는 코치의 해당 주 실근로가 법정 상한을 넘으면 서버 쓰기를 거부한다. */
export function assertCoachWeeklyHourLimit(
  shifts: Array<Pick<HouseCoachShift, "coachId" | "date" | "startTime" | "endTime" | "isOvernightEnd" | "breakMinutes" | "nightBreakMinutes" | "dayType">>,
  coachId: string,
  date: string,
  weeklyLimitMinutes = COACH_WEEKLY_HOUR_LIMIT_MINUTES,
): void {
  const minutes = buildWeeklyLoad(shifts, new Set()).get(`${coachId}|${weekKey(date)}`) ?? 0;
  if (minutes > weeklyLimitMinutes) throw new Error("coach-weekly-hour-limit-exceeded");
}

function toSlot(shift: HouseCoachShift, coachId: string): TimeSlot {
  return {
    date: shift.date,
    startTime: shift.startTime,
    endTime: shift.endTime,
    isOvernightEnd: shift.isOvernightEnd,
    workerId: coachId,
    clientId: `coach-${coachId}`, // 코치 겹침만 보므로 clientId는 사용 안 함
    id: shift.id,
  };
}

export function buildCoachBackfillPlan(input: CoachBackfillInput): CoachBackfillPlan {
  const { shifts, coachParams, coaches, holidaySet } = input;
  const limit = input.weeklyLimitMinutes ?? COACH_WEEKLY_HOUR_LIMIT_MINUTES;
  const now = input.now ?? new Date().toISOString();
  const nameOf = new Map(coaches.map((c) => [c.id, c.name]));

  // 작업 복사본(대체 배정을 반영해가며 이후 요청의 겹침·주 한도를 정확히 판정)
  const working: HouseCoachShift[] = shifts.map((s) => ({ ...s }));
  const load = buildWeeklyLoad(working, holidaySet);
  const leaveSet = new Set(input.leaveRequests.map((r) => `${r.coachId}|${r.date}`));

  const assignments: NewShift[] = [];
  const leaveMarkers: NewShift[] = [];
  const removals: HouseCoachShift[] = [];
  const uncovered: UncoveredSlot[] = [];

  const hasMarker = (coachId: string, date: string) =>
    working.some((s) => s.coachId === coachId && s.date === date && coachShiftDayType(s) !== "work");

  const requests = [...input.leaveRequests].sort(
    (a, b) => a.date.localeCompare(b.date) || a.coachId.localeCompare(b.coachId),
  );

  for (const req of requests) {
    const leaveName = nameOf.get(req.coachId) ?? req.coachId;

    // 이미 마커(주휴/연차)가 있으면 이미 쉬는 날 — 마커만 보장하고 넘어감
    if (hasMarker(req.coachId, req.date)) continue;

    // 연차 마커 추가
    leaveMarkers.push({
      coachId: req.coachId,
      coachName: leaveName,
      date: req.date,
      dayType: "annualLeave",
      startTime: "00:00",
      endTime: "00:00",
      isOvernightEnd: false,
      note: "",
      createdBy: "",
      updatedBy: "",
    });

    // 그날 연차 코치의 work 근무를 비운다
    const vacated = working.filter(
      (s) => s.coachId === req.coachId && s.date === req.date && coachShiftDayType(s) === "work",
    );

    for (const shift of vacated) {
      // 원래 근무 삭제 + load 차감
      removals.push(shift);
      const vKey = `${req.coachId}|${weekKey(shift.date)}`;
      load.set(vKey, Math.max(0, (load.get(vKey) ?? 0) - workMinutesOf(shift, holidaySet)));
      const idx = working.indexOf(shift);
      if (idx >= 0) working.splice(idx, 1);

      const shiftMinutes = workMinutesOf(shift, holidaySet);
      const wk = weekKey(shift.date);
      const teamId = coachParams[req.coachId]?.teamId;

      // 후보: 같은 조, 본인 제외, 그날 연차/마커 아님, 겹침 없음, 주 한도 이내
      const candidates = coaches
        .filter((c) => c.id !== req.coachId)
        .filter((c) => teamId !== undefined && coachParams[c.id]?.teamId === teamId)
        .filter((c) => !leaveSet.has(`${c.id}|${req.date}`))
        .filter((c) => !hasMarker(c.id, req.date))
        .filter((c) => {
          const slot = toSlot(shift, c.id);
          const existing = working
            .filter((s) => s.coachId === c.id && coachShiftDayType(s) === "work")
            .map((s) => toSlot(s, c.id));
          return !checkWorkerOverlap(slot, existing).hasOverlap;
        })
        .map((c) => {
          const weekMinutes = load.get(`${c.id}|${wk}`) ?? 0;
          const workedPrevNight = working.some(
            (s) => s.coachId === c.id && s.date === prevDate(req.date) && coachShiftDayType(s) === "work",
          );
          return { coach: c, weekMinutes, workedPrevNight };
        })
        .filter((c) => c.weekMinutes + shiftMinutes <= limit);

      candidates.sort((a, b) => {
        if (a.weekMinutes !== b.weekMinutes) return a.weekMinutes - b.weekMinutes;
        if (a.workedPrevNight !== b.workedPrevNight) return a.workedPrevNight ? 1 : -1;
        return a.coach.name.localeCompare(b.coach.name, "ko");
      });

      const chosen = candidates[0];
      if (!chosen) {
        uncovered.push({
          date: shift.date,
          coachId: req.coachId,
          coachName: leaveName,
          startTime: shift.startTime,
          endTime: shift.endTime,
          reason: teamId === undefined
            ? "조(팀) 미설정 — 대체 풀 없음"
            : "같은 조에서 52시간 이내 배정 가능한 코치 없음",
        });
        continue;
      }

      const assigned: NewShift = {
        coachId: chosen.coach.id,
        coachName: chosen.coach.name,
        date: shift.date,
        // 대체 배정은 항상 work 근무 — dayType은 저장하지 않는다(work = 기본/미포함).
        ...(shift.shiftCode !== undefined && { shiftCode: shift.shiftCode }),
        startTime: shift.startTime,
        endTime: shift.endTime,
        isOvernightEnd: shift.isOvernightEnd,
        ...(shift.breakMinutes !== undefined && { breakMinutes: shift.breakMinutes }),
        ...(shift.nightBreakMinutes !== undefined && { nightBreakMinutes: shift.nightBreakMinutes }),
        note: shift.note,
        createdBy: "",
        updatedBy: "",
      };
      assignments.push(assigned);

      // working·load 갱신 (임시 id로 이후 겹침·부하 반영)
      const tempId = `planned-backfill-${chosen.coach.id}-${shift.date}-${shift.startTime}`;
      working.push({ ...assigned, id: tempId, createdAt: now, updatedAt: now });
      load.set(`${chosen.coach.id}|${wk}`, chosen.weekMinutes + shiftMinutes);
    }
  }

  // 주 52시간 초과 경고 (배정 반영 후)
  const finalLoad = buildWeeklyLoad(working, holidaySet);
  const weeklyWarnings: CoachBackfillPlan["weeklyWarnings"] = [];
  for (const [key, minutes] of finalLoad) {
    if (minutes > limit) {
      const [coachId, wk] = key.split("|");
      weeklyWarnings.push({ coachId, coachName: nameOf.get(coachId) ?? coachId, weekKey: wk, minutes });
    }
  }
  weeklyWarnings.sort((a, b) => b.minutes - a.minutes);

  return { assignments, leaveMarkers, removals, uncovered, weeklyWarnings };
}
