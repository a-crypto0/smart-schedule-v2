// src/features/calendar/modals/ScheduleModal.behaviour.test.tsx
// @vitest-environment jsdom
// 근무 창의 저장 밖 흐름 — 열기·초기값, 고치면 오류 지우기, 삭제(권한·확인·실패·되돌리기 실패·잠금), 자동 추천(조회 범위·순서·안내),
// 계산 미리보기(가산 일 4h 캡), 2인 지원 짝 미리보기. 컴포넌트를 훅으로 나누기 **전에** 써서 옛 코드에서 통과시킨 특성 테스트다(A5-052).
// 저장 흐름은 ScheduleModal.saveFlow.test.tsx가 고정한다. 화면 바깥에서 보이는 것만 본다 — 안쪽 구조가 바뀌어도 그대로 통과해야 한다.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { AppUser, Client, Schedule, ScheduleModalState, Worker } from "@/types";
import { ScheduleModal } from "./ScheduleModal";

const mocks = vi.hoisted(() => {
  const notify = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() });
  return { notify, user: null as AppUser | null };
});

vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/services/schedule.service", () => ({ createLiveScheduleEditorApi: () => ({}) }));
vi.mock("@/services/worker-availability.service", () => ({ peekWorkerAvailability: async () => ({ weeklyByWorker: {} }) }));

const ADMIN: AppUser = {
  uid: "admin-1", loginId: "admin", name: "관리자", role: "admin", roles: ["admin"],
  email: "admin@center.local", isActive: true, createdAt: "",
};
const STAFF: AppUser = {
  uid: "staff-1", loginId: "staff", name: "사회복지사", role: "staff", roles: ["staff"],
  email: "staff@center.local", isActive: true, createdAt: "",
};
const WORKER_USER: AppUser = {
  uid: "w1", loginId: "w1", name: "가영", role: "worker", roles: ["worker"],
  email: "w1@center.local", isActive: true, createdAt: "",
};

// 이름순(가나다)과 넘겨준 순서가 다르다 — 화면은 이름순으로 고르고 추천도 그 순서로 조회한다.
const workers: Worker[] = [
  { id: "w3", name: "다현", role: "worker", isActive: true, createdAt: "" },
  { id: "w1", name: "가영", role: "worker", isActive: true, createdAt: "" },
  { id: "w2", name: "나래", role: "worker", isActive: true, createdAt: "" },
];
const c1: Client = { id: "c1", name: "대상자 1", assigneeIds: ["w1", "w2", "w3", "staff-1"], isActive: true, createdAt: "" };
const c2: Client = { id: "c2", name: "대상자 2", assigneeIds: ["w1", "w2", "w3"], isActive: true, createdAt: "" };
const c3NoWorkers: Client = { id: "c3", name: "대상자 3", assigneeIds: [], isActive: true, createdAt: "" };

const DATE = "2026-08-12"; // 수요일
const SUNDAY = "2026-08-16"; // 일요일 — 활동지원 가산 50%

function shift(id: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, date: DATE, clientId: "c1", clientName: "대상자 1", service: "활동지원", workerId: "w1", workerName: "가영",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "admin-1", updatedBy: "admin-1",
    createdAt: "", updatedAt: "", ...over,
  };
}

function makeApi(validation: Schedule[] = []): ScheduleEditorApi {
  return {
    saveSchedule: vi.fn().mockResolvedValue(undefined),
    saveSchedules: vi.fn().mockResolvedValue(undefined),
    deleteSchedule: vi.fn().mockResolvedValue(undefined),
    fetchSchedulesForMutationScope: vi.fn().mockResolvedValue(validation),
    fetchCareCoachAnnualSchedules: vi.fn().mockResolvedValue([]),
  };
}

interface Setup {
  state: ScheduleModalState;
  validation?: Schedule[];
  month?: Schedule[];
  clients?: Client[];
}

