// src/features/calendar/components/UnifiedCalendar.drag.test.tsx
// @vitest-environment jsdom
// 근무표 끌기 — 실제 DndContext·센서·칸(droppable)·카드(draggable)를 jsdom에서 마우스로 움직인다.
// 훅 단위 테스트(useCalendarDrag.*)는 놓은 뒤의 판정·저장만 본다. 여기서는 그 앞의 배선(센서 → 카드 → 놓은 칸의 날짜)과
// 끄는 동안 다시 그리는 양을 잰다(B4-009 · U04). jsdom에는 배치가 없어 칸·카드의 사각형을 직접 준다.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, Worker } from "@/types";

const mocks = await vi.hoisted(async () => {
  const React = await import("react");
  const notify = Object.assign(vi.fn(), {
    success: vi.fn(), error: vi.fn(), loading: vi.fn(() => "toast-id"), dismiss: vi.fn(),
  });
  /** 다시 그린 횟수 — 끌 수 있는 카드(useDraggable)·놓을 칸(useDroppable)·셀이 근무 카드 요소를 다시 만든 횟수. */
  const renders = { draggable: 0, droppable: 0, scheduleCardElements: 0 };
  return {
    React, notify, renders,
    user: null as AppUser | null,
    data: null as Record<string, unknown> | null,
    liveApi: {
      saveSchedule: vi.fn(async () => {}),
      fetchSchedulesForMutationScope: vi.fn(async () => [] as Schedule[]),
      fetchCareCoachAnnualSchedules: vi.fn(async () => [] as Schedule[]),
    },
  };
});

vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => mocks.React.createElement("a", { href, ...rest }, children),
}));
vi.mock("next/dynamic", () => ({
  default: () => () => null,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));
vi.mock("@/features/calendar/components/useCalendarData", () => ({ useCalendarData: () => mocks.data }));
vi.mock("@/services/schedule.service", () => ({
  createLiveScheduleEditorApi: () => mocks.liveApi,
  saveSchedule: vi.fn(), saveSchedulesBatch: vi.fn(), deleteSchedulesBatch: vi.fn(),
}));
vi.mock("@/services/schedule-queries.service", () => ({ fetchSchedulesByDateRangeForUser: vi.fn() }));
vi.mock("@/services/todo.service", () => ({
  toggleTodoDone: vi.fn(), saveTodo: vi.fn(), saveTodosBatch: vi.fn(), deleteTodosBatch: vi.fn(),
}));
vi.mock("@/services/house-coach.service", () => ({ saveHouseCoachShift: vi.fn() }));
vi.mock("@/services/scenario.service", () => ({
  subscribeScenariosByMonth: (...args: unknown[]) => { (args[3] as (items: unknown[]) => void)([]); return () => {}; },
  saveScenario: vi.fn(), deleteScenario: vi.fn(),
}));
vi.mock("@/features/calendar/components/helpers/calendar-print", () => ({ buildAndPrintCalendar: vi.fn() }));
vi.mock("@/features/calendar/components/helpers/calendar-legacy-print", () => ({ buildAndPrintLegacyCalendar: vi.fn() }));
vi.mock("@/utils/downloadTextFile", () => ({ downloadTextFile: vi.fn() }));
// 끌기 훅을 세는 얇은 감싸개 — 동작은 실제 dnd-kit 그대로다.
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    useDraggable: (args: Parameters<typeof actual.useDraggable>[0]) => { mocks.renders.draggable += 1; return actual.useDraggable(args); },
    useDroppable: (args: Parameters<typeof actual.useDroppable>[0]) => { mocks.renders.droppable += 1; return actual.useDroppable(args); },
  };
});
// 근무 카드는 memo다 — 셀이 다시 그려질 때마다 카드 요소를 새로 만드는지는 memo 아닌 감싸개로 센다.
// 칸 안 카드만 센다 — 끄는 동안 마우스를 따라다니는 그림자 카드(DragOverlay)는 `pairAlone`을 넘기지 않는다.
vi.mock("@/features/calendar/components/cards/ScheduleCard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./cards/ScheduleCard")>();
  function CountedScheduleCard(props: Parameters<typeof actual.ScheduleCard>[0]) {
    if (props.pairAlone !== undefined) mocks.renders.scheduleCardElements += 1;
    return mocks.React.createElement(actual.ScheduleCard, props);
  }
  return { ...actual, ScheduleCard: CountedScheduleCard };
});

