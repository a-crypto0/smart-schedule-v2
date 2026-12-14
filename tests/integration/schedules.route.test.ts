// tests/integration/schedules.route.test.ts
// schedules 라우트 POST/DELETE 트랜잭션 통합 테스트.
// Firestore 에뮬레이터 + firebase-admin으로 실제 트랜잭션(락·겹침·계산·가산 재배분·감사로그)을
// end-to-end 검증한다. 인증만 목킹하고 DB·계산은 전부 실제 코드 경로로 실행한다.
// 실제 인증 경계(역할·겸직·임시 비밀번호)·실제 레이트리밋 버킷·판정 분기마다의 "거부하면 아무것도 쓰지 않는다"는
// `scheduleSaveBranches.route.test.ts`(A3-007).
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

// 인증(requireScheduleEditor)만 스텁하고 getAdminDb는 에뮬레이터 실제 연결을 반환한다.
const shared = vi.hoisted(() => ({
  editor: { uid: "admin-1", name: "관리자", role: "admin" as "admin" | "staff" },
  db: undefined as unknown,
  /** 커밋 전 쓰기 수 검사(`assertScheduleTransactionWrites`)에 넘어간 값 — 실제 쓰기 수와 대조한다. */
  writeCounts: [] as number[],
}));

vi.mock("@/server/firebase/admin", async () => {
  const { getApps, initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  if (!getApps().length) initializeApp({ projectId: "schedule-manager-integration" });
  shared.db = getFirestore();
  return {
    getAdminDb: () => shared.db,
    requireScheduleEditor: async () => shared.editor,
  };
});

// 쓰기 수 검사는 그대로 하되 넘어간 값을 기록한다(실제 쓰기 수와 같아야 한다 — A3-022).
vi.mock("@/server/schedules/scheduleRequestGuards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/schedules/scheduleRequestGuards")>();
  return {
    ...actual,
    assertScheduleTransactionWrites: (count: number) => {
      shared.writeCounts.push(count);
      actual.assertScheduleTransactionWrites(count);
    },
  };
});

import { POST, DELETE } from "@/app/api/schedules/route";
import {
  MAX_FULL_RECOMPUTES_PER_REQUEST,
  getOrComputeMonthlyUsage,
  monthlyUsageWindow,
} from "@/server/cache/monthlyUsageCache";
import { FieldValue, type Firestore } from "@/server/firebase/firestore";
import { Transaction } from "firebase-admin/firestore";

function db(): Firestore {
  return shared.db as Firestore;
}

const NOW = "2026-06-01T00:00:00.000Z";

function req(body: unknown): NextRequest {
  return {
    headers: { get: () => "Bearer test" },
    json: async () => body,
  } as unknown as NextRequest;
}

async function post(items: unknown[]) {
  const res = await POST(req({ items }));
  return { status: res.status, body: (await res.json()) as { success?: boolean; error?: string; ids?: string[] } };
}

async function del(ids: string[]) {
  const res = await DELETE(req({ ids }));
  return { status: res.status, body: (await res.json()) as { success?: boolean; error?: string } };
}

async function seedClient(id: string, over: Record<string, unknown> = {}) {
  await db().collection("clients").doc(id).set({
    name: `대상자-${id}`,
    assignedStaffIds: ["w1", "staff-1"],
    isActive: true,
    createdAt: NOW,
    ...over,
  });
}

async function seedWorker(id: string, over: Record<string, unknown> = {}) {
  await db().collection("users").doc(id).set({
    name: `인력-${id}`,
    loginId: id,
    email: `${id}@center.local`,
    role: "worker",
    roles: ["worker"],
    isActive: true,
    createdAt: NOW,
    ...over,
  });
}

async function seedHoliday(date: string) {
  await db().collection("holidays").doc(date).set({ date, name: "공휴일" });
}

/** 원본 전체로 만든 연 색인(`complete: true`) — 운영에서는 공휴일 저장·재구축이 만든다. */
async function seedHolidayIndex(year: string, dates: Record<string, string>) {
  await db().collection("holidayIndex").doc(year).set({ year, dates, complete: true });
}

async function listSchedules() {
  const snap = await db().collection("schedules").get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })) as Array<Record<string, unknown> & { id: string }>;
}

async function countAudit(action: string) {
  const snap = await db().collection("auditLogs").where("action", "==", action).get();
  return snap.size;
}

const COLLECTIONS = [
  "schedules", "clients", "users", "holidays", "holidayIndex", "auditLogs",
  "scheduleMutationLocks", "scheduleMutationRateLimits", "reportSources",
  "houseCoachShifts", "scheduleVersions", "reportCaches",
];

async function seedCoachShift(id: string, fields: Record<string, unknown>) {
  await db().collection("houseCoachShifts").doc(id).set({
    createdAt: NOW, updatedAt: NOW, createdBy: "admin-1", updatedBy: "admin-1", ...fields,
  });
}

async function reportSourceIds(): Promise<string[]> {
  const snap = await db().collection("reportSources").get();
  return snap.docs.map((d) => d.id).sort();
}

async function scheduleVersionOf(clientId: string): Promise<number | undefined> {
  const snap = await db().collection("scheduleVersions").doc(clientId).get();
  return snap.data()?.version as number | undefined;
}

async function signalOf(clientId: string): Promise<Record<string, unknown> | undefined> {
  return (await db().collection("scheduleVersions").doc(clientId).get()).data();
}

async function clearAll() {
  for (const name of COLLECTIONS) {
    await db().recursiveDelete(db().collection(name));
  }
}

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
});

beforeEach(async () => {
  shared.editor = { uid: "admin-1", name: "관리자", role: "admin" };
  shared.writeCounts = [];
  await clearAll();
  await seedClient("c1");
  await seedClient("c2");
  await seedWorker("w1");
});

