// src/features/calendar/modals/ScheduleModal.test.tsx
// @vitest-environment jsdom
// 근무 창의 시니어 회차 경고 — 대상자 편집에서 고친 회차 한도로 판정해야 한다.
// 예전에는 아무 화면도 쓰지 않는 시니어SessionLimit만 읽어 편집값과 무관하게 늘 20회에서 경고했다(A2-004).
// 읽기만 하는 지원인력의 가산 미리보기 — 요약 대상자에는 자정 분할 설정이 없어 근무 문서의 값을 써야 한다(B5-011).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildClientEditorUpdate, type ClientEditorFormValues } from "@/domain/client/clientEditorForm";
import { applyClientMutationForAudit } from "@/domain/client/clientMutation";
import { assignedClientSummaryToClient } from "@/domain/client/assignedClientSummary";
import { calcWork } from "@/domain/schedule/workCalculation";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { AppUser, Client, Schedule, ScheduleModalState, Worker } from "@/types";
import { ScheduleModal } from "./ScheduleModal";

const ADMIN: AppUser = {
  uid: "admin-1", loginId: "admin", name: "관리자", role: "admin", roles: ["admin"],
  email: "admin@center.local", isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
};

const mocks = vi.hoisted(() => {
  const notify = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() });
  return { notify, user: null as AppUser | null };
});

vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
// 실제 서버 경로는 쓰지 않는다(editorApi 주입) — Firebase 초기화를 끌어오지 않게 막아 둔다.
vi.mock("@/services/schedule.service", () => ({ createLiveScheduleEditorApi: () => ({}) }));
vi.mock("@/services/worker-availability.service", () => ({ peekWorkerAvailability: async () => ({ weeklyByWorker: {} }) }));

const worker: Worker = {
  id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
};

const baseClient: Client = {
  id: "c1", name: "대상자 1", assigneeIds: ["w1"], isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
};

/** 대상자 편집 화면에서 시니어 회차만 입력해 저장한 문서(라우트와 같은 맵 교체). */
function clientSavedWithSeniorLimit(limit: string): Client {
  const values: ClientEditorFormValues = {
    voucher: { national: "", metro: "", district: "" },
    carryoverStartMonth: "", carryoverStartYear: "", initialCarryover: "", holidayExtraHours: "",
    splitBonusAtMidnight: false, dayActivityLimit: "", dayActivityExtended: false, dayActivityExtendedHours: "",
    ltcGrade: "", ltcDaycareBonus: false, ltcLimits: {}, limits: { 시니어: limit }, careCoachAnnual: "",
    availableWindows: undefined, defaultSessionHours: "", team: "", assigneeIds: ["w1"], isAdmin: true,
  };
  const { errors, updates, deleteFields } = buildClientEditorUpdate(values, baseClient);
  expect(errors).toEqual({});
  return applyClientMutationForAudit(baseClient, baseClient.id, updates, deleteFields);
}

function seniorSchedule(id: string, date: string): Schedule {
  return {
    id, date, clientId: "c1", clientName: "대상자 1", service: "시니어", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "11:00", hours: 2, note: "",
    createdBy: "admin-1", updatedBy: "admin-1", createdAt: `${date}T00:00:00.000Z`, updatedAt: `${date}T00:00:00.000Z`,
  };
}

/** 2026-08 평일에 이미 저장된 시니어 근무 n건(수정 중인 근무는 빼고 센다). */
function existingSessions(count: number): Schedule[] {
  const weekdays: string[] = [];
  for (let day = 1; day <= 31 && weekdays.length < count; day += 1) {
    const date = `2026-08-${String(day).padStart(2, "0")}`;
    const dow = new Date(`${date}T00:00:00`).getDay();
    if (dow !== 0 && dow !== 6 && date !== "2026-08-31") weekdays.push(date);
  }
  return weekdays.map((date, index) => seniorSchedule(`sn-${index}`, date));
}

function renderModal(client: Client, sessions: Schedule[]) {
  const editing = seniorSchedule("editing", "2026-08-31");
  const api: ScheduleEditorApi = {
    saveSchedule: vi.fn().mockResolvedValue(undefined),
    saveSchedules: vi.fn().mockResolvedValue(undefined),
    deleteSchedule: vi.fn().mockResolvedValue(undefined),
    fetchSchedulesForMutationScope: vi.fn().mockResolvedValue([]),
    fetchCareCoachAnnualSchedules: vi.fn().mockResolvedValue([]),
  };
  const state: ScheduleModalState = { isOpen: true, mode: "edit", date: editing.date, data: editing };
  render(
    <ScheduleModal
      state={state}
      clients={[client]}
      workers={[worker]}
      holidays={new Set()}
      allMonthSchedules={[...sessions, editing]}
      onClose={vi.fn()}
      editorApi={api}
    />,
  );
  return api;
}