function setup({ state, validation = [], month = [], clients = [c1, c2, c3NoWorkers] }: Setup) {
  const api = makeApi(validation);
  const onClose = vi.fn();
  const onEdited = vi.fn();
  const props = { clients, workers, holidays: new Set<string>(), allMonthSchedules: month, onClose, onEdited, editorApi: api };
  const view = render(<ScheduleModal state={state} {...props} />);
  const rerender = (next: ScheduleModalState) => view.rerender(<ScheduleModal state={next} {...props} />);
  return { api, onClose, onEdited, rerender, container: view.container };
}

const edit = (data: Schedule): ScheduleModalState => ({ isOpen: true, mode: "edit", date: data.date, data });
const create = (presetClientId = "c1"): ScheduleModalState => ({ isOpen: true, mode: "create", date: DATE, data: null, presetClientId });

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement;
const alerts = () => screen.queryAllByRole("alert").map((node) => node.textContent);
// 추천 칩 — 제목이 가능/겹침을 말한다(자동 추천 단추의 제목과 구분).
const chips = () => screen.queryAllByTitle(/^해당 시간( 배정 가능|에 다른 근무와 겹침)$/).map((node) => node.textContent);

beforeEach(() => {
  mocks.user = ADMIN;
  mocks.notify.mockClear();
  mocks.notify.success.mockClear();
  mocks.notify.error.mockClear();
  mocks.notify.dismiss.mockClear();
});
afterEach(cleanup);

describe("근무 창 — 열기·초기값", () => {
  it("닫혀 있거나 날짜가 없으면 아무것도 그리지 않는다", () => {
    const { container, rerender } = setup({ state: { isOpen: false, mode: "create", date: DATE, data: null } });
    expect(container.innerHTML).toBe("");
    rerender({ isOpen: true, mode: "create", date: null, data: null });
    expect(container.innerHTML).toBe("");
  });

  it("추가: 고른 대상자를 미리 채우고 기본값(첫 서비스·09:00~12:00·인력 미선택)으로 연다 — 삭제 단추 없음", () => {
    setup({ state: create() });
    expect(screen.getByRole("dialog", { name: "근무 추가" })).toBeTruthy();
    expect(field("날짜").value).toBe(DATE);
    expect(field("대상자").value).toBe("c1");
    expect(field("서비스").value).toBe("활동지원");
    expect(field("지원인력").value).toBe("");
    expect(field("시작").value).toBe("09:00");
    expect(field("종료").value).toBe("12:00");
    expect(field("메모").value).toBe("");
    expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
    // 지원인력은 담당 인력만, 이름순(가나다).
    const options = within(field("지원인력") as HTMLSelectElement).getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(["선택", "공백 (미배정)", "가영", "나래", "다현"]);
  });

  it("수정: 근무 문서로 채우고, 다른 근무로 다시 열면 그 근무로 바꾸며 남아 있던 오류를 지운다", async () => {
    const first = shift("e1", { note: "첫 메모" });
    const elsewhere = shift("x1", { clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "13:00" });
    const { rerender } = setup({ state: edit(first), validation: [first, elsewhere] });
    expect(screen.getByRole("dialog", { name: "근무 수정" })).toBeTruthy();
    expect(field("메모").value).toBe("첫 메모");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("alert")).toBeTruthy();

    const second = shift("e2", {
      date: "2026-08-20", clientId: "c2", clientName: "대상자 2", workerId: "w2", workerName: "나래",
      startTime: "22:00", endTime: "06:00", isOvernightEnd: true, note: "둘째",
    });
    rerender(edit(second));

    expect(alerts()).toEqual([]);
    expect(field("날짜").value).toBe("2026-08-20");
    expect(field("대상자").value).toBe("c2");
    expect(field("지원인력").value).toBe("w2");
    expect(field("시작").value).toBe("22:00");
    expect(field("종료").value).toBe("06:00");
    expect((screen.getByRole("checkbox", { name: "익일 종료 (야간 근무)" }) as HTMLInputElement).checked).toBe(true);
    expect(field("메모").value).toBe("둘째");
  });
});