describe("POST /api/schedules — 생성", () => {
  it("근무를 생성하고 이름·시간을 계산해 저장, 감사로그를 남긴다", async () => {
    const r = await post([{
      date: "2026-06-01", clientId: "c1", service: "활동지원",
      workerId: "w1", startTime: "09:00", endTime: "12:00", note: "메모",
    }]);
    expect(r.body).toEqual({ success: true, affectedMonths: ["2026-06"], ids: [expect.any(String)] });

    const rows = await listSchedules();
    expect(rows).toHaveLength(1);
    // 응답의 id = 만든 문서(설계 D9-02 — 화면이 이 id로 '방금 만든 근무'를 지운다).
    expect(r.body.ids).toEqual([rows[0].id]);
    expect(rows[0]).toMatchObject({
      clientId: "c1", clientName: "대상자-c1", workerId: "w1", workerName: "인력-w1",
      service: "활동지원", hours: 3, createdBy: "admin-1",
    });
    expect(await countAudit("schedule.create")).toBe(1);
  });

  it("담당 인력이 아닌 대상자에 배정하면 거부한다", async () => {
    await seedClient("c3", { assignedStaffIds: ["someone-else"] });
    const r = await post([{
      date: "2026-06-01", clientId: "c3", service: "활동지원",
      workerId: "w1", startTime: "09:00", endTime: "12:00", note: "",
    }]);
    expect(r.body.error).toBe("invalid-assignment");
    expect(await listSchedules()).toHaveLength(0);
  });
});

describe("POST /api/schedules — 수정", () => {
  it("id를 주면 기존 문서를 갱신하고 createdAt/createdBy를 보존한다", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "v1" }]);
    const [created] = await listSchedules();

    shared.editor = { uid: "staff-1", name: "복지사", role: "staff" }; // 담당 staff
    const r = await post([{ id: created.id, date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "13:00", endTime: "15:00", note: "v2" }]);
    expect(r.body).toEqual({ success: true, affectedMonths: ["2026-06"], ids: [created.id] });

    const rows = await listSchedules();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: created.id, startTime: "13:00", endTime: "15:00", note: "v2", hours: 2, createdBy: "admin-1", updatedBy: "staff-1" });
    expect(rows[0].createdAt).toBe(created.createdAt);
  });
});

describe("POST /api/schedules — 겹침·권한", () => {
  it("같은 근무자의 시간이 겹치면 거부한다", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const r = await post([{ date: "2026-06-01", clientId: "c2", service: "활동지원", workerId: "w1", startTime: "11:00", endTime: "13:00", note: "" }]);
    expect(r.body.error).toBe("schedule-overlap");
    expect(await listSchedules()).toHaveLength(1);
  });

  // 충돌검사 쿼리를 근무자·대상자 축으로 스코프화했으므로, 두 축이 모두 살아 있는지 고정한다.
  it("근무자가 달라도 같은 대상자의 시간이 겹치면 거부한다", async () => {
    await seedWorker("w2");
    await seedClient("c1", { assignedStaffIds: ["w1", "w2", "staff-1"] });
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const r = await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w2", startTime: "11:00", endTime: "13:00", note: "" }]);
    expect(r.body.error).toBe("schedule-overlap");
    expect(await listSchedules()).toHaveLength(1);
  });

  it("근무자·대상자가 모두 다르면 시간이 겹쳐도 허용한다", async () => {
    await seedWorker("w2");
    await seedClient("c2", { assignedStaffIds: ["w2", "staff-1"] });
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const r = await post([{ date: "2026-06-01", clientId: "c2", service: "활동지원", workerId: "w2", startTime: "09:00", endTime: "12:00", note: "" }]);
    expect(r.body).toEqual({ success: true, affectedMonths: ["2026-06"], ids: [expect.any(String)] });
    expect(await listSchedules()).toHaveLength(2);
  });

  it("담당하지 않는 대상자를 staff가 배정하면 거부한다", async () => {
    shared.editor = { uid: "staff-x", name: "미담당", role: "staff" };
    const r = await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    expect(r.body.error).toBe("unassigned-client");
    expect(await listSchedules()).toHaveLength(0);
  });
});

// 2인 동시 지원(예외) — 같은 대상자·같은 시간 2명. 짝 **둘 다** 표시 + 허용 서비스 + 정원 2명.
// 인력 축은 그대로다. 설계: docs/pair-support-plan-2026-10-27.md
describe("2인 동시 지원 — 대상자 축 예외", () => {
  const base = { date: "2026-06-01", clientId: "c1", startTime: "09:00", endTime: "12:00", note: "" };

  beforeEach(async () => {
    await seedWorker("w2");
    await seedWorker("w3");
    await seedClient("c1", { assignedStaffIds: ["w1", "w2", "w3", "staff-1"] });
    await seedClient("c2", { assignedStaffIds: ["w1", "w2", "w3", "staff-1"] });
  });

  it("짝 근무의 표시 추가와 새 근무를 한 요청으로 보내면 허용하고 두 문서 모두 표시를 남긴다", async () => {
    await post([{ ...base, service: "활동지원", workerId: "w1" }]);
    const [kim] = await listSchedules();

    const r = await post([
      { ...base, id: kim.id, service: "활동지원", workerId: "w1", pairSupport: true },
      { ...base, service: "돌봄코치", workerId: "w2", pairSupport: true },
    ]);
    expect(r.body.success).toBe(true);
    const rows = await listSchedules();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.pairSupport === true)).toBe(true);
    // 바우처는 각자 시간만큼 — 계산은 그대로다
    expect(rows.map((row) => row.hours).sort()).toEqual([3, 3]);
    const audit = await db().collection("auditLogs").where("action", "==", "schedule.create").get();
    expect(audit.docs.some((doc) => doc.data().summary?.pairSupport === true)).toBe(true);
  });

  it("한쪽만 표시하면 지금처럼 겹침으로 거부한다", async () => {
    await post([{ ...base, service: "활동지원", workerId: "w1" }]);
    const r = await post([{ ...base, service: "활동지원", workerId: "w2", pairSupport: true }]);
    expect(r.body.error).toBe("schedule-overlap");
    expect(await listSchedules()).toHaveLength(1);
  });

  it("같은 순간 세 번째 사람은 정원 초과로 거부한다", async () => {
    await post([
      { ...base, service: "활동지원", workerId: "w1", pairSupport: true },
      { ...base, service: "활동지원", workerId: "w2", pairSupport: true },
    ]);
    const r = await post([{ ...base, service: "자부담", workerId: "w3", pairSupport: true }]);
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("pair-support-capacity-exceeded");
    expect(await listSchedules()).toHaveLength(2);
  });

  it("짝에 들어간 지원인력은 같은 시간에 다른 대상자를 지원할 수 없다", async () => {
    await post([
      { ...base, service: "활동지원", workerId: "w1", pairSupport: true },
      { ...base, service: "활동지원", workerId: "w2", pairSupport: true },
    ]);
    const r = await post([{ ...base, clientId: "c2", service: "활동지원", workerId: "w1", startTime: "11:00", endTime: "13:00" }]);
    expect(r.body.error).toBe("schedule-overlap");
  });

  it("허용 서비스가 아니면 표시 자체를 받지 않는다", async () => {
    const r = await post([{ ...base, service: "방문요양", workerId: "w1", pairSupport: true }]);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("invalid-pair-support");
  });

  it("표시를 빼고 다시 저장하면 문서에서 사라지고, 짝과 겹친 채면 거부한다", async () => {
    await post([
      { ...base, service: "활동지원", workerId: "w1", pairSupport: true },
      { ...base, service: "활동지원", workerId: "w2", pairSupport: true },
    ]);
    const rows = await listSchedules();
    const lee = rows.find((row) => row.workerId === "w2")!;

    // 겹친 채 표시만 빼면 거부
    const blocked = await post([{ ...base, id: lee.id, service: "활동지원", workerId: "w2" }]);
    expect(blocked.body.error).toBe("schedule-overlap");

    // 시간을 옮기면서 빼면 통과하고 문서에 표시가 남지 않는다
    const moved = await post([{ ...base, id: lee.id, service: "활동지원", workerId: "w2", startTime: "13:00", endTime: "15:00" }]);
    expect(moved.body.success).toBe(true);
    expect((await listSchedules()).find((row) => row.id === lee.id)?.pairSupport).toBeUndefined();
  });
});

