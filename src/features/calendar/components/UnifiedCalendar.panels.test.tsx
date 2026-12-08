// src/features/calendar/components/UnifiedCalendar.panels.test.tsx
// @vitest-environment jsdom
// 근무표 화면(UnifiedCalendar)의 창 배선 둘째 묶음 — 이달 채우기 드로어, 범위 선택·일괄 작성/수정, 이달 삭제,
// 시나리오 모드, 주소 바로 가기(?open=). 오케스트레이터를 나누기 **전에** 옛 코드에서 통과시킨 특성 테스트다(A5-051).
// 가짜 I/O와 대역은 UnifiedCalendar.behaviour.test.tsx와 같다 — vi.mock은 파일마다 걸어야 하고, vitest를 import하는
// 공용 도우미는 테스트 파일이 아니면 구조 규칙(패키지 정책)에 걸려 각 파일에 둔다.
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
    emitScenarios: null as ((items: ScheduleScenario[]) => void) | null,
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
    mocks.emitScenarios = args[3] as (items: ScheduleScenario[]) => void;
    mocks.emitScenarios(mocks.scenarios);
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

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as AppUser;
// 사회복지사는 c1 담당이고 c2는 팀(2팀)으로만 본다 — 볼 수는 있어도 쓸 수는 없다.
const STAFF = { uid: "staff-1", name: "복지사", role: "staff", roles: ["staff"], teams: ["2팀"], isActive: true } as AppUser;

const clients: Client[] = [
  { id: "c1", name: "김가람", team: "1팀", assignedStaffIds: ["staff-1", "w1", "w2"], isActive: true, createdAt: "" },
  { id: "c2", name: "이나래", team: "2팀", assignedStaffIds: ["staff-2", "w1"], isActive: true, createdAt: "" },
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

function openFill(item: string) {
  fireEvent.click(screen.getByRole("button", { name: "이달 채우기" }));
  fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(item) }));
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

const scenario: ScheduleScenario = {
  id: "sc1", name: "안 A", year: 2026, month: 11, ownerId: "admin-1", createdBy: "admin-1", updatedBy: "admin-1", createdAt: "", updatedAt: "",
  snapshot: [shift("x1", "2026-11-15", { workerId: "w2", workerName: "인력 2" })],
};

