// src/features/dashboard/components/DashboardView.test.tsx
// @vitest-environment jsdom
// 사회복지사 홈 "담당 지원인력" — admin·staff·coach를 겸한 계정은 서버가 소속·메모 편집과 비밀번호
// 재설정을 403으로 막는다(A3-001·A3-055). 화면도 같은 술어로 편집 창을 열지 않아야 한다.
// 주거코치 전용 홈 — 대상자 배정 요청 대신 오늘 내 주거코치 근무(A6-005). 겸직은 역할마다 자기 카드(설계 D9-03).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { HouseCoachShift, UserRole, Worker } from "@/types";

const connectedWorkers = vi.hoisted(() => [] as Worker[]);
const overrides = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const quickActionsProps = vi.hoisted(() => ({ value: null as null | { assignedClientIds: string[] | null } }));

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
    isCoachOnly: false,
    showsCoachShifts: false,
    showsNextShift: false,
    todayCoachShifts: [],
    nextShift: undefined,
    handleTodoToggle: vi.fn(),
    loadFailed: false,
    clientsLoaded: true,
    isLoading: false,
    ...overrides.value,
  }),
}));
// 이 테스트와 무관한 머리줄·안내 카드(인증·구독을 쓰는 것 포함)는 비운다.
vi.mock("@/features/dashboard/components/DashboardSearch", () => ({ DashboardSearch: () => null }));
vi.mock("@/features/dashboard/components/QuickActions", () => ({
  QuickActions: (props: { assignedClientIds: string[] | null }) => {
    quickActionsProps.value = props;
    return null;
  },
}));
vi.mock("@/features/dashboard/components/NextShiftHero", () => ({ NextShiftHero: () => <p>다음 근무 카드</p> }));
vi.mock("@/features/dashboard/components/MyAvailabilityCard", () => ({ MyAvailabilityCard: () => null }));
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

afterEach(() => {
  cleanup();
  overrides.value = {};
});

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

function coachShift(over: Partial<HouseCoachShift>): HouseCoachShift {
  return {
    id: "h1", coachId: "coach-1", coachName: "코치", date: "2026-11-03", dayType: "work",
    startTime: "20:00", endTime: "09:00", isOvernightEnd: true, shiftCode: "N10", note: "",
    createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...over,
  };
}

describe("DashboardView — 주거코치 전용 홈(A6-005)", () => {
  const coachHome = { isStaffViewer: false, canWrite: false, isCoachOnly: true };

  it("대상자 배정 요청 대신 오늘 내 주거코치 근무를 보인다", () => {
    overrides.value = {
      ...coachHome,
      todayCoachShifts: [
        coachShift({ id: "last-night", date: "2026-11-02", startTime: "20:00", endTime: "09:00" }),
        coachShift({ id: "tonight" }),
      ],
    };
    render(<DashboardView />);

    expect(screen.getByRole("heading", { name: /오늘 내 주거코치 근무/ })).toBeTruthy();
    expect(screen.getByText("어제 20:00 ~ 오늘 09:00")).toBeTruthy();
    expect(screen.getByText("20:00 ~ 내일 09:00")).toBeTruthy();
    expect(screen.getByRole("link", { name: "근무표에서 이번 달 근무 보기" }).getAttribute("href")).toBe("/calendar");
    // 주거코치에게 없는 절차·볼 수 없는 데이터는 꺼내지 않는다.
    expect(screen.queryByText(/대상자 배정을 요청/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "담당 대상자" })).toBeNull();
    expect(screen.queryByRole("heading", { name: /오늘의 일정/ })).toBeNull();
  });

  it("오늘 근무가 없으면 그렇게 말한다(일정·대상자 빈 상태가 아니라)", () => {
    overrides.value = { ...coachHome, todayCoachShifts: [] };
    render(<DashboardView />);

    expect(screen.getByText("오늘 예정된 주거코치 근무가 없습니다")).toBeTruthy();
    expect(screen.queryByText("오늘 예정된 일정이 없습니다")).toBeNull();
    expect(screen.queryByText("담당 대상자가 없습니다")).toBeNull();
  });
});

