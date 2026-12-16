// src/domain/voucher/voucherUsage.test.ts
// 바우처 상태(computeVouchers)의 활동지원 배정 — 현황 표와 같은 이월 규칙을 쓰는지 고정한다.
// 자동 생성·패턴 예산·바우처 제안·AI 조정이 모두 이 배정으로 잔여를 정한다.
import { describe, expect, it } from "vitest";
import { buildClientMonthSummaries } from "@/domain/client/clientMonthSummary";
import { groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
import { computeVouchers } from "@/domain/voucher/voucherUsage";
import type { Client, Schedule } from "@/types";

const client = (over: Partial<Client> = {}): Client => ({
  id: "client-1",
  name: "대상자 1",
  assigneeIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

const schedule = (date: string, hours: number): Schedule => ({
  id: `s-${date}`,
  date,
  clientId: "client-1",
  clientName: "대상자 1",
  service: "활동지원",
  workerId: "worker-1",
  workerName: "인력 1",
  startTime: "09:00",
  endTime: "21:00",
  hours,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

/** 3월 활동지원 바우처 — 1·2월에 60h씩 쓴 이력, 3월에 10h. */
function marchActivity(clientDoc: Client) {
  const history = [schedule("2026-01-10", 60), schedule("2026-02-10", 60)];
  const march = [schedule("2026-03-10", 10)];
  const vouchers = computeVouchers(clientDoc, march, history, 2026, 3, "2026-03-", [], [], new Set());
  return { voucher: vouchers.find((v) => v.kind === "activity"), history, march };
}

describe("computeVouchers — 주간활동 확장형과 복지부 이월 (A2-002)", () => {
  it("uses (복지부 − 확장형) for both the limit and the carryover", () => {
    // 복지부 100·확장형 20 → 월 배정 80, 1·2월 60씩 → 이월 40. 예전에는 이월을 100 기준으로 쌓아 80(배정 160)이었다.
    const { voucher } = marchActivity(client({
      serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 }, dayActivityExtendedHours: 6,
    }));
    expect(voucher).toMatchObject({ limit: 120, used: 10, remaining: 110 });
  });

  it("deducts only from 복지부 for mixed funding", () => {
    // 한도 (100 − 20) + 서울시 40 = 120, 이월 40(복지부 80 기준) → 160
    const { voucher } = marchActivity(client({
      serviceLimits: { 활동지원: 140 }, activitySupportVoucher: { national: 100, metro: 40 }, dayActivityExtendedHours: 6,
    }));
    expect(voucher?.limit).toBe(160);
  });

  it("matches the 현황 표 effective limit for the same client and month", () => {
    // 두 계산이 같은 규칙을 쓰는지 한 테스트에서 맞댄다 — 예전에는 따로 테스트돼 어긋남이 드러나지 않았다.
    const 대상자 = client({
      serviceLimits: { 활동지원: 140 }, activitySupportVoucher: { national: 100, metro: 40 }, dayActivityExtendedHours: 6,
    });
    const { voucher, history, march } = marchActivity(대상자);
    const [summary] = buildClientMonthSummaries({
      clients: [대상자],
      schedulesByClient: groupSchedulesByClient(march),
      monthStartSchedules: march,
      historicalSchedules: history,
      year: 2026,
      month: 3,
      monthPrefix: "2026-03-",
      holidaySet: new Set(),
      unitPrices: [],
      isHolidaySeasonMonth: false,
    });
    expect(summary.services.find((r) => r.service === "활동지원")?.effectiveLimitHours).toBe(voucher?.limit);
  });
});

describe("computeVouchers — 돌봄코치 연간 초과 (E39 ①)", () => {
  const careCoach = (date: string, hours: number): Schedule => ({ ...schedule(date, hours), id: `cc-${date}`, service: "돌봄코치" });
  const marchCareCoach = (annualLimit: number, history: Schedule[], march: Schedule[]) =>
    computeVouchers(client({ careCoachAnnualLimit: annualLimit }), march, history, 2026, 3, "2026-03-", [], [], new Set())
      .find((v) => v.kind === "careCoach");

  it("배정은 월 상한(59h)과 이번 달 쓰기 전 연간 잔여 중 작은 쪽 — 잔여 = 배정 − 사용", () => {
    expect(marchCareCoach(240, [careCoach("2026-01-10", 220)], [careCoach("2026-03-10", 10)]))
      .toEqual(expect.objectContaining({ limit: 20, used: 10, remaining: 10 }));
    expect(marchCareCoach(240, [careCoach("2026-01-10", 20)], [careCoach("2026-03-10", 10)]))
      .toEqual(expect.objectContaining({ limit: 59, used: 10, remaining: 49 }));
  });

  it("이번 달에 연간을 넘으면 초과(음수)로 보인다 — 예전에는 0이라 바우처 제안이 초과를 몰랐다", () => {
    expect(marchCareCoach(240, [careCoach("2026-01-10", 230)], [careCoach("2026-03-10", 15)]))
      .toEqual(expect.objectContaining({ limit: 10, used: 15, remaining: -5 }));
  });

  it("지난달까지 넘친 몫은 이번 달 사용분까지만 초과로 센다 — 이번 달 근무로 되돌릴 수 없다", () => {
    expect(marchCareCoach(240, [careCoach("2026-01-10", 250)], [careCoach("2026-03-10", 6)]))
      .toEqual(expect.objectContaining({ limit: 0, used: 6, remaining: -6 }));
    expect(marchCareCoach(240, [careCoach("2026-01-10", 250)], []))
      .toEqual(expect.objectContaining({ limit: 0, used: 0, remaining: 0 }));
  });
});
