// src/server/routes/schedules/mine.test.ts
// 지원인력 본인 월 근무 — 실제 인증 경계(`requireActiveUser`)를 그대로 쓰고 Admin SDK만 흉내 낸다.
//  - 임시 비밀번호 계정이 화면 리다이렉트를 건너뛰고 API를 직접 불러도 막힌다(B5-005 수용 기준: mine 403).
//  - 응답은 토큰 uid의 본인 근무이면서 **지금 담당인 활성** 대상자의 것만(A3-006 · B5-012) — rules의 worker 읽기 분기와
//    같은 범위이고, 관리자·사회복지사에게는 rules가 이미 여는 범위의 부분집합이다.
//    담당 대상자는 가짜 쿼리가 실제로 조건(`array-contains`·`==`)을 적용해 고른다.
//  - rules에 `schedules` 읽기 분기가 없는 주거코치 전용 계정은 담당이 남아 있어도 빈 목록이고 아무것도 읽지 않는다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Schedule } from "@/types";

type Filter = [field: string, op: string, value: unknown];

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  userDoc: vi.fn(),
  maintenance: vi.fn(),
  workerMonth: vi.fn(),
  /** `clients/{id}` 원본 — 담당 쿼리가 조건을 적용해 고른다. */
  clients: new Map<string, Record<string, unknown>>(),
  clientQueries: [] as Filter[][],
}));

function matches(data: Record<string, unknown>, [field, op, value]: Filter): boolean {
  const actual = data[field];
  if (op === "array-contains") return Array.isArray(actual) && actual.includes(value);
  if (op === "==") return actual === value;
  throw new Error(`가짜 쿼리가 모르는 연산자: ${op}`);
}

vi.mock("firebase-admin/app", () => ({ getApps: () => [{ options: {} }], initializeApp: vi.fn(), cert: vi.fn() }));
vi.mock("firebase-admin/auth", () => ({ getAuth: () => ({ verifyIdToken: mocks.verifyIdToken }) }));
vi.mock("@/server/firebase/firestore", () => ({
  getFirestore: () => ({
    collection: (name: string) => {
      const query = (filters: Filter[]) => ({
        where: (field: string, op: string, value: unknown) => query([...filters, [field, op, value]]),
        get: async () => {
          if (name !== "clients") throw new Error(`가짜: ${name} 쿼리는 없다`);
          mocks.clientQueries.push(filters);
          const docs = [...mocks.clients].filter(([, data]) => filters.every((filter) => matches(data, filter)));
          return { docs: docs.map(([id, data]) => ({ id, data: () => data })) };
        },
      });
      return {
        doc: () => ({ get: name === "users" ? mocks.userDoc : mocks.maintenance }),
        where: (field: string, op: string, value: unknown) => query([[field, op, value]]),
      };
    },
  }),
}));
vi.mock("@/server/cache/reportCache", () => ({ getOrComputeWorkerMonthSchedules: mocks.workerMonth }));

import { GET } from "./mine";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";

function request(query = "year=2026&month=11"): NextRequest {
  return new NextRequest(`https://example.test/api/schedules/mine?${query}`, {
    headers: { Authorization: "Bearer token" },
  });
}

function shift(id: string, clientId: string): Schedule {
  return {
    id, date: "2026-11-03", clientId, clientName: `이름-${clientId}`, service: "활동지원",
    workerId: "w1", workerName: "인력", startTime: "09:00", endTime: "12:00", hours: 3,
    note: "열쇠는 경비실", createdBy: "staff1", updatedBy: "staff1", createdAt: "", updatedAt: "",
  };
}

const ACTIVE_WORKER = { name: "인력", roles: ["worker"], isActive: true };

