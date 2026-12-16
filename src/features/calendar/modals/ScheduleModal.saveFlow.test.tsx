// src/features/calendar/modals/ScheduleModal.saveFlow.test.tsx
// @vitest-environment jsdom
// 근무 창의 저장 흐름 — 검증 조회 범위, 겹침·2인 동시 지원·일일 한도·담당 판정, 짝 먼저 보내기, 실행 취소, 토스트.
// 저장 흐름을 컴포넌트 밖(validateScheduleSave·useScheduleSave)으로 옮기기 **전에** 써서 옛 코드에서 통과시킨 특성 테스트다(A5-052).
// 화면 바깥에서 보이는 것(보낸 요청·순서·문구·창 닫힘)만 본다 — 안쪽 구조가 바뀌어도 그대로 통과해야 한다.
import type { ReactElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

const workers: Worker[] = [
  { id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "" },
  { id: "w2", name: "인력 2", role: "worker", isActive: true, createdAt: "" },
  { id: "w3", name: "인력 3", role: "worker", isActive: true, createdAt: "" },
];
const c1: Client = { id: "c1", name: "대상자 1", assigneeIds: ["w1", "w2", "w3", "staff-1"], isActive: true, createdAt: "" };
const c2: Client = { id: "c2", name: "대상자 2", assigneeIds: ["w1", "w2", "w3"], isActive: true, createdAt: "" };

const DATE = "2026-08-12"; // 수요일 — 공휴일 아님

function shift(id: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, date: DATE, clientId: "c1", clientName: "대상자 1", service: "활동지원", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "admin-1", updatedBy: "admin-1",
    createdAt: "", updatedAt: "", ...over,
  };
}

interface Setup {
  state: ScheduleModalState;
  validation?: Schedule[];
  annual?: Schedule[];
  month?: Schedule[];
  clients?: Client[];
}

function setup({ state, validation = [], annual = [], month = [], clients = [c1, c2] }: Setup) {
  const api: ScheduleEditorApi = {
    saveSchedule: vi.fn().mockResolvedValue(undefined),
    saveSchedules: vi.fn().mockResolvedValue(undefined),
    deleteSchedule: vi.fn().mockResolvedValue(undefined),
    fetchSchedulesForMutationScope: vi.fn().mockResolvedValue(validation),
    fetchCareCoachAnnualSchedules: vi.fn().mockResolvedValue(annual),
  };
  const onClose = vi.fn();
  const onEdited = vi.fn();
  render(
    <ScheduleModal
      state={state}
      clients={clients}
      workers={workers}
      holidays={new Set()}
      allMonthSchedules={month}
      onClose={onClose}
      onEdited={onEdited}
      editorApi={api}
    />,
  );
  return { api, onClose, onEdited };
}

const edit = (data: Schedule): ScheduleModalState => ({ isOpen: true, mode: "edit", date: data.date, data });
const create = (): ScheduleModalState => ({ isOpen: true, mode: "create", date: DATE, data: null, presetClientId: "c1" });

async function clickSave() {
  fireEvent.click(await screen.findByRole("button", { name: "저장" }));
}

async function formError(): Promise<string> {
  const alert = await screen.findByRole("alert");
  return alert.textContent ?? "";
}

beforeEach(() => {
  mocks.user = ADMIN;
  mocks.notify.mockClear();
  mocks.notify.success.mockClear();
  mocks.notify.error.mockClear();
});
afterEach(cleanup);

