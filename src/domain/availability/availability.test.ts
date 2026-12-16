// src/domain/availability/availability.test.ts
import { describe, expect, it } from "vitest";
import {
  findLongReasonBlocks,
  findWorkerAvailabilityConflict,
  findWeeklyWindowIssues,
  fitsWeeklyWindows,
  isClientAvailable,
  isWorkerAvailable,
  MAX_UNAVAILABLE_REASON_LENGTH,
  normalizeUnavailableBlocks,
  normalizeWeeklyWindows,
} from "@/domain/availability/availability";
import type { MonthAvailability, WeeklyWindows } from "@/types";

// 2026-09-07은 월요일(dow 1), 09-08 화요일(2), 09-12 토요일(6), 09-13 일요일(0).
const MON = "2026-09-07";
const TUE = "2026-09-08";

function monthDoc(byWorker: MonthAvailability["byWorker"]): MonthAvailability {
  return { id: "2026-09", year: 2026, month: 9, byWorker, updatedBy: "u1", updatedAt: "" };
}

describe("fitsWeeklyWindows — 미설정과 불가의 구분", () => {
  // 이 저장소에서 가장 비싼 실수를 막는 테스트다. 기존 문서에는 이 필드가 없으므로,
  // undefined를 "불가"로 읽으면 배포 즉시 전원이 배정 불가가 된다.
  it("windows가 undefined면 제약 없음으로 보고 항상 통과한다", () => {
    expect(fitsWeeklyWindows(undefined, MON, "09:00", "18:00", false)).toBe(true);
    expect(fitsWeeklyWindows(undefined, MON, "22:00", "06:00", true)).toBe(true);
  });

  it("windows가 있는데 그 요일 키가 없으면 불가다", () => {
    const windows: WeeklyWindows = { 2: [{ startTime: "09:00", endTime: "18:00" }] };
    expect(fitsWeeklyWindows(windows, MON, "09:00", "18:00", false)).toBe(false); // 월요일 키 없음
    expect(fitsWeeklyWindows(windows, TUE, "09:00", "18:00", false)).toBe(true);
  });

  it("빈 배열도 그 요일 불가로 본다", () => {
    expect(fitsWeeklyWindows({ 1: [] }, MON, "09:00", "10:00", false)).toBe(false);
  });
});

describe("fitsWeeklyWindows — 구간 포함", () => {
  const windows: WeeklyWindows = { 1: [{ startTime: "09:00", endTime: "18:00" }] };

  it("구간 안에 완전히 들어가야 통과한다", () => {
    expect(fitsWeeklyWindows(windows, MON, "10:00", "12:00", false)).toBe(true);
    expect(fitsWeeklyWindows(windows, MON, "08:59", "12:00", false)).toBe(false);
    expect(fitsWeeklyWindows(windows, MON, "16:00", "18:01", false)).toBe(false);
  });

  it("경계값은 포함이다", () => {
    expect(fitsWeeklyWindows(windows, MON, "09:00", "18:00", false)).toBe(true);
  });

  it("여러 구간 중 하나에 들어가면 통과하고, 구간을 걸치면 실패한다", () => {
    const split: WeeklyWindows = {
      1: [
        { startTime: "09:00", endTime: "12:00" },
        { startTime: "14:00", endTime: "18:00" },
      ],
    };
    expect(fitsWeeklyWindows(split, MON, "10:00", "11:00", false)).toBe(true);
    expect(fitsWeeklyWindows(split, MON, "15:00", "17:00", false)).toBe(true);
    // 점심시간을 가로지르는 근무는 두 구간에 나뉘어 담기지 않는다.
    expect(fitsWeeklyWindows(split, MON, "11:00", "15:00", false)).toBe(false);
  });

  it("맞닿은 구간은 하나로 합쳐 판정한다", () => {
    const touching: WeeklyWindows = {
      1: [
        { startTime: "09:00", endTime: "12:00" },
        { startTime: "12:00", endTime: "18:00" },
      ],
    };
    expect(fitsWeeklyWindows(touching, MON, "11:00", "15:00", false)).toBe(true);
  });
});

