// src/features/calendar/components/scenarioEditing.test.tsx
// @vitest-environment jsdom
// 시나리오(what-if) 편집에서 근무 창·끌기가 저장할 때의 판정 — 진짜 시나리오 편집기(`useScenarioEditor`의 스냅샷 api)를 끼워
// 실제 근무표와 같은 화면 흐름으로 돌린다. 서버 요청은 하나도 나가지 않는다(실제 경로 api는 비어 있는 가짜라 쓰면 실패한다).
//
// 3-2에서 시나리오 편집도 서버와 같은 판정(`validateScheduleSave`)으로 막기 시작했다. 겹침·한도·비활성 대상자·staff 담당은
// 시나리오에서도 막는다 — 아래 고정은 그 판정을 바꾸기 **전** 코드에서 통과시킨 것이다.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DragEndEvent } from "@dnd-kit/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, ScheduleModalState, ScheduleScenario, ScenarioSchedule, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  notify: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
  user: null as AppUser | null,
  subscribed: { cb: null as ((rows: ScheduleScenario[]) => void) | null },
  saveScenario: vi.fn(async (_input: unknown) => "scenario-1"),
}));

vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
// 실제 경로 api — 시나리오 편집에서 쓰이면 함수가 없어 실패한다.
vi.mock("@/services/schedule.service", () => ({ createLiveScheduleEditorApi: () => ({}) }));
vi.mock("@/services/worker-availability.service", () => ({ peekWorkerAvailability: async () => ({ weeklyByWorker: {} }) }));
vi.mock("@/services/todo.service", () => ({ saveTodo: vi.fn() }));
vi.mock("@/services/house-coach.service", () => ({ saveHouseCoachShift: vi.fn() }));
vi.mock("@/services/scenario.service", () => ({
  saveScenario: mocks.saveScenario,
  deleteScenario: vi.fn(async () => {}),
  subscribeScenariosByMonth: (_year: number, _month: number, _user: unknown, cb: (rows: ScheduleScenario[]) => void) => {
    mocks.subscribed.cb = cb;
    return () => { mocks.subscribed.cb = null; };
  },
}));