describe("근무 창 — 고치기 시작하면 그 칸의 오류를 지운다", () => {
  it("인력·시간 오류를 한 번에 보이고, 고친 칸의 오류만 지운다", async () => {
    setup({ state: create() });
    fireEvent.change(field("종료"), { target: { value: "08:00" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(alerts()).toEqual([
      "지원인력을 선택해주세요.",
      "종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 '익일 종료'를 체크해주세요.",
    ]));

    fireEvent.change(field("지원인력"), { target: { value: "w2" } });
    expect(alerts()).toEqual(["종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 '익일 종료'를 체크해주세요."]);

    fireEvent.click(screen.getByRole("checkbox", { name: "익일 종료 (야간 근무)" }));
    expect(alerts()).toEqual([]);
  });

  it("창 전체 오류는 어느 칸을 고쳐도(메모 포함) 지운다", async () => {
    const editing = shift("e1");
    const elsewhere = shift("x1", { clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "13:00" });
    setup({ state: edit(editing), validation: [editing, elsewhere] });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("alert")).toBeTruthy();

    fireEvent.change(field("메모"), { target: { value: "다시" } });

    expect(alerts()).toEqual([]);
  });
});

describe("근무 창 — 삭제", () => {
  let confirmSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(() => confirmSpy.mockRestore());

  it("편집 권한이 없으면(지원인력) 묻지도 지우지도 않는다", async () => {
    mocks.user = WORKER_USER;
    const { api } = setup({ state: edit(shift("e1")) });

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "권한이 없습니다.");
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(api.deleteSchedule).not.toHaveBeenCalled();
  });

  it("staff는 담당하지 않는 대상자의 근무를 지울 수 없다", async () => {
    mocks.user = STAFF;
    const { api } = setup({ state: edit(shift("e1", { clientId: "c2", clientName: "대상자 2" })) });

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "담당하지 않는 대상자의 일정을 삭제할 수 없습니다.");
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(api.deleteSchedule).not.toHaveBeenCalled();
  });

  it("확인 창에서 취소하면 지우지 않고 창도 그대로다", async () => {
    confirmSpy.mockReturnValue(false);
    const { api, onClose } = setup({ state: edit(shift("e1")) });

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    expect(confirmSpy).toHaveBeenCalledWith("이 근무를 삭제하시겠습니까?");
    expect(api.deleteSchedule).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(mocks.notify.success).not.toHaveBeenCalled();
  });

  it("서버가 거부하면 창 안에 이유를 고정 표시하고 닫지 않는다 — 단추도 다시 풀린다", async () => {
    const { api, onClose } = setup({ state: edit(shift("e1")) });
    vi.mocked(api.deleteSchedule).mockRejectedValueOnce(new Error("schedule-not-found"));

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "이미 삭제되거나 변경된 근무입니다. 화면을 새로고침해 주세요.");
    expect(onClose).not.toHaveBeenCalled();
    expect(mocks.notify.success).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "삭제" })).toHaveProperty("disabled", false);
  });

  it("모르는 오류는 기본 문구에 코드를 붙인다", async () => {
    const { api } = setup({ state: edit(shift("e1")) });
    vi.mocked(api.deleteSchedule).mockRejectedValueOnce(new Error("boom"));

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "삭제 중 오류가 발생했습니다. (boom)");
  });

  it("지우는 동안에는 저장·취소·삭제가 함께 잠긴다(같은 잠금)", async () => {
    let finish: () => void = () => {};
    const { api, onClose } = setup({ state: edit(shift("e1")) });
    vi.mocked(api.deleteSchedule).mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    const saving = await screen.findByRole("button", { name: "저장 중..." });
    expect(saving).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "삭제" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "취소" })).toHaveProperty("disabled", true);
    fireEvent.click(saving);
    expect(api.fetchSchedulesForMutationScope).not.toHaveBeenCalled();

    await act(async () => finish());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("되돌리기가 거부되면 이유를 오류 토스트로 알린다", async () => {
    const { api } = setup({ state: edit(shift("e1", { note: "메모" })) });
    vi.mocked(api.saveSchedule).mockRejectedValueOnce(new Error("schedule-overlap"));

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(mocks.notify.success).toHaveBeenCalledTimes(1));
    const [content] = mocks.notify.success.mock.calls[0] as [(toast: { id: string }) => ReactElement];
    render(content({ id: "toast-9" }));
    expect(screen.getByText(/삭제됐습니다\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));

    await waitFor(() => expect(mocks.notify.error).toHaveBeenCalledWith(
      "서버 기준 최신 일정과 시간이 겹쳐 저장이 거부됐습니다. 달력을 새로고침한 뒤 다시 확인해 주세요.",
    ));
    expect(mocks.notify.dismiss).toHaveBeenCalledWith("toast-9");
    expect(vi.mocked(api.saveSchedule).mock.calls[0]).toStrictEqual([{
      date: DATE, clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "메모", undo: true,
    }]);
    expect(mocks.notify.success).not.toHaveBeenCalledWith("근무를 복구했습니다.");
  });
});