describe("fitsWeeklyWindows — 자정 넘김", () => {
  it("두 날짜 모두 판정한다 — 익일 요일이 막혀 있으면 실패", () => {
    // 월 22:00 ~ 화 06:00. 월요일은 열려 있지만 화요일이 없다.
    const monOnly: WeeklyWindows = { 1: [{ startTime: "22:00", endTime: "24:00" }] };
    expect(fitsWeeklyWindows(monOnly, MON, "22:00", "06:00", true)).toBe(false);
  });

  it("두 날짜가 모두 열려 있으면 통과한다", () => {
    const bothDays: WeeklyWindows = {
      1: [{ startTime: "22:00", endTime: "24:00" }],
      2: [{ startTime: "00:00", endTime: "06:00" }],
    };
    expect(fitsWeeklyWindows(bothDays, MON, "22:00", "06:00", true)).toBe(true);
  });

  it("익일 구간이 짧으면 실패한다", () => {
    const shortNext: WeeklyWindows = {
      1: [{ startTime: "22:00", endTime: "24:00" }],
      2: [{ startTime: "00:00", endTime: "05:00" }],
    };
    expect(fitsWeeklyWindows(shortNext, MON, "22:00", "06:00", true)).toBe(false);
  });
});

describe("isWorkerAvailable", () => {
  it("가용성 정보가 아예 없으면 통과한다", () => {
    expect(isWorkerAvailable("w1", MON, "09:00", "18:00", false, undefined, undefined))
      .toEqual({ ok: true });
  });

  it("종일 불가 블록은 그날 전부를 막는다", () => {
    const month = monthDoc({ w1: [{ date: MON }] });
    expect(isWorkerAvailable("w1", MON, "09:00", "18:00", false, month, undefined))
      .toEqual({ ok: false, reason: "unavailable-day" });
  });

  it("다른 인력의 블록은 영향을 주지 않는다", () => {
    const month = monthDoc({ w2: [{ date: MON }] });
    expect(isWorkerAvailable("w1", MON, "09:00", "18:00", false, month, undefined))
      .toEqual({ ok: true });
  });

  it("시간대 불가 블록은 겹칠 때만 막는다", () => {
    const month = monthDoc({ w1: [{ date: MON, startTime: "13:00", endTime: "15:00" }] });
    expect(isWorkerAvailable("w1", MON, "09:00", "12:00", false, month, undefined))
      .toEqual({ ok: true });
    expect(isWorkerAvailable("w1", MON, "14:00", "16:00", false, month, undefined))
      .toEqual({ ok: false, reason: "unavailable-window" });
    // 맞닿기만 하는 것은 겹침이 아니다.
    expect(isWorkerAvailable("w1", MON, "15:00", "17:00", false, month, undefined))
      .toEqual({ ok: true });
  });

  it("자정 넘김 근무는 익일 블록에도 걸린다", () => {
    const month = monthDoc({ w1: [{ date: TUE, startTime: "00:00", endTime: "03:00" }] });
    expect(isWorkerAvailable("w1", MON, "22:00", "06:00", true, month, undefined))
      .toEqual({ ok: false, reason: "unavailable-window" });
  });

  it("블록을 통과해도 상시 요일을 벗어나면 막는다", () => {
    const weekly: WeeklyWindows = { 1: [{ startTime: "09:00", endTime: "17:00" }] };
    expect(isWorkerAvailable("w1", MON, "09:00", "18:00", false, undefined, weekly))
      .toEqual({ ok: false, reason: "outside-weekly" });
  });
});

describe("isClientAvailable", () => {
  it("미설정 대상자는 항상 통과한다", () => {
    expect(isClientAvailable({}, MON, "09:00", "18:00", false)).toBe(true);
  });

  it("설정된 구간 밖이면 막는다", () => {
    const client = { availableWindows: { 1: [{ startTime: "13:00", endTime: "17:00" }] } };
    expect(isClientAvailable(client, MON, "14:00", "16:00", false)).toBe(true);
    expect(isClientAvailable(client, MON, "10:00", "12:00", false)).toBe(false);
  });
});

