// src/domain/payroll/selfPay.test.ts
import { describe, expect, it } from "vitest";
import {
  applySelfPayRates,
  buildSelfPayCsv,
  calcSelfPayEntry,
  groupSelfPayByWorker,
  summarizeSelfPay,
} from "@/domain/payroll/selfPay";
import { VACANT_WORKER_ID, VACANT_WORKER_NAME } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

const base = {
  id: "sp-1",
  date: "2026-06-01", // 월요일
  clientId: "client-1",
  clientName: "대상자A",
  service: "자부담",
  workerId: "worker-1",
  workerName: "지원인력1",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
} satisfies Schedule;

describe("self-pay aggregation", () => {
  it("ignores non-자부담 schedules", () => {
    expect(calcSelfPayEntry({ ...base, service: "활동지원" }, new Set())).toBeNull();
  });

  it("computes basic + night bonus hours like 활동지원 (no break deduction)", () => {
    // 20:00-23:00 → 야간 22:00-23:00 = 1h * 0.5 = 0.5h 가산
    const entry = calcSelfPayEntry({ ...base, startTime: "20:00", endTime: "23:00" }, new Set());
    expect(entry?.basicHours).toBe(3);
    expect(entry?.bonusHours).toBe(0.5);
    expect(entry?.totalHours).toBe(3.5);
  });

  it("carries the work time range through to the entry", () => {
    const entry = calcSelfPayEntry({ ...base, startTime: "22:00", endTime: "06:00", isOvernightEnd: true }, new Set());
    expect(entry?.startTime).toBe("22:00");
    expect(entry?.endTime).toBe("06:00");
    expect(entry?.isOvernightEnd).toBe(true);
  });

  it("shares the daily 4h bonus cap with same-day 활동지원 (활동지원 우선)", () => {
    // 공휴일(2026-06-06 토): 활동지원 6h → 가산 3h 인정, 자부담 4h → 가산 2h 중 잔여 1h만
    const summary = summarizeSelfPay({
      schedules: [
        { ...base, id: "as-1", service: "활동지원", date: "2026-06-06", startTime: "09:00", endTime: "15:00", hours: 6 },
        { ...base, id: "sp-h", date: "2026-06-06", startTime: "15:00", endTime: "19:00", hours: 4 },
      ],
      holidaySet: new Set(["2026-06-06"]),
    });

    expect(summary.entries).toHaveLength(1); // 활동지원은 명세서에 포함되지 않음
    expect(summary.entries[0].basicHours).toBe(4);
    expect(summary.entries[0].bonusHours).toBe(1);
    expect(summary.entries[0].totalHours).toBe(5);
  });

  it("gives 자부담 no bonus when same-day 활동지원 already used the full 4h cap", () => {
    const summary = summarizeSelfPay({
      schedules: [
        { ...base, id: "as-1", service: "활동지원", date: "2026-06-06", startTime: "09:00", endTime: "18:00", hours: 9 },
        { ...base, id: "sp-h", date: "2026-06-06", startTime: "18:00", endTime: "20:00", hours: 2 },
      ],
      holidaySet: new Set(["2026-06-06"]),
    });

    expect(summary.entries[0].bonusHours).toBe(0);
    expect(summary.entries[0].totalHours).toBe(2);
  });

  it("keeps the full 자부담 bonus when the same-day 활동지원 is a different worker (each own 4h)", () => {
    // 하루에 2명이 나눠 근무: worker-2가 활동지원(자기 4h 소진), worker-1이 자부담.
    // 근무자가 다르므로 자부담(worker-1)은 자기 한도 안에서 온전히 인정된다.
    const summary = summarizeSelfPay({
      schedules: [
        { ...base, id: "as-1", service: "활동지원", workerId: "worker-2", workerName: "지원인력2", date: "2026-06-06", startTime: "09:00", endTime: "18:00", hours: 9 },
        { ...base, id: "sp-h", workerId: "worker-1", date: "2026-06-06", startTime: "18:00", endTime: "20:00", hours: 2 },
      ],
      holidaySet: new Set(["2026-06-06"]),
    });

    expect(summary.entries[0].bonusHours).toBe(1); // 공휴일 2h * 0.5, 다른 근무자라 캡 공유 안 함
  });

  it("shares one worker's cap even when 활동지원 and 자부담 are for different clients", () => {
    // 같은 근무자가 하루에 (다른 대상자에게라도) 활동지원+자부담 → 합산 4h.
    const summary = summarizeSelfPay({
      schedules: [
        { ...base, id: "as-1", service: "활동지원", clientId: "client-2", clientName: "대상자B", date: "2026-06-06", startTime: "09:00", endTime: "18:00", hours: 9 },
        { ...base, id: "sp-h", clientId: "client-1", date: "2026-06-06", startTime: "18:00", endTime: "20:00", hours: 2 },
      ],
      holidaySet: new Set(["2026-06-06"]),
    });

    // 활동지원(worker-1)이 4h 캡을 다 써서 자부담(worker-1)은 0
    expect(summary.entries[0].bonusHours).toBe(0);
  });

  it("uses adjacent-month siblings for allocation but outputs only the requested month", () => {
    const summary = summarizeSelfPay({
      schedules: [
        {
          ...base, id: "june-overnight", date: "2026-06-30", startTime: "22:00", endTime: "06:00",
          isOvernightEnd: true, splitBonusAtMidnight: true, hours: 8,
        },
        {
          ...base, id: "july-support", service: "활동지원", date: "2026-07-01",
          startTime: "09:00", endTime: "18:00", hours: 9,
        },
        {
          ...base, id: "july-self-pay", date: "2026-07-01",
          startTime: "18:00", endTime: "20:00", hours: 2,
        },
      ],
      holidaySet: new Set(["2026-07-01"]),
      outputRange: { from: "2026-06-01", to: "2026-06-30" },
    });

    expect(summary.entries.map((entry) => entry.id)).toEqual(["june-overnight"]);
    // 7/1 활동지원이 당일 4h 캡을 먼저 사용하므로 6/30 야간 자부담은 6/30 세그먼트 1h만 인정.
    expect(summary.entries[0].bonusHours).toBe(1);
  });

  it("groups entries by client and totals billable hours", () => {
    const summary = summarizeSelfPay({
      schedules: [
        base,
        { ...base, id: "sp-2", date: "2026-06-03", endTime: "13:00" }, // 4h, client-1
        { ...base, id: "sp-3", clientId: "client-2", clientName: "대상자B" }, // 3h, client-2
        { ...base, id: "ignored", service: "방문요양" },
      ],
      holidaySet: new Set<string>(),
    });

    expect(summary.rows.map((r) => r.clientName)).toEqual(["대상자A", "대상자B"]);
    const a = summary.rows.find((r) => r.clientId === "client-1")!;
    expect(a.entryCount).toBe(2);
    expect(a.totalHours).toBe(7); // 3 + 4
    expect(summary.total.totalHours).toBe(10); // 3 + 4 + 3
  });

  it("applies per-client rate with default fallback", () => {
    const summary = summarizeSelfPay({
      schedules: [
        base, // client-1, 3h
        { ...base, id: "sp-3", clientId: "client-2", clientName: "대상자B" }, // 3h
      ],
      holidaySet: new Set<string>(),
    });
    const cost = applySelfPayRates(summary, { defaultRate: 10000, rates: { "client-1": 20000 } });

    const a = cost.rows.find((r) => r.clientId === "client-1")!;
    const b = cost.rows.find((r) => r.clientId === "client-2")!;
    expect(a.monthlyCost).toBe(60000); // 3h * 20000
    expect(b.monthlyCost).toBe(30000); // 3h * 10000 (기본)
    expect(cost.totalCost).toBe(90000);
  });

  it("regroups billed amounts by worker so totals match the client view", () => {
    const summary = summarizeSelfPay({
      schedules: [
        { ...base, id: "a", workerId: "w1", workerName: "워커1", clientId: "client-1", clientName: "대상자A" }, // 3h
        { ...base, id: "b", workerId: "w1", workerName: "워커1", clientId: "client-2", clientName: "대상자B" }, // 3h
        { ...base, id: "c", workerId: "w2", workerName: "워커2", clientId: "client-1", clientName: "대상자A" }, // 3h
      ],
      holidaySet: new Set<string>(),
    });
    const sheet = { defaultRate: 10000, rates: { "client-1": 20000 } };
    const byWorker = groupSelfPayByWorker(summary, sheet);

    const w1 = byWorker.rows.find((r) => r.workerId === "w1")!;
    const w2 = byWorker.rows.find((r) => r.workerId === "w2")!;
    expect(w1.amount).toBe(90000);    // 3h*20000(client-1) + 3h*10000(client-2)
    expect(w1.totalHours).toBe(6);
    expect(w1.entries).toHaveLength(2);
    expect(w2.amount).toBe(60000);    // 3h*20000(client-1)
    expect(byWorker.totalAmount).toBe(150000);

    // 지원인력 합계 === 대상자 합계
    expect(byWorker.totalAmount).toBe(applySelfPayRates(summary, sheet).totalCost);
  });

  it("includes a per-worker payout block in the CSV", () => {
    const summary = summarizeSelfPay({ schedules: [base], holidaySet: new Set<string>() });
    const csv = buildSelfPayCsv(summary, { year: 2026, month: 6 }, { defaultRate: 10000, rates: {} });

    expect(csv).toContain("지원인력별,지원인력,건수,기본시간,가산시간,청구시간,지급액");
    expect(csv).toContain("지급,지원인력1,1,3,0,3,30000");
  });

  it("builds CSV with cost columns when a rate sheet is given", () => {
    const summary = summarizeSelfPay({ schedules: [base], holidaySet: new Set<string>() });
    const csv = buildSelfPayCsv(summary, { year: 2026, month: 6 }, { defaultRate: 10000, rates: {} });

    expect(csv.split("\n")[0]).toBe("2026년 6월 자부담 명세서");
    expect(csv).toContain("구분,일자,대상자,지원인력,기본시간,가산시간,청구시간,시급,금액");
    expect(csv).toContain("상세,2026-06-01,대상자A,지원인력1,3,0,3,10000,30000");
    expect(csv).toContain("합계,,전체,,3,0,3,,30000");
  });

  it("omits cost columns when no rate sheet is given", () => {
    const summary = summarizeSelfPay({ schedules: [base], holidaySet: new Set<string>() });
    const csv = buildSelfPayCsv(summary, { year: 2026, month: 6 });

    expect(csv).toContain("구분,일자,대상자,지원인력,기본시간,가산시간,청구시간");
    expect(csv).not.toContain("시급");
  });
});