describe("이달 채우기 — 일괄 작업 드로어", () => {
  it.each([
    ["지난달 복사", "MonthCopyPanel", false],
    ["반복 패턴 적용", "PatternApplyPanel", true],
    ["파일에서 가져오기", "ScheduleImportPanel", false],
    ["바우처 조정 제안", "VoucherAutoFillPanel", true],
    ["자동 생성", "AutoRosterPanel", true],
  ] as const)("%s → %s를 열고(이월 이력 읽기 %s) 닫는다", async (item, panel, readsHistory) => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    openFill(item);
    await screen.findByTestId(panel);
    expect(lastData()[4]).toBe(readsHistory);
    act(() => (last(panel)!.onClose as () => void)());
    expect(screen.queryByTestId(panel)).toBeNull();
    expect(lastData()[4]).toBe(false);
  });

  it("드로어는 같은 달·고른 대상자·화면 필터·실제 근무를 받고, 바우처 제안에서 자동 생성으로 넘어간다", async () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    openFill("지난달 복사");
    await screen.findByTestId("MonthCopyPanel");
    expect(last("MonthCopyPanel")).toMatchObject({
      year: 2026, month: 11, clients, selectedClientIds: ["c1"], filterWorkers: [], filterServices: [], user: ADMIN, validationScope: null,
    });
    openFill("파일에서 가져오기");
    await screen.findByTestId("ScheduleImportPanel");
    expect(ids(last("ScheduleImportPanel")!.clients)).toEqual(["c1", "c2"]);
    openFill("반복 패턴 적용");
    await screen.findByTestId("PatternApplyPanel");
    expect(last("PatternApplyPanel")).toMatchObject({ existingSchedules: schedules, selectedClientIds: ["c1"], historicalLoadFailed: false, historicalLoading: false });
    openFill("바우처 조정 제안");
    await screen.findByTestId("VoucherAutoFillPanel");
    expect(last("VoucherAutoFillPanel")).toMatchObject({ currentSchedules: schedules, selectedClientIds: ["c1"] });
    act(() => (last("VoucherAutoFillPanel")!.onOpenAutoRoster as () => void)());
    expect(screen.queryByTestId("VoucherAutoFillPanel")).toBeNull();
    await screen.findByTestId("AutoRosterPanel");
    expect(last("AutoRosterPanel")).toMatchObject({ workers, currentSchedules: schedules, selectedClientIds: ["c1"] });
  });

  it("지난달 복사는 화면 필터 3축을 제자리로 받는다 — 지원인력·바우처 축이 서로 바뀌지 않는다", async () => {
    // 두 축 모두 string[]라 묶음(filters)에서 자리가 바뀌어도 타입이 통과한다. 빈 배열로는 바뀐 것을 못 잡아
    // 실제 값을 건다 — 화면과 다른 필터로 복사하면 화면에 없는 근무가 복사된다(matchesCalendarFilter).
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: /지원인력 전체/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "인력 2" }));
    fireEvent.click(screen.getByRole("button", { name: /바우처 전체/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "자부담" }));
    openFill("지난달 복사");
    await screen.findByTestId("MonthCopyPanel");
    expect(last("MonthCopyPanel")).toMatchObject({ selectedClientIds: ["c1"], filterWorkers: ["w2"], filterServices: ["자부담"] });
  });

  it("빈 달 안내는 이달 채우기와 같은 여는 동작을 쓴다(시나리오에서는 감춘다)", async () => {
    mocks.data = calendarData({ schedules: [] });
    renderCalendar(ADMIN, { initialClients: ["c1"], initialScenarioId: "sc1" });
    // 안내는 판정이 600ms 그대로일 때만 뜬다(EmptyMonthBanner).
    expect(await screen.findByText(/김가람 님의 11월 근무가 아직 없습니다/, undefined, { timeout: 2000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "지난달에서 복사" }));
    await screen.findByTestId("MonthCopyPanel");
    act(() => mocks.emitScenarios!([{ ...scenario, snapshot: [] }]));
    expect(screen.queryByText(/근무가 아직 없습니다/)).toBeNull();
  });

  it("대상자 없이 지난달 복사를 누르면 '대상자를 선택해주세요.'", async () => {
    renderCalendar(ADMIN);
    openFill("지난달 복사");
    expect(mocks.notify.error).toHaveBeenCalledWith("대상자를 선택해주세요.");
    await act(async () => {});
    expect(screen.queryByTestId("MonthCopyPanel")).toBeNull();
  });
});

describe("범위 선택·일괄 작성/수정", () => {
  it("범위 선택으로 날짜를 고르면 일괄 작성은 그 날짜·대상자로, 닫으면 선택이 비고 일괄 수정은 그 날짜 근무로", async () => {
    const { container } = renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "범위 선택" }));
    expect(screen.getByRole("button", { name: "범위 선택" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(cell(container, 10));
    fireEvent.click(cell(container, 12));
    expect(screen.getByText(/11\/10~11\/12 · 2일/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "일괄 작성" }));
    await screen.findByTestId("BulkSchedulePanel");
    const create = last("BulkSchedulePanel")!;
    expect([create.mode, create.selectedDates, ids(create.editTargets), create.presetClientId])
      .toEqual(["create", ["2026-11-10", "2026-11-12"], ["s1", "s2"], "c1"]);
    fireEvent.click(screen.getByRole("button", { name: "일괄 작업 패널 닫기" }));
    expect(screen.queryByTestId("BulkSchedulePanel")).toBeNull();
    expect(screen.queryByText(/11\/10~11\/12/)).toBeNull();
    // Ctrl+Enter도 일괄 작성을 연다(선택이 있을 때만).
    fireEvent.click(cell(container, 20));
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    await screen.findByTestId("BulkSchedulePanel");
    expect([last("BulkSchedulePanel")!.mode, last("BulkSchedulePanel")!.selectedDates]).toEqual(["create", ["2026-11-20"]]);
    fireEvent.click(screen.getByRole("button", { name: "일괄 작업 패널 닫기" }));

    fireEvent.click(cell(container, 12));
    fireEvent.click(screen.getByRole("button", { name: "일괄 수정 (이 날짜 1건)" }));
    await screen.findByTestId("BulkSchedulePanel");
    expect([last("BulkSchedulePanel")!.mode, ids(last("BulkSchedulePanel")!.editTargets)]).toEqual(["edit", ["s2"]]);
  });

  it("근무 창이 열려 있는 동안 Ctrl+Enter는 일괄 작성을 열지 않는다 — 창을 닫으면 다시 연다", async () => {
    // 열린 창 판정(isEditModalOpen)은 실행 취소와 범위 선택 단축키가 함께 쓴다 — 둘째 배선을 화면에서 고정한다.
    const { container } = renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(cell(container, 20), { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "근무 추가" }));
    expect(last("ScheduleModal")!.state).toMatchObject({ isOpen: true });
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    await act(async () => {});
    expect(screen.queryByTestId("BulkSchedulePanel")).toBeNull();
    // 대조: 같은 선택으로 창을 닫으면 Ctrl+Enter가 일괄 작성을 연다(선택이 살아 있었다는 증거).
    act(() => (last("ScheduleModal")!.onClose as () => void)());
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    await screen.findByTestId("BulkSchedulePanel");
    expect([last("BulkSchedulePanel")!.mode, last("BulkSchedulePanel")!.selectedDates]).toEqual(["create", ["2026-11-20"]]);
  });

  it("근무 카드를 shift+클릭으로 고르면 일괄 수정은 고른 것만", async () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByTitle(/김가람 · 활동지원 · 인력 1/), { shiftKey: true });
    expect(last("ScheduleModal")!.state).toMatchObject({ isOpen: false });
    fireEvent.click(screen.getByRole("button", { name: "일괄 수정 (고른 1건)" }));
    await screen.findByTestId("BulkSchedulePanel");
    expect([last("BulkSchedulePanel")!.mode, ids(last("BulkSchedulePanel")!.editTargets)]).toEqual(["edit", ["s1"]]);
  });
});