async function save(api: ScheduleEditorApi) {
  fireEvent.click(await screen.findByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.saveSchedule).toHaveBeenCalled());
}

function seniorWarnings(): string[] {
  return mocks.notify.mock.calls
    .map(([message]) => String(message))
    .filter((message) => message.startsWith("시니어 월-금 회차 한도"));
}

describe("ScheduleModal — 시니어 회차 한도 (A2-004)", () => {
  beforeEach(() => {
    mocks.user = ADMIN;
    mocks.notify.mockClear();
    mocks.notify.success.mockClear();
  });
  afterEach(cleanup);

  it("편집에서 낮춘 회차(15회)에 닿으면 그 값으로 경고한다", async () => {
    const api = renderModal(clientSavedWithSeniorLimit("15"), existingSessions(15));

    await save(api);

    expect(seniorWarnings()).toEqual(["시니어 월-금 회차 한도(15회) 도달했습니다. 필요시 조정 가능합니다."]);
  });

  it("편집에서 높인 회차(25회) 아래면 기본 20회에 닿아도 경고하지 않는다", async () => {
    const api = renderModal(clientSavedWithSeniorLimit("25"), existingSessions(20));

    await save(api);

    expect(seniorWarnings()).toEqual([]);
  });

  it("회차를 비워 두면 기본 20회로 경고한다", async () => {
    const api = renderModal(clientSavedWithSeniorLimit(""), existingSessions(20));

    await save(api);

    expect(seniorWarnings()).toEqual(["시니어 월-금 회차 한도(20회) 도달했습니다. 필요시 조정 가능합니다."]);
  });
});

describe("ScheduleModal — 읽기만 하는 지원인력의 가산 미리보기 (B5-011)", () => {
  const WORKER_USER: AppUser = {
    uid: "w1", loginId: "w1", name: "인력 1", role: "worker", roles: ["worker"],
    email: "w1@center.local", isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
  };
  // 자정 분할 대상자의 토 10:00 → 일 07:00 활동지원 — 서버가 저장 때 대상자 설정을 근무 문서에 복사했다.
  const overnight: Schedule = {
    id: "night", date: "2026-08-01", clientId: "c1", clientName: "대상자 1", service: "활동지원",
    workerId: "w1", workerName: "인력 1", startTime: "10:00", endTime: "07:00", isOvernightEnd: true,
    splitBonusAtMidnight: true, hours: 21, note: "",
    createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2026-07-20T00:00:00.000Z", updatedAt: "2026-07-20T00:00:00.000Z",
  };
  const calcInput = {
    date: overnight.date, startTime: overnight.startTime, endTime: overnight.endTime,
    service: overnight.service, isOvernightEnd: true,
  };

  afterEach(cleanup);

  it("요약 대상자에 설정이 없어도 근무 문서에 저장된 자정 분할로 계산해 카드·저장된 가산과 같다", () => {
    mocks.user = WORKER_USER;
    const stored = calcWork({ ...calcInput, splitBonusAtMidnight: true }, new Set());
    const unsplit = calcWork({ ...calcInput, splitBonusAtMidnight: false }, new Set());
    // 이 근무는 분할 여부로 가산이 달라진다(아니면 테스트가 아무것도 가리지 못한다).
    expect(stored.label).not.toBe(unsplit.label);

    // 지원인력의 대상자는 `/api/clients/mine` 요약에서 만든다 — 등급·한도와 함께 자정 분할 설정도 없다.
    const summaryClient = assignedClientSummaryToClient({ id: "c1", name: "대상자 1", services: ["활동지원"] }, "w1");
    render(
      <ScheduleModal
        state={{ isOpen: true, mode: "edit", date: overnight.date, data: overnight }}
        clients={[summaryClient]}
        workers={[worker]}
        holidays={new Set()}
        allMonthSchedules={[overnight]}
        onClose={vi.fn()}
        editorApi={{} as ScheduleEditorApi}
      />,
    );

    expect(screen.getByText(stored.label)).toBeTruthy();
    expect(screen.queryByText(unsplit.label)).toBeNull();
  });

  it("편집하는 관리자는 저장 때 서버가 쓰는 대상자의 현재 설정으로 계산한다", () => {
    mocks.user = ADMIN;
    // 근무를 저장한 뒤 대상자에서 자정 분할을 껐다 — 다시 저장하면 분할 없이 계산된다.
    const unsplit = calcWork({ ...calcInput, splitBonusAtMidnight: false }, new Set());
    render(
      <ScheduleModal
        state={{ isOpen: true, mode: "edit", date: overnight.date, data: overnight }}
        clients={[{ ...baseClient, splitBonusAtMidnight: false }]}
        workers={[worker]}
        holidays={new Set()}
        allMonthSchedules={[overnight]}
        onClose={vi.fn()}
        editorApi={{} as ScheduleEditorApi}
      />,
    );

    expect(screen.getByText(unsplit.label)).toBeTruthy();
  });
});

