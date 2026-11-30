// tests/scripts/legacyDataCheck.test.ts
// check:legacy(레거시 폴백 점검 — B2 묶음 3 · 3-7)를 가짜 Firestore로 고정한다.
//  - 보내는 조회가 출력에 적는 조회와 같고(운영자가 콘솔에서 다시 볼 수 있게), Firestore처럼 '필드가 없는 문서'는 필터에 걸리지 않는다.
//  - 옛 모양 = 전체 − 현행 모양으로 센 건수와 건수에 맞는 할 일(0건 → 지울 것, 있으면 → 먼저 정리)이 나온다.
//  - 기본은 count()만, 문서를 받는 `--detail`은 `--yes` 없이 문서를 한 건도 받지 않고 멈춘다.
// 실제 Firestore 조회 모양(빈 배열 ==, 필드 없는 문서, not-in)은 에뮬레이터 `tests/integration/legacyDataCheck.emulator.test.ts`가 본다.
import { describe, expect, it } from "vitest";
import {
  LEGACY_COUNT_CHECKS,
  describeQuery,
  formatEvidenceLine,
  runLegacyDataCheck,
  type QueryFilter,
} from "../../scripts/lib/legacyDataCheck";

type Doc = { id: string; data: Record<string, unknown> };

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Firestore 필터 의미 — 필드가 없으면 어느 필터에도 걸리지 않고, 범위 비교는 같은 타입끼리만 한다. */
function passes(data: Record<string, unknown>, { field, op, value }: QueryFilter): boolean {
  if (!(field in data) || data[field] === undefined) return false;
  const actual = data[field];
  switch (op) {
    case "==": return sameValue(actual, value);
    case ">=": return typeof actual === typeof value && (actual as number) >= (value as number);
    case ">": return typeof actual === typeof value && (actual as number) > (value as number);
    case "in": return (value as unknown[]).some((candidate) => sameValue(actual, candidate));
    case "not-in": return actual !== null && !(value as unknown[]).some((candidate) => sameValue(actual, candidate));
    case "array-contains-any": return Array.isArray(actual) && actual.some((item) => (value as unknown[]).includes(item));
  }
}

function fakeDb(collections: Record<string, Doc[]>) {
  const billed = { reads: 0, countQueries: [] as string[], documentGets: [] as string[] };
  const query = (collection: string, filters: QueryFilter[], limit?: number, fields?: string[]): Record<string, unknown> => {
    const matched = () => (collections[collection] ?? []).filter((doc) => filters.every((filter) => passes(doc.data, filter)));
    const spec = describeQuery({ collection, filters }, "");
    return {
      where: (field: string, op: QueryFilter["op"], value: unknown) => query(collection, [...filters, { field, op, value }], limit, fields),
      limit: (next: number) => query(collection, filters, next, fields),
      select: (...next: string[]) => query(collection, filters, limit, next),
      count: () => ({
        get: async () => {
          const count = matched().length;
          billed.countQueries.push(spec);
          billed.reads += Math.max(1, Math.ceil(count / 1000));
          return { data: () => ({ count }) };
        },
      }),
      get: async () => {
        const docs = matched().slice(0, limit ?? Infinity).map((doc) => ({
          id: doc.id,
          data: () => (fields ? Object.fromEntries(fields.filter((field) => field in doc.data).map((field) => [field, doc.data[field]])) : doc.data),
        }));
        billed.documentGets.push(`${spec}${limit ? ` limit ${limit}` : ""}`);
        billed.reads += Math.max(1, docs.length);
        return { docs };
      },
    };
  };
  const collection = (name: string) => ({
    ...query(name, []),
    doc: (id: string) => ({
      get: async () => {
        const doc = (collections[name] ?? []).find((candidate) => candidate.id === id);
        billed.documentGets.push(`${name}/${id}`);
        billed.reads += 1;
        return { exists: Boolean(doc), data: () => doc?.data };
      },
    }),
  });
  return { db: { collection } as never, billed };
}

