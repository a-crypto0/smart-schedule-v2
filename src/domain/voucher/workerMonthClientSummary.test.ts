// src/domain/voucher/workerMonthClientSummary.test.ts
// 지원인력 열람 현황이 담당·팀 밖 대상자를 이름·id 없이 내보내는지, 금액이 바우처 현황과 같은
// 규칙으로 계산되는지를 고정한다.
import { describe, expect, it } from "vitest";
import { summarizeWorkerMonthByClient, type SummaryClientInfo } from "@/domain/voucher/workerMonthClientSummary";
import type { Schedule, UnitPrice } from "@/types";

function schedule(over: Partial<Schedule> = {}): Schedule {
  return {
    id: "s1", date: "2026-09-07", clientId: "mine", clientName: "홍길동", service: "활동지원",
    workerId: "w1", workerName: "인력", startTime: "09:00", endTime: "12:00", hours: 3,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...over,
  };
}

const price: UnitPrice = {
  id: "p1", year: 2026, service: "방문요양", grade: "3등급", minMinutes: 120, maxMinutes: 150, basePrice: 40000, createdAt: "", updatedAt: "",
};

const clients = new Map<string, SummaryClientInfo>([
  ["mine", { name: "홍길동", visible: true }],
  ["other1", { name: "비밀대상자", ltcGrade: "3등급", visible: false }],
  ["other2", { name: "또다른대상자", visible: false }],
]);

function summarize(schedules: Schedule[], holidaySet = new Set<string>()) {
  return summarizeWorkerMonthByClient({
    schedules, workerId: "w1", monthPrefix: "2026-09", clients, unitPrices: [price], holidaySet,
  });
}

describe("summarizeWorkerMonthByClient", () => {
  it("담당·팀 대상자는 이름으로, 범위 밖은 익명 라벨로 내보내고 id·실명을 싣지 않는다", () => {
    const result = summarize([
      schedule(),
      schedule({ id: "s2", clientId: "other1", clientName: "비밀대상자", service: "방문요양", hours: 2 }),
      schedule({ id: "s3", clientId: "other2", clientName: "또다른대상자", hours: 1 }),
    ]);
    expect(result.clients.map((row) => [row.name, row.visible])).toEqual([
      ["홍길동", true], ["다른 팀 대상자 A", false], ["다른 팀 대상자 B", false],
    ]);
    const json = JSON.stringify(result);
    expect(json).not.toContain("비밀대상자");
    expect(json).not.toContain("또다른대상자");
    expect(json).not.toContain("other1");
  });

  it("대상자 문서를 못 읽은 대상자도 익명으로 둔다 — 근무 문서의 이름을 쓰지 않는다", () => {
    const result = summarize([schedule({ clientId: "deleted", clientName: "삭제된대상자" })]);
    expect(result.clients[0]).toMatchObject({ name: "다른 팀 대상자 A", visible: false });
    expect(JSON.stringify(result)).not.toContain("삭제된대상자");
  });

  it("서비스별 실근무·가산·건수를 합치고, 다른 인력·다른 달·공휴일 자동 세션은 뺀다", () => {
    const result = summarize([
      schedule({ hours: 3, bonusHours: 1 }),
      schedule({ id: "s2", date: "2026-09-08", hours: 2 }),
      schedule({ id: "s3", service: "자부담", hours: 1 }),
      schedule({ id: "x1", workerId: "w2" }),
      schedule({ id: "x2", date: "2026-10-01" }),
      schedule({ id: "x3", isPublicHolidaySession: true }),
    ]);
    expect(result.clients).toHaveLength(1);
    expect(result.clients[0]).toMatchObject({ hours: 6, bonus: 1, count: 3, shiftIds: ["s1", "s2", "s3"] });
    expect(result.clients[0].services).toEqual([
      { service: "활동지원", hours: 5, bonus: 1, count: 2 },
      { service: "자부담", hours: 1, bonus: 0, count: 1 },
    ]);
    expect(result).toMatchObject({ totalHours: 6, totalBonus: 1, totalCount: 3 });
    expect(result.totalAmount).toBeUndefined();
  });

  it("요양급여 서비스는 등급 단가 × 일요일·공휴일 가산으로 금액을 낸다", () => {
    const result = summarize([
      schedule({ clientId: "other1", service: "방문요양", hours: 2, date: "2026-09-08" }), // 평일 40,000
      schedule({ id: "s2", clientId: "other1", service: "방문요양", hours: 2, date: "2026-09-06" }), // 일요일 ×1.3
      schedule({ id: "s3", clientId: "other1", service: "방문요양", hours: 2, date: "2026-09-25" }), // 공휴일 ×1.5
    ], new Set(["2026-09-25"]));
    expect(result.clients[0].services[0].amount).toBe(40000 + 52000 + 60000);
    expect(result.clients[0].amount).toBe(152000);
    expect(result.totalAmount).toBe(152000);
    expect(result.missingUnitPrice).toBe(false);
  });

  it("단가가 없어 0원으로 잡힌 요양 근무가 있으면 알린다", () => {
    const result = summarize([schedule({ clientId: "other2", service: "방문요양", hours: 2 })]);
    expect(result.clients[0].amount).toBe(0);
    expect(result.missingUnitPrice).toBe(true);
  });
});
