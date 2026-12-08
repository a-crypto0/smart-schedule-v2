// src/features/calendar/components/useCalendarViewModel.test.tsx
// @vitest-environment jsdom
// 서비스 필터는 "화면에 무엇이 보이는가"를 정한다 — 그리고 인쇄·CSV·이달 삭제·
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

describe("useCalendarViewModel — 서비스 필터", () => {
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

// 대상자 이름은 근무·할일 문서에 **복사 저장**된다(형제 재배분·명세서가 대상자 문서 없이
// 동작해야 해서). 그래서 개명하면 그 복사본이 옛 이름으로 남는다 — 카드·아젠다·매트릭스·
// 인쇄·CSV가 전부 그 복사본을 읽으므로, 여기 한 곳에서 현재 이름으로 갈아끼운다.
describe("useCalendarViewModel — 대상자 개명", () => {
  const renamed = [client("c1", "이영호(개명)", ["w1", "w2"])];

  it("저장된 옛 이름 대신 대상자 문서의 현재 이름으로 그린다", () => {
    const vm = renderViewModel({ clients: renamed });
    expect(vm.filteredSchedules.map((s) => s.clientName)).toEqual([
      "이영호(개명)", "이영호(개명)", "이영호(개명)",
    ]);
  });

  it("인쇄 제목·요약도 같은 현재 이름을 쓴다", () => {
    const vm = renderViewModel({ clients: renamed });
    expect(vm.printTitleName).toBe("이영호(개명)");
  });

  it("대상자 문서가 없으면(담당 밖·비활성) 저장된 이름을 그대로 둔다", () => {
    // 여기서 id를 대신 보여주면 담당 밖 대상자의 존재가 드러난다.
    const vm = renderViewModel({ clients: [], user: admin });
    expect(vm.authFilteredSchedules.map((s) => s.clientName)).toEqual([
      "이영호", "이영호", "이영호",
    ]);
  });

  it("개명이 없으면 근무 배열의 identity를 유지한다", () => {
    // 매번 새 배열을 만들면 평상시에도 달력 전체가 다시 그려지고 검증 조회가 다시 돈다.
    const vm = renderViewModel();
    expect(vm.namedSchedules).toBe(schedules);
  });

  it("할일의 대상자 이름도 현재 이름으로 바꾼다", () => {
    const todo = {
      id: "t1", date: "2026-06-03", clientId: "c1", clientName: "이영호",
      content: "서류", isDone: false, createdBy: "admin", updatedBy: "admin",
      createdAt: "", updatedAt: "",
    };
    const vm = renderViewModel({ clients: renamed, todos: [todo] });
    expect(vm.visibleTodos.map((t) => t.clientName)).toEqual(["이영호(개명)"]);
  });
});

// 인력·주거코치 이름도 근무에 복사 저장된다 — 같은 자리에서 디렉터리의 현재 이름으로 바꾼다(설계 D3-04, `src/domain/shared/personName.ts`).
describe("useCalendarViewModel — 인력·주거코치 개명", () => {
  const renamedWorkers = [
    { id: "w1", name: "김가순(개명)", role: "worker" as const, roles: ["worker" as const], isActive: true, createdAt: "" },
    { id: "w2", name: "김정우", role: "worker" as const, roles: ["worker" as const], isActive: true, createdAt: "" },
  ];

  it("카드·범례가 디렉터리의 현재 이름을 쓰고, 디렉터리에 없는 인력(사용 중지)은 사본 그대로다", () => {
    const vm = renderViewModel({ workers: renamedWorkers.slice(0, 1), colorBy: "worker" });
    expect(vm.filteredSchedules.map((s) => [s.id, s.workerName])).toEqual([
      ["a", "김가순(개명)"], ["b", "김정우"], ["c", "김가순(개명)"],
    ]);
    expect(vm.visibleWorkerLegend.map((entry) => entry.name)).toEqual(["김가순(개명)", "김정우"]);
  });

  it("디렉터리를 못 읽는 지원인력도 본인 근무는 본인 이름(로그인 정보)으로 보인다", () => {
    const self: AppUser = { ...admin, uid: "w1", loginId: "w1", name: "김가순(개명)", role: "worker", roles: ["worker"] };
    const vm = renderViewModel({ user: self, workers: [], isWorkerOnly: true, selectedClientIds: [] });
    expect(vm.workerSchedules.map((s) => s.workerName)).toEqual(["김가순(개명)", "김가순(개명)"]);
  });

  it("주거코치 근무의 코치 이름도 현재 이름으로 바꾼다", () => {
    const shift = {
      id: "h1", coachId: "k1", coachName: "박코치", date: "2026-06-03", dayType: "work" as const,
      startTime: "09:00", endTime: "18:00", isOvernightEnd: false, note: "",
      createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    };
    const coaches = [{ id: "k1", name: "박코치(개명)", role: "coach" as const, roles: ["coach" as const], isActive: true, createdAt: "" }];
    const vm = renderViewModel({ coaches, coachShifts: [shift] });
    expect(vm.filteredCoachShifts.map((s) => s.coachName)).toEqual(["박코치(개명)"]);
  });
});