describe("이달 근무 삭제", () => {
  it("확인 창에 범위와 건수를 보이고 화면에 보이는 근무·할 일만 지운다", async () => {
    window.confirm = vi.fn(() => true);
    mocks.deleteSchedulesBatch.mockResolvedValue(undefined);
    mocks.deleteTodosBatch.mockResolvedValue(undefined);
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "기타 작업" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /이달 근무 삭제/ }));
    expect(window.confirm).toHaveBeenCalledWith("2026년 11월 [대상자 \"김가람\"] 데이터를 삭제합니다.\n근무 2건 · 할 일 1건");
    await waitFor(() => expect(mocks.deleteSchedulesBatch).toHaveBeenCalledWith(["s1", "s2"], expect.any(Function)));
    expect(mocks.deleteTodosBatch).toHaveBeenCalledWith(["t1"], expect.any(Function));
  });
});

describe("시나리오", () => {
  it("⋯ → 시나리오 비교는 관리 드로어를 연다 — 복제 원본은 고른 대상자의 이달 근무", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"] });
    fireEvent.click(screen.getByRole("button", { name: "기타 작업" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /시나리오 비교/ }));
    expect(last("ScenarioPanel")).toMatchObject({ year: 2026, month: 11, scenarios: [], activeId: null, sourceCount: 2, canCreate: true });
    act(() => (last("ScenarioPanel")!.onClose as () => void)());
    expect(screen.queryByTestId("ScenarioPanel")).toBeNull();
  });

  it("주소의 시나리오를 열면 스냅샷을 그리고 근무는 스냅샷 편집기로, 나머지 쓰기는 막는다", async () => {
    mocks.scenarios = [scenario];
    const { container } = renderCalendar(ADMIN, { initialClients: ["c1"], initialScenarioId: "sc1" });
    expect(screen.getByText(/안 A/)).toBeTruthy();
    expect(within(cell(container, 15)).getByTitle(/김가람 · 활동지원 · 인력 2/)).toBeTruthy();
    expect(screen.queryByTitle(/인력 1 · 09:00-12:00/)).toBeNull();
    expect(mocks.dragCalls.at(-1)).toMatchObject({ scenarioActive: true });
    expect(mocks.dragCalls.at(-1)!.editorApi).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "근무 추가" }));
    const modal = last("ScheduleModal")!;
    expect(modal.state).toMatchObject({ isOpen: true, mode: "create" });
    expect(modal.editorApi).toBe(mocks.dragCalls.at(-1)!.editorApi);
    expect(modal.onEdited).toBeUndefined();

    const blocked = "시나리오에서는 근무만 편집할 수 있어요. (할일·주거코치는 실제 데이터)";
    fireEvent.click(cell(container, 20));
    fireEvent.click(within(screen.getByText("11월 20일 (금요일)").parentElement!).getByRole("button", { name: /할 일 추가/ }));
    fireEvent.click(screen.getByText("약 챙기기").closest("button")!);
    fireEvent.click(screen.getByRole("button", { name: "범위 선택" }));
    openFill("지난달 복사");
    fireEvent.click(screen.getByRole("button", { name: "기타 작업" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /이달 근무 삭제/ }));
    expect(mocks.notify.mock.calls.filter(([message]) => message === blocked)).toHaveLength(5);
    expect(last("TodoModal")!.state).toMatchObject({ isOpen: false });
    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();
    await act(async () => {});
    expect(screen.queryByTestId("MonthCopyPanel")).toBeNull();
    expect(screen.queryByText(/11\/\d+ · \d+일/)).toBeNull();
  });

  it("시나리오가 열리면 실행 취소를 감추고, 근무 수정은 실행 취소 스택에 넣지 않는다", () => {
    renderCalendar(ADMIN, { initialClients: ["c1"], initialScenarioId: "sc1" });
    fireEvent.click(screen.getByTitle(/김가람 · 활동지원 · 인력 1/));
    act(() => (last("ScheduleModal")!.onEdited as (before: Schedule) => void)(schedules[1]));
    expect(screen.getByRole("button", { name: "실행 취소 (1)" })).toBeTruthy();
    act(() => mocks.emitScenarios!([scenario]));
    expect(screen.getByText(/안 A/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /실행 취소/ })).toBeNull();
  });

  it("배너의 '원본과 비교'·'실제로 적용'은 실제 근무와 스냅샷의 차이를 보인다", () => {
    mocks.scenarios = [scenario];
    renderCalendar(ADMIN, { initialClients: ["c1"], initialScenarioId: "sc1" });
    fireEvent.click(screen.getByRole("button", { name: "원본과 비교" }));
    expect(last("ScenarioComparePanel")).toMatchObject({ year: 2026, month: 11, monthPrefix: "2026-11-", original: schedules, clients });
    expect(ids(last("ScenarioComparePanel")!.snapshot)).toEqual(["x1"]);
    fireEvent.click(screen.getByRole("button", { name: "실제로 적용" }));
    expect(last("ScenarioApplyModal")).toMatchObject({
      isOpen: true, name: "안 A", year: 2026, month: 11, addedCount: 1, removedCount: 2, keptCount: 0, scopeLabel: "대상자 1명", applying: false,
    });
  });
});

