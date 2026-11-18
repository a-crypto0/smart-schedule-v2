// src/domain/roster/autoRosterPlan.test.ts
// 자동 배치의 계약을 고정한다. 이 엔진이 사람 대신 근무를 만들므로, "규칙을 어기지 않는다"를
// 테스트로 못 박지 않으면 잘못된 근무표가 대량으로 생긴다.
import { describe, expect, it } from "vitest";
import { buildAutoRosterPlan } from "@/domain/roster/autoRosterPlan";
import type { AutoRosterInput } from "@/domain/roster/autoRosterTypes";
import type { Client, Pattern, Schedule, Worker } from "@/types";

// 2026년 9월: 1일 화요일. 월요일은 7·14·21·28일.
const YEAR = 2026;
const MONTH = 9;

function client(over: Partial<Client> = {}): Client {
  return {
    id: "c1",
    name: "가나다",
    assignedStaffIds: ["w1"],
    isActive: true,
    createdAt: "",
    serviceLimits: { 활동지원: 40 },
    활동지원Voucher: { 복지부: 40 },
    // 이월 시작월을 이번 달로 둔다. 안 그러면 이력이 빈 픽스처에서 과거 월 사용량이 0으로
    // 잡혀 배정이 그대로 이월로 쌓인다(CLAUDE.md의 이월 부풀림과 같은 현상).
    활동지원CarryoverStartMonth: MONTH,
    ...over,
  };
}

function worker(id: string, name: string): Worker {
  return { id, name, role: "worker", roles: ["worker"], isActive: true, createdAt: "" };
}

function pattern(over: Partial<Pattern> = {}): Pattern {
  return {
    id: "p1", clientId: "c1", clientName: "가나다", dayOfWeek: [1], service: "활동지원",
    workerId: "w1", workerName: "일번", startTime: "09:00", endTime: "12:00",
    skipHolidays: false, note: "", isActive: true, createdAt: "",
    ...over,
  };
}

function input(over: Partial<AutoRosterInput> = {}): AutoRosterInput {
  return {
    year: YEAR,
    month: MONTH,
    clients: [client()],
    workers: [worker("w1", "일번"), worker("w2", "이번")],
    patterns: [pattern()],
    existingSchedules: [],
    workerAxisShifts: [],
    historySchedules: [],
    holidaySet: new Set<string>(),
    monthHolidayNames: [],
    unitPrices: [],
    monthAvailability: undefined,
    weeklyByWorker: {},
    ...over,
  };
}

describe("buildAutoRosterPlan — 1안(패턴 재현)", () => {
  it("활성 패턴을 그 달 해당 요일에 만든다", () => {
    const plan = buildAutoRosterPlan(input());
    const dates = plan.stage1.additions.map((item) => item.write.date);
    expect(dates).toEqual(["2026-09-07", "2026-09-14", "2026-09-21", "2026-09-28"]);
    expect(plan.stage1.additions.every((item) => item.reason === "패턴 유지")).toBe(true);
  });

  it("비활성 패턴은 만들지 않는다", () => {
    const plan = buildAutoRosterPlan(input({ patterns: [pattern({ isActive: false })] }));
    expect(plan.stage1.additions).toHaveLength(0);
  });

  it("같은 입력에 같은 결과를 낸다 — 검토를 신뢰하려면 결정적이어야 한다", () => {
    const first = buildAutoRosterPlan(input());
    const second = buildAutoRosterPlan(input());
    expect(first.stage1.additions).toEqual(second.stage1.additions);
    expect(first.stage1.skipped).toEqual(second.stage1.skipped);
  });

  it("이미 있는 근무 자리는 다시 만들지 않는다", () => {
    const existing: Schedule = {
      id: "s1", date: "2026-09-07", clientId: "c1", clientName: "가나다", service: "활동지원",
      workerId: "w1", workerName: "일번", startTime: "09:00", endTime: "12:00", hours: 3,
      note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    };
    const plan = buildAutoRosterPlan(input({ existingSchedules: [existing] }));
    expect(plan.stage1.additions.map((item) => item.write.date)).toEqual([
      "2026-09-14", "2026-09-21", "2026-09-28",
    ]);
  });

  it("잠긴 근무는 건드리지 않고 이유를 남긴다", () => {
    const existing: Schedule = {
      id: "locked-1", date: "2026-09-07", clientId: "c1", clientName: "가나다", service: "활동지원",
      workerId: "w1", workerName: "일번", startTime: "09:00", endTime: "12:00", hours: 3,
      note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    };
    const plan = buildAutoRosterPlan(input({
      existingSchedules: [existing],
      lockedScheduleIds: ["locked-1"],
    }));
    expect(plan.stage1.skipped.some((s) => s.reason === "locked")).toBe(true);
  });
});

