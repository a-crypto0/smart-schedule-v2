// src/server/firebase/admin.test.ts
// 서버 인증 경계(`requireActiveUser`) — 임시 비밀번호 계정 차단, 민감 경로의 토큰 폐기 확인(B5-005).
//
// 화면은 `mustChangePassword`면 변경 화면으로 보내지만, API를 직접 부르면 임시 비밀번호 그대로
// 일할 수 있었다. 서버가 이미 읽은 사용자 문서로 막는다(추가 읽기 0).
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  userDoc: vi.fn(),
  maintenance: vi.fn(),
}));

vi.mock("firebase-admin/app", () => ({
  getApps: () => [{ options: {} }],
  initializeApp: vi.fn(),
  cert: vi.fn(),
}));
vi.mock("firebase-admin/auth", () => ({ getAuth: () => ({ verifyIdToken: mocks.verifyIdToken }) }));
vi.mock("@/server/firebase/firestore", () => ({
  getFirestore: () => ({
    collection: (name: string) => ({
      doc: () => ({ get: name === "users" ? mocks.userDoc : mocks.maintenance }),
    }),
  }),
}));

import { invalidateMaintenanceFlagCache, requireActiveUser, requireAdmin, requireScheduleEditor } from "./admin";

const ACTIVE_WORKER = { name: "김지원", role: "worker", roles: ["worker"], isActive: true };
const AUTH_TIME = 1_762_000_000;

function userSnap(data: Record<string, unknown> | undefined) {
  return { data: () => data };
}

describe("requireActiveUser", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.verifyIdToken.mockResolvedValue({ uid: "u1", auth_time: AUTH_TIME });
    mocks.maintenance.mockResolvedValue({ data: () => undefined });
  });

  it("활성 사용자의 역할·팀과 토큰의 auth_time을 돌려준다", async () => {
    mocks.userDoc.mockResolvedValue(userSnap({ ...ACTIVE_WORKER, teams: ["1팀"] }));
    await expect(requireActiveUser("Bearer t")).resolves.toEqual({
      uid: "u1", name: "김지원", role: "worker", roles: ["worker"], teams: ["1팀"], authTime: AUTH_TIME,
    });
  });

  it("임시 비밀번호를 아직 안 바꾼 계정은 must-change-password로 막는다", async () => {
    mocks.userDoc.mockResolvedValue(userSnap({ ...ACTIVE_WORKER, mustChangePassword: true }));
    await expect(requireActiveUser("Bearer t")).rejects.toThrow("must-change-password");
  });

  it("관리자·사회복지사도 예외가 아니다(관리자가 만든 계정은 모두 임시 비밀번호로 시작한다)", async () => {
    mocks.userDoc.mockResolvedValue(userSnap({ name: "관리", role: "admin", roles: ["admin"], isActive: true, mustChangePassword: true }));
    await expect(requireAdmin("Bearer t")).rejects.toThrow("must-change-password");
    await expect(requireScheduleEditor("Bearer t")).rejects.toThrow("must-change-password");
  });

  it("비밀번호 변경 경로만 allowMustChangePassword로 통과시킨다", async () => {
    mocks.userDoc.mockResolvedValue(userSnap({ ...ACTIVE_WORKER, mustChangePassword: true }));
    await expect(requireActiveUser("Bearer t", { allowMustChangePassword: true })).resolves.toMatchObject({ uid: "u1" });
  });

  it("mustChangePassword가 false·없음이면 그대로 통과한다(기존 계정)", async () => {
    mocks.userDoc.mockResolvedValue(userSnap({ ...ACTIVE_WORKER, mustChangePassword: false }));
    await expect(requireActiveUser("Bearer t")).resolves.toMatchObject({ uid: "u1" });
  });

  it("기본은 토큰 폐기를 묻지 않고, 민감 경로(checkRevoked)만 Auth 백엔드에 묻는다", async () => {
    mocks.userDoc.mockResolvedValue(userSnap(ACTIVE_WORKER));
    await requireActiveUser("Bearer t");
    expect(mocks.verifyIdToken).toHaveBeenLastCalledWith("t", false);

    await requireActiveUser("Bearer t", { checkRevoked: true });
    expect(mocks.verifyIdToken).toHaveBeenLastCalledWith("t", true);

    mocks.userDoc.mockResolvedValue(userSnap({ ...ACTIVE_WORKER, roles: ["admin"], role: "admin" }));
    await requireAdmin("Bearer t", { checkRevoked: true });
    expect(mocks.verifyIdToken).toHaveBeenLastCalledWith("t", true);
    await requireScheduleEditor("Bearer t", { checkRevoked: true });
    expect(mocks.verifyIdToken).toHaveBeenLastCalledWith("t", true);
  });

  it("폐기된 토큰(SDK 오류)은 원문 없이 invalid-token으로 정규화한다", async () => {
    mocks.verifyIdToken.mockRejectedValue(Object.assign(new Error("The Firebase ID token has been revoked."), {
      code: "auth/id-token-revoked",
    }));
    await expect(requireActiveUser("Bearer t", { checkRevoked: true })).rejects.toThrow(/^invalid-token$/);
    expect(mocks.userDoc).not.toHaveBeenCalled();
  });

  it("사용 중지된 Auth 계정(checkRevoked가 알아챈다)은 사용자 문서 비활성과 같은 active-user-required로 낸다", async () => {
    // 관리자가 계정을 끄면 사용자 문서 isActive와 Auth disabled가 함께 꺼진다. 일반 경로는 문서로 active-user-required를 내는데
    // 민감 경로만 invalid-token(만료)을 내면 화면이 "사용 중지" 대신 "만료"를 안내한다(사용자 결정 2026-11-18).
    mocks.verifyIdToken.mockRejectedValue(Object.assign(new Error("The user record is disabled."), { code: "auth/user-disabled" }));
    await expect(requireActiveUser("Bearer t", { checkRevoked: true })).rejects.toThrow(/^active-user-required$/);
    expect(mocks.userDoc).not.toHaveBeenCalled();
  });
});

