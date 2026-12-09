// tests/integration/legacyDataCheck.emulator.test.ts
// check:legacy(레거시 폴백 점검 — B2 묶음 3 · 3-7)의 조회가 **실제 Firestore에서** 옛 모양을 고르는지 에뮬레이터로 본다.
//
// 단위 테스트(`tests/scripts/legacyDataCheck.test.ts`)는 가짜 DB가 Firestore 필터 의미를 흉내 낸다. 여기서는 흉내가 맞는지를 본다 —
// 필드가 없는 문서는 `array-contains-any`·`>=`·`>`·`in`·`not-in`에 걸리지 않는다(그래서 옛 모양 = 전체 − 현행 모양),
// 빈 배열 `== []`이 빈 배열만 고른다, 점 경로(`serviceLimits.주간활동(확장형)`) `>= -Infinity`가 숫자만 고른다(글자·배열은 아니다),
// `not-in`이 null을 고르지 않는다,
// `select()`·`limit()`·count() 집계가 그대로 돌고, 빈 맵 `{}`이 저장된 그대로 읽힌다.
// 쓰기는 테스트 준비뿐이고 점검 자체는 읽기만 한다.
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, describe, expect, it } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { runLegacyDataCheck } from "../../scripts/lib/legacyDataCheck";

// 다른 통합 테스트 파일과 같은 시각에 돌아도 서로의 데이터를 보지 않게 프로젝트를 나눈다.
const APP_NAME = "legacy-data-check";
const app = getApps().find((candidate) => candidate.name === APP_NAME)
  ?? initializeApp({ projectId: "legacy-data-check-integration" }, APP_NAME);
const db: Firestore = getFirestore(app);
// 옛 모양이 대상자 한도 키 하나만 남은 프로젝트 — 일회성 마이그레이션 보관 판정(A7-041)을 따로 본다.
const ONLY_CLIENT_KEY_APP = "legacy-data-check-client-key";
const onlyClientKeyApp = getApps().find((candidate) => candidate.name === ONLY_CLIENT_KEY_APP)
  ?? initializeApp({ projectId: "legacy-data-check-client-key-integration" }, ONLY_CLIENT_KEY_APP);
const onlyClientKeyDb: Firestore = getFirestore(onlyClientKeyApp);

const SEED: Record<string, Record<string, Record<string, unknown>>> = {
  users: {
    admin: { role: "admin", roles: ["admin"], isActive: true },
    dual: { role: "coach", roles: ["coach", "worker"], isActive: true },
    legacy: { role: "worker", isActive: true },
    empty: { role: "staff", roles: [], isActive: true },
    unknown: { role: "worker", roles: ["houseCoach"], isActive: true },
    notArray: { role: "staff", roles: "staff", isActive: true },
    mixed: { role: "worker", roles: ["worker", "houseCoach"], isActive: true },
  },
  schedules: {
    s1: { service: "활동지원", date: "2026-11-01" },
    s2: { service: "시니어", date: "2026-11-02", isPublicHolidaySession: true },
    s3: { service: "시니어", date: "2026-11-03", isPublicHolidaySession: false },
    s4: { service: "주간활동 확장형", date: "2026-11-04" },
    s5: { date: "2026-11-05" },
    s6: { service: "주간활동(확장형)", date: "2026-11-06" },
  },
  patterns: {
    p1: { service: "주간활동", holidayPolicy: "include", dayOfWeek: [1] },
    // 옛 이름·옛 사본만·요일 숫자 하나
    p2: { service: "주간활동(확장형)", skipHolidays: true, dayOfWeek: 2 },
    p3: { dayOfWeek: [0, 6] },
  },
  houseCoachShifts: {
    // 지금 서버는 근무를 dayType 없이 쓴다 — 휴게 0분은 키째 0(A6-001)
    h1: { breakMinutes: 0, startTime: "20:00" },
    h2: { breakMinutes: 180, startTime: "20:00" },
    // 옛 근무 — 휴게 키가 없다
    h3: { startTime: "20:00" },
    // 지금 앱이 쓰는 표시 — 휴게 없이 저장된다
    h4: { dayType: "weeklyRest", startTime: "00:00" },
    h5: { dayType: "annualLeave", startTime: "00:00", breakMinutes: null },
  },
  scheduleScenarios: {
    sc1: { ownerId: "staff-1", baseline: [{ id: "a", fingerprint: "f" }] },
    sc2: { baseline: [{ id: "b", updatedAt: "2026-01-01" }] },
    sc3: { ownerId: "", baseline: [] },
  },
  workerAvailability: {
    weekly: { byWorker: { w1: {}, w2: { 1: [{ startTime: "09:00", endTime: "18:00" }] } } },
  },
  clients: {
    c1: { 활동지원CarryoverStartYear: 2026, 활동지원InitialCarryover: 10 },
    c2: { 활동지원InitialCarryover: 12 },
    c3: { 활동지원CarryoverStartMonth: 3 },
    c4: { 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 },
    // 옛 한도 키 — 숫자만 마이그레이션이 옮긴다(글자 값은 범위 비교에 걸리지 않는다)
    c5: { serviceLimits: { "주간활동(확장형)": 10 } },
    c6: { serviceLimits: { "주간활동(확장형)": "10", 활동지원: 100 } },
    c7: { 시니어SessionLimit: 12 },
    c8: { 시니어SessionLimit: "12", 장기요양Grade: "3 등급", serviceLimits: { 시니어: 8, 옛서비스: 5 } },
    c9: { 장기요양Grade: "인지지원등급" },
    c10: { 장기요양Grade: null },
  },
};

