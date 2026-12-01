// src/features/settings/components/SettingsOverview.test.tsx
// @vitest-environment jsdom
// 관리 개요는 대상자·승인 대기의 **숫자만** 쓴다 — 목록을 구독하지 않는다(A6-052·A6-022).
// 예전에는 관리자 첫 화면에서 활성 대상자 전체(≈150건)와 승인 대기 문서 전부를 구독했다.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  subscribeClients: vi.fn(() => () => {}),
  countClients: vi.fn(async () => ({ active: 150, unassigned: 4 })),
  pendingSummary: vi.fn((cb: (summary: { count: number; preview: unknown[] }) => void) => {
    cb({ count: 2, preview: [] });
    return () => {};
  }),
}));

vi.mock("@/services/client.service", () => ({
  subscribeClients: mocks.subscribeClients,
  countClients: mocks.countClients,
}));
vi.mock("@/services/user.service", () => ({
  countUsers: async () => ({ total: 130, active: 120 }),
  subscribePendingApprovalSummary: mocks.pendingSummary,
}));
vi.mock("@/services/pattern.service", () => ({ countPatterns: async () => ({ total: 10, active: 8 }) }));
vi.mock("@/services/holiday.service", () => ({ subscribeHolidaysByYear: () => () => {} }));
vi.mock("@/services/unit-price.service", () => ({ subscribeUnitPricesByYear: () => () => {} }));
vi.mock("@/services/monthly-rate.service", () => ({ subscribeMonthlyRate: () => () => {} }));

import { SettingsOverview } from "./SettingsOverview";

describe("SettingsOverview — 숫자만 읽는다", () => {
  afterEach(cleanup);

  it("대상자 목록을 구독하지 않고 집계로 대상자 수·담당 없는 대상자 수를 보인다(A6-052)", async () => {
    render(<SettingsOverview onNavigate={() => {}} />);
    expect(await screen.findByText(/담당 인력이 없는 대상자가 4명/)).toBeTruthy();
    expect(screen.getByText("150")).toBeTruthy();
    expect(mocks.subscribeClients).not.toHaveBeenCalled();
    expect(mocks.countClients).toHaveBeenCalledTimes(1);
  });

  it("승인 대기는 인원 수만 받는다(A6-022)", async () => {
    render(<SettingsOverview onNavigate={() => {}} />);
    expect(await screen.findByText(/가입 승인 대기 2명/)).toBeTruthy();
    expect(mocks.pendingSummary).toHaveBeenCalled();
  });
});