describe("근무 창 저장 — 보내는 것", () => {
  it("새 근무: 대상자·근무자 축으로 그날을 조회하고, 계산값·이름을 실은 한 건을 보낸 뒤 닫는다", async () => {
    const { api, onClose, onEdited } = setup({ state: create() });
    fireEvent.change(screen.getByLabelText("지원인력"), { target: { value: "w2" } });

    await clickSave();

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
    expect(api.fetchSchedulesForMutationScope).toHaveBeenCalledWith({ date: DATE, clientId: "c1", workerIds: ["w2"] });
    expect(vi.mocked(api.saveSchedule).mock.calls[0]).toEqual([
      {
        date: DATE, clientId: "c1", clientName: "대상자 1", service: "활동지원", workerId: "w2", workerName: "인력 2",
        startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "admin-1", updatedBy: "admin-1",
      },
      undefined,
    ]);
    expect(mocks.notify.success).toHaveBeenCalledWith("근무가 추가됐습니다.");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onEdited).not.toHaveBeenCalled();
    expect(api.saveSchedules).not.toHaveBeenCalled();
  });

  it("수정: 같은 id로 보내고 수정 전 문서를 실행 취소 스택에 넘긴다", async () => {
    const editing = shift("e1", { note: "메모" });
    const { api, onClose, onEdited } = setup({ state: edit(editing), validation: [editing] });

    await clickSave();

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.saveSchedule).mock.calls[0][1]).toBe("e1");
    expect(vi.mocked(api.saveSchedule).mock.calls[0][0]).toMatchObject({ note: "메모", workerId: "w1" });
    expect(mocks.notify.success).toHaveBeenCalledWith("수정됐습니다.");
    // 보낸 것도 넘긴다 — 실행 취소가 되돌리기 전에 '내가 쓴 모습' 그대로인지 서버에 견주게 한다.
    expect(onEdited).toHaveBeenCalledWith(editing, vi.mocked(api.saveSchedule).mock.calls[0][0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("공백(미배정)은 다른 대상자의 같은 시간 공백과 겹쳐도 저장한다 — 이름은 '공백'", async () => {
    const editing = shift("e1", { workerId: "vacant", workerName: "공백" });
    const otherVacant = shift("v2", { clientId: "c2", clientName: "대상자 2", workerId: "vacant", workerName: "공백" });
    const { api } = setup({ state: edit(editing), validation: [editing, otherVacant] });

    await clickSave();

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.saveSchedule).mock.calls[0][0]).toMatchObject({ workerId: "vacant", workerName: "공백" });
  });

  it("두 번 눌러도 조회·저장은 한 번이다(이중 제출 잠금)", async () => {
    const editing = shift("e1");
    const { api } = setup({ state: edit(editing), validation: [editing] });
    const button = await screen.findByRole("button", { name: "저장" });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
    expect(api.fetchSchedulesForMutationScope).toHaveBeenCalledTimes(1);
  });
});

