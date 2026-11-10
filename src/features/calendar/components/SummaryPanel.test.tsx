// @vitest-environment jsdom
// src/features/calendar/components/SummaryPanel.test.tsx
// 현황 패널은 역할에 따라 본인 요약(WorkerSummaryPanel)과 대상자 배정 현황(ManagerSummaryPanel)을 고른다.
// 주거코치+지원인력 겸직은 대상자 한도를 읽지 못해 배정 표가 '—'뿐이었다 — 본인 요약만 본다(업무 결정 2026-11-10).
// 겸직의 근무표는 고른 대상자 축이라, 요약은 본인 월 근무(`/api/schedules/mine`)를 따로 받아야 고른 대상자와
// 무관하게 지원인력 전용과 같은 숫자가 된다.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  user: null as AppUser | null,
  subscribeMyMonthSchedules: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/services/unit-price.service", () => ({ subscribeUnitPricesByYear: () => () => {} }));
vi.mock("@/services/schedule.service", () => ({ subscribeMyMonthSchedules: mocks.subscribeMyMonthSchedules }));

import { SummaryPanel } from "./SummaryPanel";

const UID = "me";

function userWith(roles: UserRole[]): AppUser {
  return { uid: UID, role: roles[0], roles, name: "나", email: "me@center.local", isActive: true } as unknown as AppUser;
}

function schedule(id: string, workerId: string, start: string, end: string): Schedule {
  return {
    id, date: "2026-03-10", clientId: "c1", clientName: "김대상", service: "활동지원",
    workerId, workerName: workerId === UID ? "나" : "다른인력", startTime: start, endTime: end, hours: 1, bonusHours: 0,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
  } as Schedule;
}

const CLIENT = {
  id: "c1", name: "김대상", isActive: true, assignedStaffIds: [UID],
  serviceLimits: { 활동지원: 100 }, 활동지원Voucher: { 복지부: 100 },
} as unknown as Client;

/** 근무표가 넘기는 근무 — 겸직이면 고른 대상자 축이라 남의 근무가 섞여 있고, 고른 대상자가 없으면 비어 있다. */
function renderPanel(schedules: Schedule[]) {
  render(
    <SummaryPanel
      schedules={schedules}
      clients={[CLIENT]}
      year={2026}
      month={3}
      historicalSchedules={[]}
      historicalUnavailable
      holidays={[]}
      onClose={() => {}}
    />,
  );
}

function deliverMine(schedules: Schedule[]) {
  const [, , , cb] = mocks.subscribeMyMonthSchedules.mock.calls.at(-1) as [string, number, number, (s: Schedule[]) => void];
  act(() => cb(schedules));
}

describe("SummaryPanel — 역할별 현황", () => {
  beforeEach(() => {
    mocks.subscribeMyMonthSchedules.mockReset().mockReturnValue(mocks.unsubscribe);
    mocks.unsubscribe.mockReset();
  });
  afterEach(cleanup);

  it("주거코치+지원인력 겸직은 대상자 배정 표 없이 본인 월 근무 요약만 본다 — 고른 대상자와 무관하다", () => {
    mocks.user = userWith(["coach", "worker"]);
    // 대상자를 아직 고르지 않았다 — 근무표가 넘기는 근무는 없다.
    renderPanel([]);
    expect(screen.getByRole("heading", { name: "내 근무 현황 — 2026년 3월" })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "잔여" })).toBeNull();
    expect(mocks.subscribeMyMonthSchedules).toHaveBeenCalledWith(UID, 2026, 3, expect.any(Function));

    // 받기 전에는 '기록 없음'·0h를 사실처럼 보이지 않는다.
    expect(screen.getByRole("status").textContent).toContain("불러오는 중");
    expect(screen.queryByText("이번 달 근무 기록이 없습니다.")).toBeNull();
    expect(screen.queryByText("총 0건")).toBeNull();

    // 본인 축으로 받은 근무만 센다(서버가 본인 근무만 준다 — 혹시 섞여도 본인 것만 집계한다).
    deliverMine([schedule("own", UID, "06:00", "07:00"), schedule("other", "w2", "07:30", "08:30")]);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("총 1건")).toBeTruthy();
    expect(screen.getByText("김대상")).toBeTruthy();
  });

  it("겸직이 근무표에서 대상자를 골라 남의 근무가 넘어와도 요약은 본인 월 근무만 센다", () => {
    mocks.user = userWith(["coach", "worker"]);
    renderPanel([schedule("own", UID, "06:00", "07:00"), schedule("other", "w2", "07:30", "08:30")]);
    deliverMine([schedule("own", UID, "06:00", "07:00")]);
    expect(screen.getByText("총 1건")).toBeTruthy();
    expect(screen.queryByText("총 2건")).toBeNull();
  });

  it("패널을 닫으면 본인 월 근무 구독도 끝난다", () => {
    mocks.user = userWith(["coach", "worker"]);
    renderPanel([]);
    cleanup();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("지원인력 전용은 근무표가 이미 받은 본인 근무를 쓴다 — 같은 달을 두 번 묻지 않는다", () => {
    mocks.user = userWith(["worker"]);
    renderPanel([schedule("own", UID, "06:00", "07:00")]);
    expect(screen.getByRole("heading", { name: "내 근무 현황 — 2026년 3월" })).toBeTruthy();
    expect(screen.getByText("총 1건")).toBeTruthy();
    expect(mocks.subscribeMyMonthSchedules).not.toHaveBeenCalled();
  });

  it.each<[string, UserRole[]]>([
    ["주거코치 전용(본인 지원인력 근무가 없다)", ["coach"]],
    ["사회복지사+지원인력 겸직", ["staff", "worker"]],
    ["관리자+지원인력 겸직", ["admin", "worker"]],
    ["사회복지사", ["staff"]],
  ])("%s은 대상자 배정 현황을 그대로 본다", (_label, roles) => {
    mocks.user = userWith(roles);
    renderPanel([schedule("own", UID, "06:00", "07:00")]);
    expect(screen.queryByRole("heading", { name: /내 근무 현황/ })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "잔여" })).toBeTruthy();
    expect(mocks.subscribeMyMonthSchedules).not.toHaveBeenCalled();
  });
});
