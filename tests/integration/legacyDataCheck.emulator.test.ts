// check:legacy(레거시 폴백 점검 — B2 묶음 3 · 3-7)의 조회가 **실제 Firestore에서** 옛 모양을 고르는지 에뮬레이터로 본다.
//
// 단위 테스트(`tests/scripts/legacyDataCheck.test.ts`)는 가짜 DB가 Firestore 필터 의미를 흉내 낸다. 여기서는 흉내가 맞는지를 본다 —
// 필드가 없는 문서는 `array-contains-any`·`>=`·`>`·`in`·`not-in`에 걸리지 않는다(그래서 옛 모양 = 전체 − 현행 모양),
// 빈 배열 `== []`이 빈 배열만 고른다, `select()`·`limit()`·count() 집계가 그대로 돌고, 빈 맵 `{}`이 저장된 그대로 읽힌다.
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

const SEED: Record<string, Record<string, Record<string, unknown>>> = {
  users: {
    admin: { role: "admin", roles: ["admin"], isActive: true },
    dual: { role: "coach", roles: ["coach", "worker"], isActive: true },
    legacy: { role: "worker", isActive: true },
    empty: { role: "staff", roles: [], isActive: true },
    unknown: { role: "worker", roles: ["houseCoach"], isActive: true },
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
    p1: { service: "주간활동" },
    p2: { service: "주간활동(확장형)" },
  },
  houseCoachShifts: {
    h1: { breakMinutes: 0, dayType: "work" },
    h2: { breakMinutes: 180, dayType: "work" },
    h3: { dayType: "work" },
    h4: { dayType: "weeklyRest", breakMinutes: null },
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
  },
};

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
  const batch = db.batch();
  for (const [collection, docs] of Object.entries(SEED)) {
    for (const [id, data] of Object.entries(docs)) batch.set(db.collection(collection).doc(id), data);
  }
  await batch.commit();
});

async function run(argv: string[]) {
  const lines: string[] = [];
  const result = await runLegacyDataCheck(db, ["node", "check-legacy", ...argv], {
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
    // roles 없음·빈 배열·모르는 값뿐 — array-contains-any에 안 걸린다.
    expect(found("users-without-roles")).toBe(3);
    // == []는 빈 배열만(roles 없는 legacy는 아니다).
    expect(found("users-empty-roles")).toBe(1);
    expect(found("schedules-public-holiday-session")).toBe(1);
    // ownerId 없음과 빈 문자열은 > ""에 안 걸린다.
    expect(found("scenarios-without-owner")).toBe(2);
    // 휴게 키가 없거나 null — 휴게 0분(키째 0)은 현행이다.
    expect(found("coach-shifts-without-break")).toBe(2);
    // 표 밖 이름 둘과 service 없는 문서 — in에 안 걸린다.
    expect(found("schedules-unlisted-service")).toBe(3);
    expect(found("schedules-day-activity-extended")).toBe(1);
    expect(found("patterns-day-activity-extended")).toBe(1);
  });

  it("--detail --yes는 select()로 문서를 받아 이월 기준 연도·지문을 세고, not-in으로 표 밖 이름만 모은다", async () => {
    const { result, found } = await run(["--detail", "--yes"]);
    expect(found("clients-carryover-reseed")).toBe(2);
    expect(result.documents.find((entry) => entry.check.id === "clients-carryover-reseed")?.sampleIds.sort()).toEqual(["c2", "c3"]);
    expect(found("scenarios-baseline-without-fingerprint")).toBe(1);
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
