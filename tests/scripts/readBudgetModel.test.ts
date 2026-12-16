// tests/scripts/readBudgetModel.test.ts
// measure:read-budget 모델(종합분석 B4-002 쓰기 축 · B4-003 상수·피크일)을 고정한다.
//  - 저장 1건의 서버 읽기는 measure:schedule-api 모델(schedule-api-load-core.js)과 같은 식이어야 한다 — 따로 적으면 낡는다.
//  - 세션 항목은 2순위 단계 1~6의 구독 변경을 반영해야 한다(관리자 홈 요약 1건, 지원인력 요약 API, 관리 개요 집계).
//  - 쓰기·삭제를 읽기와 나란히 세고, 평균일(과 동작 1회 S2·S3)만 게이트하며 월초 피크일·S1은 따로 안내한다.
import { describe, expect, it } from "vitest";
import {
  BULK_CHUNK_FIXED_READS,
  CLIENT_MONTH_CACHE_HIT_READS,
  WRITES_PER_SAVED_SCHEDULE,
  clientMonthSnapshotReads,
  estimateBulkSaveCost,
  estimateBulkValidationReads,
  queryReads,
} from "@/domain/schedule/bulkOperationCost";
import { monthlyUsageWindow } from "@/server/cache/monthlyUsageCache";
import loadCoreModule from "../../scripts/schedule-api-load-core.js";
import {
  DEFAULT_ASSUMPTIONS,
  FREE_TIER_DAILY,
  MODEL_UPDATED_AT,
  SIGNUP_DAILY_MAX,
  SIGNUP_PASS,
  adminScreenReads,
  averageDay,
  buildBudgetSummary,
  bulkOperationCost,
  formatBudgetReport,
  gateBudget,
  gateSpikes,
  monthlyUsageHitReads,
  peakDay,
  planDetailMeasurement,
  repeatSessionSavings,
  reportMissReads,
  rulesGetReads,
  saveServerReads,
  sessionReadItems,
  singleSaveCost,
  spikeEstimates,
  typicalSaveWindow,
  workerMonthMissExtraReads,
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
  holidayDocs: 18,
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

  it("단건 저장은 저장 전 판정 + 서버 + 저장자 재요청을 센다 — 예전 '건당 30'보다 크다(B4-003)", () => {
    const staff = singleSaveCost("staff", baselines, DEFAULT_ASSUMPTIONS);
    const admin = singleSaveCost("admin", baselines, DEFAULT_ASSUMPTIONS);
    expect(staff.reads).toBeGreaterThan(admin.reads);
    expect(admin.reads).toBeGreaterThan(30);
    // 관리자는 브라우저가 두 축 D±1을 읽어 판정하고(≈8), 사회복지사는 서버 사전 판정(≈저장 − 날짜 락)이라 관리자보다 비싸다.
    expect(staff.readItems[0].count).toBeGreaterThan(admin.readItems[0].count);
  });

  it("사회복지사 저장 전 판정은 서버 사전 판정 하나 — 저장 트랜잭션 읽기에서 날짜 락과 캐시 write-through만 뺀다, 볼 수 있는 대상자 수와 무관(3-4 3-b · 계획 5.3)", () => {
    const items = loadCore.SINGLE_SAVE_FIXED_READ_ITEMS;
    const notInCheck = items.dateLocks + items.clientMonthCache + items.clientMonthGates;
    const precheck = (visible: number) => singleSaveCost("staff", { ...baselines, staffVisibleClients: visible }, DEFAULT_ASSUMPTIONS).readItems
      .filter((item) => item.label !== "서버 트랜잭션" && /판정|검증/.test(item.label));
    expect(precheck(15)).toEqual([expect.objectContaining({
      label: "서버 사전 판정(저장과 같은 읽기 − 날짜 락·캐시 write-through)",
      count: saveServerReads(baselines, DEFAULT_ASSUMPTIONS) - notInCheck,
    })]);
    // 예전 모델은 볼 수 있는 대상자 × D±1이라 15명 62 → 40명 ≈165였다.
    expect(precheck(40)).toEqual(precheck(15));
    // 실측 p95를 넣으면 사전 판정도 그 값에서 날짜 락·캐시 write-through만 뺀다.
    const measured = singleSaveCost("staff", baselines, { ...DEFAULT_ASSUMPTIONS, saveServerReads: 61 });
    expect(measured.readItems[0].count).toBe(61 - notInCheck);
  });

  it("저장자 달력 재요청은 히트 — 저장 트랜잭션이 대상자-월 캐시를 고쳐 쓴다(write-through, 3-4 3-b ② · 계획 5.5)", () => {
    for (const role of ["admin", "staff"] as const) {
      const save = singleSaveCost(role, baselines, DEFAULT_ASSUMPTIONS);
      // 인가 2(users · 관리자 요약/사회복지사 대상자 문서) + 게이트 3 + 캐시 1 — 계측(`saveRefetchReads.test.ts`)의 재요청 6과 같다.
      expect(save.readItems.find((item) => /저장자 달력 재요청/.test(item.label))?.count).toBe(6);
      expect(save.writeItems.find((item) => /대상자-월 캐시 고쳐 쓰기/.test(item.label))?.count).toBe(1);
    }
    // 트랜잭션은 캐시 1 + 게이트 3을 더 읽는다(전형 창의 서버 몫에 들어 있다).
    expect(loadCore.SINGLE_SAVE_FIXED_READ_ITEMS).toMatchObject({ clientMonthCache: 1, clientMonthGates: 3 });
  });

  it("단건 저장 쓰기 9 = 근무 1 · 감사 1 · 게이트 3 · 신호 1 · 레이트리밋 1 · 대상자-월 캐시 고쳐 쓰기 1 · 근무자 월 캐시 1(사회복지사는 사전 판정 버킷 + 1), 삭제 = 날짜 락 1", () => {
    const admin = singleSaveCost("admin", baselines, DEFAULT_ASSUMPTIONS);
    const staff = singleSaveCost("staff", baselines, DEFAULT_ASSUMPTIONS);
    expect(admin.writes).toBe(9);
    expect(staff.writes).toBe(10);
    expect(staff.writeItems.at(-1)?.label).toBe("사전 판정 레이트리밋 버킷");
    expect(staff.deletes).toBe(1);
    expect(staff.writeItems.slice(0, 2).reduce((total, item) => total + item.count, 0)).toBe(WRITES_PER_SAVED_SCHEDULE);
  });
});

