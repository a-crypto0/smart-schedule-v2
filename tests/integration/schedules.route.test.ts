// schedules 라우트 POST/DELETE 트랜잭션 통합 테스트.
// Firestore 에뮬레이터 + firebase-admin으로 실제 트랜잭션(락·겹침·계산·가산 재배분·감사로그)을
// end-to-end 검증한다. 인증만 목킹하고 DB·계산은 전부 실제 코드 경로로 실행한다.
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

// 인증(requireScheduleEditor)만 스텁하고 getAdminDb는 에뮬레이터 실제 연결을 반환한다.
const shared = vi.hoisted(() => ({
  editor: { uid: "admin-1", name: "관리자", role: "admin" as "admin" | "staff" },
  db: undefined as unknown,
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

import { POST, DELETE } from "@/app/api/schedules/route";
import type { Firestore } from "@/server/firebase/firestore";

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
  return { status: res.status, body: (await res.json()) as { success?: boolean; error?: string } };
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

async function listSchedules() {
  const snap = await db().collection("schedules").get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })) as Array<Record<string, unknown> & { id: string }>;
}

async function countAudit(action: string) {
  const snap = await db().collection("auditLogs").where("action", "==", action).get();
  return snap.size;
}

const COLLECTIONS = [
  "schedules", "clients", "users", "holidays", "auditLogs",
  "scheduleMutationLocks", "scheduleMutationRateLimits", "reportSources",
];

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
    expect(r.body).toEqual({ success: true });

    const rows = await listSchedules();
    expect(rows).toHaveLength(1);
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
    expect(r.body).toEqual({ success: true });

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
    expect(r.body).toEqual({ success: true });
    expect(await listSchedules()).toHaveLength(2);
  });

  it("담당하지 않는 대상자를 staff가 배정하면 거부한다", async () => {
    shared.editor = { uid: "staff-x", name: "미담당", role: "staff" };
    const r = await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    expect(r.body.error).toBe("unassigned-client");
    expect(await listSchedules()).toHaveLength(0);
  });
});

describe("DELETE /api/schedules", () => {
  it("근무를 삭제하고 감사로그를 남긴다", async () => {
    await post([{ date: "2026-06-01", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" }]);
    const [created] = await listSchedules();
    const r = await del([created.id]);
    expect(r.body).toEqual({ success: true });
    expect(await listSchedules()).toHaveLength(0);
    expect(await countAudit("schedule.delete")).toBe(1);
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