describe("근무 창 — 자동 추천", () => {
  const suggestButton = () => screen.getByRole("button", { name: /자동 추천|추천 중/ });

  it("담당 인력 전원(이름순)과 대상자 축으로 그날을 읽고, 가능 → 당일 시간 적은 순으로 보여 주며 첫 가능 인력을 고른다", async () => {
    const busy = shift("x1", { clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "11:00", hours: 1 });
    const later = shift("x2", { clientId: "c2", clientName: "대상자 2", workerId: "w2", workerName: "나래", startTime: "13:00", endTime: "15:00", hours: 2 });
    const { api } = setup({ state: create(), validation: [busy, later] });

    fireEvent.click(suggestButton());

    await waitFor(() => expect(chips()).toEqual(["✅ 다현 · 0.0h", "✅ 나래 · 2.0h", "⛔ 가영 · 1.0h"]));
    expect(api.fetchSchedulesForMutationScope).toHaveBeenCalledWith({ date: DATE, clientId: "c1", workerIds: ["w1", "w2", "w3"] });
    expect(field("지원인력").value).toBe("w3");
    expect(mocks.notify.success).toHaveBeenCalledWith("추천: 다현 (당일 0.0h 배정)");
    expect(suggestButton().textContent).toBe("자동 추천");
  });

  it("수정 중인 근무 자신은 겹침·당일 시간에서 뺀다", async () => {
    const editing = shift("e1", { workerId: "w2", workerName: "나래" });
    const other = shift("x1", { clientId: "c2", clientName: "대상자 2", workerId: "w1", startTime: "13:00", endTime: "14:00", hours: 1 });
    setup({ state: edit(editing), validation: [editing, other] });

    fireEvent.click(suggestButton());

    await waitFor(() => expect(chips()).toEqual(["✅ 나래 · 0.0h", "✅ 다현 · 0.0h", "✅ 가영 · 1.0h"]));
    expect(mocks.notify.success).toHaveBeenCalledWith("추천: 나래 (당일 0.0h 배정)");
  });

  it("모두 겹치면 경고만 하고 고른 인력은 그대로 둔다", async () => {
    const overlapping = workers.map((worker, index) =>
      shift(`x${index}`, { clientId: "c2", clientName: "대상자 2", workerId: worker.id, workerName: worker.name }));
    setup({ state: create(), validation: overlapping });
    fireEvent.change(field("지원인력"), { target: { value: "vacant" } });

    fireEvent.click(suggestButton());

    await waitFor(() => expect(mocks.notify).toHaveBeenCalledWith("해당 시간에 배정 가능한 지원인력이 없습니다.", { icon: "⚠️" }));
    expect(chips()).toEqual(["⛔ 가영 · 3.0h", "⛔ 나래 · 3.0h", "⛔ 다현 · 3.0h"]);
    expect(field("지원인력").value).toBe("vacant");
    expect(mocks.notify.success).not.toHaveBeenCalled();
  });

  it("배정할 인력이 없거나 시간이 뒤집혔으면 읽지 않고 알린다 — 익일 종료면 뒤집힌 시간도 읽는다", async () => {
    const { api } = setup({ state: create("c3") });
    fireEvent.click(suggestButton());
    expect(mocks.notify.error).toHaveBeenCalledWith("배정 가능한 지원인력이 없습니다.");

    fireEvent.change(field("대상자"), { target: { value: "c1" } });
    fireEvent.change(field("종료"), { target: { value: "09:00" } });
    fireEvent.click(suggestButton());
    expect(mocks.notify.error).toHaveBeenCalledWith("종료 시간은 시작 시간보다 이후여야 합니다.");
    expect(api.fetchSchedulesForMutationScope).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox", { name: "익일 종료 (야간 근무)" }));
    fireEvent.click(suggestButton());
    await waitFor(() => expect(api.fetchSchedulesForMutationScope).toHaveBeenCalledTimes(1));
  });

  it("조회가 실패하면 오류 토스트 — 단추는 다시 풀린다", async () => {
    const { api } = setup({ state: create() });
    vi.mocked(api.fetchSchedulesForMutationScope).mockRejectedValueOnce(new Error("offline"));

    fireEvent.click(suggestButton());

    await waitFor(() => expect(mocks.notify.error).toHaveBeenCalledWith("추천 계산 중 오류가 발생했습니다."));
    expect(suggestButton()).toHaveProperty("disabled", false);
    expect(chips()).toEqual([]);
  });

  it("계산하는 동안 '추천 중...'으로 잠기고 두 번 눌러도 한 번 읽는다", async () => {
    let finish: (value: Schedule[]) => void = () => {};
    const { api } = setup({ state: create() });
    vi.mocked(api.fetchSchedulesForMutationScope).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));

    fireEvent.click(suggestButton());
    fireEvent.click(suggestButton());

    expect(suggestButton().textContent).toBe("추천 중...");
    expect(suggestButton()).toHaveProperty("disabled", true);
    await act(async () => finish([]));
    await waitFor(() => expect(suggestButton().textContent).toBe("자동 추천"));
    expect(api.fetchSchedulesForMutationScope).toHaveBeenCalledTimes(1);
  });

  it("추천 칩을 누르면 그 인력을 고르고, 인력을 바꿔도 칩은 남지만 시작·종료·대상자·서비스·날짜·익일 종료를 바꾸면 사라진다", async () => {
    setup({ state: create() });
    fireEvent.click(suggestButton());
    await waitFor(() => expect(chips()).toHaveLength(3));

    fireEvent.click(screen.getByRole("button", { name: "✅ 나래 · 0.0h" }));
    expect(field("지원인력").value).toBe("w2");
    fireEvent.change(field("지원인력"), { target: { value: "w1" } });
    expect(chips()).toHaveLength(3);

    fireEvent.change(field("시작"), { target: { value: "08:00" } });
    expect(chips()).toEqual([]);

    for (const change of [
      () => fireEvent.change(field("종료"), { target: { value: "13:00" } }),
      () => fireEvent.change(field("대상자"), { target: { value: "c2" } }),
      () => fireEvent.change(field("서비스"), { target: { value: "방문요양" } }),
      () => fireEvent.change(field("날짜"), { target: { value: "2026-08-13" } }),
      () => fireEvent.click(screen.getByRole("checkbox", { name: "익일 종료 (야간 근무)" })),
    ]) {
      fireEvent.click(suggestButton());
      await waitFor(() => expect(chips()).toHaveLength(3));
      change();
      expect(chips()).toEqual([]);
    }
  });

  it("추천으로 고른 인력은 남아 있던 오류를 지우지 않는다(칩·선택 상자로 고칠 때만 지운다) — 지금 동작", async () => {
    setup({ state: create() });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(alerts()).toEqual(["지원인력을 선택해주세요."]));

    fireEvent.click(suggestButton());
    await waitFor(() => expect(field("지원인력").value).toBe("w1"));

    expect(alerts()).toEqual(["지원인력을 선택해주세요."]);
  });
});