import { ScheduleModal } from "@/features/calendar/modals/ScheduleModal";
import { useCalendarDrag } from "@/features/calendar/components/useCalendarDrag";
import { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";

const ADMIN: AppUser = {
  uid: "admin-1", loginId: "admin", name: "관리자", role: "admin", roles: ["admin"],
  email: "admin@center.local", isActive: true, createdAt: "",
};
const STAFF: AppUser = {
  uid: "staff-1", loginId: "staff", name: "사회복지사", role: "staff", roles: ["staff"],
  email: "staff@center.local", isActive: true, createdAt: "",
};

const workers: Worker[] = [
  { id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "" },
  { id: "w2", name: "인력 2", role: "worker", isActive: true, createdAt: "" },
  { id: "w3", name: "인력 3", role: "worker", isActive: true, createdAt: "" },
  { id: "k1", name: "코치 1", role: "coach", isActive: true, createdAt: "" },
  { id: "w4", name: "인력 4", role: "worker", isActive: false, createdAt: "" },
];
// 대상자 1의 담당은 인력 1·2와 사회복지사. 인력 3·코치 1·인력 4는 담당이 아니다(시나리오를 만든 뒤 담당에서 빠졌거나
// 자동 생성이 넣은 경우). 대상자 2는 사회복지사 담당이 아니다. 대상자 9는 지운(비활성) 대상자다.
const c1: Client = { id: "c1", name: "대상자 1", assigneeIds: ["w1", "w2", "w4", "staff-1"], isActive: true, createdAt: "" };
const c2: Client = { id: "c2", name: "대상자 2", assigneeIds: ["w1", "w2", "w3"], isActive: true, createdAt: "" };
const c9: Client = { id: "c9", name: "대상자 9", assigneeIds: ["w1", "staff-1"], isActive: false, createdAt: "" };
const clients = [c1, c2, c9];
const HOLIDAYS = new Set<string>();
const DATE = "2026-08-12"; // 수요일

function row(id: string, over: Partial<ScenarioSchedule> = {}): ScenarioSchedule {
  return {
    id, date: DATE, clientId: "c1", clientName: "대상자 1", service: "활동지원", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "admin-1", updatedBy: "admin-1",
    createdAt: "", updatedAt: "", ...over,
  };
}

function scenarioOf(snapshot: ScenarioSchedule[]): ScheduleScenario {
  return {
    id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot, scopeClientIds: ["c1", "c2", "c9"],
    ownerId: "admin-1", createdBy: "admin-1", updatedBy: "admin-1", createdAt: "", updatedAt: "",
  } as ScheduleScenario;
}

type Editor = ReturnType<typeof useScenarioEditor>;

/** 시나리오 편집기를 열어 둔 근무표 — 근무 창(`modal`)이나 끌기(`drag`)가 그 스냅샷 api로 저장한다. */
function Harness({ captured, modal, copy }: {
  captured: { editor: Editor | null; drag: ((event: DragEndEvent) => Promise<void>) | null };
  modal?: ScheduleModalState;
  copy?: boolean;
}) {
  const editor = useScenarioEditor({
    user: mocks.user, year: 2026, month: 8, canWrite: true, clients, workers, holidaySet: HOLIDAYS,
  });
  const drag = useCalendarDrag({
    user: mocks.user, canWriteSelectedClient: true, canEditCoach: true, copyMode: copy ?? false, holidaySet: HOLIDAYS,
    clients, workers, editorApi: editor.isActive ? editor.editorApi : undefined, scenarioActive: editor.isActive,
  });
  captured.editor = editor;
  captured.drag = drag.handleDragEnd;
  if (!editor.isActive || !modal) return null;
  return (
    <ScheduleModal
      state={modal}
      clients={clients}
      workers={workers}
      holidays={HOLIDAYS}
      allMonthSchedules={editor.workingSnapshot as Schedule[]}
      onClose={onClose}
      editorApi={editor.editorApi}
    />
  );
}

const onClose = vi.fn();

async function openScenario(snapshot: ScenarioSchedule[], options: { modal?: ScheduleModalState; copy?: boolean } = {}) {
  const captured = { editor: null as Editor | null, drag: null as ((event: DragEndEvent) => Promise<void>) | null };
  render(<Harness captured={captured} {...options} />);
  await act(async () => { mocks.subscribed.cb?.([scenarioOf(snapshot)]); });
  await act(async () => { captured.editor!.openScenario("scenario-1"); });
  return captured;
}

const editState = (data: ScenarioSchedule): ScheduleModalState => ({ isOpen: true, mode: "edit", date: data.date, data: data as Schedule });

function dragEvent(item: ScenarioSchedule, targetDate: string): DragEndEvent {
  return {
    active: { data: { current: { type: "schedule", item, sourceDate: item.date } } },
    over: { data: { current: { date: targetDate } } },
  } as unknown as DragEndEvent;
}

async function clickSave() {
  fireEvent.click(await screen.findByRole("button", { name: "저장" }));
}

beforeEach(() => {
  mocks.user = ADMIN;
  mocks.notify.mockClear();
  mocks.notify.success.mockClear();
  mocks.notify.error.mockClear();
  mocks.saveScenario.mockClear();
  onClose.mockClear();
});
afterEach(cleanup);

describe("시나리오 편집 — 근무 창(고정: 판정을 바꾸기 전 코드에서 통과)", () => {
  it("담당 인력의 근무를 고치면 서버 요청 없이 스냅샷에 들어간다", async () => {
    const editing = row("s1", { note: "메모" });
    const captured = await openScenario([editing], { modal: editState(editing) });
    fireEvent.change(screen.getByLabelText("시작"), { target: { value: "10:00" } });

    await clickSave();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(captured.editor!.workingSnapshot.find((item) => item.id === "s1")).toMatchObject({ startTime: "10:00", note: "메모" });
    expect(mocks.notify.success).toHaveBeenCalledWith("수정됐습니다.");
  });

  it("같은 근무자 겹침은 시나리오에서도 막는다 — 스냅샷은 그대로", async () => {
    const editing = row("s1");
    const elsewhere = row("s2", { clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "13:00" });
    const captured = await openScenario([editing, elsewhere], { modal: editState(editing) });

    await clickSave();

    expect((await screen.findByRole("alert")).textContent).toContain("이미 배정되어 있습니다");
    expect(onClose).not.toHaveBeenCalled();
    expect(captured.editor!.workingSnapshot).toEqual([editing, elsewhere]);
  });

  it("시니어 일일 3시간(하드)은 시나리오에서도 막는다", async () => {
    const editing = row("s1", { service: "시니어", startTime: "13:00", endTime: "15:00", hours: 2 });
    const morning = row("s2", { service: "시니어", clientId: "c2", clientName: "대상자 2", startTime: "09:00", endTime: "11:00", hours: 2 });
    const captured = await openScenario([editing, morning], { modal: editState(editing) });

    await clickSave();

    expect((await screen.findByRole("alert")).textContent).toBe("일일 3시간을 초과합니다. (현재 2시간 + 신규 2.0시간)");
    expect(captured.editor!.workingSnapshot).toEqual([editing, morning]);
  });

  it("지운(비활성) 대상자의 근무는 시나리오에서도 고칠 수 없다", async () => {
    const editing = row("s1", { clientId: "c9", clientName: "대상자 9" });
    const captured = await openScenario([editing], { modal: editState(editing) });

    await clickSave();

    expect((await screen.findByRole("alert")).textContent).toBe("비활성화된 대상자입니다. 대상자 목록을 새로고침해 주세요.");
    expect(onClose).not.toHaveBeenCalled();
    expect(captured.editor!.workingSnapshot).toEqual([editing]);
  });

  it("사회복지사는 시나리오에서도 담당하지 않는 대상자의 근무를 고칠 수 없다", async () => {
    mocks.user = STAFF;
    const editing = row("s1", { clientId: "c2", clientName: "대상자 2" });
    const captured = await openScenario([editing], { modal: editState(editing) });

    await clickSave();

    expect((await screen.findByRole("alert")).textContent).toBe("담당하지 않는 대상자의 일정을 수정할 수 없습니다.");
    expect(captured.editor!.workingSnapshot).toEqual([editing]);
  });
});

describe("시나리오 편집 — 끌기(고정: 판정을 바꾸기 전 코드에서 통과)", () => {
  it("담당 인력의 근무를 옮기면 스냅샷의 날짜가 바뀐다", async () => {
    const moving = row("s1");
    const captured = await openScenario([moving]);

    await act(() => captured.drag!(dragEvent(moving, "2026-08-13")));

    expect(captured.editor!.workingSnapshot).toEqual([expect.objectContaining({ id: "s1", date: "2026-08-13" })]);
    expect(mocks.notify.success).toHaveBeenCalledWith("이동됐습니다.");
  });

  it("도착 날짜의 같은 근무자 겹침은 시나리오에서도 막는다", async () => {
    const moving = row("s1");
    const there = row("s2", { date: "2026-08-13", clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "13:00" });
    const captured = await openScenario([moving, there]);

    await act(() => captured.drag!(dragEvent(moving, "2026-08-13")));

    expect(mocks.notify.error).toHaveBeenCalledWith(expect.stringContaining("이미 배정되어 있습니다"));
    expect(captured.editor!.workingSnapshot).toEqual([moving, there]);
    expect(mocks.notify.success).not.toHaveBeenCalled();
  });
});

// 사용자 결정 2026-11-18: 시나리오에서는 배정할 수 없는 인력(담당 아님·지원인력 역할 없음·사용 중지·목록에 없음)만 막지 않는다.
// 시나리오에 넣고 "반영할 때 막힌다"고 알린다 — 그 근무도 겹침·한도·대상자·staff 담당 판정은 그대로 받는다.
// (3-2부터 이 판정이 시나리오에서도 막았다 — 아래 '넣는다' 테스트는 바꾸기 전 코드에서 실패한다.)
describe("시나리오 편집 — 배정할 수 없는 인력은 경고만 하고 넣는다", () => {
  const NOT_ASSIGNED = "시나리오에 넣었습니다. 다만 인력 3 님은 이 대상자의 담당 지원인력이 아니라 반영할 때 막힙니다 — 관리 › 대상자에서 담당을 먼저 추가하세요.";

  it("근무 창: 담당이 아닌 인력의 근무를 고치면 스냅샷에 들어가고, 성공 안내 대신 경고가 뜬다", async () => {
    const editing = row("s1", { workerId: "w3", workerName: "인력 3" });
    const captured = await openScenario([editing], { modal: editState(editing) });
    fireEvent.change(screen.getByLabelText("시작"), { target: { value: "10:00" } });

    await clickSave();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(captured.editor!.workingSnapshot).toEqual([
      expect.objectContaining({ id: "s1", workerId: "w3", workerName: "인력 3", startTime: "10:00" }),
    ]);
    expect(mocks.notify).toHaveBeenCalledWith(NOT_ASSIGNED, { icon: "⚠️", duration: 8000 });
    expect(mocks.notify.success).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["지원인력 역할이 없는 인력(주거코치만)", "k1", "코치 1",
      "시나리오에 넣었습니다. 다만 코치 1 님은 지원인력 역할이 없어 반영할 때 막힙니다 — 다른 지원인력으로 바꾸거나 관리 › 지원인력·계정에서 역할을 먼저 추가하세요."],
    ["사용 중지된 인력", "w4", "인력 4",
      "시나리오에 넣었습니다. 다만 인력 4 님은 사용 중지된 계정이라 반영할 때 막힙니다 — 다른 지원인력으로 바꾸거나 관리 › 지원인력·계정에서 계정을 다시 켜세요."],
    ["목록에 없는 인력 — 이름은 그대로 남는다", "gone", "옛 인력",
      "시나리오에 넣었습니다. 다만 옛 인력 님은 사용 중지됐거나 지원인력 목록에 없어 반영할 때 막힙니다 — 다른 지원인력으로 바꾸세요."],
  ])("근무 창: %s도 넣고 이유에 맞는 경고를 띄운다", async (_name, workerId, workerName, warning) => {
    const editing = row("s1", { workerId, workerName });
    const captured = await openScenario([editing], { modal: editState(editing) });

    await clickSave();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(captured.editor!.workingSnapshot).toEqual([expect.objectContaining({ id: "s1", workerId, workerName })]);
    expect(mocks.notify).toHaveBeenCalledWith(warning, { icon: "⚠️", duration: 8000 });
  });

  it("근무 창: 담당이 아니어도 같은 근무자 겹침은 막는다 — 배정 문구가 아니라 겹침 문구", async () => {
    const editing = row("s1", { workerId: "w3", workerName: "인력 3" });
    const elsewhere = row("s2", { clientId: "c2", clientName: "대상자 2", workerId: "w3", workerName: "인력 3", startTime: "10:00", endTime: "13:00" });
    const captured = await openScenario([editing, elsewhere], { modal: editState(editing) });

    await clickSave();

    expect((await screen.findByRole("alert")).textContent).toBe("지원인력이 10:00~13:00에 이미 배정되어 있습니다.");
    expect(captured.editor!.workingSnapshot).toEqual([editing, elsewhere]);
    expect(mocks.notify).not.toHaveBeenCalledWith(NOT_ASSIGNED, expect.anything());
  });

  it("근무 창: 담당이 아니어도 시니어 일일 3시간(하드)은 막는다", async () => {
    const editing = row("s1", { service: "시니어", workerId: "w3", workerName: "인력 3", startTime: "13:00", endTime: "15:00", hours: 2 });
    const morning = row("s2", { service: "시니어", clientId: "c2", clientName: "대상자 2", workerId: "w3", workerName: "인력 3", startTime: "09:00", endTime: "11:00", hours: 2 });
    const captured = await openScenario([editing, morning], { modal: editState(editing) });

    await clickSave();

    expect((await screen.findByRole("alert")).textContent).toBe("일일 3시간을 초과합니다. (현재 2시간 + 신규 2.0시간)");
    expect(captured.editor!.workingSnapshot).toEqual([editing, morning]);
  });

  it("근무 창: 담당이 아니어도 지운(비활성) 대상자는 막는다", async () => {
    const editing = row("s1", { clientId: "c9", clientName: "대상자 9", workerId: "w3", workerName: "인력 3" });
    const captured = await openScenario([editing], { modal: editState(editing) });

    await clickSave();

    expect((await screen.findByRole("alert")).textContent).toBe("비활성화된 대상자입니다. 대상자 목록을 새로고침해 주세요.");
    expect(captured.editor!.workingSnapshot).toEqual([editing]);
  });

  it("근무 창: 담당이 아니어도 사회복지사의 담당 아닌 대상자는 막는다", async () => {
    mocks.user = STAFF;
    const editing = row("s1", { clientId: "c2", clientName: "대상자 2", workerId: "k1", workerName: "코치 1" });
    const captured = await openScenario([editing], { modal: editState(editing) });

    await clickSave();

    expect((await screen.findByRole("alert")).textContent).toBe("담당하지 않는 대상자의 일정을 수정할 수 없습니다.");
    expect(captured.editor!.workingSnapshot).toEqual([editing]);
  });

  it("끌기 이동: 담당이 아닌 인력의 근무도 옮기고, '이동됐습니다' 대신 경고가 뜬다", async () => {
    const moving = row("s1", { workerId: "w3", workerName: "인력 3" });
    const captured = await openScenario([moving]);

    await act(() => captured.drag!(dragEvent(moving, "2026-08-13")));

    expect(captured.editor!.workingSnapshot).toEqual([expect.objectContaining({ id: "s1", date: "2026-08-13", workerName: "인력 3" })]);
    expect(mocks.notify).toHaveBeenCalledWith(NOT_ASSIGNED, { icon: "⚠️", duration: 8000 });
    expect(mocks.notify.success).not.toHaveBeenCalled();
    expect(mocks.notify.error).not.toHaveBeenCalled();
  });

  it("끌기 복사: 목록에 없는 인력의 근무도 복사하고 이름을 그대로 남긴다", async () => {
    const source = row("s1", { workerId: "gone", workerName: "옛 인력" });
    const captured = await openScenario([source], { copy: true });

    await act(() => captured.drag!(dragEvent(source, "2026-08-13")));

    expect(captured.editor!.workingSnapshot).toEqual([
      source,
      expect.objectContaining({ date: "2026-08-13", workerId: "gone", workerName: "옛 인력" }),
    ]);
    expect(mocks.notify).toHaveBeenCalledWith(
      "시나리오에 넣었습니다. 다만 옛 인력 님은 사용 중지됐거나 지원인력 목록에 없어 반영할 때 막힙니다 — 다른 지원인력으로 바꾸세요.",
      { icon: "⚠️", duration: 8000 },
    );
  });

  it("끌기 이동: 담당이 아니어도 도착 날짜의 겹침은 막는다", async () => {
    const moving = row("s1", { workerId: "w3", workerName: "인력 3" });
    const there = row("s2", { date: "2026-08-13", clientId: "c2", clientName: "대상자 2", workerId: "w3", workerName: "인력 3", startTime: "10:00", endTime: "13:00" });
    const captured = await openScenario([moving, there]);

    await act(() => captured.drag!(dragEvent(moving, "2026-08-13")));

    expect(mocks.notify.error).toHaveBeenCalledWith("지원인력이 10:00~13:00에 이미 배정되어 있습니다.");
    expect(captured.editor!.workingSnapshot).toEqual([moving, there]);
  });
});