describe("findWeeklyWindowIssues", () => {
  it("문제가 없으면 빈 배열", () => {
    expect(findWeeklyWindowIssues(undefined)).toEqual([]);
    expect(findWeeklyWindowIssues({ 1: [{ startTime: "09:00", endTime: "18:00" }] })).toEqual([]);
  });

  it("시각 역전을 요일과 함께 알려준다", () => {
    expect(findWeeklyWindowIssues({ 3: [{ startTime: "18:00", endTime: "09:00" }] }))
      .toEqual([{ dayOfWeek: 3, kind: "reversed" }]);
  });

  it("같은 요일 안의 겹침을 잡는다", () => {
    expect(findWeeklyWindowIssues({
      2: [{ startTime: "09:00", endTime: "13:00" }, { startTime: "12:00", endTime: "18:00" }],
    })).toEqual([{ dayOfWeek: 2, kind: "overlap" }]);
  });

  it("여러 요일의 문제를 요일 순으로 모아 준다", () => {
    const issues = findWeeklyWindowIssues({
      5: [{ startTime: "18:00", endTime: "09:00" }],
      1: [{ startTime: "09:00", endTime: "13:00" }, { startTime: "10:00", endTime: "18:00" }],
    });
    expect(issues).toEqual([
      { dayOfWeek: 1, kind: "overlap" },
      { dayOfWeek: 5, kind: "reversed" },
    ]);
  });

  it("서버 검증과 판정이 어긋나지 않는다 — 문제가 없으면 normalize도 통과한다", () => {
    const value = {
      1: [{ startTime: "09:00", endTime: "12:00" }, { startTime: "13:00", endTime: "18:00" }],
      6: [{ startTime: "22:00", endTime: "24:00" }],
    };
    expect(findWeeklyWindowIssues(value)).toEqual([]);
    expect(() => normalizeWeeklyWindows(value, "invalid-worker-availability-input")).not.toThrow();
  });
});

describe("normalizeWeeklyWindows", () => {
  it("구간을 시작 시각 순으로 정렬해 돌려준다", () => {
    const result = normalizeWeeklyWindows(
      { 1: [{ startTime: "14:00", endTime: "18:00" }, { startTime: "09:00", endTime: "12:00" }] },
      "invalid-worker-availability-input",
    );
    expect(result[1]).toEqual([
      { startTime: "09:00", endTime: "12:00" },
      { startTime: "14:00", endTime: "18:00" },
    ]);
  });

  it("24:00을 허용한다 (자정까지)", () => {
    expect(normalizeWeeklyWindows({ 1: [{ startTime: "22:00", endTime: "24:00" }] }, "invalid-worker-availability-input")[1])
      .toEqual([{ startTime: "22:00", endTime: "24:00" }]);
  });

  it("잘못된 입력을 거부한다", () => {
    const bad: unknown[] = [
      null,
      [],
      { 7: [{ startTime: "09:00", endTime: "10:00" }] },              // 요일 범위 밖
      { 1: [] },                                                       // 빈 배열
      { 1: [{ startTime: "10:00", endTime: "10:00" }] },               // 길이 0
      { 1: [{ startTime: "18:00", endTime: "09:00" }] },               // 역전
      { 1: [{ startTime: "9:00", endTime: "18:00" }] },                // 형식 오류
      { 1: [{ startTime: "09:00", endTime: "13:00" }, { startTime: "12:00", endTime: "18:00" }] }, // 겹침
    ];
    for (const value of bad) {
      expect(() => normalizeWeeklyWindows(value, "invalid-worker-availability-input")).toThrow("invalid-worker-availability-input");
    }
  });
});

describe("normalizeUnavailableBlocks", () => {
  it("종일 불가와 시간대 불가를 모두 받는다", () => {
    const result = normalizeUnavailableBlocks(
      [{ date: MON }, { date: TUE, startTime: "13:00", endTime: "15:00", reason: " 병원 " }],
      "2026-09",
      "invalid-worker-availability-input",
    );
    expect(result).toEqual([
      { date: MON },
      { date: TUE, startTime: "13:00", endTime: "15:00", reason: "병원" },
    ]);
  });

  it("다른 달의 날짜를 거부한다", () => {
    expect(() => normalizeUnavailableBlocks([{ date: "2026-10-01" }], "2026-09", "invalid-worker-availability-input"))
      .toThrow("invalid-worker-availability-input");
  });

  it("시작·종료 중 한쪽만 오면 거부한다", () => {
    expect(() => normalizeUnavailableBlocks([{ date: MON, startTime: "13:00" }], "2026-09", "invalid-worker-availability-input"))
      .toThrow("invalid-worker-availability-input");
  });

  it("사유는 앞뒤 공백을 뗀 길이로 20자까지 받는다 — 넘으면 거부한다(손 입력·AI·서버가 같은 상한, D4-07)", () => {
    expect(MAX_UNAVAILABLE_REASON_LENGTH).toBe(20);
    const edge = "가".repeat(MAX_UNAVAILABLE_REASON_LENGTH);
    expect(normalizeUnavailableBlocks([{ date: MON, reason: `  ${edge}  ` }], "2026-09", "invalid-worker-availability-input"))
      .toEqual([{ date: MON, reason: edge }]);
    expect(() => normalizeUnavailableBlocks([{ date: MON, reason: `${edge}가` }], "2026-09", "invalid-worker-availability-input"))
      .toThrow("invalid-worker-availability-input");
  });
});