describe("주소 바로 가기(?open=)", () => {
  it("add: 담당이 확인되면 근무 창을 열고 주소의 open을 지운다", () => {
    window.history.replaceState(null, "", "/calendar?open=add&clients=c1");
    renderCalendar(STAFF, { initialClients: ["c1"], launchAction: "add" });
    expect(last("ScheduleModal")!.state).toEqual({ isOpen: true, mode: "create", date: "2026-11-18", data: null, presetClientId: "c1" });
    expect(window.location.search).toBe("?clients=c1");
  });

  it("add: 대상자가 없으면 고르라고 안내하고 open을 지운다", () => {
    window.history.replaceState(null, "", "/calendar?open=add");
    renderCalendar(STAFF, { launchAction: "add" });
    expect(mocks.notify).toHaveBeenCalledWith("먼저 위 ‘대상자’ 필터에서 담당 대상자를 선택하세요.", { icon: "ℹ️" });
    expect(window.location.search).toBe("");
  });

  it("summary는 현황을, worker-schedule은 사회복지사에게만 다른 팀 근무표를 연다", () => {
    window.history.replaceState(null, "", "/calendar?open=summary");
    const first = renderCalendar(ADMIN, { launchAction: "summary" });
    expect(screen.getByTestId("SummaryPanel")).toBeTruthy();
    expect(window.location.search).toBe("");
    first.unmount();

    window.history.replaceState(null, "", "/calendar?open=worker-schedule");
    const second = renderCalendar(ADMIN, { launchAction: "worker-schedule" });
    expect(screen.queryByTestId("WorkerScheduleViewer")).toBeNull();
    expect(window.location.search).toBe("");
    second.unmount();

    window.history.replaceState(null, "", "/calendar?open=worker-schedule");
    renderCalendar(STAFF, { launchAction: "worker-schedule" });
    expect(last("WorkerScheduleViewer")).toMatchObject({ workers, year: 2026, month: 11 });
  });
});
