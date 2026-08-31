// @vitest-environment jsdom
// src/features/calendar/components/useCalendarViewModel.test.tsx
// 바우처(서비스) 필터는 "화면에 무엇이 보이는가"를 정한다 — 그리고 인쇄·CSV·이달 삭제·
// 지난달 복사가 전부 이 `filteredSchedules`를 그대로 쓴다. 그래서 여기서 새는 근무가
// 있으면 화면에 없는 근무가 지워지거나 복사된다. 아래가 그 경계를 고정한다.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCalendarViewModel } from "@/features/calendar/components/useCalendarViewModel";
import type { AppUser, Client, Schedule } from "@/types";

type Hook = ReturnType<typeof useCalendarViewModel>;
type Options = Parameters<typeof useCalendarViewModel>[0];

const admin: AppUser = {
  uid: "admin", loginId: "admin", name: "관리자", role: "admin", roles: ["admin"],
  email: "admin@center.local", isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
};

const client = (id: string, name: string, assignedStaffIds: string[]): Client => ({
  id, name, assignedStaffIds, isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
});

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "s1",
  date: "2026-06-03",
  clientId: "c1",
  clientName: "이영호",
  service: "활동지원",
  workerId: "w1",
  workerName: "김가순",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin",
  updatedBy: "admin",
  createdAt: "",
  updatedAt: "",
  ...over,
});

const schedules = [
  schedule({ id: "a", service: "활동지원", workerId: "w1", workerName: "김가순" }),
  schedule({ id: "b", service: "자부담", workerId: "w2", workerName: "김정우" }),
  schedule({ id: "c", service: "방문요양", workerId: "w1", workerName: "김가순" }),
];

function renderViewModel(over: Partial<Options> = {}) {
  const captured = { current: null as Hook | null };
  function Probe() {
    captured.current = useCalendarViewModel({
      user: admin,
      clients: [client("c1", "이영호", ["w1", "w2"])],
      workers: [
        { id: "w1", name: "김가순", role: "worker", roles: ["worker"], isActive: true, createdAt: "" },
        { id: "w2", name: "김정우", role: "worker", roles: ["worker"], isActive: true, createdAt: "" },
      ],
      coaches: [],
      todos: [],
      coachShifts: [],
      effectiveSchedules: schedules,
      activePatterns: [],
      holidaySet: new Set<string>(),
      currentDate: new Date(2026, 5, 1),
      year: 2026,
      month: 6,
      monthPrefix: "2026-06-",
      selectedClientIds: ["c1"],
      filterWorkers: [],
      filterServices: [],
      isWorkerOnly: false,
      canViewCenterWideTodos: true,
      colorBy: "service",
      ...over,
    });
    return null;
  }
  render(<Probe />);
  return captured.current!;
}

const ids = (list: Schedule[]) => list.map((s) => s.id);

describe("useCalendarViewModel — 바우처 필터", () => {
  it("shows every service when the voucher filter is empty", () => {
    expect(ids(renderViewModel().filteredSchedules)).toEqual(["a", "b", "c"]);
  });

  it("keeps only the selected vouchers", () => {
    expect(ids(renderViewModel({ filterServices: ["활동지원"] }).filteredSchedules)).toEqual(["a"]);
  });

  it("unions several selected vouchers", () => {
    const model = renderViewModel({ filterServices: ["활동지원", "방문요양"] });

    expect(ids(model.filteredSchedules)).toEqual(["a", "c"]);
  });

  it("combines with the worker filter instead of replacing it", () => {
    const model = renderViewModel({ filterWorkers: ["w1"], filterServices: ["방문요양"] });

    expect(ids(model.filteredSchedules)).toEqual(["c"]);
  });

  it("narrows the legend to the vouchers left on screen", () => {
    // 범례는 filteredSchedules에서 나온다 — 걸러낸 바우처가 범례에 남으면 색 안내가 거짓말이 된다.
    expect(renderViewModel({ filterServices: ["자부담"] }).legendServices).toEqual(["자부담"]);
  });

  it("does not drop workers from the 지원인력 목록 when a voucher is filtered", () => {
    // 인력 목록은 권한 필터까지만 반영한다 — 바우처로 좁힌 뒤에도 다른 인력을 다시 고를 수 있어야 한다.
    const model = renderViewModel({ filterServices: ["활동지원"] });

    expect(model.filterableWorkers.map((w) => w.name)).toEqual(["김가순", "김정우"]);
  });

  it("applies to a 지원인력 본인 화면 that has no client selection", () => {
    // worker 본인 달력은 대상자를 고르지 않고도 근무가 보인다 — 그 경로에도 필터가 걸려야 한다.
    const model = renderViewModel({
      isWorkerOnly: true,
      selectedClientIds: [],
      filterServices: ["자부담"],
    });

    expect(ids(model.filteredSchedules)).toEqual(["b"]);
  });
});