describe("근무 창 — 계산 미리보기", () => {
  // 일요일 15:00~19:00 활동지원 = 기본 4h + 가산 2h. 같은 인력이 같은 날 08:00~14:00(가산 3h)를 이미 하면 일 4h 캡으로 1h만 남는다.
  const sundayShift = (over: Partial<Schedule> = {}) =>
    shift("e1", { date: SUNDAY, startTime: "15:00", endTime: "19:00", hours: 4, bonusHours: 2, ...over });
  const morning = shift("m1", {
    date: SUNDAY, clientId: "c2", clientName: "대상자 2", startTime: "08:00", endTime: "14:00", hours: 6, bonusHours: 3,
  });
  const CAP_NOTE = "같은 근무자의 같은 날 활동지원·자부담 가산은 합산 일 4시간까지만 인정되어 가산이 조정됐습니다.";

  it("평일 낮 근무는 실근무만 보인다", () => {
    setup({ state: edit(shift("e1")) });
    expect(screen.getByText("3h")).toBeTruthy();
  });

  it("같은 인력의 같은 날 근무로 가산이 깎이면 알리고, 깎인 값을 실어 저장한다", async () => {
    const editing = sundayShift();
    const { api } = setup({ state: edit(editing), month: [editing, morning], validation: [editing, morning] });

    expect(screen.getByText("기본 4h + 가산 1h = 총 5h")).toBeTruthy();
    expect(screen.getByText(CAP_NOTE)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.saveSchedule).mock.calls[0][0]).toMatchObject({ hours: 4, bonusHours: 1 });
  });

  it("수정 중인 근무 자신은 캡 계산에서 뺀다", () => {
    setup({ state: edit(sundayShift()), month: [sundayShift()] });
    expect(screen.getByText("기본 4h + 가산 2h = 총 6h")).toBeTruthy();
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
  });

  it("다른 인력이면 캡이 없고, 그 인력으로 바꾸면 바로 캡을 반영한다", () => {
    setup({ state: edit(sundayShift({ workerId: "w2", workerName: "나래" })), month: [morning] });
    expect(screen.getByText("기본 4h + 가산 2h = 총 6h")).toBeTruthy();

    fireEvent.change(field("지원인력"), { target: { value: "w1" } });

    expect(screen.getByText("기본 4h + 가산 1h = 총 5h")).toBeTruthy();
    expect(screen.getByText(CAP_NOTE)).toBeTruthy();
  });

  it("공백(미배정)은 같은 날 공백 근무가 있어도 캡을 나누지 않는다", () => {
    const vacantMorning = { ...morning, workerId: "vacant", workerName: "공백" };
    setup({ state: edit(sundayShift({ workerId: "vacant", workerName: "공백" })), month: [vacantMorning] });
    expect(screen.getByText("기본 4h + 가산 2h = 총 6h")).toBeTruthy();
    expect(screen.queryByText(CAP_NOTE)).toBeNull();
  });
});