describe("점검 표시 — 멈춘 `running`은 점검이 아니다(설계 D4-03)", () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  beforeEach(() => {
    vi.resetAllMocks();
    invalidateMaintenanceFlagCache();
    mocks.verifyIdToken.mockResolvedValue({ uid: "u1", auth_time: AUTH_TIME });
    mocks.userDoc.mockResolvedValue(userSnap(ACTIVE_WORKER));
  });

  it("진행이 갱신되고 있으면 503 maintenance-mode로 막는다", async () => {
    mocks.maintenance.mockResolvedValue({ data: () => ({ status: "running", updatedAt: minutesAgo(1) }) });
    await expect(requireActiveUser("Bearer t")).rejects.toThrow("maintenance-mode");
  });

  it("10분 넘게 갱신이 없거나 시각이 없는 `running`은 막지 않는다 — 끊긴 초기화 하나로 앱 전체가 멈추지 않게", async () => {
    mocks.maintenance.mockResolvedValue({ data: () => ({ status: "running", updatedAt: minutesAgo(11) }) });
    await expect(requireActiveUser("Bearer t")).resolves.toMatchObject({ uid: "u1" });

    invalidateMaintenanceFlagCache();
    mocks.maintenance.mockResolvedValue({ data: () => ({ status: "running" }) });
    await expect(requireActiveUser("Bearer t")).resolves.toMatchObject({ uid: "u1" });
  });

  it("실패·완료 표시는 점검이 아니다", async () => {
    mocks.maintenance.mockResolvedValue({ data: () => ({ status: "failed", updatedAt: minutesAgo(0) }) });
    await expect(requireActiveUser("Bearer t")).resolves.toMatchObject({ uid: "u1" });
  });
});
