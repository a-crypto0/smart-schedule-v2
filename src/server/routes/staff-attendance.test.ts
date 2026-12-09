// src/server/routes/staff-attendance.test.ts
// 직원 근태·연차 부여일수(A3-008) — 관리자 전용(역할 행렬은 `editRoutes.access.test.ts`). 근태 대상은 사회복지사·관리자 계정이고
// (겸직은 합집합) 직원 이름은 입력이 아니라 계정 문서에서 싣는다. 연차 부여일수는 **전 직원이 나눠 쓰는 문서 하나**라 그 직원의 키만
// 병합해야 한다. `days: null`은 그 키를 비운다(사용 중지 직원도 — 설계 D4-02 ③). 같은 직원·같은 날 중복과 퇴사(비활성) 직원 기록 정정은
// 대장 A3-030(미해결)이라 여기서 고정하지 않는다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { DELETE, POST, PUT } from "./staff-attendance";

function send(method: "POST" | "PUT" | "DELETE", body: unknown): Promise<Response> {
  const request = new NextRequest("https://example.test/api/staff-attendance", {
    method,
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { POST, PUT, DELETE }[method](request);
}

const record = (over: Record<string, unknown> = {}) => ({
  staffId: "s1", staffName: "가짜 이름", date: "2026-11-20", type: "annual", note: "  병원  ", ...over,
});

async function expectRejected(response: Response, status: number, code: string) {
  expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
  expect(fakeFirebase.writes).toEqual([]);
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  seedFakeUser("admin", ["admin"]);
  seedFakeUser("s1", ["staff"], { name: "김복지" });
  seedFakeUser("dual", ["admin", "worker"], { name: "겸직관리" });
  seedFakeUser("w1", ["worker"]);
  seedFakeUser("c1", ["coach"]);
  fakeFirebase.docs.set("staffAttendance/att1", { ...record({ staffName: "김복지", note: "" }), createdBy: "admin", createdAt: "2026-11-01T00:00:00.000Z" });
});

describe("POST /api/staff-attendance", () => {
  it("직원 이름은 계정 문서에서, 메모는 다듬어 — 감사 로그와 함께 쓴다", async () => {
    expect((await send("POST", { items: [record()] })).status).toBe(200);
    expect(fakeWritesTo("staffAttendance/")[0].data).toMatchObject({ staffId: "s1", staffName: "김복지", note: "병원", createdBy: "admin", updatedBy: "admin" });
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["staffAttendance.create"]);
  });

  it("관리자+지원인력 겸직도 근태 대상이다(역할 합집합)", async () => {
    expect((await send("POST", { items: [record({ staffId: "dual" })] })).status).toBe(200);
  });

  it("고치면 만든 사람·시각을 지킨다", async () => {
    expect((await send("POST", { items: [record({ id: "att1", type: "sick" })] })).status).toBe(200);
    expect(fakeFirebase.docs.get("staffAttendance/att1")).toMatchObject({ type: "sick", createdBy: "admin", createdAt: "2026-11-01T00:00:00.000Z" });
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["staffAttendance.update"]);
  });

  it.each([["지원인력만인 계정", "w1"], ["주거코치만인 계정", "c1"], ["없는 계정", "nobody"]])(
    "%s은 근태 대상이 아니다 — 400 invalid-staff", async (_label, staffId) => {
      await expectRejected(await send("POST", { items: [record(), record({ staffId })] }), 400, "invalid-staff");
    },
  );

  it("없는 근태를 고치면 404 staff-attendance-not-found", async () => {
    await expectRejected(await send("POST", { items: [record({ id: "att-none" })] }), 404, "staff-attendance-not-found");
  });

  it.each([
    ["모르는 근태 종류", { type: "vacation" }],
    ["날짜 형식", { date: "20261120" }],
    ["직원 id 형식", { staffId: "a/b" }],
    ["메모 누락", { note: undefined }],
  ])("%s — 400 invalid-staff-attendance-input", async (_label, over) => {
    await expectRejected(await send("POST", { items: [record(over)] }), 400, "invalid-staff-attendance-input");
  });
});

describe("PUT /api/staff-attendance — 연차 부여일수", () => {
  it("전 직원이 나눠 쓰는 문서에서 그 직원의 키만 병합한다 — 다른 직원의 부여일수를 지우지 않는다", async () => {
    fakeFirebase.docs.set("settings/staffLeaveEntitlements", { entitlements: { s2: 10, s3: 12 } });
    expect((await send("PUT", { staffId: "s1", days: 15 })).status).toBe(200);
    expect(fakeFirebase.docs.get("settings/staffLeaveEntitlements")).toEqual({ entitlements: { s1: 15, s2: 10, s3: 12 } });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({
      action: "settings.staffLeaveEntitlement.update", summary: { key: "staffLeaveEntitlement", staffId: "s1", days: 15 },
    });
  });

  it("근태 대상이 아닌 계정은 400 invalid-staff", async () => {
    await expectRejected(await send("PUT", { staffId: "w1", days: 15 }), 400, "invalid-staff");
  });

  // 비우기는 키를 만들지 않는다 — 사용 중지·역할을 잃은 직원의 남은 값을 지울 길이다(설계 D4-02 ③).
  it("days: null은 그 직원의 키만 지운다 — 사용 중지 직원도 되고 변경 이력에 '비움'을 남긴다", async () => {
    seedFakeUser("gone", ["staff"], { isActive: false });
    fakeFirebase.docs.set("settings/staffLeaveEntitlements", { entitlements: { gone: 15, s2: 10 } });
    expect((await send("PUT", { staffId: "gone", days: null })).status).toBe(200);
    expect(fakeFirebase.docs.get("settings/staffLeaveEntitlements")).toEqual({ entitlements: { s2: 10 } });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ summary: { key: "staffLeaveEntitlement", staffId: "gone", cleared: true } });
    expect(fakeWritesTo("auditLogs/")[0].data?.summary).not.toHaveProperty("days");
  });

  it("사용 중지 직원에게 부여일수를 넣지는 않는다 — 400 invalid-staff", async () => {
    seedFakeUser("gone", ["staff"], { isActive: false });
    await expectRejected(await send("PUT", { staffId: "gone", days: 15 }), 400, "invalid-staff");
  });

  it("없는 계정은 비우기도 400 invalid-staff — 문서를 바꾸지 않는다", async () => {
    await expectRejected(await send("PUT", { staffId: "ghost", days: null }), 400, "invalid-staff");
    expect(fakeWritesTo("settings/")).toEqual([]);
  });

  it.each([[-1], [367], ["15"]])("부여일수 %j는 400 invalid-staff-entitlement-input", async (days) => {
    await expectRejected(await send("PUT", { staffId: "s1", days }), 400, "invalid-staff-entitlement-input");
  });
});

describe("DELETE /api/staff-attendance", () => {
  it("지우고 지운 내용을 감사 로그에 남긴다", async () => {
    expect((await send("DELETE", { ids: ["att1"] })).status).toBe(200);
    expect(fakeFirebase.docs.has("staffAttendance/att1")).toBe(false);
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "staffAttendance.delete", resourceId: "att1" });
  });

  it("없는 근태가 섞이면 404이고 아무것도 지우지 않는다", async () => {
    await expectRejected(await send("DELETE", { ids: ["att1", "att-none"] }), 404, "staff-attendance-not-found");
  });

  it.each([[[]], [["a/b"]]])("id 목록 %j는 400 invalid-staff-attendance-batch", async (ids) => {
    await expectRejected(await send("DELETE", { ids }), 400, "invalid-staff-attendance-batch");
  });
});
