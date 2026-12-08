// src/domain/schedule/workCalculationGolden.test.ts
// 근무 계산 지문(golden) — 시드 고정 무작위 근무에 대한 공개 함수의 결과 전체를 해시로 고정한다.
//
// B1 2-D(B1-004)에서 `workCalculation.ts`를 계산 핵심·Type-A 가산 배분·일일 한도·표시로 나누기 **전에**
// 이 해시를 쟀다 — 나눈 뒤에도 같은 값이 나와야 "파일만 옮기고 동작은 그대로"가 사실이다.
// 묶음마다 따로 재서 깨지면 어느 쪽이 바뀌었는지 바로 보인다.
//
// 계산 규칙을 **의도해서** 바꾸면 이 테스트가 깨진다. 그때는 바뀐 동작을 읽을 수 있는 단위 테스트로 먼저
// 고정하고, 실패 메시지에 나온 새 지문으로 바꾼다(지문만 고치고 넘어가지 않는다).
import { describe, expect, it } from "vitest";
import { SERVICE_NAMES } from "@/domain/service/serviceRegistry";
import {
  getDailyLimitHours,
  hasBreakDeduction,
  isDailyLimitHard,
  isTypeABonusService,
} from "@/domain/service/serviceRegistry";
import {
  calcBreakMinutes,
  calcWork,
  FOUR_HOUR_BREAK_EXEMPT_FROM,
  getBonusMinutesByDate,
  getStatutoryPremiumSegments,
} from "@/domain/schedule/workCalculation";
import {
  allocateTypeADayBonusMinutes,
  allocatedOrUncappedTypeABonusMinutes,
  applyTypeADayBonusContext,
  type TypeADayBonusSchedule,
} from "@/domain/schedule/typeABonusAllocation";
import { matchesDailyLimitScope } from "@/domain/schedule/dailyLimit";
import {
  getCalendarDisplayBonusHours,
  getCalendarDisplayHours,
  roundHoursToOneDecimal,
} from "@/domain/schedule/workHoursDisplay";

