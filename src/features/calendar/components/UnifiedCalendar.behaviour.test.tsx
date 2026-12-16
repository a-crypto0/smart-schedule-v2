// src/features/calendar/components/UnifiedCalendar.behaviour.test.tsx
// @vitest-environment jsdom
// 근무표 화면(UnifiedCalendar)의 배선 — 무엇을 구독하고, 어느 단추가 어느 창을 어떤 값으로 여는가.
// 오케스트레이터를 권한·동작·창 묶음으로 나누기 **전에** 써서 옛 코드에서 통과시킨 특성 테스트다(A5-051).
// I/O(인증·월 데이터 구독·서비스·인쇄·내려받기)만 가짜로 두고 화면은 실제로 그린다. 창·드로어 본문은
// 각자 테스트가 있으므로 여기서는 받은 값만 기록하는 대역이다.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, HouseCoachShift, Schedule, ScheduleScenario, Todo, Worker } from "@/types";

const mocks = await vi.hoisted(async () => {
  const React = await import("react");
  const props = new Map<string, Record<string, unknown>[]>();
  /** 받은 값을 기록하고 표식만 그리는 대역. */
  const stub = (name: string) => function Stub(p: Record<string, unknown>) {
    props.set(name, [...(props.get(name) ?? []), p]);
    return React.createElement("div", { "data-testid": name });
  };
  const notify = Object.assign(vi.fn(), {
    success: vi.fn(), error: vi.fn(), loading: vi.fn(() => "toast-id"), dismiss: vi.fn(),
  });
  return {
    React, props, stub, notify,
    user: null as AppUser | null,
    data: null as Record<string, unknown> | null,
    dataCalls: [] as unknown[][],
    dragCalls: [] as Record<string, unknown>[],
    scenarios: [] as ScheduleScenario[],
    scenarioSubscriptions: [] as unknown[][],
    liveApi: { kind: "live" },
    toggleTodoDone: vi.fn(),
    saveSchedule: vi.fn(),
    deleteSchedulesBatch: vi.fn(),
    deleteTodosBatch: vi.fn(),
    printCalendar: vi.fn(),
    printLegacy: vi.fn(),
    download: vi.fn(),
  };
});

vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => mocks.React.createElement("a", { href, ...rest }, children),
}));
// next/dynamic → React.lazy. 드로어 모듈은 아래에서 대역으로 바꾼다.
vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<React.ComponentType<Record<string, unknown>>>) => {
    const Lazy = mocks.React.lazy(async () => ({ default: await loader() }));
    return (p: Record<string, unknown>) => mocks.React.createElement(mocks.React.Suspense, { fallback: null }, mocks.React.createElement(Lazy, p));
  },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/features/calendar/components/useCalendarData", () => ({
  useCalendarData: (...args: unknown[]) => { mocks.dataCalls.push(args); return mocks.data; },
}));
vi.mock("@/features/calendar/components/useCalendarDrag", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./useCalendarDrag")>();
  return {
    useCalendarDrag: (options: Parameters<typeof actual.useCalendarDrag>[0]) => {
      mocks.dragCalls.push(options as unknown as Record<string, unknown>);
      return actual.useCalendarDrag(options);
    },
  };
});
vi.mock("@/services/schedule.service", () => ({
  createLiveScheduleEditorApi: () => mocks.liveApi,
  saveSchedule: mocks.saveSchedule,
  saveSchedulesBatch: vi.fn(),
  deleteSchedulesBatch: mocks.deleteSchedulesBatch,
}));
vi.mock("@/services/schedule-queries.service", () => ({ fetchSchedulesByDateRangeForUser: vi.fn() }));
vi.mock("@/services/todo.service", () => ({
  toggleTodoDone: mocks.toggleTodoDone, saveTodo: vi.fn(), saveTodosBatch: vi.fn(), deleteTodosBatch: mocks.deleteTodosBatch,
}));
vi.mock("@/services/house-coach.service", () => ({ saveHouseCoachShift: vi.fn() }));
vi.mock("@/services/scenario.service", () => ({
  subscribeScenariosByMonth: (...args: unknown[]) => {
    mocks.scenarioSubscriptions.push(args.slice(0, 3));
    (args[3] as (items: ScheduleScenario[]) => void)(mocks.scenarios);
    return () => {};
  },
  saveScenario: vi.fn(), deleteScenario: vi.fn(),
}));
vi.mock("@/features/calendar/components/helpers/calendar-print", () => ({ buildAndPrintCalendar: mocks.printCalendar }));
vi.mock("@/features/calendar/components/helpers/calendar-legacy-print", () => ({ buildAndPrintLegacyCalendar: mocks.printLegacy }));
vi.mock("@/utils/downloadTextFile", () => ({ downloadTextFile: mocks.download }));
vi.mock("@/features/calendar/modals/ScheduleModal", () => ({ ScheduleModal: mocks.stub("ScheduleModal") }));
vi.mock("@/features/calendar/modals/TodoModal", () => ({ TodoModal: mocks.stub("TodoModal") }));
vi.mock("@/features/coach/HouseCoachModal", () => ({ HouseCoachModal: mocks.stub("HouseCoachModal") }));
vi.mock("@/features/calendar/components/SummaryPanel", () => ({ SummaryPanel: mocks.stub("SummaryPanel") }));
vi.mock("@/features/calendar/components/WorkerScheduleViewer", () => ({ WorkerScheduleViewer: mocks.stub("WorkerScheduleViewer") }));
vi.mock("@/features/calendar/components/ScenarioPanel", () => ({ ScenarioPanel: mocks.stub("ScenarioPanel") }));
vi.mock("@/features/calendar/components/ScenarioComparePanel", () => ({ ScenarioComparePanel: mocks.stub("ScenarioComparePanel") }));
vi.mock("@/features/calendar/components/ScenarioApplyModal", () => ({ ScenarioApplyModal: mocks.stub("ScenarioApplyModal") }));
vi.mock("@/features/calendar/components/MatrixView", () => ({ MatrixView: mocks.stub("MatrixView") }));
vi.mock("@/features/calendar/components/PatternApplyPanel", () => ({ PatternApplyPanel: mocks.stub("PatternApplyPanel") }));
vi.mock("@/features/calendar/components/MonthCopyPanel", () => ({ MonthCopyPanel: mocks.stub("MonthCopyPanel") }));
vi.mock("@/features/calendar/components/VoucherAutoFillPanel", () => ({ VoucherAutoFillPanel: mocks.stub("VoucherAutoFillPanel") }));
vi.mock("@/features/calendar/components/AutoRosterPanel", () => ({ AutoRosterPanel: mocks.stub("AutoRosterPanel") }));
vi.mock("@/features/calendar/components/ScheduleImportPanel", () => ({ ScheduleImportPanel: mocks.stub("ScheduleImportPanel") }));
vi.mock("@/features/calendar/components/BulkSchedulePanel", () => ({ BulkSchedulePanel: mocks.stub("BulkSchedulePanel") }));

import { UnifiedCalendar } from "./UnifiedCalendar";
import { scheduleContentKey } from "@/domain/schedule/undoPrecondition";

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as AppUser;
// 사회복지사는 c1 담당이고 c2는 팀(2팀)으로만 본다 — 볼 수는 있어도 쓸 수는 없다.
const STAFF = { uid: "staff-1", name: "복지사", role: "staff", roles: ["staff"], teams: ["2팀"], isActive: true } as AppUser;
const WORKER = { uid: "w1", name: "인력 1", role: "worker", roles: ["worker"], isActive: true } as AppUser;

const clients: Client[] = [
  { id: "c1", name: "김가람", team: "1팀", assigneeIds: ["staff-1", "w1", "w2"], isActive: true, createdAt: "" },
  { id: "c2", name: "이나래", team: "2팀", assigneeIds: ["staff-2", "w1"], isActive: true, createdAt: "" },
];
const workers: Worker[] = [
  { id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "" },
  { id: "w2", name: "인력 2", role: "worker", isActive: true, createdAt: "" },
];
const coaches: Worker[] = [{ id: "k1", name: "코치 1", role: "coach", isActive: true, createdAt: "" }];