describe("근무 창 저장 — 막는 것(창 안에 고정 표시)", () => {
  it("같은 근무자가 그 시간에 다른 대상자 근무가 있으면 막는다", async () => {
    const editing = shift("e1");
    const elsewhere = shift("x1", { clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "13:00" });
    const { api, onClose } = setup({ state: edit(editing), validation: [editing, elsewhere] });

    await clickSave();

    expect(await formError()).toBe("지원인력이 10:00~13:00에 이미 배정되어 있습니다.");
    expect(api.saveSchedule).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("같은 대상자가 그 시간에 다른 근무가 있으면 막고, 2인 동시 지원이 있다는 것을 알려 준다", async () => {
    const editing = shift("e1");
    const other = shift("x1", { workerId: "w2", workerName: "인력 2" });
    const { api } = setup({ state: edit(editing), validation: [editing, other] });

    await clickSave();

    expect(await formError()).toBe(
      "대상자가 09:00~12:00에 이미 다른 근무가 있습니다. (활동지원) 두 명이 함께 지원해야 하는 경우에만 근무 창에서 '2인 동시 지원'을 체크하세요.",
    );
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("2인 동시 지원을 풀려는데 짝과 여전히 겹치면 무엇을 먼저 할지 알려 준다", async () => {
    const editing = shift("e1", { pairSupport: true });
    const partner = shift("p1", { workerId: "w2", workerName: "인력 2", pairSupport: true });
    const { api } = setup({ state: edit(editing), validation: [editing, partner] });
    fireEvent.click(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }));

    await clickSave();

    expect(await formError()).toBe("2인 동시 지원을 풀려면 함께 지원하는 근무의 시간을 먼저 바꾸거나 삭제하세요.");
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("같은 순간 3명째는 2인 동시 지원이어도 막는다", async () => {
    const editing = shift("e1", { pairSupport: true });
    const pairA = shift("p1", { workerId: "w2", workerName: "인력 2", pairSupport: true });
    const pairB = shift("p2", { workerId: "w3", workerName: "인력 3", pairSupport: true });
    const { api } = setup({ state: edit(editing), validation: [editing, pairA, pairB] });

    await clickSave();

    expect(await formError()).toBe("대상자가 09:00~12:00에 이미 2명이 함께 지원하고 있습니다. 2인 동시 지원은 2명까지입니다.");
    expect(api.saveSchedule).not.toHaveBeenCalled();
    expect(api.saveSchedules).not.toHaveBeenCalled();
  });

  it("시니어 일일 3시간(하드)을 넘으면 막는다 — 현재·신규 시간을 함께 보인다", async () => {
    const editing = shift("e1", { service: "시니어", startTime: "13:00", endTime: "15:00", hours: 2 });
    const morning = shift("x1", { service: "시니어", clientId: "c2", clientName: "대상자 2", startTime: "09:00", endTime: "11:00", hours: 2 });
    const { api } = setup({ state: edit(editing), validation: [editing, morning] });

    await clickSave();

    expect(await formError()).toBe("일일 3시간을 초과합니다. (현재 2시간 + 신규 2.0시간)");
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("staff는 담당하지 않는 대상자의 근무를 고칠 수 없다", async () => {
    mocks.user = STAFF;
    const editing = shift("e1", { clientId: "c2", clientName: "대상자 2" });
    const { api } = setup({ state: edit(editing), validation: [editing] });

    await clickSave();

    expect(await formError()).toBe("담당하지 않는 대상자의 일정을 수정할 수 없습니다.");
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("검증 조회가 실패하면 저장하지 않고 다시 시도하라고 한다", async () => {
    const editing = shift("e1");
    const { api } = setup({ state: edit(editing) });
    vi.mocked(api.fetchSchedulesForMutationScope).mockRejectedValueOnce(new Error("offline"));

    await clickSave();

    expect(await formError()).toMatch(/^중복 검사를 위한 근무 데이터를 불러오지 못했습니다\. 잠시 후 다시 시도해주세요\./);
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("서버가 거부하면 창을 닫지 않고 이유를 고정 표시한다 — 실행 취소 스택에도 넣지 않는다", async () => {
    const editing = shift("e1");
    const { api, onClose, onEdited } = setup({ state: edit(editing), validation: [editing] });
    vi.mocked(api.saveSchedule).mockRejectedValueOnce(new Error("schedule-overlap"));

    await clickSave();

    expect(await formError()).toBe("서버 기준 최신 일정과 시간이 겹쳐 저장이 거부됐습니다. 달력을 새로고침한 뒤 다시 확인해 주세요.");
    expect(onClose).not.toHaveBeenCalled();
    expect(onEdited).not.toHaveBeenCalled();
  });
});

describe("근무 창 저장 — 경고만 하는 것", () => {
  it("활동지원 일일 12시간(소프트)을 넘으면 알리고, 경고 표시를 실어 저장한다", async () => {
    const editing = shift("e1", { startTime: "18:00", endTime: "21:00" });
    const long = shift("x1", { clientId: "c2", clientName: "대상자 2", startTime: "06:00", endTime: "16:00", hours: 10 });
    const { api } = setup({ state: edit(editing), validation: [editing, long] });

    await clickSave();

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
    expect(mocks.notify).toHaveBeenCalledWith("일일 12시간을 초과합니다. (현재 10시간 + 신규 3.0시간)", { icon: "⚠️" });
    expect(vi.mocked(api.saveSchedule).mock.calls[0][0]).toMatchObject({ hasWarning: true });
  });
});

describe("근무 창 저장 — 2인 동시 지원", () => {
  it("표시 없는 짝에 표시를 함께 붙여 **짝을 먼저**, 본 근무를 나중에 한 요청으로 보낸다", async () => {
    const partner = shift("p1", { workerId: "w2", workerName: "인력 2", note: "짝 메모" });
    const { api, onClose } = setup({
      state: create(),
      validation: [partner],
    });
    fireEvent.change(screen.getByLabelText("지원인력"), { target: { value: "w1" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }));

    await clickSave();

    await waitFor(() => expect(api.saveSchedules).toHaveBeenCalledTimes(1));
    expect(api.saveSchedule).not.toHaveBeenCalled();
    const [items] = vi.mocked(api.saveSchedules).mock.calls[0];
    expect(items).toEqual([
      {
        id: "p1",
        data: {
          date: DATE, clientId: "c1", service: "활동지원", workerId: "w2", startTime: "09:00", endTime: "12:00",
          note: "짝 메모", pairSupport: true,
        },
      },
      {
        id: undefined,
        data: expect.objectContaining({ workerId: "w1", workerName: "인력 1", pairSupport: true }),
      },
    ]);
    expect(mocks.notify).toHaveBeenCalledWith("2인 동시 지원으로 저장됐습니다. (인력 2 근무도 함께 표시)", { icon: "⚠️" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("짝이 이미 표시돼 있으면 본 근무 한 건만 보낸다", async () => {
    const editing = shift("e1", { pairSupport: true });
    const partner = shift("p1", { workerId: "w2", workerName: "인력 2", pairSupport: true });
    const { api } = setup({ state: edit(editing), validation: [editing, partner] });

    await clickSave();

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
    expect(api.saveSchedules).not.toHaveBeenCalled();
    expect(vi.mocked(api.saveSchedule).mock.calls[0]).toEqual([expect.objectContaining({ pairSupport: true }), "e1"]);
    expect(mocks.notify).toHaveBeenCalledWith("2인 동시 지원으로 저장됐습니다.", { icon: "⚠️" });
  });

  it("짝과 함께 보낸 묶음이 거부되면 아무것도 닫지 않는다(한 요청이라 짝 표시도 남지 않는다)", async () => {
    const partner = shift("p1", { workerId: "w2", workerName: "인력 2" });
    const { api, onClose } = setup({
      state: create(),
      validation: [partner],
    });
    vi.mocked(api.saveSchedules).mockRejectedValueOnce(new Error("schedule-busy"));
    fireEvent.change(screen.getByLabelText("지원인력"), { target: { value: "w1" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }));

    await clickSave();

    expect(await formError()).toBe(
      "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요.",
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });
});

// ── 판정을 서버와 같은 함수(validateScheduleSave)로 바꾼 뒤 달라진 것 — 옮기기 전 코드에서는 실패한다 ──
describe("근무 창 저장 — 서버와 같은 판정 (A5-052 · A5-020)", () => {
  // 인력 3이 담당에서 빠진 대상자 2(남은 근무는 그대로 있다).
  const c2WithoutW3: Client = { ...c2, assigneeIds: ["w1", "w2"] };

  it("겹침과 연간 한도가 함께 걸리면 서버처럼 겹침을 먼저 말한다 — 예전에는 연간 한도를 먼저 봤다", async () => {
    const editing = shift("e1", { service: "돌봄코치", startTime: "09:00", endTime: "13:00", hours: 3.5 });
    const elsewhere = shift("x1", { clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "13:00" });
    const used = shift("used", { service: "돌봄코치", date: "2026-03-02", hours: 238 });
    const { api } = setup({ state: edit(editing), validation: [editing, elsewhere], annual: [used] });

    await clickSave();

    expect(await formError()).toBe("지원인력이 10:00~13:00에 이미 배정되어 있습니다.");
    // 다른 판정에서 막혔으니 연간 누계도 읽지 않는다.
    expect(api.fetchCareCoachAnnualSchedules).not.toHaveBeenCalled();
  });

  it("함께 표시할 짝의 인력을 배정할 수 없으면 보내기 전에 어느 근무 때문인지 말한다 — 예전에는 묶음째 서버에서 거부됐다", async () => {
    const partner = shift("p1", { clientId: "c2", clientName: "대상자 2", workerId: "w3", workerName: "인력 3" });
    const { api } = setup({
      state: { isOpen: true, mode: "create", date: DATE, data: null, presetClientId: "c2" },
      validation: [partner],
      clients: [c1, c2WithoutW3],
    });
    fireEvent.change(screen.getByLabelText("지원인력"), { target: { value: "w1" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }));

    await clickSave();

    expect(await formError()).toBe(
      "함께 지원하는 인력 3 근무(09:00~12:00)를 2인 동시 지원으로 표시하지 못했습니다. "
      + "인력 3 님은 이 대상자의 담당 지원인력이 아닙니다. 관리 › 대상자에서 담당을 확인해 주세요.",
    );
    expect(api.saveSchedules).not.toHaveBeenCalled();
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("고친 근무의 인력이 담당에서 빠졌으면 보내기 전에 이유를 말한다 — 예전에는 서버 거부 문구('비활성 계정이거나…')였다", async () => {
    const editing = shift("e1", { clientId: "c2", clientName: "대상자 2", workerId: "w3", workerName: "인력 3" });
    const { api } = setup({ state: edit(editing), validation: [editing], clients: [c1, c2WithoutW3] });

    await clickSave();

    expect(await formError()).toBe("인력 3 님은 이 대상자의 담당 지원인력이 아닙니다. 관리 › 대상자에서 담당을 확인해 주세요.");
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });
});

// ── 저장 흐름을 옮기며 바뀐 두 경로 — 리뷰가 고정을 요청했다(A5-052) ──
describe("근무 창 — 삭제 뒤 되돌리기 · 연간 누계 조회 실패", () => {
  it("삭제 뒤 '되돌리기'는 같은 근무를 쓰기 계약으로 다시 보낸다 — 메모 없는 옛 문서는 빈 메모, 2인 표시는 유지, id 없음, 되돌림 표시", async () => {
    // 옛 문서에는 note 필드가 없을 수 있다 — 예전 되돌리기는 note: undefined를 보냈다(서버는 문자열만 받는다).
    const legacy = shift("e1", { pairSupport: true, isOvernightEnd: true, startTime: "22:00", endTime: "06:00" });
    delete (legacy as Partial<Schedule>).note;
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      const { api, onClose } = setup({ state: edit(legacy), validation: [legacy] });
      const deleteButton = await screen.findByRole("button", { name: "삭제" });

      // 두 번 눌러도 지우는 요청은 한 번이다(저장과 같은 잠금).
      fireEvent.click(deleteButton);
      fireEvent.click(deleteButton);

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(api.deleteSchedule).toHaveBeenCalledTimes(1);
      expect(api.deleteSchedule).toHaveBeenCalledWith("e1");
      expect(confirmSpy).toHaveBeenCalledTimes(1);

      // 토스트 안의 '되돌리기' 단추를 그려서 누른다.
      expect(mocks.notify.success).toHaveBeenCalledTimes(1);
      const [content, options] = mocks.notify.success.mock.calls[0] as [(toast: { id: string }) => ReactElement, unknown];
      expect(options).toEqual({ duration: 8000 });
      render(content({ id: "toast-1" }));
      fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));

      await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
      expect(mocks.notify.dismiss).toHaveBeenCalledWith("toast-1");
      expect(vi.mocked(api.saveSchedule).mock.calls[0]).toStrictEqual([{
        date: DATE, clientId: "c1", service: "활동지원", workerId: "w1", startTime: "22:00", endTime: "06:00",
        note: "", isOvernightEnd: true, pairSupport: true, undo: true,
      }]);
      expect(api.saveSchedules).not.toHaveBeenCalled();
      await waitFor(() => expect(mocks.notify.success).toHaveBeenCalledWith("근무를 복구했습니다."));
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it("돌봄코치 연간 누계를 읽지 못하면 저장하지 않고 다시 시도하라고 한다 — 단추도 다시 풀린다", async () => {
    const editing = shift("e1", { service: "돌봄코치" });
    const { api, onClose } = setup({ state: edit(editing), validation: [editing] });
    vi.mocked(api.fetchCareCoachAnnualSchedules).mockRejectedValueOnce(new Error("offline"));

    await clickSave();

    expect(await formError()).toMatch(/^연간 한도 확인에 필요한 근무를 불러오지 못했습니다\. 잠시 후 다시 시도해주세요\./);
    expect(api.fetchCareCoachAnnualSchedules).toHaveBeenCalledWith(2026, "c1");
    expect(api.saveSchedule).not.toHaveBeenCalled();
    expect(api.saveSchedules).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "저장" })).toHaveProperty("disabled", false);
  });
});