describe("근무 창 — 2인 동시 지원 짝 미리보기", () => {
  it("받아 둔 이번 달 근무에서 같은 대상자·같은 시간 짝을 보여 준다(읽기 없음)", () => {
    const editing = shift("e1");
    const partner = shift("p1", { workerId: "w2", workerName: "나래" });
    const { api } = setup({ state: edit(editing), month: [editing, partner] });

    fireEvent.click(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }));

    expect(screen.getByRole("status").textContent).toContain(
      "함께 지원: 나래 09:00~12:00 (활동지원) — 이 근무도 2인 동시 지원으로 함께 표시됩니다.",
    );
    expect(api.fetchSchedulesForMutationScope).not.toHaveBeenCalled();
  });

  it("2인 지원이 없는 서비스로 바꾸면 체크가 남아 있어도 감추고 표시 없이 저장한다", async () => {
    const editing = shift("e1", { pairSupport: true });
    const { api } = setup({ state: edit(editing), validation: [editing] });
    expect(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" })).toBeTruthy();

    fireEvent.change(field("서비스"), { target: { value: "방문요양" } });
    expect(screen.queryByRole("checkbox", { name: "2인 동시 지원 (예외)" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.saveSchedule).mock.calls[0][0]).not.toHaveProperty("pairSupport");
    expect(mocks.notify.success).toHaveBeenCalledWith("수정됐습니다.");
  });
});