import { UnifiedCalendar } from "./UnifiedCalendar";

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as AppUser;
const clients: Client[] = [
  { id: "c1", name: "김가람", team: "1팀", assignedStaffIds: ["w1", "w2"], isActive: true, createdAt: "" },
];
const workers: Worker[] = [
  { id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "" },
  { id: "w2", name: "인력 2", role: "worker", isActive: true, createdAt: "" },
];

function shift(id: string, date: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, date, clientId: "c1", clientName: "김가람", service: "활동지원", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    ...over,
  };
}

/** 2026년 11월 한 달 — 날마다 두 건(오전 w1·오후 w2). 달력에 끌 수 있는 카드가 60장이다. */
const MONTH_SCHEDULES: Schedule[] = Array.from({ length: 30 }, (_, index) => {
  const date = `2026-11-${String(index + 1).padStart(2, "0")}`;
  return [
    shift(`am-${index + 1}`, date),
    shift(`pm-${index + 1}`, date, { workerId: "w2", workerName: "인력 2", startTime: "13:00", endTime: "15:00", hours: 2 }),
  ];
}).flat();

function calendarData(schedules: Schedule[]) {
  return {
    schedules, todos: [], coachShifts: [], coachConfig: null, clients, workers, coaches: [], searchClients: undefined,
    holidays: [], holidaySet: new Set<string>(), activePatterns: [], schedulesLoaded: true,
    historicalSchedules: [], historicalLoading: false, historicalLoadFailed: false, historicalUnavailable: false,
  };
}