function shift(id: string, date: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, date, clientId: "c1", clientName: "김가람", service: "활동지원", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    ...over,
  };
}
const schedules: Schedule[] = [
  shift("s0", "2026-10-31"),
  shift("s1", "2026-11-10"),
  shift("s2", "2026-11-12", { service: "자부담", workerId: "w2", workerName: "인력 2", startTime: "13:00", endTime: "15:00", hours: 2 }),
  shift("s3", "2026-11-12", { clientId: "c2", clientName: "이나래" }),
];
const todos: Todo[] = [{
  id: "t1", date: "2026-11-11", clientId: "c1", clientName: "김가람", content: "약 챙기기", isDone: false,
  createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
}];
const coachShifts: HouseCoachShift[] = [{
  id: "h1", coachId: "k1", coachName: "코치 1", date: "2026-11-13", startTime: "09:00", endTime: "18:00",
  isOvernightEnd: false, note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
}];

function calendarData(over: Record<string, unknown> = {}) {
  return {
    schedules, todos, coachShifts, coachConfig: null, clients, workers, coaches, searchClients: undefined,
    holidays: [], holidaySet: new Set<string>(), activePatterns: [], schedulesLoaded: true,
    historicalSchedules: [], historicalLoading: false, historicalLoadFailed: false, historicalUnavailable: false,
    ...over,
  };
}

const last = (name: string) => mocks.props.get(name)?.at(-1) as Record<string, unknown> | undefined;
const ids = (items: unknown) => (items as { id: string }[]).map((item) => item.id);
const lastData = () => mocks.dataCalls.at(-1)!;
const cell = (container: HTMLElement, day: number) => container.querySelectorAll<HTMLElement>(".calendar-cell")[day - 1];