describe("GET /api/schedules/mine", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    invalidateMaintenanceFlagCache();
    mocks.clients.clear();
    mocks.clientQueries.length = 0;
    mocks.verifyIdToken.mockResolvedValue({ uid: "w1", auth_time: 1 });
    mocks.maintenance.mockResolvedValue({ data: () => undefined });
    mocks.userDoc.mockResolvedValue({ data: () => ACTIVE_WORKER });
    mocks.workerMonth.mockResolvedValue([]);
  });

  describe("임시 비밀번호 계정", () => {
    it("mustChangePassword면 403 must-change-password이고 근무를 읽지 않는다", async () => {
      mocks.userDoc.mockResolvedValue({ data: () => ({ ...ACTIVE_WORKER, mustChangePassword: true }) });
      const response = await GET(request());
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "must-change-password" });
      expect(mocks.workerMonth).not.toHaveBeenCalled();
    });

    it("비밀번호를 바꾼 뒤에는 그대로 200", async () => {
      mocks.userDoc.mockResolvedValue({ data: () => ({ ...ACTIVE_WORKER, mustChangePassword: false }) });
      expect((await GET(request())).status).toBe(200);
      expect(mocks.workerMonth).toHaveBeenCalledTimes(1);
    });
  });

  describe("응답 범위 — 본인 근무 ∩ 지금 담당인 활성 대상자(A3-006)", () => {
    beforeEach(() => {
      mocks.workerMonth.mockResolvedValue([shift("s-mine", "c-mine"), shift("s-moved", "c-moved"), shift("s-gone", "c-gone")]);
      mocks.clients.set("c-mine", { name: "담당", assignedStaffIds: ["staff1", "w1"], isActive: true });
      // 담당에서 빠진 대상자 — 캐시는 배정을 모르므로 본인 근무로 남아 있다.
      mocks.clients.set("c-moved", { name: "이관", assignedStaffIds: ["staff1", "w2"], isActive: true });
      // 지운(비활성) 대상자 — soft-delete는 assignedStaffIds를 지우지 않는다.
      mocks.clients.set("c-gone", { name: "퇴소", assignedStaffIds: ["staff1", "w1"], isActive: false });
    });

    it("담당에서 빠진 대상자의 근무는 본인 근무여도 돌려주지 않는다", async () => {
      const body = await (await GET(request())).json();
      expect(body.schedules.map((row: Schedule) => row.id)).not.toContain("s-moved");
    });

    it("지운(비활성) 대상자의 근무는 담당이 남아 있어도 돌려주지 않는다 — rules가 비활성 대상자를 admin에게만 연다(B5-012)", async () => {
      const response = await GET(request());
      expect(response.status).toBe(200);
      const body = await response.json();
      // 메모(열쇠 위치 같은 안내)까지 실린 원본이라, 새면 지운 대상자의 운영 기록이 그대로 나간다.
      expect(body).toEqual({ schedules: [shift("s-mine", "c-mine")] });
    });

    // 주거코치+지원인력 겸직이 지원인력 역할을 잃은 계정 — 서버에는 assignedStaffIds를 치우는 경로가 없어 담당이 남는다.
    it("주거코치 전용 계정은 담당·본인 근무가 남아 있어도 빈 목록이고 캐시·담당 조회를 하지 않는다 — rules가 schedules를 열지 않는다", async () => {
      mocks.userDoc.mockResolvedValue({ data: () => ({ ...ACTIVE_WORKER, roles: ["coach"] }) });
      const response = await GET(request());
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ schedules: [] });
      expect(mocks.workerMonth).not.toHaveBeenCalled();
      expect(mocks.clientQueries).toEqual([]);
    });

    // rules에 schedules 읽기 분기가 있는 역할(겸직은 합집합) — 같은 거르기로 본인 근무를 받는다.
    it.each([
      [["worker"]], [["coach", "worker"]], [["staff"]], [["staff", "worker"]], [["admin"]], [["admin", "worker"]],
    ])("%j는 본인 근무를 같은 범위로 받는다", async (roles) => {
      mocks.userDoc.mockResolvedValue({ data: () => ({ ...ACTIVE_WORKER, roles }) });
      const body = await (await GET(request())).json();
      expect(body).toEqual({ schedules: [shift("s-mine", "c-mine")] });
    });

    it("쿼리로 다른 인력을 지정해도 토큰의 본인 근무만 읽는다", async () => {
      await GET(request("year=2026&month=11&workerId=w2&uid=w2"));
      expect(mocks.workerMonth).toHaveBeenCalledWith(expect.anything(), "w1", 2026, 11, false);
      expect(mocks.clientQueries.every((filters) => filters.some(([field, op, value]) => field === "assignedStaffIds" && op === "array-contains" && value === "w1"))).toBe(true);
    });
  });
});
