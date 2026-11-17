// src/domain/schedule/workHoursDisplay.test.ts
// 달력 카드 표시 자릿수 — workCalculation.test.ts에서 표시만 보는 경우를 옮겼다(B1-004).
// 계산값과 표시값을 함께 보는 경우(데이케어 55분 → 0.9h 등)는 workCalculation.test.ts에 남는다.
import { describe, expect, it } from "vitest";
import {
  buildWorkLabel,
  getCalendarDisplayBonusHours,
  getCalendarDisplayHours,
  roundHoursToOneDecimal,
} from "@/domain/schedule/workHoursDisplay";

describe("getCalendarDisplayHours · getCalendarDisplayBonusHours", () => {
  it("keeps daycare display at one decimal for other durations", () => {
    expect(getCalendarDisplayHours("데이케어", 100 / 60)).toBe(1.7);
    expect(getCalendarDisplayHours("데이케어", 8)).toBe(8);
    // 활동지원의 30분 단위 반올림은 그대로 유지된다.
    expect(getCalendarDisplayHours("활동지원", 55 / 60)).toBe(1);
  });

  it("rounds 자부담 on the same 30-minute grid as 활동지원", () => {
    // 자부담은 calcWork 기준이 활동지원과 동일하므로 표시 규칙도 같아야 한다.
    for (const hours of [55 / 60, 100 / 60, 3, 7.4]) {
      expect(getCalendarDisplayHours("자부담", hours)).toBe(getCalendarDisplayHours("활동지원", hours));
    }
    expect(getCalendarDisplayHours("자부담", 55 / 60)).toBe(1);
  });

  it("never renders a raw float for services without a rounding rule", () => {
    // 규칙이 없던 서비스가 원값을 그대로 흘려 0.9166666666666666h가 카드에 찍히던 회귀.
    for (const service of ["시니어", "방문요양", "방문목욕", "주간활동", "돌봄코치", "일용근로"]) {
      expect(getCalendarDisplayHours(service, 55 / 60)).toBe(0.9);
      expect(getCalendarDisplayHours(service, 100 / 60)).toBe(1.7);
      expect(getCalendarDisplayHours(service, 8)).toBe(8);
    }
  });

  it("rounds bonus hours to one decimal regardless of service", () => {
    // 가산은 파생 수치라 30분 격자를 따르지 않고 항상 1자리로 표시한다.
    expect(getCalendarDisplayBonusHours(27.5 / 60)).toBe(0.5);
    expect(getCalendarDisplayBonusHours(55 / 60)).toBe(0.9);
    expect(getCalendarDisplayBonusHours(4)).toBe(4);
  });
});

describe("roundHoursToOneDecimal · buildWorkLabel", () => {
  it("소수 첫째 자리로 반올림한다", () => {
    expect(roundHoursToOneDecimal(55 / 60)).toBe(0.9);
    expect(roundHoursToOneDecimal(8)).toBe(8);
  });

  it("가산이 있으면 기본 + 가산 = 총, 없거나 가산 없는 서비스면 기본만", () => {
    expect(buildWorkLabel(480, 60, "활동지원")).toBe("기본 8h + 가산 1h = 총 9h");
    expect(buildWorkLabel(90, 15, "돌봄코치")).toBe("기본 1.5h + 가산 0.3h = 총 1.8h");
    expect(buildWorkLabel(480, 0, "활동지원")).toBe("8h");
    expect(buildWorkLabel(480, 60, "데이케어")).toBe("8h");
  });
});