const ONLY_CLIENT_KEY_SEED: Record<string, Record<string, Record<string, unknown>>> = {
  users: { admin: { role: "admin", roles: ["admin"], isActive: true } },
  schedules: { s1: { service: "주간활동", date: "2026-11-01" } },
  patterns: { p1: { service: "주간활동" } },
  scheduleScenarios: { sc1: { ownerId: "staff-1" } },
  clients: { c1: { serviceLimits: { "주간활동(확장형)": 12, 활동지원: 100 } } },
};

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
  for (const [target, seed] of [[db, SEED], [onlyClientKeyDb, ONLY_CLIENT_KEY_SEED]] as const) {
    const batch = target.batch();
    for (const [collection, docs] of Object.entries(seed)) {
      for (const [id, data] of Object.entries(docs)) batch.set(target.collection(collection).doc(id), data);
    }
    await batch.commit();
  }
});

async function run(argv: string[], target = db) {
  const lines: string[] = [];
  const result = await runLegacyDataCheck(target, ["node", "check-legacy", ...argv], {
    targetLabel: "에뮬레이터",
    now: "2026-11-30T07:00:00.000Z",
    log: (line) => lines.push(line),
  });
  const found = (id: string) => [...result.counts, ...result.documents].find((entry) => entry.check.id === id)?.found;
  return { result, found, output: lines.join("\n") };
}