describe("findLongReasonBlocks", () => {
  it("상한을 넘는 사유의 블록만 고른다 — 옛 긴 값은 읽히지만 그대로 다시 저장할 수 없다", () => {
    const long = { date: TUE, reason: "가".repeat(MAX_UNAVAILABLE_REASON_LENGTH + 1) };
    const blocks = [{ date: MON }, { date: MON, startTime: "09:00", endTime: "12:00", reason: "병원" }, long];
    expect(findLongReasonBlocks(blocks)).toEqual([long]);
    expect(findLongReasonBlocks([{ date: MON, reason: ` ${"가".repeat(MAX_UNAVAILABLE_REASON_LENGTH)} ` }])).toEqual([]);
  });
});

describe("findWorkerAvailabilityConflict — 근무 창 알림", () => {
  it("겹치는 블록을 모두 날짜·시각순으로 돌려준다(종일·시간 구간·사유 그대로)", () => {
    const blocks = [
      { date: "2026-11-03", startTime: "14:00", endTime: "18:00", reason: "교육" },
      { date: "2026-11-03", reason: "병원" },
      { date: "2026-11-05" },
    ];
    expect(findWorkerAvailabilityConflict(blocks, undefined, "2026-11-03", "13:00", "15:00", false)).toEqual({
      blocks: [{ date: "2026-11-03", reason: "병원" }, { date: "2026-11-03", startTime: "14:00", endTime: "18:00", reason: "교육" }],
      outsideWeekly: false,
    });
  });

  it("시간 구간이 근무와 닿기만 하면 겹침이 아니다", () => {
    const blocks = [{ date: "2026-11-03", startTime: "14:00", endTime: "18:00" }];
    expect(findWorkerAvailabilityConflict(blocks, undefined, "2026-11-03", "10:00", "14:00", false)).toBeNull();
    expect(findWorkerAvailabilityConflict(blocks, undefined, "2026-11-03", "18:00", "20:00", false)).toBeNull();
  });

  it("자정 넘김 근무는 다음 날 새벽의 블록도 잡는다 — 말일 밤이면 다음 달 블록", () => {
    const blocks = [{ date: "2026-12-01", startTime: "02:00", endTime: "06:00", reason: "개인사정" }];
    expect(findWorkerAvailabilityConflict(blocks, undefined, "2026-11-30", "22:00", "03:00", true)?.blocks).toEqual(blocks);
    expect(findWorkerAvailabilityConflict(blocks, undefined, "2026-11-30", "22:00", "01:00", true)).toBeNull();
  });

  it("상시 시간대 밖이면 outsideWeekly — 미설정이면 늘 안이다", () => {
    const weekly = { 2: [{ startTime: "09:00", endTime: "18:00" }] }; // 화요일
    expect(findWorkerAvailabilityConflict([], weekly, "2026-11-03", "17:00", "19:00", false)).toEqual({ blocks: [], outsideWeekly: true });
    expect(findWorkerAvailabilityConflict([], weekly, "2026-11-03", "09:00", "18:00", false)).toBeNull();
    expect(findWorkerAvailabilityConflict([], {}, "2026-11-03", "09:00", "10:00", false)).toEqual({ blocks: [], outsideWeekly: true });
    expect(findWorkerAvailabilityConflict([], undefined, "2026-11-03", "00:00", "23:00", false)).toBeNull();
  });
});
