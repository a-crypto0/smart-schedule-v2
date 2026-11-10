// tests/scripts/readBudgetModel.test.ts
// measure:read-budget 모델(종합분석 B4-002 쓰기 축 · B4-003 상수·피크일)을 고정한다.
//  - 저장 1건의 서버 읽기는 measure:schedule-api 모델(schedule-api-load-core.js)과 같은 식이어야 한다 — 따로 적으면 낡는다.
//  - 세션 항목은 2순위 단계 1~6의 구독 변경을 반영해야 한다(관리자 홈 요약 1건, 지원인력 요약 API, 관리 개요 집계).
//  - 쓰기·삭제를 읽기와 나란히 세고, 평균일만 게이트하며 월초 피크일을 따로 낸다.
import { describe, expect, it } from "vitest";
import { BULK_CHUNK_FIXED_READS, WRITES_PER_SAVED_SCHEDULE } from "@/domain/schedule/bulkOperationCost";
import { monthlyUsageWindow } from "@/server/cache/monthlyUsageCache";
import loadCoreModule from "../../scripts/schedule-api-load-core.js";
import {
  DEFAULT_ASSUMPTIONS,
  FREE_TIER_DAILY,
  MODEL_UPDATED_AT,
  SIGNUP_DAILY_MAX,
  SIGNUP_PASS,
  averageDay,
  buildBudgetSummary,
  bulkOperationCost,
  formatBudgetReport,
  gateBudget,
  monthlyUsageHitReads,
  peakDay,
  planDetailMeasurement,
  saveServerReads,
  sessionReadItems,
  singleSaveCost,
  spikeEstimates,
  typicalSaveWindow,
  type BudgetBaselines,
  type Headcount,
} from "../../scripts/lib/readBudgetModel";

const loadCore = loadCoreModule as unknown as {
  SINGLE_SAVE_FIXED_READ_ITEMS: Record<string, number>;
  SINGLE_SAVE_READ_P95_LIMIT: number;
  singleSaveReads: (save: { worker: { schedules: number; coachShifts: number } | null; clientSchedules: number }) => number;
};

/** 목표 운영 규모 — B4 전제(활성 대상자 ≈150 · 월 ≈6,000건 · admin 5 · staff 20 · worker 150 · coach 3). */
const baselines: BudgetBaselines = {
  year: 2026,
  month: 11,
  daysInMonth: 30,
  activeClients: 150,
  activeWorkers: 150,
  monthSchedules: 6200,
  monthTodos: 600,
  monthCoachShifts: 250,
  activePatterns: 120,
  unitPriceDocs: 45,
  staffVisibleClients: 15,
  staffVisibleMeasured: false,
  workerAssignedClients: 2,
};
const headcount: Headcount = { admins: 5, staff: 20, coaches: 3, workers: 150 };

const itemCount = (role: Parameters<typeof sessionReadItems>[0], label: RegExp) =>
  sessionReadItems(role, baselines, DEFAULT_ASSUMPTIONS).find((item) => label.test(item.label))?.count;