const LEGACY_DATA: Record<string, Doc[]> = {
  users: [
    { id: "admin", data: { role: "admin", roles: ["admin"] } },
    { id: "dual", data: { role: "coach", roles: ["coach", "worker"] } },
    { id: "legacy", data: { role: "worker" } },
    { id: "empty", data: { role: "staff", roles: [] } },
    { id: "unknown", data: { role: "worker", roles: ["houseCoach"] } },
  ],
  schedules: [
    { id: "s1", data: { service: "활동지원", date: "2026-11-01" } },
    { id: "s2", data: { service: "시니어", date: "2026-11-02", isPublicHolidaySession: true } },
    { id: "s3", data: { service: "시니어", date: "2026-11-03", isPublicHolidaySession: false } },
    { id: "s4", data: { service: "주간활동 확장형", date: "2026-11-04" } },
    { id: "s5", data: { date: "2026-11-05" } },
    { id: "s6", data: { service: "주간활동(확장형)", date: "2026-11-06" } },
  ],
  patterns: [
    { id: "p1", data: { service: "주간활동" } },
    { id: "p2", data: { service: "활동지원" } },
  ],
  houseCoachShifts: [
    { id: "h1", data: { breakMinutes: 0 } },
    { id: "h2", data: { breakMinutes: 180 } },
    { id: "h3", data: { dayType: "work" } },
  ],
  scheduleScenarios: [
    { id: "sc1", data: { ownerId: "staff-1", baseline: [{ id: "a", fingerprint: "f" }] } },
    { id: "sc2", data: { baseline: [{ id: "b", updatedAt: "2026-01-01" }] } },
    { id: "sc3", data: { ownerId: "", baseline: [] } },
  ],
  workerAvailability: [
    // w1: 2026-11-03 전에 '미설정'이 {}로 남은 모양, w2: 요일이 있는 정상 값
    { id: "weekly", data: { byWorker: { w1: {}, w2: { 1: [{ startTime: "09:00", endTime: "18:00" }] } } } },
  ],
  clients: [
    { id: "c1", data: { 활동지원CarryoverStartYear: 2026, 활동지원InitialCarryover: 10 } },
    { id: "c2", data: { 활동지원InitialCarryover: 12 } },
    { id: "c3", data: { 활동지원CarryoverStartMonth: 3 } },
    { id: "c4", data: { 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 } },
  ],
};

async function run(argv: string[], data = LEGACY_DATA) {
  const { db, billed } = fakeDb(data);
  const lines: string[] = [];
  const outcome = await runLegacyDataCheck(db, ["node", "check-legacy", ...argv], {
    targetLabel: "에뮬레이터 test",
    now: "2026-11-30T07:00:00.000Z",
    log: (line) => lines.push(line),
  }).then((result) => ({ result, error: null as Error | null }), (error: Error) => ({ result: null, error }));
  return { ...outcome, billed, output: lines.join("\n") };
}

const found = (result: Awaited<ReturnType<typeof run>>["result"], id: string) =>
  [...(result?.counts ?? []), ...(result?.documents ?? [])].find((entry) => entry.check.id === id)?.found;