describe("buildAutoRosterPlan — 제약", () => {
  it("인력 근무 불가일은 건너뛰고 이유를 남긴다", () => {
    const plan = buildAutoRosterPlan(input({
      monthAvailability: {
        id: "2026-09", year: YEAR, month: MONTH,
        byWorker: { w1: [{ date: "2026-09-14" }] },
        updatedBy: "", updatedAt: "",
      },
    }));
    expect(plan.stage1.additions.map((i) => i.write.date)).not.toContain("2026-09-14");
    expect(plan.stage1.skipped).toContainEqual({
      date: "2026-09-14", clientId: "c1", clientName: "가나다", reason: "worker-unavailable",
    });
  });

  it("대상자 이용 가능 시간대 밖이면 건너뛴다", () => {
    // 패턴은 09:00~12:00인데 대상자는 월요일 13:00~17:00만 가능하다.
    const plan = buildAutoRosterPlan(input({
      clients: [client({ availableWindows: { 1: [{ startTime: "13:00", endTime: "17:00" }] } })],
    }));
    expect(plan.stage1.additions).toHaveLength(0);
    expect(plan.stage1.skipped.every((s) => s.reason === "client-unavailable")).toBe(true);
  });

  it("인력 축 근무와 겹치면 건너뛴다 — 담당 밖 대상자의 근무도 본다", () => {
    const plan = buildAutoRosterPlan(input({
      workerAxisShifts: [{
        id: "other-1", date: "2026-09-07", workerId: "w1",
        startTime: "10:00", endTime: "14:00", service: "활동지원", hours: 4,
      }],
    }));
    expect(plan.stage1.additions.map((i) => i.write.date)).not.toContain("2026-09-07");
    expect(plan.stage1.skipped).toContainEqual({
      date: "2026-09-07", clientId: "c1", clientName: "가나다", reason: "overlap-worker",
    });
  });

  it("주 52시간을 넘기지 않는다", () => {
    // 9월 7일이 든 주에 이미 51시간이 차 있으면 3시간짜리를 넣을 수 없다.
    const plan = buildAutoRosterPlan(input({
      workerAxisShifts: [{
        id: "load-1", date: "2026-09-08", workerId: "w1",
        startTime: "00:00", endTime: "00:00", service: "활동지원", hours: 51,
      }],
    }));
    expect(plan.stage1.skipped.some((s) => s.reason === "weekly-52h")).toBe(true);
  });

  it("월 배정을 넘기지 않고, 안전 여유를 남긴다", () => {
    // 활동지원 한도 6h. 3h짜리 근무 2건이면 정확히 6h인데, 안전 여유(2%) 때문에 1건만 들어간다.
    const plan = buildAutoRosterPlan(input({
      clients: [client({ serviceLimits: { 활동지원: 6 }, 활동지원Voucher: { 복지부: 6 } })],
    }));
    expect(plan.stage1.additions).toHaveLength(1);
    expect(plan.stage1.skipped.some((s) => s.reason === "budget-exhausted")).toBe(true);
  });

  it("안전 여유를 0으로 두면 한도를 꽉 채운다", () => {
    const plan = buildAutoRosterPlan(input({
      clients: [client({ serviceLimits: { 활동지원: 6 }, 활동지원Voucher: { 복지부: 6 } })],
      options: { budgetSafetyRatio: 0 },
    }));
    expect(plan.stage1.additions).toHaveLength(2);
  });
});