/** 시드 고정 난수(mulberry32) — 같은 시드면 같은 근무 목록이 나온다. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** JSON 길이 + FNV-1a 32비트. 결과가 한 글자라도 달라지면 바뀐다. */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}:${hash.toString(16).padStart(8, "0")}`;
}

const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)];
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// 토·일·공휴일·일요일 공휴일·월말·연말을 섞는다. 2026-05-24는 일요일이자 공휴일이다.
const HOLIDAYS = new Set(["2026-05-05", "2026-05-24", "2026-05-25", "2027-01-01"]);
const DATES = [
  "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-23", "2026-05-24",
  "2026-05-25", "2026-05-30", "2026-05-31", "2026-06-01", "2026-12-31", "2027-01-01",
];
// 능력표에 없는 서비스도 넣는다 — 표 밖 기본값까지 그대로여야 한다.
const ALL_SERVICES = [...SERVICE_NAMES, "표에없는서비스"];
const WORKERS = ["w1", "w2", "vacant"];
const CLIENTS = ["c1", "c2", "c3"];

interface GoldenSchedule extends TypeADayBonusSchedule {
  clientId: string;
}

function randomSchedule(random: () => number, id: string, dates: readonly string[], services: readonly string[]): GoldenSchedule {
  const grid = pick(random, [1, 5, 10, 30]);
  const slots = 1440 / grid;
  const isOvernightEnd = random() < 0.3;
  let start = Math.floor(random() * slots) * grid;
  let end = Math.floor(random() * slots) * grid;
  if (isOvernightEnd && end >= start) [start, end] = end === start ? [start, 0] : [end, start];
  if (!isOvernightEnd && end < start) [start, end] = [end, start];
  return {
    id,
    workerId: pick(random, WORKERS),
    clientId: pick(random, CLIENTS),
    date: pick(random, dates),
    startTime: hhmm(start),
    endTime: hhmm(end),
    isOvernightEnd,
    service: pick(random, services),
    splitBonusAtMidnight: random() < 0.5,
  };
}

const workInput = (schedule: GoldenSchedule) => ({ ...schedule, isOvernightEnd: schedule.isOvernightEnd ?? false });

describe("근무 계산 지문 — 분리 전후 같은 결과(B1 2-D)", () => {
  const random = seeded(20261117);
  const singles = Array.from({ length: 600 }, (_, index) => randomSchedule(random, `s${index}`, DATES, ALL_SERVICES));
  // 가산 캡 그룹이 실제로 겹치도록 날짜 창을 좁히고 활동지원·자부담을 많이 넣는다.
  const batches = Array.from({ length: 120 }, (_, batchIndex) => {
    const startIndex = Math.floor(random() * (DATES.length - 2));
    const window = DATES.slice(startIndex, startIndex + 3);
    const size = 2 + Math.floor(random() * 9);
    return Array.from({ length: size }, (_, index) => randomSchedule(
      random, `b${batchIndex}-${index}`, window, ["활동지원", "활동지원", "자부담", "자부담", "방문요양", "데이케어"],
    ));
  });

  it("코퍼스가 경계를 실제로 밟는다(자정 넘김·공휴일·휴게·4h 캡 배분·미리보기 재계산)", () => {
    // 지문이 같아도 코퍼스가 빈약하면 증명이 아니다 — 규칙마다 걸리는 근무가 있는지 먼저 본다.
    const works = singles.map((schedule) => calcWork(workInput(schedule), HOLIDAYS));
    expect(singles.filter((schedule) => schedule.isOvernightEnd).length).toBeGreaterThan(50);
    expect(singles.filter((schedule) => HOLIDAYS.has(schedule.date)).length).toBeGreaterThan(50);
    expect(works.filter((work) => work.breakMinutes > 0).length).toBeGreaterThan(10);
    // 휴게 새 규칙(D6-12) — 시행일 뒤 시작한 휴게 공제 서비스의 정확히 4시간 근무가 있어야 지문이 그 규칙을 고정한다.
    expect(singles.filter((schedule, index) => hasBreakDeduction(schedule.service)
      && works[index].rawMinutes === 240 && schedule.date >= FOUR_HOUR_BREAK_EXEMPT_FROM).length).toBeGreaterThan(0);
    let cappedGroups = 0;
    let contextChanged = 0;
    for (const batch of batches) {
      const allocation = allocateTypeADayBonusMinutes(batch, HOLIDAYS);
      const uncapped = batch.filter((schedule) => allocation.has(schedule.id))
        .reduce((sum, schedule) => sum + calcWork(workInput(schedule), HOLIDAYS).bonusMinutes, 0);
      const allocated = [...allocation.values()].reduce((sum, minutes) => sum + minutes, 0);
      if (allocated < uncapped) cappedGroups += 1;
      const [target, ...others] = batch;
      const alone = calcWork(workInput(target), HOLIDAYS);
      if (applyTypeADayBonusContext(alone, target, others, HOLIDAYS) !== alone) contextChanged += 1;
    }
    expect(cappedGroups).toBeGreaterThan(10);
    expect(contextChanged).toBeGreaterThan(5);
  });

  it("근무 1건 계산(calcWork·자정 분할 가산·근로기준법 가산·휴게)", () => {
    const rows = singles.map((schedule) => {
      const input = workInput(schedule);
      const work = calcWork(input, HOLIDAYS);
      return [
        work,
        getBonusMinutesByDate(input, HOLIDAYS),
        getStatutoryPremiumSegments(input, HOLIDAYS),
        calcBreakMinutes(work.rawMinutes, schedule.service, schedule.date),
        isTypeABonusService(schedule.service),
      ];
    });
    expect(fingerprint(rows)).toBe("210465:af22d8df");
  });

  it("달력 표시 시간(30분 격자·소수 1자리)", () => {
    const rawRandom = seeded(7);
    const rows = singles.map((schedule) => {
      const work = calcWork(workInput(schedule), HOLIDAYS);
      const raw = rawRandom() * 30;
      return [
        getCalendarDisplayHours(schedule.service, work.effectiveHours),
        getCalendarDisplayHours(schedule.service, work.totalHours),
        getCalendarDisplayHours(schedule.service, raw),
        getCalendarDisplayBonusHours(work.bonusHours),
        getCalendarDisplayBonusHours(raw),
        roundHoursToOneDecimal(work.totalHours),
        roundHoursToOneDecimal(raw),
      ];
    });
    expect(fingerprint(rows)).toBe("18349:44958f28");
  });

  it("활동지원·자부담 가산 일 4h 캡 배분(그룹 배분·미배정·미리보기 문맥)", () => {
    const rows = batches.map((batch) => {
      const allocation = allocateTypeADayBonusMinutes(batch, HOLIDAYS);
      const [target, ...others] = batch;
      const { id: _omit, ...newTarget } = target;
      return [
        [...allocation.entries()].sort(([a], [b]) => a.localeCompare(b)),
        batch.map((schedule) => allocatedOrUncappedTypeABonusMinutes(schedule, allocation, HOLIDAYS)),
        applyTypeADayBonusContext(calcWork(workInput(target), HOLIDAYS), target, others, HOLIDAYS),
        applyTypeADayBonusContext(calcWork(workInput(target), HOLIDAYS), newTarget, batch, HOLIDAYS),
      ];
    });
    expect(fingerprint(rows)).toBe("52231:8aa4ce5c");
  });

  it("일일 한도 합산 축과 서비스별 한도", () => {
    const rows = {
      scope: batches.map((batch) => batch.flatMap((a) => batch.map((b) => matchesDailyLimitScope(a, b)))),
      limits: ALL_SERVICES.map((service) => [getDailyLimitHours(service) ?? null, isDailyLimitHard(service)]),
    };
    expect(fingerprint(rows)).toBe("32953:c54a8747");
  });
});