function renderCalendar(user: AppUser, props: Parameters<typeof UnifiedCalendar>[0] = {}) {
  mocks.user = user;
  return render(<UnifiedCalendar {...props} />);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 10, 0, 0));
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState(null, "", "/calendar");
  window.matchMedia = vi.fn((query: string) => ({
    matches: true, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  mocks.props.clear();
  mocks.dataCalls.length = 0;
  mocks.dragCalls.length = 0;
  mocks.scenarioSubscriptions.length = 0;
  mocks.scenarios = [];
  mocks.data = calendarData();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("구독 — 읽기 예산", () => {
  it("관리자: 대상자를 고르기 전에는 근무를 그리지 않고 이월 이력·주거코치 근무를 읽지 않는다", () => {
    renderCalendar(ADMIN);
    expect(screen.getByText("먼저 대상자를 선택하세요")).toBeTruthy();
    expect(mocks.dataCalls.every((args) => args[0] === ADMIN && args[1] === 2026 && args[2] === 11)).toBe(true);
    expect(lastData().slice(3)).toEqual([[], false, false]);
    expect(screen.queryByTitle(/김가람 · 활동지원/)).toBeNull();
    // 시나리오 목록은 편집자만, 한 번 구독한다.
    expect(mocks.scenarioSubscriptions).toEqual([[2026, 11, ADMIN]]);
    expect(screen.getByRole("button", { name: /지원인력 전체/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "대상자 선택하기" }));
    expect(screen.getByRole("textbox", { name: "대상자 검색" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "전체 대상자 선택" })).toBeTruthy();
  });

  it("이달 센터 공통 할 일이 있으면 대상자 고르기 안내 대신 달력을 그린다", () => {
    mocks.data = calendarData({ todos: [...todos, { ...todos[0], id: "t0", clientId: null, clientName: "", content: "센터 회의" }] });
    renderCalendar(ADMIN);
    expect(screen.queryByText("먼저 대상자를 선택하세요")).toBeNull();
    expect(screen.getByText("센터 회의")).toBeTruthy();
  });

  it("현황을 열 때만 이월 이력을 읽고, 닫으면 다시 끈다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    expect(lastData()[4]).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "현황" }));
    expect(lastData()[4]).toBe(true);
    const summary = last("SummaryPanel")!;
    expect(ids(summary.schedules)).toEqual(["s0", "s1", "s2", "s3"]);
    expect({ year: summary.year, month: summary.month, historicalLoadFailed: summary.historicalLoadFailed, historicalUnavailable: summary.historicalUnavailable, historicalLoading: summary.historicalLoading })
      .toEqual({ year: 2026, month: 11, historicalLoadFailed: false, historicalUnavailable: false, historicalLoading: false });
    expect(localStorage.getItem("calendarSummaryOpen")).toBe("1");
    act(() => (summary.onClose as () => void)());
    expect(screen.queryByTestId("SummaryPanel")).toBeNull();
    expect(lastData()[4]).toBe(false);
  });

  it("주거코치 표시를 켜야 코치 근무를 읽고 그린다", () => {
    const { container } = renderCalendar(ADMIN, { initialClients: ["c1"] });
    expect(lastData()[5]).toBe(false);
    expect(within(cell(container, 13)).queryByTitle(/코치 1/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "주거코치" }));
    expect(lastData()[5]).toBe(true);
    expect(within(cell(container, 13)).getByTitle(/코치 1/)).toBeTruthy();
  });

  it("사회복지사: 데스크톱에서는 현황이 기본으로 열려 이력을 읽는다", () => {
    renderCalendar(STAFF);
    expect(lastData()[4]).toBe(true);
    expect(screen.getByTestId("SummaryPanel")).toBeTruthy();
  });

  it("지원인력 전용: 목록 보기로 시작하고 근무 추가·시나리오 구독이 없다", () => {
    renderCalendar(WORKER);
    expect(within(screen.getByLabelText("달력 보기 방식")).getByRole("button", { name: "목록" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "근무 추가" })).toBeNull();
    expect(screen.queryByRole("button", { name: /지원인력 전체/ })).toBeNull();
    expect(mocks.scenarioSubscriptions).toEqual([]);
    expect(screen.queryByTestId("ScheduleModal")).toBeNull();
  });

  it("달을 넘기면 그 달을 구독하고 '오늘'로 돌아온다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    expect(lastData().slice(1, 3)).toEqual([2026, 12]);
    expect(screen.getByText("2026년 12월")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    expect(lastData().slice(1, 3)).toEqual([2026, 10]);
    fireEvent.click(screen.getByRole("button", { name: "오늘" }));
    expect(lastData().slice(1, 3)).toEqual([2026, 11]);
  });
});

describe("근무 추가", () => {
  it("관리자: 대상자 1명이면 오늘 날짜·그 대상자로 근무 창을 연다(실제 편집기, 이달 근무)", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "근무 추가" }));
    const modal = last("ScheduleModal")!;
    expect(modal.state).toEqual({ isOpen: true, mode: "create", date: "2026-11-18", data: null, presetClientId: "c1" });
    expect(modal.editorApi).toBeUndefined();
    expect(ids(modal.allMonthSchedules)).toEqual(["s1", "s2", "s3"]);
    expect(modal.clients).toBe(clients);
    expect(modal.workers).toBe(workers);
    expect(typeof modal.onEdited).toBe("function");
  });

  it("다른 달을 보면 그 달 1일, 대상자가 둘이면 미리 채우지 않는다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1", "c2"], initialDate: "2026-12-05" });
    fireEvent.click(screen.getByRole("button", { name: "근무 추가" }));
    expect(last("ScheduleModal")!.state).toEqual({ isOpen: true, mode: "create", date: "2026-12-01", data: null, presetClientId: undefined });
  });

  it("사회복지사: 대상자 없이 누르면 안내하고 대상자 필터를 연다 — 창은 없다", () => {
    renderCalendar(STAFF);
    fireEvent.click(screen.getByRole("button", { name: "근무 추가" }));
    expect(mocks.notify).toHaveBeenCalledWith("먼저 위 ‘대상자’ 필터에서 담당 대상자를 선택하세요.", { icon: "ℹ️" });
    expect(screen.getByRole("textbox", { name: "대상자 검색" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "담당 대상자 전체 선택" })).toBeTruthy();
    expect(screen.queryByTestId("ScheduleModal")).toBeNull();
  });

  it("사회복지사: 팀으로만 보는 대상자를 고르면 날짜 칸도 안내만 하고 + 단추·끌기 안내가 없다", () => {
    const { container } = renderCalendar(STAFF, { initialClients: ["c2"] });
    expect(within(cell(container, 12)).getByTitle(/이나래/)).toBeTruthy();
    fireEvent.click(cell(container, 20));
    expect(mocks.notify).toHaveBeenCalledWith("먼저 위 ‘대상자’ 필터에서 담당 대상자를 선택하세요.", { icon: "ℹ️" });
    expect(screen.queryByText(/11월 20일 \(/)).toBeNull();
    expect(screen.queryByRole("button", { name: "11월 20일에 근무 넣기" })).toBeNull();
    expect(screen.queryByText(/근무 카드를 다른 날짜로 끌어/)).toBeNull();
    expect(screen.queryByTestId("ScheduleModal")).toBeNull();
  });

  it("날짜 칸 메뉴에서 근무·할 일·주거코치(관리자만)를 고른다", () => {
    const { container } = renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(cell(container, 20));
    expect(screen.getByText("11월 20일 (금요일)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /할 일 추가/ }));
    expect(last("TodoModal")!.state).toEqual({ isOpen: true, mode: "create", date: "2026-11-20", data: null, presetClientId: "c1" });

    fireEvent.click(cell(container, 21));
    fireEvent.click(screen.getByRole("button", { name: /주거코치 근무/ }));
    expect(last("HouseCoachModal")!.state).toEqual({ isOpen: true, mode: "create", date: "2026-11-21", data: null });
    expect(last("HouseCoachModal")!.coaches).toBe(coaches);

    fireEvent.click(cell(container, 22));
    const menu = screen.getByText("11월 22일 (일요일)").parentElement!;
    fireEvent.click(within(menu).getByRole("button", { name: /근무 추가/ }));
    expect(last("ScheduleModal")!.state).toEqual({ isOpen: true, mode: "create", date: "2026-11-22", data: null, presetClientId: "c1" });
    expect(screen.queryByText("11월 22일 (일요일)")).toBeNull();
  });

  it("날짜 칸의 + 는 그 날짜로 근무 창을 바로 연다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "11월 20일에 근무 넣기" }));
    expect(last("ScheduleModal")!.state).toEqual({ isOpen: true, mode: "create", date: "2026-11-20", data: null, presetClientId: "c1" });
  });
});

