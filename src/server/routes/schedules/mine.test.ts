// src/server/routes/schedules/mine.test.ts
// 임시 비밀번호 계정이 화면 리다이렉트를 건너뛰고 API를 직접 불러도 막히는지 — 실제 인증 경계
// (`requireActiveUser`)를 그대로 쓰고 Admin SDK만 흉내 낸다(B5-005 수용 기준: mine 403).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  userDoc: vi.fn(),
  maintenance: vi.fn(),
  assigned: vi.fn(),
  workerMonth: vi.fn(),
}));

vi.mock("firebase-admin/app", () => ({ getApps: () => [{ options: {} }], initializeApp: vi.fn(), cert: vi.fn() }));
vi.mock("firebase-admin/auth", () => ({ getAuth: () => ({ verifyIdToken: mocks.verifyIdToken }) }));
vi.mock("@/server/firebase/firestore", () => ({
  getFirestore: () => ({
    collection: (name: string) => ({
      doc: () => ({ get: name === "users" ? mocks.userDoc : mocks.maintenance }),
      where: () => ({ get: mocks.assigned }),
    }),
  }),
}));
vi.mock("@/server/cache/reportCache", () => ({ getOrComputeWorkerMonthSchedules: mocks.workerMonth }));

import { GET } from "./mine";

function request(): NextRequest {
  return new NextRequest("https://example.test/api/schedules/mine?year=2026&month=11", {
    headers: { Authorization: "Bearer token" },
  });
}

describe("GET /api/schedules/mine — 임시 비밀번호 계정", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.verifyIdToken.mockResolvedValue({ uid: "w1", auth_time: 1 });
    mocks.maintenance.mockResolvedValue({ data: () => undefined });
    mocks.workerMonth.mockResolvedValue([]);
    mocks.assigned.mockResolvedValue({ docs: [] });
  });

  it("mustChangePassword면 403 must-change-password이고 근무를 읽지 않는다", async () => {
    mocks.userDoc.mockResolvedValue({ data: () => ({ name: "인력", roles: ["worker"], isActive: true, mustChangePassword: true }) });
    const response = await GET(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "must-change-password" });
    expect(mocks.workerMonth).not.toHaveBeenCalled();
  });

  it("비밀번호를 바꾼 뒤에는 그대로 200", async () => {
    mocks.userDoc.mockResolvedValue({ data: () => ({ name: "인력", roles: ["worker"], isActive: true, mustChangePassword: false }) });
    expect((await GET(request())).status).toBe(200);
    expect(mocks.workerMonth).toHaveBeenCalledTimes(1);
  });
});