describe("check:legacy — 에뮬레이터의 실제 조회", () => {
  it("필드가 없는 문서는 필터에 걸리지 않아 '전체 − 현행 모양'이 옛 모양을 센다", async () => {
    const { found } = await run([]);
    // roles 없음·빈 배열·모르는 값뿐·배열 아님 — array-contains-any에 안 걸린다(섞인 배열은 걸린다).
    expect(found("users-without-roles")).toBe(4);
    // == []는 빈 배열만(roles 없는 legacy는 아니다).
    expect(found("users-empty-roles")).toBe(1);
    expect(found("schedules-public-holiday-session")).toBe(1);
    // ownerId 없음과 빈 문자열은 > ""에 안 걸린다.
    expect(found("scenarios-without-owner")).toBe(2);
    // 표 밖 이름 둘과 service 없는 문서 — in에 안 걸린다.
    expect(found("schedules-unlisted-service")).toBe(3);
    expect(found("schedules-day-activity-extended")).toBe(1);
    expect(found("patterns-day-activity-extended")).toBe(1);
    // 점 경로의 옛 한도 키 — 숫자(c5)만, 글자(c6)는 아니다.
    expect(found("clients-day-activity-extended-limit")).toBe(1);
    // 옛 시니어 칸 — 숫자(c7)만. 등급 not-in — 글자가 다른 등급(c8)만, null(c10)·없는 필드는 아니다.
    expect(found("clients-senior-session-limit")).toBe(1);
    expect(found("clients-ltc-grade-unlisted")).toBe(1);
    // holidayPolicy in — p1만 걸린다(옛 사본만 p2, 없음 p3).
    expect(found("patterns-without-holiday-policy")).toBe(2);
    // service in — 옛 이름(p2)·없음(p3)은 안 걸린다.
    expect(found("patterns-unlisted-service")).toBe(2);
    // dayOfWeek >= -Infinity — 숫자 하나(p2)만, 배열은 범위 비교에 걸리지 않는다.
    expect(found("patterns-day-of-week-number")).toBe(1);
  });

  it("근무·패턴·사용자가 다 정리돼도 대상자 옛 한도 키가 남으면 마이그레이션 보관을 권하지 않는다(A7-041)", async () => {
    const { found, output } = await run([], onlyClientKeyDb);
    expect(found("users-without-roles")).toBe(0);
    expect(found("schedules-day-activity-extended")).toBe(0);
    expect(found("patterns-day-activity-extended")).toBe(0);
    expect(found("clients-day-activity-extended-limit")).toBe(1);
    expect(output).toContain('clients.where("serviceLimits.주간활동(확장형)", ">=", -Infinity).count() = 1');
    expect(output).toContain("결과: 아직 아니다");
    expect(output).not.toContain("scripts/archive/");
  });

  it("--detail --yes는 select()로 문서를 받아 이월 기준 연도·지문·코치 근무 휴게·한도 키·역할 모양을 세고, not-in으로 표 밖 이름만 모은다", async () => {
    const { result, found } = await run(["--detail", "--yes"]);
    expect(found("clients-carryover-reseed")).toBe(2);
    expect(result.documents.find((entry) => entry.check.id === "clients-carryover-reseed")?.sampleIds.sort()).toEqual(["c2", "c3"]);
    expect(found("scenarios-baseline-without-fingerprint")).toBe(1);
    // 휴게 키가 없는 근무(h3)만 — 휴게 없이 저장되는 주휴·연차 표시(h4·h5)는 세지 않는다(A6-001).
    expect(found("coach-work-shifts-without-break")).toBe(1);
    expect(result.documents.find((entry) => entry.check.id === "coach-work-shifts-without-break")?.sampleIds).toEqual(["h3"]);
    // 목록 밖 한도 키(c8의 옛서비스) — 옛 확장형 키(c5·c6)는 따로 센다.
    expect(result.documents.find((entry) => entry.check.id === "clients-service-limit-unlisted-keys")?.sampleIds).toEqual(["c8"]);
    // select("roles")로 받은 값의 모양 — roles 없음(legacy)·섞인 배열(mixed)은 아니다.
    expect(result.documents.find((entry) => entry.check.id === "users-roles-needs-review")?.sampleIds.sort())
      .toEqual(["empty", "notArray", "unknown"]);
    expect(result.unlistedNames?.names.sort((a, b) => a.service.localeCompare(b.service))).toEqual([
      { service: "주간활동 확장형", count: 1 },
      { service: "주간활동(확장형)", count: 1 },
    ]);
    // 상시 가용성 {}는 저장된 그대로 빈 맵으로 읽힌다(키를 지운 '미설정'과 다르다).
    expect(result.emptyWeekly?.workerIds).toEqual(["w1"]);
  });

  it("--detail은 --yes 없이 멈춘다 — 문서를 받기 전이다", async () => {
    await expect(run(["--detail"])).rejects.toThrow(/--yes/);
  });
});
