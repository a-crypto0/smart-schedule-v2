// src/features/settings/components/PatternList.names.test.tsx
// @vitest-environment jsdom
// 관리 › 패턴 목록의 인력 이름 — 패턴에 복사 저장된 이름이 아니라 인력 디렉터리의 현재 이름을 보인다(설계 D3-04).
// 디렉터리에 없는 인력(사용 중지)은 사본 그대로다. 규칙은 `src/domain/shared/personName.ts`.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Pattern, Worker } from "@/types";

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as AppUser;

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: ADMIN, isAdmin: () => true }) }));
vi.mock("@/services/pattern.service", () => ({
  subscribePatterns: (cb: (rows: Pattern[]) => void) => {
    cb([
      { id: "p1", clientId: "c1", clientName: "대상자", workerId: "w1", workerName: "김옛이름", dayOfWeek: [1], service: "활동지원",
        startTime: "09:00", endTime: "12:00", holidayPolicy: "include", isActive: true } as Pattern,
      { id: "p2", clientId: "c1", clientName: "대상자", workerId: "gone", workerName: "사용중지된분", dayOfWeek: [2], service: "활동지원",
        startTime: "13:00", endTime: "15:00", holidayPolicy: "include", isActive: true } as Pattern,
    ]);
    return () => {};
  },
  togglePatternActive: vi.fn(),
  savePattern: vi.fn(),
}));
vi.mock("@/services/client.service", () => ({
  subscribeClientsForUser: (_user: unknown, cb: (rows: Client[]) => void) => {
    cb([{ id: "c1", name: "대상자", isActive: true, assignedStaffIds: [], createdAt: "" } as Client]);
    return () => {};
  },
}));
vi.mock("@/services/worker-directory.service", () => ({
  subscribeWorkers: (cb: (rows: Worker[]) => void) => {
    cb([{ id: "w1", name: "김새이름", role: "worker", roles: ["worker"], isActive: true, createdAt: "" } as Worker]);
    return () => {};
  },
}));

import { PatternList } from "./PatternList";

describe("PatternList — 인력 이름은 현재 이름 먼저", () => {
  it("디렉터리의 현재 이름으로 보이고, 디렉터리에 없는 인력은 저장된 이름 그대로다", () => {
    render(<PatternList />);
    fireEvent.click(screen.getByRole("button", { name: /대상자/ }));
    expect(screen.getByText(/김새이름 · 09:00~12:00/)).toBeTruthy();
    expect(screen.queryByText(/김옛이름/)).toBeNull();
    expect(screen.getByText(/사용중지된분 · 13:00~15:00/)).toBeTruthy();
  });
});
