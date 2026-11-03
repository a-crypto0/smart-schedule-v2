// @vitest-environment jsdom
// src/features/dashboard/components/DashboardView.test.tsx
// 사회복지사 홈 "담당 지원인력" — admin·staff·coach를 겸한 계정은 서버가 소속·메모 편집과 비밀번호
// 재설정을 403으로 막는다(A3-001·A3-055). 화면도 같은 술어로 편집 창을 열지 않아야 한다.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { UserRole, Worker } from "@/types";

const connectedWorkers = vi.hoisted(() => [] as Worker[]);

vi.mock("@/features/dashboard/useDashboardOverview", () => ({
  useDashboardOverview: () => ({
    isAdmin: () => false,
    today: new Date("2026-11-03T09:00:00"),
    clients: [],
    assignedClients: [],
    connectedWorkers,
    todaySchedules: [],
    todayTodos: [],
    weekSchedules: [],
    clientStats: {},
    totalTodayHours: 0,
    incompleteTodos: 0,
    canWrite: true,
    isWorkerOnly: false,
    isStaffViewer: true,
    nextShift: undefined,
    handleTodoToggle: vi.fn(),
    isLoading: false,
  }),
}));
// 이 테스트와 무관한 머리줄·안내 카드(인증·구독을 쓰는 것 포함)는 비운다.
vi.mock("@/features/dashboard/components/DashboardSearch", () => ({ DashboardSearch: () => null }));
vi.mock("@/features/dashboard/components/QuickActions", () => ({ QuickActions: () => null }));
vi.mock("@/features/dashboard/components/NextShiftHero", () => ({ NextShiftHero: () => null }));
vi.mock("@/features/dashboard/components/PendingApprovalsCard", () => ({ PendingApprovalsCard: () => null }));
vi.mock("@/features/dashboard/pwa/InstallPrompt", () => ({ InstallPrompt: () => null }));
vi.mock("@/features/dashboard/onboarding/FirstRunGuide", () => ({ FirstRunGuide: () => null }));
vi.mock("@/features/dashboard/components/EditWorkerProfileModal", () => ({
  EditWorkerProfileModal: ({ worker }: { worker: Worker }) => <div role="dialog" aria-label={`${worker.name} 편집 창`} />,
}));

import { DashboardView } from "./DashboardView";

function worker(id: string, name: string, roles: UserRole[]): Worker {
  return { id, name, role: roles[0], roles, isActive: true, memo: `${name} 메모`, createdAt: "2026-01-01T00:00:00.000Z" };
}

describe("DashboardView — 담당 지원인력 카드(사회복지사)", () => {
  it("순수 지원인력 카드만 눌러서 소속·메모 편집 창을 연다(카드마다 판정)", () => {
    connectedWorkers.splice(0, connectedWorkers.length, worker("w1", "김지원", ["worker"]), worker("w2", "최코치", ["coach", "worker"]));
    render(<DashboardView />);

    fireEvent.click(screen.getByRole("button", { name: /김지원/ }));
    expect(screen.getByRole("dialog", { name: "김지원 편집 창" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /최코치/ })).toBeNull();
  });

  it.each<[string, UserRole[]]>([
    ["admin+worker", ["admin", "worker"]],
    ["staff+worker", ["staff", "worker"]],
    ["coach+worker", ["coach", "worker"]],
  ])("%s 겸직 계정은 읽기 전용 카드라 편집 창을 열 수 없다", (_label, roles) => {
    connectedWorkers.splice(0, connectedWorkers.length, worker("w9", "박센터", roles));
    render(<DashboardView />);

    // 이름·메모는 그대로 보이되 누를 수 있는 단추가 아니다.
    expect(screen.getByText("박센터")).toBeTruthy();
    expect(screen.getByText(/박센터 메모/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /박센터/ })).toBeNull();
    fireEvent.click(screen.getByText("박센터"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
