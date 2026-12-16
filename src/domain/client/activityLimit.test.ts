// src/domain/client/activityLimit.test.ts
// 활동지원 유효 월 한도의 정본 — 소비처(현황 표·바우처 상태) 동치는 voucher/voucherRuleEquivalence.test.ts가 본다.
import { describe, expect, it } from "vitest";
import { computeActivityLimitParts } from "@/domain/client/activityLimit";
import { isMyeongjeolMonth } from "@/domain/client/clientLimits";
import type { Client } from "@/types";

function client(overrides: Partial<Client>): Client {
  return { id: "c1", name: "대상자", assigneeIds: [], isActive: true, createdAt: "2026-01-01T00:00:00.000Z", ...overrides };
}

function parts(target: Client, monthHolidayNames: string[] = [], extra: { historicalUnavailable?: boolean } = {}) {
  return computeActivityLimitParts(target, {
    year: 2026, month: 9, historicalSchedules: [], holidaySet: new Set(),
    isHolidaySeasonMonth: isMyeongjeolMonth(monthHolidayNames), ...extra,
  });
}

describe("computeActivityLimitParts — ④ 서울시 명절 추가", () => {
  // clientLimits의 테스트 전용 대리 함수(getActivitySupportHolidayBonus)가 지키던 단언을 운영 함수로 옮겼다(B2-008).
  const seoulClient = client({ serviceLimits: { 활동지원: 100 }, activitySupportLunarHolidayExtraHours: 20 });

  it("명절 달에만 추가 시간을 유효 한도에 더한다", () => {
    expect(parts(seoulClient, ["추석"])).toMatchObject({ holidayBonusHours: 20, effectiveLimitHours: 120 });
    expect(parts(seoulClient, ["설날 다음날"]).holidayBonusHours).toBe(20);
  });

  it("명절이 아닌 달은 설정이 있어도 0", () => {
    expect(parts(seoulClient, ["어린이날"])).toMatchObject({ holidayBonusHours: 0, effectiveLimitHours: 100 });
    expect(parts(seoulClient, []).holidayBonusHours).toBe(0);
  });

  it("추가 시간을 설정하지 않은 대상자는 명절 달에도 0", () => {
    expect(parts(client({ serviceLimits: { 활동지원: 100 } }), ["설날"]).holidayBonusHours).toBe(0);
  });
});

describe("computeActivityLimitParts — ① 확장형 · ③ 이월 · ⑤ 유효 한도", () => {
  it("활동지원 한도가 없으면 유효 한도도 없다(차감도 없다)", () => {
    expect(parts(client({ activitySupportVoucher: { national: 60 } }))).toMatchObject({
      limitHours: undefined, extendedDeduction: 0, effectiveLimitHours: undefined,
    });
  });

  it("확장형은 복지부 몫에서만 그 해 차감 시간을 뺀다", () => {
    const extended = client({ serviceLimits: { 활동지원: 40 }, activitySupportVoucher: { national: 10, metro: 30 }, dayActivityExtendedHours: 0 });
    // 2026년 차감 20h이지만 복지부가 10h라 10h만 뺀다.
    expect(parts(extended, [], { historicalUnavailable: true })).toMatchObject({
      limitHours: 30, extendedDeduction: 10, carryoverHours: 0, effectiveLimitHours: 30,
    });
  });

  it("지난 달 사용량을 받지 않는 역할은 이월을 계산하지 않는다(빈 이력이면 부풀어 오른다)", () => {
    const welfare = client({ serviceLimits: { 활동지원: 60 }, activitySupportVoucher: { national: 60 } });
    expect(parts(welfare).carryoverHours).toBeGreaterThan(0);
    expect(parts(welfare, [], { historicalUnavailable: true }).carryoverHours).toBe(0);
  });
});