describe("ScheduleModal — 돌봄코치 연간 한도 (B1-006)", () => {
  // 시작일이 2026-08-31인 돌봄코치 09:00~13:00(raw 4h → 휴게 30분 → 3.5h)를 수정 저장한다.
  function careCoach(id: string, date: string, extra: Partial<Schedule> = {}): Schedule {
    return {
      ...seniorSchedule(id, date), service: "돌봄코치", startTime: "09:00", endTime: "13:00", hours: 3.5, ...extra,
    };
  }

  function renderCareCoach(client: Client, editing: Schedule, annual: Schedule[]) {
    const api: ScheduleEditorApi = {
      saveSchedule: vi.fn().mockResolvedValue(undefined),
      saveSchedules: vi.fn().mockResolvedValue(undefined),
      deleteSchedule: vi.fn().mockResolvedValue(undefined),
      fetchSchedulesForMutationScope: vi.fn().mockResolvedValue([]),
      fetchCareCoachAnnualSchedules: vi.fn().mockResolvedValue(annual),
    };
    render(
      <ScheduleModal
        state={{ isOpen: true, mode: "edit", date: editing.date, data: editing }}
        clients={[client]}
        workers={[worker]}
        holidays={new Set()}
        allMonthSchedules={[editing]}
        onClose={vi.fn()}
        editorApi={api}
      />,
    );
    return api;
  }

  async function clickSave() {
    fireEvent.click(await screen.findByRole("button", { name: "저장" }));
  }

  beforeEach(() => {
    mocks.user = ADMIN;
    mocks.notify.mockClear();
  });
  afterEach(cleanup);

  it("한도를 넘으면 남은 시간과 함께 막는다 — 미설정 대상자는 240시간", async () => {
    const editing = careCoach("editing", "2026-08-31");
    const api = renderCareCoach(baseClient, editing, [careCoach("old", "2026-03-02", { hours: 238 })]);

    await clickSave();

    expect(await screen.findByText("연간 한도 240시간을 초과합니다. (남은 시간 2.0시간)")).toBeTruthy();
    expect(api.fetchCareCoachAnnualSchedules).toHaveBeenCalledWith(2026, "c1");
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("수정하는 근무 자신은 누계에서 뺀다 — 설정한 한도로 판정해 들어가면 저장한다", async () => {
    const editing = careCoach("editing", "2026-08-31");
    const api = renderCareCoach(
      { ...baseClient, careCoachAnnualLimit: 10 },
      editing,
      [careCoach("old", "2026-03-02", { hours: 6.5 }), editing],
    );

    await clickSave();

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
  });

  it("연말 야간 근무는 그 해 귀속분만 그 해 한도에 더한다(서버 판정과 같다)", async () => {
    // 12/31 22:00~06:00(7.5h) — 그 해 귀속 1.88h, 이듬해 5.62h. 그 해 잔여 3h면 서버는 받는다.
    // 예전 근무 창은 7.5h 전체를 그 해에 더해 "연간 한도 초과"로 막았다.
    const editing = careCoach("editing", "2026-12-31", {
      startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 7.5,
    });
    const api = renderCareCoach(baseClient, editing, [careCoach("old", "2026-03-02", { hours: 237 })]);

    await clickSave();

    await waitFor(() => expect(api.saveSchedule).toHaveBeenCalledTimes(1));
  });
});