// ── 배치 ── 2026-11-01은 일요일이라 달력 칸 i가 11월 (i + 1)일이다. 칸은 100×100, 카드는 칸 안 90×20.
const CELL = 100;
function cellRect(index: number): DOMRect {
  const left = (index % 7) * CELL;
  const top = Math.floor(index / 7) * CELL;
  return { left, top, right: left + CELL, bottom: top + CELL, width: CELL, height: CELL, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}
function layoutRect(this: Element): DOMRect {
  // 끄는 동안 뜨는 그림자 카드(DragOverlay)는 dnd-kit가 fixed 위치·크기를 inline style로 준다 — 그 값을 쓴다.
  const overlay = this.closest<HTMLElement>('[style*="position: fixed"]');
  if (overlay) {
    const [left, top, width, height] = [overlay.style.left, overlay.style.top, overlay.style.width, overlay.style.height].map((value) => parseFloat(value) || 0);
    return { left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
  }
  const cells = [...document.querySelectorAll(".calendar-cell")];
  const cell = this.classList.contains("calendar-cell") ? this : this.closest(".calendar-cell");
  const index = cell ? cells.indexOf(cell) : -1;
  if (index < 0) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  const box = cellRect(index);
  if (this === cell) return box;
  const cards = [...cell!.querySelectorAll(".schedule-card")];
  const slot = Math.max(0, cards.indexOf(this.closest(".schedule-card") ?? this));
  const top = box.top + 20 + slot * 22;
  return { left: box.left + 5, top, right: box.left + 95, bottom: top + 20, width: 90, height: 20, x: box.left + 5, y: top, toJSON: () => ({}) } as DOMRect;
}

/** 근무 카드를 마우스로 잡아 `toDay`일 칸으로 끌어다 놓는다 — 중간에 지나는 칸마다 `onCell`을 부른다. */
async function dragCard(title: RegExp, fromDay: number, toDay: number, onCell?: (day: number) => void) {
  const fromCell = document.querySelectorAll<HTMLElement>(".calendar-cell")[fromDay - 1];
  const card = within(fromCell).getByTitle(title).closest(".schedule-card") as HTMLElement;
  const start = cellRect(fromDay - 1);
  const x0 = start.left + 50;
  const y0 = start.top + 30;
  await act(async () => { fireEvent.mouseDown(card, { button: 0, clientX: x0, clientY: y0 }); });
  // 마우스 센서는 8px 움직여야 끌기를 시작한다.
  await act(async () => { fireEvent.mouseMove(document, { clientX: x0 + 10, clientY: y0 }); });
  const step = toDay >= fromDay ? 1 : -1;
  for (let day = fromDay; day !== toDay + step; day += step) {
    const target = cellRect(day - 1);
    await act(async () => { fireEvent.mouseMove(document, { clientX: x0 + (target.left - start.left), clientY: y0 + (target.top - start.top) }); });
    onCell?.(day);
  }
  const end = cellRect(toDay - 1);
  await act(async () => { fireEvent.mouseUp(document, { clientX: x0 + (end.left - start.left), clientY: y0 + (end.top - start.top) }); });
  // dnd-kit은 놓은 직후 50ms 동안 문서의 click을 막는다(놓기 직후의 click이 카드를 열지 않게) — 다음 테스트의 click이 먹히지 않게 기다린다.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
}

function resetRenders() {
  mocks.renders.draggable = 0;
  mocks.renders.droppable = 0;
  mocks.renders.scheduleCardElements = 0;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 10, 0, 0));
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(layoutRect);
  window.history.replaceState(null, "", "/calendar");
  window.matchMedia = vi.fn((query: string) => ({
    matches: true, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  vi.clearAllMocks();
  mocks.user = ADMIN;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("끌기 배선 — 실제 센서·칸·카드", () => {
  it("근무 카드를 다음 날 칸으로 끌어 놓으면 그 날짜로 옮겨 저장한다(같은 근무 id)", async () => {
    mocks.data = calendarData([shift("s1", "2026-11-10"), shift("s2", "2026-11-12", { workerId: "w2", workerName: "인력 2" })]);
    render(<UnifiedCalendar initialClients={["c1"]} />);

    await dragCard(/김가람 · 활동지원 · 인력 1 · 09:00-12:00/, 10, 11);

    expect(mocks.liveApi.fetchSchedulesForMutationScope).toHaveBeenCalledWith({ date: "2026-11-11", clientId: "c1", workerIds: ["w1"] });
    expect(mocks.liveApi.saveSchedule).toHaveBeenCalledTimes(1);
    expect(mocks.liveApi.saveSchedule).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-11-11", clientId: "c1", workerId: "w1" }), "s1");
    expect(mocks.notify.success).toHaveBeenCalledWith("이동됐습니다.");
  });

  it("'복사'를 켜고 끌면 새 근무로 저장한다(id 없음)", async () => {
    mocks.data = calendarData([shift("s1", "2026-11-10")]);
    render(<UnifiedCalendar initialClients={["c1"]} />);
    fireEvent.click(screen.getByRole("button", { name: "복사" }));

    await dragCard(/김가람 · 활동지원 · 인력 1 · 09:00-12:00/, 10, 9);

    expect(mocks.liveApi.saveSchedule).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-11-09" }), undefined);
    expect(mocks.notify.success).toHaveBeenCalledWith("복사됐습니다.");
  });

  it("같은 칸에 도로 놓으면 저장하지 않는다", async () => {
    mocks.data = calendarData([shift("s1", "2026-11-10")]);
    render(<UnifiedCalendar initialClients={["c1"]} />);

    await dragCard(/김가람 · 활동지원 · 인력 1 · 09:00-12:00/, 10, 10);

    expect(mocks.liveApi.saveSchedule).not.toHaveBeenCalled();
  });
});

// 옛 코드(센서 설정을 렌더마다 새로 만들고, 칸이 useDroppable을 직접 부르던 때)의 같은 계측:
//  ① 칸과 관계없는 화면 상태 1회 변경 — 끌 카드 60 · 놓을 칸 42 · 칸이 카드 요소를 다시 만든 횟수 60(달력 전체 다시 그리기).
//  ② 카드 1장을 세 칸 지나 놓기 — 끌 카드 485 · 놓을 칸 336 · 카드 요소 480(문맥이 바뀔 때마다 달력 전체).
// 지금: ① 0 · 0 · 0, ② 485 · 336 · 0 — 끄는 동안 dnd-kit 문맥으로 다시 그려지는 것은 카드 감싸개·칸 껍데기뿐이다(훅의 성질).
describe("끌기 중 다시 그리는 양(U04) — 근무 60건 한 달", () => {
  it("칸과 관계없는 화면 상태가 바뀌어도 칸·카드를 다시 그리지 않는다(센서 설정 상수)", () => {
    mocks.data = calendarData(MONTH_SCHEDULES);
    render(<UnifiedCalendar initialClients={["c1"]} />);
    expect(document.querySelectorAll(".schedule-card")).toHaveLength(60);

    resetRenders();
    fireEvent.click(screen.getByRole("button", { name: "복사" }));
    expect(screen.getByRole("button", { name: "복사" }).getAttribute("aria-pressed")).toBe("true");
    expect(mocks.renders).toEqual({ draggable: 0, droppable: 0, scheduleCardElements: 0 });
  });

  it("끄는 동안 놓을 칸이 바뀌어도 칸이 카드를 다시 만들지 않는다 — 다시 그리는 것은 감싸개·칸 껍데기뿐", async () => {
    mocks.data = calendarData(MONTH_SCHEDULES);
    render(<UnifiedCalendar initialClients={["c1"]} />);

    resetRenders();
    await dragCard(/김가람 · 활동지원 · 인력 1 · 09:00-12:00/, 10, 13);
    expect(mocks.renders.scheduleCardElements).toBe(0);
    // dnd-kit 문맥이 바뀔 때마다(시작·측정·놓을 칸 3번·놓기) 감싸개 60·칸 42가 다시 그려진다(훅의 성질) — 그 배수뿐이다.
    // 감싸개에 더해지는 것은 끄는 카드 1장이 마우스를 따라 움직인 횟수(센서 시작 1 + 칸 4 = 5)다.
    const contextChanges = mocks.renders.droppable / 42;
    expect(Number.isInteger(contextChanges)).toBe(true);
    expect(contextChanges).toBeLessThanOrEqual(8);
    expect(mocks.renders.draggable - contextChanges * 60).toBeLessThanOrEqual(5);
    expect(mocks.liveApi.saveSchedule).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-11-13" }), "am-10");
  });

  it("카드 하나를 고르면 그 카드만 다시 그린다(카드 memo — 선택 집합을 카드마다 참·거짓으로 풀어 넘긴다)", () => {
    mocks.data = calendarData(MONTH_SCHEDULES);
    render(<UnifiedCalendar initialClients={["c1"]} />);

    resetRenders();
    const card = () => within(document.querySelectorAll<HTMLElement>(".calendar-cell")[9]).getByTitle(/김가람 · 활동지원 · 인력 1 · 09:00-12:00/);
    fireEvent.click(card(), { shiftKey: true });
    expect(card().getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelectorAll('[aria-pressed="true"].calendar-schedule-card')).toHaveLength(1);
    // 칸 42개는 바뀐 선택 집합을 받아 다시 그려지지만(칸 껍데기·머리글), 카드는 고른 한 장만 다시 그린다.
    // 옛 코드: 카드 요소 60·감싸개 60(센서 문맥까지 바뀌어 칸 42도) — 카드 하나 고를 때마다 달력 전체.
    expect(mocks.renders).toEqual({ draggable: 1, droppable: 42, scheduleCardElements: 1 });
  });
});