describe("check:legacy — count()만으로 옛 모양을 센다", () => {
  it("옛 모양 = 전체 − 현행 모양: roles 없음·빈 배열·모르는 값뿐은 옛 role로 폴백하는 사용자다", async () => {
    const { result, error } = await run([]);
    expect(error).toBeNull();
    expect(found(result, "users-without-roles")).toBe(3);
    expect(found(result, "users-empty-roles")).toBe(1);
    expect(found(result, "schedules-public-holiday-session")).toBe(1);
    // ownerId 없음 + 빈 문자열
    expect(found(result, "scenarios-without-owner")).toBe(2);
    // 휴게 0분은 현행(키째 0, A6-001) — 키가 없는 것만 옛 모양
    expect(found(result, "coach-shifts-without-break")).toBe(1);
    // 표 밖 이름 둘(띄어쓴 옛 이름·괄호 옛 이름) + service 없음
    expect(found(result, "schedules-unlisted-service")).toBe(3);
    // 주간활동(확장형) 마이그레이션이 남긴 것 — 근무 1, 패턴 0(A7-041)
    expect(found(result, "schedules-day-activity-extended")).toBe(1);
    expect(found(result, "patterns-day-activity-extended")).toBe(0);
  });

  it("보낸 조회가 출력에 적힌 조회와 같다 — 운영자가 콘솔에서 같은 조회를 다시 볼 수 있다", async () => {
    const { billed, output } = await run([]);
    expect(billed.countQueries).toEqual([
      "users", "schedules", "scheduleScenarios", "houseCoachShifts", "patterns",
      ...LEGACY_COUNT_CHECKS.map((check) => describeQuery((check.current ?? check.direct)!, "")),
    ]);
    expect(output).toContain('users.where("roles", "array-contains-any", ["admin","staff","coach","worker"]).count() = 2');
    expect(output).toContain('schedules.where("isPublicHolidaySession", "==", true).count() = 1');
    expect(output).toContain('users.where("roles", "==", []).count() = 1');
  });

  it("기본 실행은 문서를 받지 않고 쓴 읽기를 알린다", async () => {
    const { result, billed, output } = await run([]);
    expect(billed.documentGets).toEqual([]);
    expect(result?.reads).toBe(billed.reads);
    expect(output).toContain(`이 점검이 쓴 읽기: ${billed.reads}`);
    expect(output).toContain("npm run check:legacy -- --detail --yes");
  });

  it("건수에 맞는 할 일을 적는다 — 0건이면 지울 곳, 있으면 먼저 정리", async () => {
    const legacy = await run([]);
    expect(legacy.output).toContain("결과: 3건 → 먼저 정리한다(폴백을 지우지 않는다)");
    expect(legacy.output).toContain("npm run migrate:roles -- --dry-run --yes");

    const clean = await run([], {
      users: [{ id: "admin", data: { role: "admin", roles: ["admin"] } }],
      schedules: [{ id: "s1", data: { service: "활동지원" } }],
      patterns: [{ id: "p1", data: { service: "주간활동" } }],
      houseCoachShifts: [{ id: "h1", data: { breakMinutes: 60 } }],
      scheduleScenarios: [{ id: "sc1", data: { ownerId: "staff-1" } }],
    });
    expect(clean.output).toContain("결과: 0건 → 폴백을 지울 수 있다");
    expect(clean.output).toContain("src/domain/access/roles.ts getUserRoles의 role 폴백");
    // 금액 계산 분기는 0건이어도 유지를 권한다.
    expect(clean.output).toContain("결과: 0건 → 지워도 되지만 유지를 권한다");
    // 빈 배열 점검은 지울 폴백이 따로 없다.
    expect(clean.output).toContain("결과: 0건 → 할 일 없음");
  });

  it("changelog에 옮길 증적 한 줄 — 날짜·대상·점검별 건수", async () => {
    const { output } = await run([]);
    expect(output).toContain(
      "check:legacy 2026-11-30 (에뮬레이터 test): users-without-roles=3, users-empty-roles=1, schedules-public-holiday-session=1, "
      + "scenarios-without-owner=2, coach-shifts-without-break=1, schedules-unlisted-service=3, "
      + "schedules-day-activity-extended=1, patterns-day-activity-extended=0",
    );
    expect(formatEvidenceLine("2026-12-01T00:00:00Z", "실제 프로젝트 p", [])).toBe("check:legacy 2026-12-01 (실제 프로젝트 p): ");
  });

  it("콘솔에서만 확인할 색인·지표를 함께 적는다(B2-013)", async () => {
    const { output } = await run([]);
    expect(output).toContain("users (role, isActive) 색인");
    expect(output).toContain("schedules (workerId, date, startTime) 색인");
  });
});

describe("check:legacy --detail — 문서를 받는 점검", () => {
  it("--yes 없이는 문서를 한 건도 받지 않고 멈춘다", async () => {
    const { error, billed } = await run(["--detail"]);
    expect(error?.message).toMatch(/--yes/);
    expect(billed.documentGets).toEqual([]);
    // 컬렉션 전체 수만 셌다(clients 포함 6건).
    expect(billed.countQueries).toEqual(["users", "schedules", "scheduleScenarios", "houseCoachShifts", "patterns", "clients"]);
  });

  it("--detail --yes면 이월 기준 연도·시나리오 지문·표 밖 서비스 이름을 센다", async () => {
    const { result, error, output, billed } = await run(["--detail", "--yes"]);
    expect(error).toBeNull();
    // c2(시작값만)·c3(3월 시작만) — 기준 연도 있는 c1과 1월·0인 c4는 아니다.
    expect(found(result, "clients-carryover-reseed")).toBe(2);
    expect(result?.documents.find((entry) => entry.check.id === "clients-carryover-reseed")?.sampleIds).toEqual(["c2", "c3"]);
    expect(found(result, "scenarios-baseline-without-fingerprint")).toBe(1);
    // not-in은 service 없는 문서를 빼고 이름만 모은다.
    expect(result?.unlistedNames?.names).toEqual([{ service: "주간활동 확장형", count: 1 }, { service: "주간활동(확장형)", count: 1 }]);
    expect(output).toContain('"주간활동 확장형": 1건');
    // 상시 가용성 {}(모든 요일 불가) — 인력 id만 낸다(A6-003).
    expect(result?.emptyWeekly?.workerIds).toEqual(["w1"]);
    expect(output).toContain("인력 id: w1");
    expect(billed.documentGets).toEqual([
      "clients",
      "scheduleScenarios",
      'schedules.where("service", "not-in", ["활동지원","방문요양","주간활동","데이케어","방문목욕","시니어","돌봄코치","일용근로","자부담"]) limit 500',
      "workerAvailability/weekly",
    ]);
    expect(result?.reads).toBe(billed.reads);
    expect(output).toContain("clients-carryover-reseed=2, scenarios-baseline-without-fingerprint=1, weekly-availability-empty=1");
  });
});
