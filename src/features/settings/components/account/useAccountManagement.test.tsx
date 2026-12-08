// src/features/settings/components/account/useAccountManagement.test.tsx
// @vitest-environment jsdom
// 계정 화면의 대상자 구독은 '계정 수정' 창의 담당 대상자 체크 목록에만 쓴다 — 창을 열 때만 읽는다(A6-056).
// 예전에는 화면에 들어오기만 해도 활성 대상자 전체(≈150건)를 구독했다(읽기 예산 규칙 1).
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  subscribeClients: vi.fn(),
  unsubscribeClients: vi.fn(),
}));

vi.mock("@/services/user.service", () => ({ subscribeAllUsers: () => () => {} }));
vi.mock("@/services/client.service", () => ({ subscribeClients: mocks.subscribeClients }));
vi.mock("@/services/account.service", () => ({
  createAccount: vi.fn(),
  resetAccountPassword: vi.fn(),
  resolveSignupRequest: vi.fn(),
  toggleUserActive: vi.fn(),
  updateAccount: vi.fn(),
}));
vi.mock("react-hot-toast", () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { useAccountManagement } from "./useAccountManagement";

const account = (uid: string, roles: UserRole[]) =>
  ({ uid, loginId: uid, name: uid, role: roles[0], roles, isActive: true } as AppUser);
const CLIENTS = [{ id: "c1", name: "가", isActive: true, assignedStaffIds: ["w1"] }] as Client[];

describe("useAccountManagement — 대상자는 수정 창을 열 때만 구독 (A6-056)", () => {
  beforeEach(() => {
    mocks.subscribeClients.mockReset();
    mocks.unsubscribeClients.mockReset();
    mocks.subscribeClients.mockImplementation((cb: (clients: Client[]) => void) => {
      cb(CLIENTS);
      return mocks.unsubscribeClients;
    });
  });

  it("화면에 들어오기만 해서는 대상자를 읽지 않는다", () => {
    const { result } = renderHook(() => useAccountManagement());
    expect(mocks.subscribeClients).not.toHaveBeenCalled();
    expect(result.current.clients).toBeNull();
  });

  it("지원인력·사회복지사 수정 창을 열면 구독하고, 닫으면 끊고 비운다", () => {
    const { result } = renderHook(() => useAccountManagement());

    act(() => result.current.setEditTarget(account("w1", ["worker"])));
    expect(mocks.subscribeClients).toHaveBeenCalledTimes(1);
    expect(result.current.clients).toEqual(CLIENTS);

    act(() => result.current.setEditTarget(null));
    expect(mocks.unsubscribeClients).toHaveBeenCalledTimes(1);
    // 다음에 열 때 낡은 배정으로 체크를 초기화하지 않게 비운다.
    expect(result.current.clients).toBeNull();

    act(() => result.current.setEditTarget(account("s1", ["staff"])));
    expect(mocks.subscribeClients).toHaveBeenCalledTimes(2);
  });

  it("담당 대상자를 고르지 않는 계정(관리자·주거코치)의 수정 창은 대상자를 읽지 않는다", () => {
    const { result } = renderHook(() => useAccountManagement());
    act(() => result.current.setEditTarget(account("a1", ["admin"])));
    act(() => result.current.setEditTarget(null));
    act(() => result.current.setEditTarget(account("k1", ["coach"])));
    expect(mocks.subscribeClients).not.toHaveBeenCalled();
  });
});