describe("편집 — 카드·할 일·실행 취소", () => {
  it("근무 카드는 편집 창을 열고, 수정 뒤 실행 취소는 수정 전 값을 같은 id로 다시 보낸다", async () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByTitle(/김가람 · 활동지원 · 인력 1 · 09:00-12:00/));
    const modal = last("ScheduleModal")!;
    expect(modal.state).toEqual({ isOpen: true, mode: "edit", date: "2026-11-10", data: schedules[1] });
    const written = { ...schedules[1], endTime: "13:00" };
    act(() => (modal.onEdited as (before: Schedule, written: Schedule) => void)(schedules[1], written));
    // 창이 열려 있는 동안 Ctrl+Z는 무시한다(창 안 입력 취소와 겹치지 않게).
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(mocks.saveSchedule).not.toHaveBeenCalled();
    act(() => (modal.onClose as () => void)());
    expect(last("ScheduleModal")!.state).toEqual({ isOpen: false, mode: "edit", date: "2026-11-10", data: schedules[1] });
    fireEvent.click(screen.getByRole("button", { name: "실행 취소 (1)" }));
    await waitFor(() => expect(mocks.saveSchedule).toHaveBeenCalledWith({
      date: "2026-11-10", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "", undo: true,
      ifCurrent: scheduleContentKey(written),
    }, "s1"));
    expect(mocks.notify.success).toHaveBeenCalledWith("김가람 · 2026-11-10 근무를 이전 상태로 되돌렸습니다.");
  });

  it("할 일 카드는 할 일 창을, 체크는 완료 토글을 부른다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByText("약 챙기기").closest("button")!);
    expect(last("TodoModal")!.state).toEqual({ isOpen: true, mode: "edit", date: "2026-11-11", data: todos[0] });
    fireEvent.click(screen.getByRole("checkbox"));
    expect(mocks.toggleTodoDone).toHaveBeenCalledWith("t1", true);
    act(() => (last("TodoModal")!.onEdited as (before: Todo, written: Todo) => void)(todos[0], todos[0]));
    act(() => (last("TodoModal")!.onClose as () => void)());
    expect(last("TodoModal")!.state).toMatchObject({ isOpen: false });
    expect(screen.getByRole("button", { name: "실행 취소 (1)" })).toBeTruthy();
  });

  it("주거코치 근무 카드는 관리자에게만 편집 창을 연다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "주거코치" }));
    fireEvent.click(screen.getByTitle(/코치 1 · 09:00-18:00/));
    expect(last("HouseCoachModal")!.state).toEqual({ isOpen: true, mode: "edit", date: "2026-11-13", data: coachShifts[0] });
    act(() => (last("HouseCoachModal")!.onClose as () => void)());
    expect(last("HouseCoachModal")!.state).toMatchObject({ isOpen: false });
  });

  it("사회복지사에게 주거코치 근무는 조회만 — 눌러도 창이 없다", () => {
    renderCalendar(STAFF, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "주거코치" }));
    fireEvent.click(screen.getByTitle(/코치 1 · 09:00-18:00/));
    expect(screen.queryByTestId("HouseCoachModal")).toBeNull();
    expect(screen.getByTestId("ScheduleModal")).toBeTruthy();
  });
});