describe("저장 뒤 근무자 /api/schedules/mine 미스", () => {
  // 저장은 그 근무자의 schedulesWorker 게이트를 올린다 — 근무자가 다음에 달력을 열면 히트(세션에 있음) 대신 미스다.
  const missExtra = queryReads((baselines.monthSchedules / baselines.activeWorkers) * 32 / 30);

  it("미스가 히트보다 더 읽는 몫은 그 근무자의 월 ±1일 근무다(reportCache computeWorkerMonthSchedules)", () => {
    expect(workerMonthMissExtraReads(baselines)).toBe(missExtra);
    expect(missExtra).toBe(44);
  });

  it("단건 저장은 근무자 미스 1회(읽기) + 근무자 월 캐시 쓰기 1을 센다", () => {
    const save = singleSaveCost("staff", baselines, DEFAULT_ASSUMPTIONS);
    expect(save.readItems.find((item) => /\/api\/schedules\/mine 미스/.test(item.label))?.count).toBe(missExtra);
    expect(save.writeItems.find((item) => /근무자 월 캐시/.test(item.label))?.count).toBe(1);
  });

  it("일괄은 근무가 들어간 지원인력마다 미스 1회 + 캐시 쓰기 1", () => {
    const op = bulkOperationCost("monthCopy", true, 15, baselines);
    // 대상자 15명 × (인력 150 / 대상자 150) = 15명.
    expect(op.readItems.find((item) => /\/api\/schedules\/mine 미스/.test(item.label))?.count).toBe(15 * missExtra);
    expect(op.writeItems.find((item) => /근무자 월 캐시/.test(item.label))?.count).toBe(15);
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

  it("지원인력 /api/schedules/mine 히트는 users 1 · 버전 3 · 캐시 1에 담당 대상자 조회를 더한다(routes/schedules/mine.ts)", () => {
    expect(itemCount("worker", /\/api\/schedules\/mine 히트/)).toBe(5 + baselines.workerAssignedClients);
  });

  it("현황 패널이 여는 그 해 단가표·이월 히트는 기본으로 열리는 사회복지사 세션에만 센다(ManagerSummaryPanel — B4-003 ② · D7-02)", () => {
    expect(itemCount("staff", /현황 패널 단가표/)).toBe(baselines.unitPriceDocs);
    // 관리자는 현황 패널이 기본으로 닫혀 있다(useCalendarPreferences) — 예전 모델은 세어 하루 ≈700을 더 셌다.
    expect(itemCount("admin", /현황 패널 단가표/)).toBeUndefined();
    expect(itemCount("admin", /현황 이월/)).toBeUndefined();
    // 현황 패널을 쓰지 않는 역할에는 없다.
    expect(itemCount("worker", /단가표/)).toBeUndefined();
    expect(itemCount("coach", /단가표/)).toBeUndefined();
  });

  it("근무 창 근무 불가 알림은 근무표를 짜는 관리자·사회복지사 세션에 GET 1회(읽기 3)로 센다(useWorkerUnavailability — 탭 메모리 10분)", () => {
    expect(itemCount("admin", /근무 불가 알림/)).toBe(3);
    expect(itemCount("staff", /근무 불가 알림/)).toBe(3);
    expect(itemCount("worker", /근무 불가 알림/)).toBeUndefined();
    expect(itemCount("coach", /근무 불가 알림/)).toBeUndefined();
  });

  it("관리 개요는 집계 외에 올해 공휴일 · 단가표 · 이달 시급 1을 구독한다(SettingsOverview)", () => {
    expect(itemCount("admin", /관리 개요 올해 공휴일/)).toBe(baselines.holidayDocs + baselines.unitPriceDocs + 1);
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
    // 30명 묶음은 청크 쓰기 상한 안이다 — 대상자가 서로 얽혀 날짜순으로 나가는 센터에서도.
    expect(peak.overWriteCapChunks).toBe(0);
    expect(peak.overWriteCapChunksIfEntangled).toBe(0);
    expect(formatBudgetReport({ ...summary, peak }).join("\n")).not.toContain("트랜잭션 쓰기 상한(480)");
  });

  it("묶음을 키우면(전 대상자 한 번에) 대상자 묶음별 청크는 쓰기 상한 안이지만, 서로 얽힌 센터(날짜순 청크)는 넘는다고 알린다 — 30명 묶음을 지킨다", () => {
    // 대상자 묶음별 청크는 청크마다 대상자가 몇 명뿐이다(3-4 3-a). 대상자가 서로 얽혀 묶음을 나눌 수 없으면 날짜순으로 나가
    // 청크마다 대상자 ≈89명이라 모든 청크가 상한을 넘는다(리뷰 반영 — 가짜 DB 계측: tangled 150명 한 번은 첫 청크 409).
    const peak = peakDay(baselines, headcount, { ...DEFAULT_ASSUMPTIONS, peakGroupSize: 150 });
    expect(peak.overWriteCapChunks).toBe(0);
    expect(peak.overWriteCapChunksIfEntangled).toBeGreaterThan(0);
    const report = formatBudgetReport({ ...summary, peak }).join("\n");
    expect(report).toContain(`날짜순으로 나가 청크 ${peak.overWriteCapChunksIfEntangled}개가 트랜잭션 쓰기 상한(480)을 넘습니다 — 묶음을 30명 이하로 유지하세요`);
    const capped = formatBudgetReport({ ...summary, peak: { ...peak, overWriteCapChunks: 2 } }).join("\n");
    expect(capped).toContain("청크 2개가 트랜잭션 쓰기 상한(480)을 넘어 거부될 것으로 보입니다");
  });

  it("일괄 저장은 `planChunkedSave`처럼 고른다 — 모델(전담 인력)에서는 묶음순이 날짜순보다 적게 읽는다", () => {
    const op = bulkOperationCost("monthCopy", false, 30, baselines);
    const save = op.readItems.find((item) => item.label.startsWith("청크"))!;
    const items = op.items;
    const workers = Math.round(30 * Math.max(1, baselines.activeWorkers / baselines.activeClients));
    const grouped = estimateBulkSaveCost({ items, clients: 30, workers, daysInMonth: baselines.daysInMonth });
    const dateOrder = estimateBulkSaveCost({ items, clients: 30, workers, daysInMonth: baselines.daysInMonth, order: "date" });
    expect(grouped.reads).toBeLessThan(dateOrder.reads);
    expect(save.count).toBe(grouped.reads);
  });

  it("일괄 1회의 읽기는 패널 검증 + 청크 + 적용 뒤 재요청 + 근무자 미스다(앞 둘은 화면 안내와 같은 식)", () => {
    const op = bulkOperationCost("monthCopy", true, 15, baselines);
    expect(op.readItems.map((item) => item.label)).toEqual([
      "패널 검증 조회(원본·새 달 ±1일·단가표)",
      expect.stringMatching(/^청크 \d+개 서버 읽기$/),
      "적용 뒤 달력 재요청(write-through 히트 — 묶음순)",
      expect.stringMatching(/^근무자 \d+명 \/api\/schedules\/mine 미스$/),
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

describe("모델 고치기 — 빠진 몫과 크게 세던 항(설계 D7-02)", () => {
  const lineOf = (label: RegExp) => averageDay(baselines, headcount, DEFAULT_ASSUMPTIONS).lines.find((line) => label.test(line.label));

  it("rules get()은 쿼리마다 사용자 문서 1, 사회복지사·지원인력의 clientId in은 값마다 대상자 1을 더한다", () => {
    expect(itemCount("staff", /rules get\(\)/)).toBe(rulesGetReads("staff", baselines));
    // 사회복지사: 쿼리 20 + 다섯 묶음(홈 신호·홈 할 일·근무표 신호·근무표 할 일·패턴) × 담당 15명 — 예전 모델은 15만 셌다.
    expect(rulesGetReads("staff", baselines)).toBe(20 + 5 * 15);
    expect(rulesGetReads("staff", { ...baselines, staffVisibleClients: 40 })).toBe(20 + 5 * 40);
    expect(rulesGetReads("worker", baselines)).toBe(6 + 2 * baselines.workerAssignedClients);
    expect(rulesGetReads("admin", baselines)).toBe(26);
    expect(rulesGetReads("coach", baselines)).toBe(5);
  });

  it("서버 API 요청마다 점검 표시 1을 센다(requireActiveUser — 데이터 초기화 안전장치)", () => {
    expect(itemCount("worker", /점검 표시/)).toBe(2);
    // 관리자·사회복지사는 근무 창 근무 불가 알림의 GET 1회가 더 있다.
    expect(itemCount("staff", /점검 표시/)).toBe(3);
    expect(itemCount("admin", /점검 표시/)).toBe(2);
    expect(itemCount("coach", /점검 표시/)).toBe(4);
    // 지원인력 근무표의 공휴일 색인도 화면에 쓰므로 센다.
    expect(itemCount("worker", /공휴일 색인/)).toBe(2);
  });

  it("사회복지사 근무표는 신호를 홈과 다른 청크로 다시 걸고, 월말 7일은 다음 달 대상자-월을 더 받는다", () => {
    expect(itemCount("staff", /신호 다시 걸기/)).toBe(baselines.staffVisibleClients);
    expect(itemCount("staff", /월말 다음 달/)).toBe(Math.round(15 * (CLIENT_MONTH_CACHE_HIT_READS + 1) * 7 / baselines.daysInMonth));
  });

  it("두 번째 세션부터 대상자-월 브라우저 캐시 몫을 뺀다 — 관리자·사회복지사만, 세션 1이면 빼지 않는다", () => {
    expect(repeatSessionSavings("worker", baselines, DEFAULT_ASSUMPTIONS)).toBe(0);
    expect(repeatSessionSavings("coach", baselines, DEFAULT_ASSUMPTIONS)).toBe(0);
    const staffCold = sessionReadItems("staff", baselines, DEFAULT_ASSUMPTIONS).reduce((total, item) => total + item.count, 0);
    const savings = repeatSessionSavings("staff", baselines, DEFAULT_ASSUMPTIONS);
    expect(savings).toBe(15 * (CLIENT_MONTH_CACHE_HIT_READS + 1) + 2);
    expect(lineOf(/^세션 staff/)?.reads).toBe(headcount.staff * (2 * staffCold - savings));
    const single = averageDay(baselines, headcount, { ...DEFAULT_ASSUMPTIONS, sessionsPerDay: 1 });
    expect(single.lines.find((line) => line.label.startsWith("세션 staff"))?.reads).toBe(headcount.staff * staffCold);
  });

  it("관리 화면 방문 · 급여·자부담 이번 달 미스 · 현황 이월 부분 미스 · 리스너 증폭을 평균일의 줄로 센다", () => {
    const users = headcount.admins + headcount.staff + headcount.workers + headcount.coaches;
    expect(adminScreenReads(baselines, headcount)).toBe(Math.round((150 + users + 1 + 150 + 120 + 1 + 250 + users + 100) / 5));
    expect(lineOf(/^관리 화면/)?.reads).toBe(headcount.admins * 2 * 1.5 * adminScreenReads(baselines, headcount));
    expect(lineOf(/^급여·자부담/)?.reads).toBeCloseTo(0.3 * reportMissReads(baselines));
    expect(reportMissReads(baselines)).toBe(868 + 1488);
    expect(lineOf(/^현황 이월 부분 미스/)?.reads).toBe(20 * queryReads(6200 / 150 * 32 / 30));
    expect(lineOf(/^리스너 증폭/)?.reads).toBe(60 * headcount.admins * 0.5);
  });

  it("주거코치 근무는 레이어를 켜는 세션 몫만 센다(기본 꺼짐)", () => {
    const coachShifts = (share: number) => sessionReadItems("coach", baselines, { ...DEFAULT_ASSUMPTIONS, coachLayerShare: share })
      .find((item) => /주거코치 근무\(그 달/.test(item.label))?.count;
    expect(coachShifts(0)).toBe(0);
    expect(coachShifts(1)).toBe(baselines.monthCoachShifts);
    expect(coachShifts(0.5)).toBe(125);
  });

  it("월초 일괄은 새 달로 넣는다 — 대상 달 검증은 앞 달 하루치, 묶음순이면 적용 뒤 재요청이 write-through 히트", () => {
    const op = bulkOperationCost("monthCopy", false, 30, baselines);
    const refetch = op.readItems.find((item) => /적용 뒤 달력 재요청/.test(item.label))!;
    expect(refetch.count).toBe(30 * CLIENT_MONTH_CACHE_HIT_READS + 1);
    // 재요청이 히트면 캐시를 다시 쓰지 않는다.
    expect(op.writeItems.some((item) => item.label === "재요청 캐시 쓰기")).toBe(false);
    // 원본(지난달 대상자-월 캐시 122) + 관리자 두 축(대상자 30 · 근무자 30)의 앞 달 하루치 — 예전 모델은 대상 달이 차 있다고 셌다.
    const filled = estimateBulkValidationReads({
      kind: "monthCopy", scoped: false, clients: 30, workers: 30, visibleClients: 150,
      perClientMonth: 6200 / 150, perWorkerMonth: 6200 / 150, daysInMonth: 30, unitPriceDocs: 45,
    });
    expect(op.readItems[0].count).toBe(clientMonthSnapshotReads(30, false) + 82);
    expect(op.readItems[0].count).toBeLessThan(filled.total / 4);
  });

  it("고친 평균일은 경보선(70%) 위·실패선 아래다 — 08-성능-읽기지도 '평균일 다시 세기'(90~93%)와 같은 자리", () => {
    const summary = buildBudgetSummary(baselines, headcount, DEFAULT_ASSUMPTIONS);
    const gate = gateBudget(summary);
    expect(gate.fail).toEqual([]);
    expect(gate.warn.some((text) => text.startsWith("reads"))).toBe(true);
    expect(summary.average.reads / FREE_TIER_DAILY.reads).toBeGreaterThan(0.85);
    expect(summary.average.reads / FREE_TIER_DAILY.reads).toBeLessThan(0.95);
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
  });

  it("S1은 하루 10%를 넘어도 안내만 하고, 종료 코드에 드는 것은 S2·S3(하루 10% 초과)뿐이다", () => {
    // 목표 규모의 S1(두 달 ≈12,400)은 A3-004가 받아들인 요청당 상한 그 자체라 늘 10%를 넘는다.
    const normal = gateSpikes(spikeEstimates({ perMonthCounts: [6200, 6200, 6000], careCoachAnnualMax: 300, workerMonthMax: 60 }));
    expect(normal.warn).toEqual([]);
    expect(normal.notes.join("\n")).toContain("S1 12400");
    // 저장 1건(S2)이나 인력 1명 조회(S3)가 5,000을 넘으면 조회 창이 넓어진 회귀다.
    const wideSave = gateSpikes(spikeEstimates({ perMonthCounts: [6200], careCoachAnnualMax: 5001, workerMonthMax: 60 }));
    expect(wideSave.warn).toEqual(["S2 5001 > 5000"]);
    const wideWorker = gateSpikes(spikeEstimates({ perMonthCounts: [6200], careCoachAnnualMax: 300, workerMonthMax: 6200 }));
    expect(wideWorker.warn).toEqual(["S3 6200 > 5000"]);
  });
});