describe("buildAutoRosterPlan — 2안", () => {
  it("소멸 잔여가 임계치 미만이면 2안을 만들지 않는다", () => {
    // 복지부만 있는 대상자는 이월되므로 소멸분이 없다 → 2안 불필요.
    const plan = buildAutoRosterPlan(input());
    expect(plan.stage2).toBeNull();
  });

  it("소멸 배정이 남으면 2안을 만든다", () => {
    // 서울시 재원이 섞이면 소멸분이 있다. 한도 40h에 패턴은 12h뿐이라 크게 남는다.
    const plan = buildAutoRosterPlan(input({
      clients: [client({
        serviceLimits: { 활동지원: 40 },
        활동지원Voucher: { 복지부: 20, 서울시: 20 },
      })],
    }));
    expect(plan.stage2).not.toBeNull();
  });

  it("2안은 담당 인력이 안 되는 날 다른 담당 인력으로 대체한다", () => {
    const plan = buildAutoRosterPlan(input({
      clients: [client({
        assignedStaffIds: ["w1", "w2"],
        serviceLimits: { 활동지원: 40 },
        활동지원Voucher: { 복지부: 20, 서울시: 20 },
      })],
      monthAvailability: {
        id: "2026-09", year: YEAR, month: MONTH,
        byWorker: { w1: [{ date: "2026-09-14" }] },
        updatedBy: "", updatedAt: "",
      },
    }));
    const substitute = plan.stage2?.additions.find((item) => item.write.date === "2026-09-14");
    expect(substitute?.write.workerId).toBe("w2");
    expect(substitute?.replacedWorkerId).toBe("w1");
    expect(substitute?.reason).toContain("대체 배정");
  });

  it("담당 밖 인력으로는 대체하지 않는다 — 모르는 사람이 배정되면 제안을 못 믿는다", () => {
    const plan = buildAutoRosterPlan(input({
      clients: [client({
        assignedStaffIds: ["w1"], // w2는 담당이 아니다
        serviceLimits: { 활동지원: 40 },
        활동지원Voucher: { 복지부: 20, 서울시: 20 },
      })],
      monthAvailability: {
        id: "2026-09", year: YEAR, month: MONTH,
        byWorker: { w1: [{ date: "2026-09-14" }] },
        updatedBy: "", updatedAt: "",
      },
    }));
    expect(plan.stage2?.additions.some((item) => item.write.date === "2026-09-14")).toBe(false);
  });
});

describe("buildAutoRosterPlan — 신규 대상자(패턴·이력 없음)", () => {
  const newClient = client({
    id: "c-new",
    name: "신규",
    assignedStaffIds: ["w1"],
    availableWindows: { 1: [{ startTime: "09:00", endTime: "18:00" }] },
    defaultSessionHours: 3,
    serviceLimits: { 활동지원: 40 },
    활동지원Voucher: { 복지부: 20, 서울시: 20 },
  });

  it("이용 가능 시간대에서 근무를 만든다 — 전에는 한 건도 못 만들던 경우다", () => {
    const plan = buildAutoRosterPlan(input({
      clients: [newClient],
      patterns: [],
    }));
    // 1안은 패턴만 쓰므로 비어 있고, 2안이 이용 가능 시간대로 채운다.
    expect(plan.stage1.additions).toHaveLength(0);
    expect(plan.stage2).not.toBeNull();
    const made = plan.stage2!.additions;
    expect(made.length).toBeGreaterThan(0);
    expect(made.every((item) => item.reason === "이용 가능 시간대")).toBe(true);
    expect(made.every((item) => item.write.startTime === "09:00" && item.write.endTime === "12:00")).toBe(true);
    expect(made.every((item) => item.write.workerId === "w1")).toBe(true);
  });

  it("1회 이용시간을 정할 근거가 없으면 만들지 않고 이유를 남긴다", () => {
    const plan = buildAutoRosterPlan(input({
      clients: [client({ ...newClient, defaultSessionHours: undefined })],
      patterns: [],
    }));
    expect(plan.stage1.additions).toHaveLength(0);
    expect(plan.stage1.skipped.some((s) => s.reason === "no-session-length")).toBe(true);
  });

  it("이용 가능 시간대가 없으면 만들지 않는다 — 미설정은 '언제든'이지만 근거는 아니다", () => {
    const plan = buildAutoRosterPlan(input({
      clients: [client({ ...newClient, availableWindows: undefined })],
      patterns: [],
    }));
    expect(plan.stage2?.additions ?? []).toHaveLength(0);
  });
});