describe("DashboardView — 겸직 홈의 자기 카드(설계 D9-03)", () => {
  it("사회복지사+주거코치는 사회복지사 배치에 더해 오늘 내 주거코치 근무를 본다", () => {
    overrides.value = { showsCoachShifts: true, todayCoachShifts: [coachShift({ id: "tonight" })] };
    render(<DashboardView />);
    expect(screen.getByRole("heading", { name: /오늘 내 주거코치 근무/ })).toBeTruthy();
    expect(screen.getByText("20:00 ~ 내일 09:00")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "담당 대상자" })).toBeTruthy();
    expect(screen.queryByText("다음 근무 카드")).toBeNull();
  });

  it("관리자+주거코치도 관리자 배치에 주거코치 근무 칸이 붙는다", () => {
    overrides.value = { isAdmin: () => true, isStaffViewer: false, showsCoachShifts: true };
    render(<DashboardView />);
    expect(screen.getByText("오늘 예정된 주거코치 근무가 없습니다")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /오늘의 일정/ })).toBeTruthy();
  });

  it("주거코치+지원인력은 다음 근무와 주거코치 근무를 함께 본다", () => {
    overrides.value = { isStaffViewer: false, canWrite: false, showsCoachShifts: true, showsNextShift: true };
    render(<DashboardView />);
    expect(screen.getByText("다음 근무 카드")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /오늘 내 주거코치 근무/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /오늘의 일정/ })).toBeTruthy();
  });

  it("주거코치 전용은 주거코치 근무 칸을 한 번만 그린다", () => {
    overrides.value = { isStaffViewer: false, canWrite: false, isCoachOnly: true, showsCoachShifts: true };
    render(<DashboardView />);
    expect(screen.getAllByRole("heading", { name: /오늘 내 주거코치 근무/ })).toHaveLength(1);
  });

  it("주거코치 역할이 없으면 주거코치 근무 칸이 없다", () => {
    render(<DashboardView />);
    expect(screen.queryByRole("heading", { name: /오늘 내 주거코치 근무/ })).toBeNull();
  });
});

describe("DashboardView — 담당 대상자가 없을 때(E63)", () => {
  it("사회복지사에게는 배정을 요청하라고만 한다 — 관리자 홈은 이 칸을 그리지 않아 '배정' 링크가 없다", () => {
    overrides.value = { assignedClients: [] };
    render(<DashboardView />);
    expect(screen.getByText("담당 대상자가 없습니다")).toBeTruthy();
    expect(screen.getByText("관리자에게 대상자 배정을 요청해 주세요")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /대상자 화면에서 배정/ })).toBeNull();
  });

  it("관리자 홈은 담당 대상자 칸을 그리지 않는다", () => {
    overrides.value = { isAdmin: () => true, isStaffViewer: false };
    render(<DashboardView />);
    expect(screen.queryByRole("heading", { name: "담당 대상자" })).toBeNull();
  });
});

describe("DashboardView — 구독 실패(A6-004)", () => {
  it("불러오지 못한 것이 있으면 로딩 대신 안내와 새로고침 단추를 보인다", () => {
    overrides.value = { isStaffViewer: false, canWrite: false, loadFailed: true };
    render(<DashboardView />);

    expect(screen.getByRole("alert").textContent).toContain("일부 정보를 불러오지 못했습니다");
    expect(screen.getByRole("button", { name: "새로고침" })).toBeTruthy();
  });
});

describe("DashboardView — 홈 바로 가기 주소", () => {
  // 담당 대상자를 받기 전에 바로 가기를 만들면 '근무 추가'가 대상자 없는 주소(`/calendar?open=add`)가 되고,
  // 근무표는 입력 창 대신 '대상자를 고르세요'만 띄운다 — 홈이 뜨자마자 누르면(느린 CI) 그렇게 됐다.
  const client = { id: "c1", name: "김대상", isActive: true, assignedStaffIds: ["staff-1"], createdAt: "" };

  it("대상자 목록을 받기 전에는 '받는 중'(null)으로 넘긴다 — 빈 담당과 구별한다", () => {
    overrides.value = { clientsLoaded: false, assignedClients: [client] };
    render(<DashboardView />);
    expect(quickActionsProps.value?.assignedClientIds).toBeNull();
  });

  it("받은 뒤에는 담당 대상자 id를 넘긴다", () => {
    overrides.value = { clientsLoaded: true, assignedClients: [client] };
    render(<DashboardView />);
    expect(quickActionsProps.value?.assignedClientIds).toEqual(["c1"]);
  });
});