describe("자부담 명세서 — 공백(미배정) 근무의 가산", () => {
  const HOLIDAY = "2026-06-06";
  const holidays = new Set([HOLIDAY]);
  const vacantShift = (over: Partial<Schedule>): Schedule => ({
    ...base,
    workerId: VACANT_WORKER_ID,
    workerName: VACANT_WORKER_NAME,
    date: HOLIDAY,
    startTime: "00:00",
    endTime: "08:00", // 공휴일 8h → 자체 가산 4h
    ...over,
  });

  it("keeps each 공백 shift's own bonus — 대상자가 달라도 캡을 나눠 쓰지 않는다", () => {
    // 캡 그룹 키는 `근무자|날짜`다. 공백을 그룹에 넣으면 대상자 A와 B의 미배정 근무가
    // `vacant|2026-06-06` 한 덩어리가 되어 4h를 나눠 갖고, 청구서에서 가산이 사라진다.
    const summary = summarizeSelfPay({
      schedules: [
        vacantShift({ id: "v-1", clientId: "client-1", clientName: "대상자A" }),
        vacantShift({ id: "v-2", clientId: "client-2", clientName: "대상자B", startTime: "08:00", endTime: "16:00" }),
      ],
      holidaySet: holidays,
    });

    // 각자 공휴일 8h의 절반인 4h를 그대로 청구한다(둘이 2h씩 나눠 갖지 않는다).
    expect(summary.entries.map((entry) => entry.bonusHours)).toEqual([4, 4]);
    expect(summary.total.bonusHours).toBe(8);
  });

  it("still shares the cap between real workers", () => {
    // 공백만 예외다 — 실제 근무자끼리는 종전대로 4h를 나눈다.
    const summary = summarizeSelfPay({
      schedules: [
        { ...base, id: "r-1", date: HOLIDAY, startTime: "00:00", endTime: "08:00" },
        { ...base, id: "r-2", date: HOLIDAY, startTime: "08:00", endTime: "16:00", clientId: "client-2", clientName: "대상자B" },
      ],
      holidaySet: holidays,
    });

    expect(summary.total.bonusHours).toBe(4);
  });
});

describe("buildSelfPayCsv — 수식 무해화 (B5-008)", () => {
  it("대상자·지원인력 이름이 수식 글자로 시작하면 '를 붙인다", () => {
    const summary = summarizeSelfPay({
      schedules: [{ ...base, clientName: "=1+1", workerName: "@지원" }],
      holidaySet: new Set<string>(),
    });
    const csv = buildSelfPayCsv(summary, { year: 2026, month: 6 }, { defaultRate: 10000, rates: {} });

    expect(csv).toContain("상세,2026-06-01,'=1+1,'@지원,3,0,3,10000,30000");
    expect(csv).toContain("요약,'=1+1,1,3,0,3,10000,30000");
    expect(csv).toContain("지급,'@지원,1,3,0,3,30000");
  });
});
