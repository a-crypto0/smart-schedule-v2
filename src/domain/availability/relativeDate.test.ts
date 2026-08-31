// src/domain/availability/relativeDate.test.ts
// 날짜 해석은 LLM이 아니라 이 코드가 한다. 틀리면 엉뚱한 날 근무가 빠지고, 사람은
// 근무표를 다 짠 뒤에야 발견한다. 달력을 직접 세어 만든 기대값으로 고정한다.
import { describe, expect, it } from "vitest";
import {
  describeDateSpec,
  isValidDateSpec,
  resolveDateSpec,
  resolveDateSpecs,
} from "@/domain/availability/relativeDate";

// 2026년 9월: 1일 화요일, 30일까지.
//   화요일 1·8·15·22·29 / 수요일 2·9·16·23·30 / 목요일 3·10·17·24
const Y = 2026;
const M = 9;

describe("resolveDateSpec — day", () => {
  it("그 달의 날짜로 바꾼다", () => {
    expect(resolveDateSpec({ kind: "day", day: 15 }, Y, M)).toEqual(["2026-09-15"]);
  });

  it("그 달에 없는 날은 빈 배열 — 가까운 날로 밀지 않는다", () => {
    expect(resolveDateSpec({ kind: "day", day: 31 }, Y, M)).toEqual([]);
    expect(resolveDateSpec({ kind: "day", day: 30 }, 2026, 2)).toEqual([]);
  });
});

describe("resolveDateSpec — dayRange", () => {
  it("양끝을 포함한다", () => {
    expect(resolveDateSpec({ kind: "dayRange", fromDay: 10, toDay: 12 }, Y, M))
      .toEqual(["2026-09-10", "2026-09-11", "2026-09-12"]);
  });

  it("달 끝을 넘어가면 그 달까지만", () => {
    expect(resolveDateSpec({ kind: "dayRange", fromDay: 29, toDay: 35 }, Y, M))
      .toEqual(["2026-09-29", "2026-09-30"]);
  });

  it("역전된 범위는 빈 배열", () => {
    expect(resolveDateSpec({ kind: "dayRange", fromDay: 20, toDay: 10 }, Y, M)).toEqual([]);
  });
});

describe("resolveDateSpec — nthWeekday", () => {
  it("셋째 주 화요일은 9월 15일이다", () => {
    expect(resolveDateSpec({ kind: "nthWeekday", nth: 3, weekday: 2 }, Y, M))
      .toEqual(["2026-09-15"]);
  });

  it("첫째 주는 그 달 첫 해당 요일이다 — 주 번호가 아니라 등장 순서", () => {
    expect(resolveDateSpec({ kind: "nthWeekday", nth: 1, weekday: 2 }, Y, M))
      .toEqual(["2026-09-01"]);
  });

  it("마지막(-1)을 지원한다", () => {
    expect(resolveDateSpec({ kind: "nthWeekday", nth: -1, weekday: 2 }, Y, M))
      .toEqual(["2026-09-29"]);
  });

  it("다섯째가 없는 달은 빈 배열 — 억지로 만들지 않는다", () => {
    // 9월 목요일은 3·10·17·24 넷뿐이다.
    expect(resolveDateSpec({ kind: "nthWeekday", nth: 5, weekday: 4 }, Y, M)).toEqual([]);
  });
});

describe("resolveDateSpec — everyWeekday", () => {
  it("그 달의 모든 해당 요일", () => {
    expect(resolveDateSpec({ kind: "everyWeekday", weekday: 2 }, Y, M))
      .toEqual(["2026-09-01", "2026-09-08", "2026-09-15", "2026-09-22", "2026-09-29"]);
  });
});

describe("resolveDateSpecs", () => {
  it("여러 표현을 합치고 중복을 지운다", () => {
    expect(resolveDateSpecs([
      { kind: "day", day: 15 },
      { kind: "nthWeekday", nth: 3, weekday: 2 }, // 같은 9월 15일
      { kind: "day", day: 20 },
    ], Y, M)).toEqual(["2026-09-15", "2026-09-20"]);
  });
});

describe("isValidDateSpec", () => {
  it("올바른 표현을 통과시킨다", () => {
    expect(isValidDateSpec({ kind: "day", day: 1 })).toBe(true);
    expect(isValidDateSpec({ kind: "nthWeekday", nth: -1, weekday: 6 })).toBe(true);
  });

  it("모델이 만들어낸 이상한 값을 막는다", () => {
    const bad: unknown[] = [
      null,
      { kind: "day", day: 0 },
      { kind: "day", day: 32 },
      { kind: "nthWeekday", nth: 6, weekday: 2 },
      { kind: "nthWeekday", nth: 3, weekday: 7 },
      { kind: "everyWeekday", weekday: -1 },
      { kind: "얼마전" },
    ];
    for (const value of bad) expect(isValidDateSpec(value)).toBe(false);
  });
});

describe("describeDateSpec", () => {
  it("사람이 검토 화면에서 읽을 문구를 만든다", () => {
    expect(describeDateSpec({ kind: "day", day: 15 })).toBe("15일");
    expect(describeDateSpec({ kind: "nthWeekday", nth: 3, weekday: 2 })).toBe("3번째 화요일");
    expect(describeDateSpec({ kind: "nthWeekday", nth: -1, weekday: 5 })).toBe("마지막 금요일");
    expect(describeDateSpec({ kind: "everyWeekday", weekday: 1 })).toBe("매주 월요일");
  });
});
