// @vitest-environment jsdom
// src/features/dashboard/components/PendingApprovalsCard.test.tsx
// 관리자 홈의 가입 승인 대기 카드 — 앞 3명 이름과 인원 수만 받아 그린다(A6-022).
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";

const mocks = vi.hoisted(() => ({
  summary: { count: 0, preview: [] as AppUser[] },
  subscribe: vi.fn(),
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { uid: "admin-1" }, isAdmin: () => true }),
}));
vi.mock("@/services/settings.service", () => ({
  subscribePendingApprovalSummary: (cb: (summary: typeof mocks.summary) => void) => {
    mocks.subscribe();
    cb(mocks.summary);
    return () => {};
  },
}));

import { PendingApprovalsCard } from "./PendingApprovalsCard";

const named = (name: string) => ({ uid: name, name } as AppUser);

describe("PendingApprovalsCard", () => {
  afterEach(cleanup);

  it("인원 수는 집계로 받은 값, 이름은 앞 3명 — 나머지는 '외 N명'", () => {
    mocks.summary = { count: 27, preview: [named("가"), named("나"), named("다")] };
    render(<PendingApprovalsCard />);
    expect(screen.getByText("가입 승인 대기 27명")).toBeTruthy();
    expect(screen.getByText(/가, 나, 다 외 24명/)).toBeTruthy();
  });

  it("대기가 없으면 아무것도 그리지 않는다", () => {
    mocks.summary = { count: 0, preview: [] };
    const { container } = render(<PendingApprovalsCard />);
    expect(container.textContent).toBe("");
    expect(mocks.subscribe).toHaveBeenCalled();
  });
});