describe("buildAutoRosterPlan — 배정 변화 보고", () => {
  it("쓴 바우처의 전후 잔여와 소멸 여부를 알려준다", () => {
    const plan = buildAutoRosterPlan(input());
    const budget = plan.stage1.budgets.find((b) => b.clientId === "c1" && b.kind === "activity");
    expect(budget).toBeDefined();
    expect(budget!.before).toBe(40);
    expect(budget!.after).toBe(28); // 3h × 4건
    expect(budget!.expiring).toBe(false); // 복지부만 → 이월된다
  });
});

describe("buildAutoRosterPlan — 소프트 일일 한도", () => {
  it("제안은 그대로 두고 활동지원 12시간 초과만 보고한다", () => {
    // 9/7 00:00~08:00(8h)이 이미 있고 패턴이 09:00~17:00(8h)을 더한다 → 16h.
    // 소프트 한도라 건너뛰지 않는다(건너뛰면 사회복지사가 왜 빠졌는지 알 수 없다).
    const existing: Schedule = {
      id: "s1", date: "2026-09-07", clientId: "c1", clientName: "가나다", service: "활동지원",
      workerId: "w1", workerName: "일번", startTime: "00:00", endTime: "08:00", hours: 8,
      note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    };
    const plan = buildAutoRosterPlan(input({
      clients: [client({ serviceLimits: { 활동지원: 400 }, 활동지원Voucher: { 복지부: 400 } })],
      patterns: [pattern({ startTime: "09:00", endTime: "17:00" })],
      existingSchedules: [existing],
    }));

    expect(plan.stage1.additions.map((item) => item.write.date)).toContain("2026-09-07");
    expect(plan.stage1.softLimitHits).toContainEqual({
      date: "2026-09-07", service: "활동지원", limitHours: 12, totalHours: 16,
    });
  });

  it("한도 안이면 아무것도 보고하지 않는다", () => {
    const plan = buildAutoRosterPlan(input());
    expect(plan.stage1.additions.length).toBeGreaterThan(0);
    expect(plan.stage1.softLimitHits).toEqual([]);
  });
});

// A2-005 — 서버는 일일 한도를 근무자 축으로 센다. 담당 밖 대상자에게 한 같은 사람의 근무(인력 축)까지 넣어야 제안이
// 저장 때 daily-limit-exceeded로 배치째 거부되지 않는다. (옛 코드에서 실패한다)
describe("buildAutoRosterPlan — 일일 한도는 인력 축까지 (A2-005)", () => {
  it("같은 근무자가 그날 다른 대상자에게 시니어 2시간을 했으면 시니어 2시간 패턴을 그날만 건너뛴다", () => {
    const plan = buildAutoRosterPlan(input({
      patterns: [pattern({ service: "시니어", startTime: "09:00", endTime: "11:00" })],
      workerAxisShifts: [{ id: "outside", date: "2026-09-14", workerId: "w1", service: "시니어", startTime: "13:00", endTime: "15:00", hours: 2 }],
    }));

    expect(plan.stage1.additions.map((item) => item.write.date)).toEqual(["2026-09-07", "2026-09-21", "2026-09-28"]);
    expect(plan.stage1.skipped).toContainEqual({ date: "2026-09-14", clientId: "c1", clientName: "가나다", reason: "daily-limit" });
  });

  it("인력 축의 다른 대상자 활동지원 시간까지 더해 12시간 초과를 보고한다", () => {
    const plan = buildAutoRosterPlan(input({
      clients: [client({ serviceLimits: { 활동지원: 400 }, 활동지원Voucher: { 복지부: 400 } })],
      patterns: [pattern({ startTime: "09:00", endTime: "17:00" })],
      workerAxisShifts: [{ id: "outside", date: "2026-09-07", workerId: "w1", service: "활동지원", startTime: "00:00", endTime: "08:00", hours: 8 }],
    }));

    expect(plan.stage1.additions.map((item) => item.write.date)).toContain("2026-09-07");
    expect(plan.stage1.softLimitHits).toContainEqual({ date: "2026-09-07", service: "활동지원", limitHours: 12, totalHours: 16 });
  });
});