// 시나리오 반영(promote)은 바뀐 것만 쓴다. 시간이 바뀐 근무는 diff에서 "삭제 + 추가"로
// 나오는데, 저장을 먼저 하면 옛 근무와 겹쳐 서버가 거부한다. 그래서 반영은 삭제를 먼저 한다
// (domain/scenario/scenarioPromote.ts). 그 순서의 근거를 서버 동작으로 고정한다.
describe("시나리오 반영의 삭제 선행 — 근무를 옮길 때", () => {
  it("옛 근무를 두고 새 시각으로 저장하면 겹침으로 거부된다", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const r = await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "10:00", endTime: "13:00", note: "" }]);
    expect(r.body.error).toBe("schedule-overlap");
    expect(await listSchedules()).toHaveLength(1);
  });

  it("옛 근무를 먼저 지우면 같은 저장이 통과한다", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const [existing] = await listSchedules();
    await del([existing.id]);
    const r = await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "10:00", endTime: "13:00", note: "" }]);
    expect(r.body.success).toBe(true);
    const after = await listSchedules();
    expect(after).toHaveLength(1);
    expect(after[0].startTime).toBe("10:00");
  });
});

describe("DELETE /api/schedules", () => {
  it("근무를 삭제하고 감사로그를 남긴다", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const [created] = await listSchedules();
    const r = await del([created.id]);
    expect(r.body).toEqual({ success: true, affectedMonths: ["2026-06"] });
    expect(await listSchedules()).toHaveLength(0);
    expect(await countAudit("schedule.delete")).toBe(1);
  });

  // 형제 재배분 조회는 예전에 날짜 범위만 걸어 센터 전체를 읽었다(근무자 1명 30건 삭제에
  // 센터 한 달). 가산 캡 그룹 키가 `근무자|날짜`라 근무자 축으로 좁혀도 무손실인데,
  // 좁히다가 형제를 못 찾으면 삭제로 풀린 가산이 복원되지 않는다 — 실제 돈이 줄어드는 회귀다.
  it("근무자 축으로 좁혀 읽어도 삭제로 풀린 가산을 형제에게 복원한다", async () => {
    await seedHoliday("2026-06-01");
    await seedWorker("w2");
    await seedClient("c2", { assignedStaffIds: ["w2", "staff-1"] });

    // 같은 근무자·같은 날: 야간 활동지원이 가산 4h 캡을 채우고 자부담은 0이 된다.
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true }]);
    await post([{ date: "2026-06-01", clientId: "c1", service: "자부담", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    // 다른 근무자의 같은 날짜 근무 — 무필터 조회라면 함께 읽히던 "노이즈"다.
    await post([{ date: "2026-06-01", clientId: "c2", service: "활동지원", workerId: "w2", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true }]);

    const before = await listSchedules();
    const activity = before.find((s) => s.workerId === "w1" && s.service === "활동지원")!;
    const selfPayBefore = before.find((s) => s.service === "자부담")!;
    const otherBefore = before.find((s) => s.workerId === "w2")!;
    expect((selfPayBefore.bonusHours as number | undefined) ?? 0).toBe(0);

    await del([activity.id]);

    const after = await listSchedules();
    const selfPayAfter = after.find((s) => s.service === "자부담")!;
    const otherAfter = after.find((s) => s.workerId === "w2")!;
    // 캡이 풀렸으므로 자부담 가산이 되살아난다.
    expect((selfPayAfter.bonusHours as number | undefined) ?? 0).toBeGreaterThan(0);
    // 다른 근무자의 근무는 캡을 공유하지 않으므로 그대로다.
    expect(otherAfter.bonusHours).toBe(otherBefore.bonusHours);
  });
});

describe("가산 일 4h 캡 — 활동지원 우선, 자부담 잔여", () => {
  it("같은 근무자·같은 날 야간 활동지원이 캡을 채우면 자부담 가산은 0이 된다", async () => {
    await seedHoliday("2026-06-01");
    // 22:00~익06:00 야간 8h 활동지원 → 야간 가산이 4h 캡을 채운다.
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true }]);
    const afterActivity = await listSchedules();
    const activity = afterActivity.find((s) => s.service === "활동지원")!;
    const activityBonus = (activity.bonusHours as number | undefined) ?? 0;
    expect(activityBonus).toBeGreaterThan(0);
    expect(activityBonus).toBeLessThanOrEqual(4 + 1e-9);

    // 같은 근무자·같은 날 낮 자부담 추가 → 캡이 소진돼 자부담 가산은 0, 합계 ≤ 4h.
    await post([{ date: "2026-06-01", clientId: "c1", service: "자부담", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const rows = await listSchedules();
    const activityAfter = rows.find((s) => s.service === "활동지원")!;
    const selfPay = rows.find((s) => s.service === "자부담")!;
    const selfPayBonus = (selfPay.bonusHours as number | undefined) ?? 0;
    const activityBonusAfter = (activityAfter.bonusHours as number | undefined) ?? 0;

    expect(selfPayBonus).toBeLessThanOrEqual(activityBonusAfter + 1e-9); // 활동지원 우선
    expect(activityBonusAfter + selfPayBonus).toBeLessThanOrEqual(4 + 1e-9); // 캡 공유
  });
});