describe("보기·필터·내보내기", () => {
  it("목록·표로 바꾸면 기억하고, 표는 이달 근무만 받는다", async () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    const views = screen.getByLabelText("달력 보기 방식");
    fireEvent.click(within(views).getByRole("button", { name: "목록" }));
    expect(localStorage.getItem("calendarViewMode")).toBe("agenda");
    expect(screen.queryByRole("button", { name: "범위 선택" })).toBeNull();
    fireEvent.click(within(views).getByRole("button", { name: "표" }));
    await screen.findByTestId("MatrixView");
    expect(ids(last("MatrixView")!.schedules)).toEqual(["s1", "s2"]);
    expect(last("MatrixView")!.readOnly).toBe(false);
  });

  it("서비스 필터를 걸면 달력·엑셀식 인쇄·CSV가 같은 목록을 쓴다", async () => {
    const printWin = { close: vi.fn() };
    window.open = vi.fn(() => printWin) as unknown as typeof window.open;
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: /서비스 전체/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "자부담" }));
    expect(screen.queryByTitle(/김가람 · 활동지원/)).toBeNull();
    expect(screen.getByTitle(/김가람 · 자부담 · 인력 2/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "인쇄 형식 고르기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /엑셀식 근무표 인쇄/ }));
    await waitFor(() => expect(mocks.printLegacy).toHaveBeenCalledTimes(1));
    const [win, printed, year, month, titleName] = mocks.printLegacy.mock.calls[0];
    expect([win, ids(printed), year, month, titleName]).toEqual([printWin, ["s2"], 2026, 11, "김가람"]);

    fireEvent.click(screen.getByRole("button", { name: "인쇄 형식 고르기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /엑셀\(CSV\)로 저장/ }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1));
    const [csv, fileName] = mocks.download.mock.calls[0] as [string, string];
    expect(fileName).toBe("근무표-2026-11.csv");
    expect(csv.trim().split("\n")).toHaveLength(2);
    expect(csv).toContain("자부담");
  });

  it("인쇄는 마지막 형식(기본 달력)으로 화면의 calendar-printable을 연 창에 넘긴다", async () => {
    const printWin = { close: vi.fn() };
    window.open = vi.fn(() => printWin) as unknown as typeof window.open;
    const { container } = renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "인쇄 · 현재 달력 인쇄" }));
    expect(window.open).toHaveBeenCalledWith("", "_blank", "width=1280,height=900");
    await waitFor(() => expect(mocks.printCalendar).toHaveBeenCalledWith(printWin, "calendar-printable", 2026, 11, false));
    // 지원인력 1명만 고르면 그 사람의 근무표 — 이름을 숨기고 시간만 크게 인쇄한다.
    expect(container.querySelector(".calendar-root")!.classList.contains("print-time-only")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /지원인력 전체/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "인력 2" }));
    expect(container.querySelector(".calendar-root")!.classList.contains("print-time-only")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "인쇄 · 현재 달력 인쇄" }));
    await waitFor(() => expect(mocks.printCalendar).toHaveBeenLastCalledWith(printWin, "calendar-printable", 2026, 11, true));
  });

  it("범례는 서비스별·인력별로 바뀌고 끌기 안내는 닫으면 기억한다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    expect(screen.getByText("할 일(대상자별 색)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "인력별" }));
    expect(screen.queryByText("할 일(대상자별 색)")).toBeNull();
    expect(screen.getByText("인력 2", { selector: "span.text-foreground" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "범례" }));
    expect(screen.queryByText("인력 2", { selector: "span.text-foreground" })).toBeNull();

    expect(screen.getByText(/근무 카드를 다른 날짜로 끌어/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "안내 닫기" }));
    expect(screen.queryByText(/근무 카드를 다른 날짜로 끌어/)).toBeNull();
    expect(localStorage.getItem("calendarDragHintDismissed")).toBe("1");
  });

  it("사회복지사: '담당 대상자 전체 표시'는 담당만 고르고, 내 담당 단추·전체 해제로 바꾼다", () => {
    renderCalendar(STAFF);
    fireEvent.click(screen.getByRole("button", { name: "담당 대상자 전체 표시" }));
    expect(lastData()[3]).toEqual(["c1"]);
    // 대상자 필터 단추도 고른 1명의 이름을 보이므로 '내 담당' 줄의 눌림 단추로 찾는다.
    expect(screen.getByRole("button", { name: "김가람", pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "전체 해제" }));
    expect(lastData()[3]).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "김가람", pressed: false }));
    expect(lastData()[3]).toEqual(["c1"]);
  });

  it("사회복지사의 '다른 팀 근무표'와 도움말 창", () => {
    renderCalendar(STAFF);
    fireEvent.click(screen.getByRole("button", { name: /다른 팀 근무표/ }));
    expect(last("WorkerScheduleViewer")).toMatchObject({ workers, year: 2026, month: 11 });
    act(() => (last("WorkerScheduleViewer")!.onClose as () => void)());
    expect(screen.queryByTestId("WorkerScheduleViewer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /도움말/ }));
    expect(screen.getByRole("dialog", { name: "도움말 · 용어 안내" })).toBeTruthy();
  });

  it("끌기는 '복사' 토글을 복사 모드로, 권한과 실제 편집기를 넘긴다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    expect(mocks.dragCalls.at(-1)).toMatchObject({
      user: ADMIN, canWriteSelectedClient: true, canEditCoach: true, copyMode: false, editorApi: undefined, scenarioActive: false, clients, workers,
    });
    fireEvent.click(screen.getByRole("button", { name: "복사" }));
    expect(mocks.dragCalls.at(-1)!.copyMode).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "옮기기" }));
    expect(mocks.dragCalls.at(-1)!.copyMode).toBe(false);
  });
});