describe("모델 갱신일", () => {
  it("보고 첫 줄에 모델을 코드와 맞춘 날을 찍는다", () => {
    expect(MODEL_UPDATED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const report = formatBudgetReport(buildBudgetSummary(baselines, headcount, DEFAULT_ASSUMPTIONS));
    expect(report[0]).toContain(`모델 갱신 ${MODEL_UPDATED_AT}`);
  });
});

describe("저장 1건 — measure:schedule-api 모델과의 연결(drift)", () => {
  it("서버 읽기는 schedule-api-load-core의 singleSaveReads(전형 창) 그대로다", () => {
    const window = typicalSaveWindow(baselines);
    expect(saveServerReads(baselines, DEFAULT_ASSUMPTIONS)).toBe(loadCore.singleSaveReads(window));
    // 월 6,200건·대상자 150·인력 150이면 근무자·대상자 축 각각 5일 ≈7건.
    expect(window).toEqual({ worker: { schedules: 7, coachShifts: 0 }, clientSchedules: 7 });
  });

  it("모델의 전형 저장은 measure:schedule-api의 P95 기준 안이다 — 넘으면 둘 중 하나가 낡았다", () => {
    expect(saveServerReads(baselines, DEFAULT_ASSUMPTIONS)).toBeLessThanOrEqual(loadCore.SINGLE_SAVE_READ_P95_LIMIT);
  });

  it("measure:schedule-api 실측 p95를 넣으면(--save-server-reads) 서버 몫이 그 값으로 바뀐다", () => {
    const measured = singleSaveCost("admin", baselines, { ...DEFAULT_ASSUMPTIONS, saveServerReads: 61 });
    expect(measured.readItems.find((item) => item.label === "서버 트랜잭션")?.count).toBe(61);
  });

  it("일괄 청크의 고정 읽기는 저장 경로 고정 읽기 중 근무 수와 무관한 항목(users·점검·레이트리밋·공휴일 1)이다", () => {
    const items = loadCore.SINGLE_SAVE_FIXED_READ_ITEMS;
    expect(BULK_CHUNK_FIXED_READS).toBe(items.editorUser + items.maintenanceFlag + items.rateLimit + 1);
  });

  it("단건 저장은 브라우저 검증 + 서버 + 저장자 재요청(미스)을 센다 — 예전 '건당 30'보다 크다(B4-003)", () => {
    const staff = singleSaveCost("staff", baselines, DEFAULT_ASSUMPTIONS);
    const admin = singleSaveCost("admin", baselines, DEFAULT_ASSUMPTIONS);
    expect(staff.reads).toBeGreaterThan(admin.reads);
    expect(admin.reads).toBeGreaterThan(30);
    // 사회복지사 검증은 스코프 15명 × D±1 — 관리자의 두 축 D±1보다 비싸다.
    expect(staff.readItems[0].count).toBeGreaterThan(admin.readItems[0].count);
  });

  it("단건 저장 쓰기 8 = 근무 1 · 감사 1 · 게이트 3 · 신호 1 · 레이트리밋 1 · 재요청 캐시 1, 삭제 = 날짜 락 1", () => {
    const save = singleSaveCost("staff", baselines, DEFAULT_ASSUMPTIONS);
    expect(save.writes).toBe(8);
    expect(save.deletes).toBe(1);
    expect(save.writeItems.slice(0, 2).reduce((total, item) => total + item.count, 0)).toBe(WRITES_PER_SAVED_SCHEDULE);
  });
});

describe("세션 항목 — 2순위 단계 1~6 반영", () => {
  it("관리자 홈은 대상자 원본 대신 directories/clients 1건(A6-084), 가입 대기는 앞 4명(A6-022), 개요는 집계(A6-052)", () => {
    expect(itemCount("admin", /홈 대상자 요약/)).toBe(1);
    expect(itemCount("admin", /가입 승인 대기/)).toBe(4);
    expect(itemCount("admin", /관리 개요 집계/)).toBe(10);
    // 근무표는 여전히 활성 대상자 전체를 구독한다.
    expect(itemCount("admin", /근무표 활성 대상자/)).toBe(baselines.activeClients);
  });

  it("사회복지사 세션에 users 원본 구독이 없다(A6-008) — 인력은 디렉터리 1건", () => {
    const items = sessionReadItems("staff", baselines, DEFAULT_ASSUMPTIONS);
    expect(items.some((item) => /users/.test(item.label) && item.count > 1)).toBe(false);
    expect(itemCount("staff", /인력 디렉터리/)).toBe(1);
  });

  it("지원인력은 clients를 읽지 않고 /api/clients/mine 요약을 받는다(B5-011)", () => {
    const items = sessionReadItems("worker", baselines, DEFAULT_ASSUMPTIONS);
    expect(itemCount("worker", /\/api\/clients\/mine/)).toBe(1 + baselines.workerAssignedClients);
    expect(items.some((item) => /subscribeScopedClients|subscribeClients/.test(item.source))).toBe(false);
  });

  it("현황 이월 히트는 창(전년 12월 ~ 전월)의 달마다 게이트 1 + 캐시 1, 공휴일 게이트 2, users 1", () => {
    const monthsBefore = (month: number) => monthlyUsageWindow(2026).filter((entry) => entry.key < `2026-${String(month).padStart(2, "0")}`).length;
    expect(monthlyUsageHitReads(11)).toBe(2 * monthsBefore(11) + 3);
    expect(monthlyUsageHitReads(1)).toBe(2 * monthsBefore(1) + 3);
  });
});

describe("일일 모델", () => {
  const summary = buildBudgetSummary(baselines, headcount, DEFAULT_ASSUMPTIONS);

  it("평균일 합계는 줄의 합이고, 읽기와 나란히 쓰기·삭제를 센다(B4-002)", () => {
    const day = averageDay(baselines, headcount, DEFAULT_ASSUMPTIONS);
    expect(day.reads).toBe(Math.round(day.lines.reduce((total, line) => total + line.reads, 0)));
    expect(day.writes).toBeGreaterThan(0);
    expect(day.deletes).toBeGreaterThan(0);
    // 가입 정상 2건 = 쓰기 10(버킷 3 + users + 감사).
    expect(day.lines.find((line) => line.label.startsWith("가입"))?.writes).toBe(2 * SIGNUP_PASS.writes);
    // 목표 규모의 평균일은 읽기 한도 안이다(넘으면 모델이나 코드 쪽 회귀 — 출력의 줄을 본다).
    expect(day.reads).toBeLessThan(FREE_TIER_DAILY.reads);
  });

  it("월초 피크일 = 평균일 + 전 대상자 한 달치 일괄 입력 + 가입 일일 상한", () => {
    const peak = peakDay(baselines, headcount, DEFAULT_ASSUMPTIONS);
    expect(peak.groups).toBe(Math.ceil(baselines.activeClients / DEFAULT_ASSUMPTIONS.peakGroupSize));
    expect(peak.reads).toBeGreaterThan(peak.average.reads);
    expect(peak.writes - peak.average.writes).toBeGreaterThan(10_000);
    // 가입은 일일 상한(100건)까지 — 쓰기 500건에서 멈춘다(B5-002).
    const signupWrites = peak.lines.filter((line) => line.label.startsWith("가입")).reduce((total, line) => total + line.writes, 0);
    expect(signupWrites).toBe(SIGNUP_DAILY_MAX * SIGNUP_PASS.writes);
    // 30명 묶음은 청크 쓰기 상한 안이다.
    expect(peak.overWriteCapChunks).toBe(0);
  });

  it("묶음을 키우면(전 대상자 한 번에) 청크가 트랜잭션 쓰기 상한(480)을 넘는다고 알린다", () => {
    const peak = peakDay(baselines, headcount, { ...DEFAULT_ASSUMPTIONS, peakGroupSize: 150 });
    expect(peak.overWriteCapChunks).toBeGreaterThan(0);
    const report = formatBudgetReport({ ...summary, peak }).join("\n");
    expect(report).toContain("트랜잭션 쓰기 상한(480)");
  });

  it("일괄 1회의 읽기는 패널 검증 + 청크 + 적용 뒤 재요청이다(화면 안내와 같은 식)", () => {
    const op = bulkOperationCost("monthCopy", true, 15, baselines);
    expect(op.readItems.map((item) => item.label)).toEqual([
      "패널 검증 조회(원본·대상 월·단가표)",
      expect.stringMatching(/^청크 \d+개 서버 읽기$/),
      "적용 뒤 달력 재요청(대상자-월 미스)",
    ]);
    expect(op.writes).toBeGreaterThan(op.items * WRITES_PER_SAVED_SCHEDULE);
  });

  it("게이트는 평균일만 실패로 다룬다 — 피크일 초과는 안내만", () => {
    const gate = gateBudget(summary);
    expect(gate.fail).toEqual([]);
    expect(gate.peakOver.some((text) => text.startsWith("reads"))).toBe(true);
    const busy = buildBudgetSummary(baselines, { ...headcount, staff: 80 }, DEFAULT_ASSUMPTIONS);
    expect(gateBudget(busy).fail.some((text) => text.startsWith("reads"))).toBe(true);
    const tight = buildBudgetSummary(baselines, { ...headcount, staff: 25 }, DEFAULT_ASSUMPTIONS);
    expect(gateBudget(tight).warn.length + gateBudget(tight).fail.length).toBeGreaterThan(0);
  });

  it("보고는 추정 항목에 (추정)을 붙이고 모델 밖 항목을 밝힌다", () => {
    const report = formatBudgetReport(summary).join("\n");
    expect(report).toContain("(추정)");
    expect(report).toContain("모델 밖");
    expect(report).toContain("--saves-per-day=60");
  });
});

describe("측정 계획과 스파이크", () => {
  it("문서를 받는 단계는 --detail일 때만이고, 나머지는 count()다", () => {
    const plain = planDetailMeasurement({ monthSchedules: 6200, windowMonths: 13, workerIds: 150, clientIds: 150, activeClients: 150, detail: false });
    expect(plain.some((step) => step.documents)).toBe(false);
    // 13개월 × count() 7(6,200건) + 대상자 150 + 인력 150.
    expect(plain.reduce((total, step) => total + step.reads, 0)).toBe(13 * 7 + 300);
    const detail = planDetailMeasurement({ monthSchedules: 6200, windowMonths: 13, workerIds: 150, clientIds: 150, activeClients: 150, detail: true });
    expect(detail.filter((step) => step.documents).map((step) => step.reads)).toEqual([150]);
  });

  it("현황 이월 1요청은 가장 큰 두 달만(A3-004) — 예전 창 전체 동시 재계산과 나란히 보인다", () => {
    const spikes = spikeEstimates({ perMonthCounts: [6000, 6200, 5800, 100], careCoachAnnualMax: 300, workerMonthMax: 60 });
    expect(spikes.usageRequest).toBe(12_200);
    expect(spikes.usageWindowBefore).toBe(18_100);
    expect(spikes.worst).toBe(12_200);
  });
});