describe("자정 분할 가산 — 형제 재배분의 조회 범위", () => {
  // splitBonusAtMidnight 대상자는 자정 넘김 근무의 가산을 날짜별로 따로 인정한다.
  // 형제 재배분이 이 근무를 다시 계산할 때 시작일(D−1)의 공휴일 여부를 모르면
  // 저장돼 있던 가산을 깎아 쓴다 — 실제 돈이 줄어드는 회귀다.
  it("공휴일은 연 색인(complete)에서 읽는다 — 날짜별 원본을 읽지 않아도 가산이 같다", async () => {
    // 원본 문서 없이 색인에만 있는 공휴일 → 색인을 읽었다면 공휴일 가산이 붙는다.
    await seedHolidayIndex("2026", { "2026-06-03": "공휴일" });
    await post([{ date: "2026-06-03", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const [onIndexedHoliday] = await listSchedules();
    expect(onIndexedHoliday.bonusHours).toBeGreaterThan(0);
  });

  it("색인이 조각(complete 없음)이면 날짜별 원본으로 폴백한다", async () => {
    await db().collection("holidayIndex").doc("2026").set({ year: "2026", dates: {} });
    await seedHoliday("2026-06-04");
    await post([{ date: "2026-06-04", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const [onRawHoliday] = await listSchedules();
    expect(onRawHoliday.bonusHours).toBeGreaterThan(0);
  });

  it("전날 시작한 자정 분할 근무를 재배분할 때 시작일 공휴일을 반영한다", async () => {
    await seedClient("split-c", { assignedStaffIds: ["w1", "staff-1"], splitBonusAtMidnight: true });
    await seedHoliday("2026-06-10"); // D−1이 공휴일

    // D−1 10:00 ~ D 06:00 자부담(자정 분할) — 공휴일 구간 가산이 붙는다.
    await post([{
      date: "2026-06-10", clientId: "split-c", service: "자부담",
      workerId: "w1", startTime: "10:00", endTime: "06:00", note: "", isOvernightEnd: true,
    }]);
    const before = (await listSchedules()).find((s) => s.service === "자부담")!;
    const bonusBefore = (before.bonusHours as number | undefined) ?? 0;
    expect(bonusBefore).toBeGreaterThan(0);

    // D(6/11)에 같은 근무자의 활동지원 추가 → 그룹 W|2026-06-11이 형제를 재배분한다.
    await post([{
      date: "2026-06-11", clientId: "split-c", service: "활동지원",
      workerId: "w1", startTime: "09:00", endTime: "12:00", note: "",
    }]);

    const after = (await listSchedules()).find((s) => s.id === before.id)!;
    const bonusAfter = (after.bonusHours as number | undefined) ?? 0;
    // 6/11 근무는 6/10 공휴일 가산과 무관하므로 기존 가산이 줄어서는 안 된다.
    expect(bonusAfter).toBeGreaterThanOrEqual(bonusBefore - 1e-9);
  });

  it("형제의 가산이 바뀌면 그 형제가 속한 달의 캐시도 무효화한다", async () => {
    await seedClient("split-c", { assignedStaffIds: ["w1", "staff-1"], splitBonusAtMidnight: true });
    // 6/30 22:00 ~ 7/1 06:00 자부담 — 6월과 7월 두 그룹에 걸친다.
    await post([{
      date: "2026-06-30", clientId: "split-c", service: "자부담",
      workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true,
    }]);
    const bonusBefore = ((await listSchedules())[0].bonusHours as number | undefined) ?? 0;
    expect(bonusBefore).toBeGreaterThan(0);
    await db().collection("reportSources").doc("schedules-2026-06").delete();

    // 7/1을 공휴일로 두고 활동지원을 추가한다. 활동지원이 캡을 우선 가져가므로
    // 6/30 형제의 7/1 구간 가산이 줄어든다(= 형제 문서가 갱신된다).
    await seedHoliday("2026-07-01");
    await post([{
      date: "2026-07-01", clientId: "split-c", service: "활동지원",
      workerId: "w1", startTime: "09:00", endTime: "17:00", note: "",
    }]);

    const sibling = (await listSchedules()).find((s) => s.date === "2026-06-30")!;
    expect((sibling.bonusHours as number | undefined) ?? 0).toBeLessThan(bonusBefore);

    const ids = await reportSourceIds();
    expect(ids).toContain("schedules-2026-07");
    // 형제(6/30)의 달이 빠지면 전월 이월·바우처 잔여가 옛 값으로 캐시된 채 남는다.
    expect(ids).toContain("schedules-2026-06");
  });
});

describe("DELETE 입구 — 오류 코드", () => {
  // 공용 파서로 옮기기 전에 코드를 고정했다. 잘못된 id도 `invalid-schedule-batch-size`로 나가던 것은
  // 대장이 부정확하다고 짚어(A3-042) 옮기면서 `invalid-schedule-ids`로 바꿨다 — 둘 다 400이고 화면 문구는 같다.
  it("빈 목록·상한 초과는 배치 크기, 문자열 아님·잘못된 id는 id 오류", async () => {
    const tooMany = Array.from({ length: 151 }, (_, index) => `id${index}`);
    const cases: Array<[unknown[], string]> = [
      [[], "invalid-schedule-batch-size"],
      [tooMany, "invalid-schedule-batch-size"],
      [["a", 1], "invalid-schedule-ids"],
      [["a/b"], "invalid-schedule-ids"],
      [["__x__"], "invalid-schedule-ids"],
    ];
    for (const [ids, error] of cases) {
      const r = await del(ids as string[]);
      expect({ ids: ids.length, status: r.status, body: r.body }).toEqual({ ids: ids.length, status: 400, body: { error } });
    }
    const missing = await DELETE(req({}));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "invalid-schedule-batch-size" });
  });

  it("없는 근무는 schedule-not-found(400)", async () => {
    expect(await del(["nope"])).toEqual({ status: 400, body: { error: "schedule-not-found" } });
  });
});

describe("같은 id 두 번 — 400 invalid-schedule-ids (A3-042)", () => {
  // 예전에는 둘 다 200이었다: 삭제는 한 문서에 schedule.delete 감사가 2건 남고 쓰기 수를 두 번 셌으며,
  // 저장은 schedule.update 감사 2건에 마지막 항목이 말없이 이겼다. 화면은 같은 id를 두 번 보내지 않는다.
  const base = { date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", note: "" };

  it("삭제 — 아무것도 지우지 않고 감사도 남기지 않는다", async () => {
    await post([{ ...base, startTime: "09:00", endTime: "10:00" }]);
    const [row] = await listSchedules();

    expect(await del([row.id, row.id])).toEqual({ status: 400, body: { error: "invalid-schedule-ids" } });
    expect(await listSchedules()).toHaveLength(1);
    expect(await countAudit("schedule.delete")).toBe(0);
  });

  it("저장 — 같은 근무를 두 번 고치는 요청은 아무것도 바꾸지 않는다", async () => {
    await post([{ ...base, startTime: "09:00", endTime: "10:00" }]);
    const [row] = await listSchedules();

    const r = await post([
      { ...base, id: row.id, startTime: "11:00", endTime: "12:00" },
      { ...base, id: row.id, startTime: "13:00", endTime: "14:00" },
    ]);
    expect(r).toEqual({ status: 400, body: { error: "invalid-schedule-ids" } });
    expect((await listSchedules())[0]).toMatchObject({ startTime: "09:00", endTime: "10:00" });
    expect(await countAudit("schedule.update")).toBe(0);
  });
});

/**
 * 요청 하나가 근무 트랜잭션에서 실제로 낸 쓰기(set·update·delete·create) 수.
 * 레이트리밋 버킷은 앞선 별도 트랜잭션이라 뺀다. 테스트는 한 번에 한 요청이라 재시도가 없다.
 */
async function countTransactionWrites(run: () => Promise<unknown>): Promise<number> {
  let writes = 0;
  const methods = ["set", "update", "delete", "create"] as const;
  const spies = methods.map((method) => {
    const original = Transaction.prototype[method] as (...args: unknown[]) => unknown;
    return vi.spyOn(Transaction.prototype, method).mockImplementation(function (this: Transaction, ...args: unknown[]) {
      const ref = args[0] as { path?: string } | undefined;
      if (!ref?.path?.startsWith("scheduleMutationRateLimits/")) writes += 1;
      return original.apply(this, args);
    } as never);
  });
  try {
    await run();
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
  return writes;
}

describe("락 경합 — SDK 재시도를 넘긴 ABORTED (A3-024)", () => {
  it("원문 500이 아니라 schedule-busy(409)로 돌려준다", async () => {
    const database = db();
    const original = database.runTransaction.bind(database);
    const aborted = Object.assign(new Error("10 ABORTED: Too much contention on these documents. Please try again."), { code: 10 });
    // 첫 트랜잭션은 레이트리밋 버킷, 두 번째가 근무 저장이다.
    const spy = vi.spyOn(database, "runTransaction")
      .mockImplementationOnce(original as never)
      .mockImplementationOnce(async () => { throw aborted; });
    try {
      const r = await post([{
        date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "10:00", note: "",
      }]);
      expect(r).toEqual({ status: 409, body: { error: "schedule-busy" } });
    } finally {
      spy.mockRestore();
    }
  });
});

// 독립 읽기를 함께 보내도(3-4 3-c · P14) 락 읽기가 끝난 **뒤에** 검증 조회가 나가야 같은 날짜를 만지는 저장이 줄을 선다 — 함께 보내면
// 조회가 먼저 처리되고 그사이 다른 저장이 커밋한 뒤 락을 읽는 틈이 생겨 겹치는 두 근무가 모두 저장될 수 있다.
// ⚠️ 에뮬레이터는 이 틈을 드러내지 않는다 — 락을 검증 조회와 함께 보내도, 락을 아예 빼도 이 테스트는 통과했다(2026-11-19 확인, 트랜잭션을
// 사실상 차례로 처리한다). 그래서 이 테스트는 **결과**(날짜마다 하나, 진 쪽 409)만 고정하고, "락 → 검증 조회" 순서는 가짜 DB의 왕복 기록
// (`schedules.mutationTrace.test.ts`의 `expectValidationAfterLocks`)이 고정한다.
describe("동시 저장 — 겹치는 두 근무는 하나만 남는다 (락 → 검증 조회, 3-4 3-c)", () => {
  it("같은 인력·겹치는 시간·다른 대상자 두 요청을 날짜 4개에서 함께 보내면 날짜마다 많아야 하나 — 나머지는 409", async () => {
    const dates = ["2026-06-02", "2026-06-03", "2026-06-04", "2026-06-05"];
    const results = await Promise.all(dates.flatMap((date) => [
      post([{ date, clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "11:00", note: "" }]),
      post([{ date, clientId: "c2", service: "활동지원", workerId: "w1", startTime: "10:00", endTime: "12:00", note: "" }]),
    ]));

    const stored = await listSchedules();
    for (const date of dates) expect(stored.filter((schedule) => schedule.date === date).length, date).toBeLessThanOrEqual(1);
    expect(results.filter((result) => result.status === 200)).toHaveLength(stored.length);
    expect(stored.length).toBeGreaterThan(0);
    // 진 쪽은 겹침(앞 저장을 보고) 또는 경합 소진(schedule-busy) — 둘 다 409, 사용자가 다시 시도한다.
    for (const result of results.filter((entry) => entry.status !== 200)) {
      expect(["schedule-overlap", "schedule-busy"]).toContain(result.body.error);
      expect(result.status).toBe(409);
    }
  });
});

describe("커밋 전 쓰기 수 = 실제 쓰기 수 (A3-022)", () => {
  // 넘기 전에 409로 돌려주려고 미리 센다. 덜 세면 Firestore가 커밋 자체를 거부해 500이 되고,
  // 더 세면 실제로는 들어가는 배치를 409로 거부한다(한 달 31일 150건 → 실제 452인데 482로 세던 것).
  it("저장 — 다른 달의 형제(7/1 저장의 6/30 형제)까지 조직 월 게이트를 센다", async () => {
    await seedClient("split-c", { assignedStaffIds: ["w1", "staff-1"], splitBonusAtMidnight: true });
    await post([{
      date: "2026-06-30", clientId: "split-c", service: "자부담",
      workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true,
    }]);
    await seedHoliday("2026-07-01");
    shared.writeCounts = [];

    const writes = await countTransactionWrites(() => post([{
      date: "2026-07-01", clientId: "split-c", service: "활동지원",
      workerId: "w1", startTime: "09:00", endTime: "17:00", note: "",
    }]));

    // 형제(6/30)가 실제로 갱신됐는지 — 이 조건이 깨지면 테스트가 아무것도 보지 않는다.
    expect(await countAudit("schedule.update")).toBe(1);
    expect(shared.writeCounts).toEqual([writes]);
  });

  it("저장 — 같은 달 여러 날짜는 조직 월 게이트 1건이다", async () => {
    const writes = await countTransactionWrites(() => post([
      { date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "10:00", note: "" },
      { date: "2026-06-02", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "10:00", note: "" },
      { date: "2026-06-03", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "10:00", note: "" },
    ]));
    expect(shared.writeCounts).toEqual([writes]);
  });

  it("삭제 — 형제의 달까지 센다(종전 그대로)", async () => {
    await seedClient("split-c", { assignedStaffIds: ["w1", "staff-1"], splitBonusAtMidnight: true });
    await seedHoliday("2026-07-01");
    await post([
      { date: "2026-06-30", clientId: "split-c", service: "자부담",
        workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true },
      { date: "2026-07-01", clientId: "split-c", service: "활동지원",
        workerId: "w1", startTime: "09:00", endTime: "17:00", note: "" },
      { date: "2026-07-02", clientId: "c1", service: "활동지원",
        workerId: "w1", startTime: "09:00", endTime: "10:00", note: "" },
    ]);
    const rows = await listSchedules();
    shared.writeCounts = [];

    const writes = await countTransactionWrites(() => del(
      rows.filter((row) => row.date !== "2026-06-30").map((row) => row.id),
    ));

    expect(await countAudit("schedule.update")).toBe(1);
    expect(shared.writeCounts).toEqual([writes]);
  });
});

describe("삭제 경로의 형제 조회 범위 — 저장 경로와 같아야 한다", () => {
  // 삭제는 남은 형제의 가산을 **다시 계산해 저장**한다. 그 계산이 불완전한 집합에서
  // 나오면 형제 문서에 부풀린 가산이 그대로 기록되고, 감사 로그에는 정상적인
  // schedule.update로 남아 아무도 눈치채지 못한다(급여·자부담 명세서에 그대로 반영된다).
  //
  // 저장 경로가 ±2일을 읽는 이유를 코드가 직접 적어두고 있다: 자정 분할 근무는 시작일과
  // 익일 두 그룹에 걸치므로, D+1에서 시작한 형제가 만드는 그룹(D+2)까지 구성원이
  // 빠짐없이 읽혀야 한다. 삭제 경로만 ±1이면 그 D+2 구성원이 빠진다.
  it("D+1에서 시작한 자정 분할 형제의 D+2 그룹 구성원까지 읽는다", async () => {
    await seedClient("split-c", { assignedStaffIds: ["w1", "staff-1"], splitBonusAtMidnight: true });
    await seedHoliday("2026-06-12"); // D+2가 공휴일 — 활동지원이 캡을 가득 채운다

    await post([
      // D: 삭제할 근무. 자정 분할이라 그룹 W|06-10 · W|06-11에 걸친다.
      { date: "2026-06-10", clientId: "split-c", service: "활동지원",
        workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true },
      // D+1: 형제. 그룹 W|06-11 · W|06-12에 걸친다 → 삭제 재배분의 대상이 된다.
      { date: "2026-06-11", clientId: "split-c", service: "자부담",
        workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true },
      // D+2: 형제의 D+2 그룹을 함께 쓰는 근무. 활동지원이 우선이라 캡 4h를 다 가져간다.
      { date: "2026-06-12", clientId: "split-c", service: "활동지원",
        workerId: "w1", startTime: "08:00", endTime: "16:00", note: "" },
    ]);

    const seeded = await listSchedules();
    const sibling = seeded.find((s) => s.date === "2026-06-11")!;
    const competitor = seeded.find((s) => s.date === "2026-06-12")!;
    const target = seeded.find((s) => s.date === "2026-06-10")!;
    // 저장 경로는 ±2를 읽으므로 처음부터 맞게 계산된다:
    // 형제는 06-11 구간 1h만 인정되고 06-12 구간은 활동지원에 밀려 0h다.
    expect(sibling.bonusHours).toBe(1);
    expect(competitor.bonusHours).toBe(4);

    await del([target.id]);

    const after = await listSchedules();
    const siblingAfter = after.find((s) => s.id === sibling.id)!;
    const competitorAfter = after.find((s) => s.id === competitor.id)!;
    // 삭제된 근무는 06-12 그룹에 속하지 않으므로 형제의 가산은 그대로여야 한다.
    // ±1만 읽으면 06-12의 활동지원이 안 보여 형제가 캡을 독차지한 3h를 더 받는다.
    expect(siblingAfter.bonusHours).toBe(1);
    expect(competitorAfter.bonusHours).toBe(4);
  });
});

describe("저장 경로도 같은 결함이 있었다 — 계산 입력 ≠ 기록 대상", () => {
  // 형제는 자기 그룹(1~2개)의 구성원에만 의존한다. 그래서 "기록할 대상"은 관여 그룹에
  // 걸친 근무로 충분하지만, **계산 입력**에는 그 형제가 속한 다른 그룹의 구성원까지
  // 들어가야 한다. 두 집합이 같으면 형제가 그 그룹의 캡을 독차지한 값으로 저장된다.
  it("전날 시작한 형제의 이전 그룹 구성원까지 계산에 넣는다", async () => {
    await seedClient("split-c", { assignedStaffIds: ["w1", "staff-1"], splitBonusAtMidnight: true });
    await seedHoliday("2026-06-11"); // D−1이 공휴일 — 두 근무가 같은 그룹에서 캡을 다툰다

    // D−2: 06-11 그룹의 구성원(자정 넘김 00:00~06:00 구간). 활동지원이라 우선 배분된다.
    await post([{
      date: "2026-06-10", clientId: "split-c", service: "활동지원",
      workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true,
    }]);
    // D−1: 형제. 그룹 W|06-11 · W|06-12에 걸친다.
    await post([{
      date: "2026-06-11", clientId: "split-c", service: "자부담",
      workerId: "w1", startTime: "18:00", endTime: "06:00", note: "", isOvernightEnd: true,
    }]);

    const sibling = (await listSchedules()).find((s) => s.date === "2026-06-11")!;
    const bonusBefore = sibling.bonusHours as number;

    // D: 새 근무 저장 → 그룹 W|06-12가 관여 그룹이 되어 형제가 재배분 대상이 된다.
    // 형제의 **06-11 그룹**은 이 저장과 무관하므로 그 몫이 늘어나서는 안 된다.
    await post([{
      date: "2026-06-12", clientId: "split-c", service: "활동지원",
      workerId: "w1", startTime: "09:00", endTime: "12:00", note: "",
    }]);

    const after = (await listSchedules()).find((s) => s.id === sibling.id)!;
    expect(after.bonusHours).toBeLessThanOrEqual(bonusBefore + 1e-9);
  });
});

/**
 * 현황 이월 요약을 **다 받을 때까지** 부른다. 한 요청은 재계산을 예산만큼만 하고 나머지 달을 미루므로(A3-004)
 * 달력처럼 `pendingMonths`가 빌 때까지 다시 부른다.
 */
async function monthlyUsageEntries() {
  for (let call = 0; call < 13; call += 1) {
    const { entries, pendingMonths } = await getOrComputeMonthlyUsage(db(), 2026, false);
    if (pendingMonths.length === 0) return entries;
  }
  throw new Error("monthly usage did not converge");
}

/**
 * 창 전체를 강제로 다시 계산한 결과. 강제 재계산도 요청당 상한만큼(가장 오래전에 계산한 달부터)이라
 * 창 길이를 다 덮을 만큼 거듭 부른다 — 그 사이 모든 달이 한 번씩 새로 계산되고, 마지막 응답은 그 결과로만 이뤄진다.
 */
async function monthlyUsageFullyRecomputed() {
  let last = await getOrComputeMonthlyUsage(db(), 2026, true);
  const calls = Math.ceil(monthlyUsageWindow(2026).length / MAX_FULL_RECOMPUTES_PER_REQUEST);
  for (let call = 1; call < calls; call += 1) last = await getOrComputeMonthlyUsage(db(), 2026, true);
  expect(last.pendingMonths).toEqual([]);
  return last.entries;
}

describe("월 사용량 캐시 게이트 — 월말 야간 근무의 다음 달 몫", () => {
  // monthlyUsage는 한 달을 계산할 때 **전월 말일부터** 읽는다(자정 넘김 근무가 이 달
  // 몫을 만들기 때문). 그런데 게이트가 자기 달 하나뿐이면, 3/31 야간 근무를 저장해도
  // schedules-2026-03만 올라가고 4월 캐시는 유효한 것으로 판정된다 →
  // **그 근무의 4월 몫이 빠진 사용량**이 계속 나온다. 이월과 활동지원 잔여가 적게 잡힌다.
  it("전월 말일 야간 근무를 저장하면 다음 달 사용량 캐시가 무효화된다", async () => {
    const aprilHours = async () => {
      const entries = await monthlyUsageEntries();
      return entries
        .filter((entry) => entry.month === "2026-04" && entry.clientId === "c1")
        .reduce((sum, entry) => sum + entry.hours, 0);
    };

    // ① 먼저 읽어 4월 캐시를 "비어 있음"으로 채운다.
    expect(await aprilHours()).toBe(0);

    // ② 3/31 22:00 ~ 4/1 06:00 저장 — 4월 몫 6시간이 생긴다.
    await post([{
      date: "2026-03-31", clientId: "c1", service: "활동지원",
      workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true,
    }]);

    // ③ 다시 읽으면 4월 몫이 보여야 한다.
    expect(await aprilHours()).toBeCloseTo(6, 6);
  });
});

describe("현황 이월 캐시 — 바뀐 대상자만 다시 계산 (증분 = 전체)", () => {
  // 조직 월 게이트는 근무 1건만 저장돼도 올라간다. 예전에는 그때마다 그 달 근무 전체(≈6,000건)를
  // 다시 읽었다. 지금은 게이트의 대상자 맵을 비교해 바뀐 대상자만 다시 읽는다 — 그 결과가
  // 전체 재계산과 **같아야** 한다. 대상자 이동(수정 전 문서의 대상자), 형제 가산 재배분,
  // 전월 말일 야간 근무의 이 달 몫, 삭제를 차례로 넣어 매번 비교한다.
  async function usageCacheOf(month: string): Promise<Record<string, unknown> | undefined> {
    return (await db().collection("reportCaches").doc(`monthlyUsage-${month}`).get()).data();
  }

  async function expectIncrementalEqualsFull(month: string, changedClients: number) {
    const incremental = await monthlyUsageEntries();
    expect((await usageCacheOf(month))?.recompute).toEqual({ mode: "clients", clients: changedClients });
    const full = await monthlyUsageFullyRecomputed();
    expect(incremental).toEqual(full);
  }

  it("대상자 이동·형제 재배분·월말 야간·삭제 뒤에도 전체 재계산과 같다", async () => {
    await seedClient("sib-c");
    await seedHoliday("2026-06-05");
    await post([
      { date: "2026-06-03", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" },
      { date: "2026-06-04", clientId: "c2", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "13:30", note: "" },
      { date: "2026-06-05", clientId: "sib-c", service: "자부담", workerId: "w1", startTime: "09:00", endTime: "17:00", note: "" },
    ]);

    // ① 처음 읽기는 전체 계산이고, 게이트 상태를 함께 저장한다.
    await monthlyUsageEntries();
    const primed = await usageCacheOf("2026-06");
    expect(primed?.recompute).toEqual({ mode: "full" });
    expect(primed?.gates).toMatchObject({ "schedules-2026-06": { untracked: 0, clients: { c1: 1, c2: 1, "sib-c": 1 } } });

    // ② c1 근무를 c2로 옮긴다 — 수정 전 문서의 대상자(c1)도 바뀐 것이다.
    const c1Shift = (await listSchedules()).find((schedule) => schedule.clientId === "c1")!;
    await post([{ id: c1Shift.id, date: "2026-06-03", clientId: "c2", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    await expectIncrementalEqualsFull("2026-06", 2);

    // ③ 같은 근무자·공휴일에 활동지원(c1)을 넣으면 sib-c 자부담의 가산이 줄어든다(형제 재배분).
    await post([{ date: "2026-06-05", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "18:00", endTime: "22:00", note: "" }]);
    await expectIncrementalEqualsFull("2026-06", 2);

    // ④ 5/31 22:00 ~ 6/1 06:00 — 5월 게이트만 오르지만 6월 몫이 생긴다(6월 캐시는 5월 게이트도 본다).
    const juneHoursOfC2 = async () => (await monthlyUsageEntries())
      .filter((entry) => entry.month === "2026-06" && entry.clientId === "c2")
      .reduce((sum, entry) => sum + entry.hours, 0);
    const beforeOvernight = await juneHoursOfC2();
    await post([{ date: "2026-05-31", clientId: "c2", service: "활동지원", workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true }]);
    await expectIncrementalEqualsFull("2026-06", 1);
    expect(await juneHoursOfC2()).toBeCloseTo(beforeOvernight + 6, 6);

    // ⑤ 삭제 — 남은 형제의 가산이 복원되므로 sib-c도 함께 바뀐다.
    const c1Holiday = (await listSchedules()).find((schedule) => schedule.clientId === "c1")!;
    await del([c1Holiday.id]);
    await expectIncrementalEqualsFull("2026-06", 2);
  });

  it("대상자를 모르는 변경(옛 코드의 저장·스크립트)이 끼면 전체를 다시 계산한다", async () => {
    await post([{ date: "2026-06-03", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    await monthlyUsageEntries();

    // 대상자 맵 없이 version만 올라간 상태(배포 전환 중 옛 인스턴스의 저장과 같다).
    await db().collection("reportSources").doc("schedules-2026-06").set({ version: FieldValue.increment(1) }, { merge: true });

    await monthlyUsageEntries();
    expect((await usageCacheOf("2026-06"))?.recompute).toEqual({ mode: "full" });
  });
});

describe("대상자 축 캐시 게이트와 라이브 신호", () => {
  it("저장한 대상자만 버전·신호를 올린다 — 남의 저장이 내 캐시를 깨면 상시 콜드가 된다", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);

    expect(await reportSourceIds()).toContain("schedulesClient-c1-2026-06");
    expect(await reportSourceIds()).not.toContain("schedulesClient-c2-2026-06");
    expect(await scheduleVersionOf("c1")).toBe(1);
    expect(await scheduleVersionOf("c2")).toBeUndefined();

    // 같은 대상자를 한 번 더 저장하면 신호가 또 올라 구독자가 재요청한다.
    await post([{ date: "2026-06-02", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    expect(await scheduleVersionOf("c1")).toBe(2);
    // 다른 달 저장은 그 달 게이트만 만든다 — 6월 캐시는 살아 있어야 한다.
    expect(await reportSourceIds()).toContain("schedulesClient-c1-2026-06");
  });

  it("신호에 근무 시작일의 월별 카운터를 싣는다 — 브라우저가 보고 있는 달만 다시 받게", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    expect(await signalOf("c1")).toMatchObject({ version: 1, trackedVersion: 1, months: { "2026-06": 1 } });

    // 다른 달 저장은 그 달 카운터만 올린다 — 6월을 보는 화면은 요청하지 않는다.
    await post([{ date: "2026-07-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    expect(await signalOf("c1")).toMatchObject({ version: 2, trackedVersion: 2, months: { "2026-06": 1, "2026-07": 1 } });

    // 6월 근무를 7월로 옮기면 두 달 모두 바뀐 것이다(수정 전 문서의 달 포함).
    const june = (await listSchedules()).find((schedule) => schedule.date === "2026-06-01")!;
    await post([{ id: june.id, date: "2026-07-02", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    expect(await signalOf("c1")).toMatchObject({ version: 3, trackedVersion: 3, months: { "2026-06": 2, "2026-07": 2 } });

    // 삭제도 그 달을 올린다.
    const [july] = (await listSchedules()).filter((schedule) => schedule.date === "2026-07-01");
    await del([july.id]);
    expect(await signalOf("c1")).toMatchObject({ version: 4, trackedVersion: 4, months: { "2026-06": 2, "2026-07": 3 } });
  });

  it("삭제도 그 대상자의 버전·신호를 올린다", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const [created] = await listSchedules();
    await db().collection("reportSources").doc("schedulesClient-c1-2026-06").delete();

    await del([created.id]);

    expect(await reportSourceIds()).toContain("schedulesClient-c1-2026-06");
    expect(await scheduleVersionOf("c1")).toBe(2);
  });

  it("가산 재배분으로 바뀐 형제의 대상자도 신호를 받는다", async () => {
    // 재배분은 저장 항목이 아닌 문서를 고친다 — 그 대상자를 빼면 화면이 옛 가산을 계속 그린다.
    await seedClient("sib-c", { assignedStaffIds: ["w1", "staff-1"] });
    await post([{ date: "2026-06-05", clientId: "sib-c", service: "자부담", workerId: "w1", startTime: "09:00", endTime: "17:00", note: "" }]);
    await seedHoliday("2026-06-05");
    const before = await scheduleVersionOf("sib-c");

    // 같은 근무자·같은 날에 활동지원(c1)을 넣으면 캡을 우선 가져가 sib-c의 가산이 줄어든다.
    await post([{ date: "2026-06-05", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "18:00", endTime: "22:00", note: "" }]);

    expect(await scheduleVersionOf("c1")).toBe(1);
    expect(await scheduleVersionOf("sib-c")).toBeGreaterThan(before!);
  });
});

describe("겸직(주거코치+지원인력) 교차 검사", () => {
  it("주휴·연차 마커는 근무 겹침으로 보지 않는다", async () => {
    // 마커는 시간 없는 하루 기록이라 00:00~00:00으로 저장된다.
    // 이를 겹침 슬롯으로 만들면 그 날 자정을 지나는 근무가 전부 거부된다.
    await seedCoachShift("leave-1", {
      coachId: "w1", date: "2026-06-12", startTime: "00:00", endTime: "00:00",
      dayType: "annualLeave",
    });

    const r = await post([{
      date: "2026-06-11", clientId: "c1", service: "활동지원",
      workerId: "w1", startTime: "22:00", endTime: "06:00", note: "", isOvernightEnd: true,
    }]);

    expect(r.body).toEqual({ success: true, affectedMonths: ["2026-06"], ids: [expect.any(String)] });
    expect(await listSchedules()).toHaveLength(1);
  });

  it("실제 주거코치 근무와 겹치면 여전히 거부한다", async () => {
    await seedCoachShift("work-1", {
      coachId: "w1", date: "2026-06-12", startTime: "20:00", endTime: "09:00",
      dayType: "work", isOvernightEnd: true,
    });

    const r = await post([{
      date: "2026-06-12", clientId: "c1", service: "활동지원",
      workerId: "w1", startTime: "21:00", endTime: "23:00", note: "",
    }]);

    expect(r.body.error).toBe("schedule-overlap");
    expect(await listSchedules()).toHaveLength(0);
  });
});
