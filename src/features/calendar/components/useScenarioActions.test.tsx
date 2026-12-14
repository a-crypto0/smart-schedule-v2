// src/features/calendar/components/useScenarioActions.test.tsx
// @vitest-environment jsdom
// 시나리오 반영은 지금 보는 달의 실제 근무와 비교한다. 열린 시나리오가 다른 달 것이면
// 그 달 근무 전부가 삭제 후보가 되므로(확인 체크 한 번이면 통과) 반영 자체를 막는다.
// 복제 원본은 화면 필터의 대상자 축만 본다(인력·서비스 축을 걸면 반영이 숨긴 근무를 지운다).
// 반영 중 서버가 거부하면(삭제는 이미 끝남) 원본 복구를 시도하고 그 시나리오의 반영을 막는다.
// 반영 결과(반영됨·중단)는 시나리오 문서에 남아 새로 고침 뒤에도 다시 반영을 확인·막는다(설계 D4-05).
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, Schedule, ScenarioPromotion, ScenarioSchedule, ScheduleScenario, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  saveSchedulesBatch: vi.fn(async (_items: unknown[]) => {}),
  deleteSchedulesBatch: vi.fn(async (_ids: string[]) => {}),
  fetchSchedulesByDateRangeForUser: vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []),
  markScenarioPromotion: vi.fn(async (..._args: unknown[]) => {}),
  toastError: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({
  saveSchedulesBatch: mocks.saveSchedulesBatch,
  deleteSchedulesBatch: mocks.deleteSchedulesBatch,
}));
vi.mock("@/services/schedule-queries.service", () => ({ fetchSchedulesByDateRangeForUser: mocks.fetchSchedulesByDateRangeForUser }));
vi.mock("@/services/scenario.service", () => ({ markScenarioPromotion: mocks.markScenarioPromotion }));
vi.mock("react-hot-toast", () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: mocks.toastError }),
}));

import { useScenarioActions } from "@/features/calendar/components/useScenarioActions";
import { VACANT_WORKER_ID } from "@/domain/schedule/vacantWorker";

type Actions = ReturnType<typeof useScenarioActions>;
type ScenarioEditor = Parameters<typeof useScenarioActions>[0]["scenario"];

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as unknown as AppUser;

function row(id: string, date: string): Schedule {
  return {
    id, date, clientId: "c1", clientName: "대상자", service: "활동지원", workerId: "w1", workerName: "인력",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "",
    createdBy: "", updatedBy: "", createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z",
  };
}

// 8월 시나리오: 8월 실제 근무 1건을 복제해 시간만 바꿨다.
const AUGUST_SNAPSHOT = [{ ...row("snap-1", "2026-08-03"), startTime: "13:00", endTime: "16:00" }] as ScenarioSchedule[];
const AUGUST_SCENARIO = {
  id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot: AUGUST_SNAPSHOT,
  scopeClientIds: ["c1"], baseline: [{ id: "live-aug", clientId: "c1", updatedAt: "2026-08-01T00:00:00.000Z" }],
  ownerId: "admin-1", createdBy: "admin-1", updatedBy: "admin-1", createdAt: "", updatedAt: "",
} as ScheduleScenario;

function editor(activeYear: number, activeMonth: number, promotion?: ScenarioPromotion): ScenarioEditor {
  return {
    scenarios: [{ ...AUGUST_SCENARIO, year: activeYear, month: activeMonth, ...(promotion && { promotion }) }],
    isActive: true,
    activeId: "scenario-1",
    activeName: "8월안",
    activeYear,
    activeMonth,
    workingSnapshot: AUGUST_SNAPSHOT,
    exitScenario: vi.fn(async () => {}),
    createScenario: vi.fn(async () => null),
  } as unknown as ScenarioEditor;
}

function renderActions(
  scenario: ScenarioEditor,
  monthPrefix: string,
  schedules: Schedule[],
  directory: { clients: Client[]; workers: Worker[] } = { clients: [], workers: [] },
) {
  const captured = { current: null as Actions | null };
  const noop = () => {};
  const selected = ["c1"];
  function Probe() {
    captured.current = useScenarioActions({
      scenario, user: ADMIN, clients: directory.clients, workers: directory.workers, schedules, schedulesLoaded: true, monthPrefix,
      selectedClientIds: selected, closeComparePanel: noop, closeApplyModal: noop, closeScenarioPanel: noop,
    });
    return null;
  }
  render(<Probe />);
  return captured;
}

beforeEach(() => {
  mocks.saveSchedulesBatch.mockReset();
  mocks.deleteSchedulesBatch.mockReset();
  mocks.fetchSchedulesByDateRangeForUser.mockReset();
  mocks.fetchSchedulesByDateRangeForUser.mockResolvedValue([]);
  mocks.markScenarioPromotion.mockReset();
  mocks.markScenarioPromotion.mockResolvedValue(undefined);
  mocks.toastError.mockClear();
});

describe("useScenarioActions — 시나리오 복제 원본", () => {
  // 반영(promote)은 선택 대상자의 월 전체를 대체하므로, 복제도 그 전체를 담아야 한다. 화면 필터의
  // 지원인력·서비스 축(matchesCalendarFilter)을 여기에 걸면 화면에서 숨긴 근무가 스냅샷에서 빠지고,
  // 반영 때 "시나리오에 없는 근무"로 지워진다 — 이 훅이 그 두 축을 받지 않는 것은 의도된 예외다.
  it("선택 대상자의 이번 달 근무를 지원인력·서비스와 무관하게 전부 담는다", () => {
    const schedules: Schedule[] = [
      row("aug-w1", "2026-08-03"),
      { ...row("aug-w2", "2026-08-04"), workerId: "w2", workerName: "다른 인력" },
      { ...row("aug-self", "2026-08-05"), service: "자부담" },
      { ...row("aug-other-client", "2026-08-06"), clientId: "c2" },
      row("sep-w1", "2026-09-01"),
    ];
    const captured = renderActions(editor(2026, 8), "2026-08-", schedules);

    expect(captured.current!.scenarioSourceSchedules.map((s) => s.id)).toEqual(["aug-w1", "aug-w2", "aug-self"]);
  });
});

describe("useScenarioActions — 시나리오의 달과 보는 달", () => {
  it("다른 달의 시나리오는 삭제 확인을 체크해도 반영하지 않는다", async () => {
    // 화면은 9월, 열린 시나리오는 8월 것이다. 9월 실제 근무는 시나리오에 없으니 전부 삭제 후보다.
    const september = [row("live-sep-1", "2026-09-01"), row("live-sep-2", "2026-09-02")];
    const captured = renderActions(editor(2026, 8), "2026-09-", september);

    await act(async () => { captured.current!.promoteScope.deletionReview.setConfirmed(true); });
    expect(captured.current!.promoteScope.promoteBlockedReason).toContain("2026년 8월");

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.saveSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("2026년 8월"));
  });

  it("이미 다른 달로 옮겨진 시나리오(달은 9월·스냅샷은 8월)는 삭제 확인을 체크해도 반영하지 않는다", async () => {
    // 수정 전 버그로 옮겨진 문서: year·month는 9월이라 9월 목록에서 열리지만 스냅샷·baseline은 8월 것이다.
    // 9월 실제 근무는 baseline에 없어 전부 "추가된 근무"로 삭제 후보가 된다.
    const september = [row("live-sep-1", "2026-09-01"), row("live-sep-2", "2026-09-02")];
    const captured = renderActions(editor(2026, 9), "2026-09-", september);

    await act(async () => { captured.current!.promoteScope.deletionReview.setConfirmed(true); });
    expect(captured.current!.promoteScope.promoteBlockedReason).toContain("다른 달로 옮겨진");

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.saveSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("다른 달로 옮겨진"));
  });

  it("같은 달의 시나리오는 그대로 반영한다(삭제 먼저)", async () => {
    const august = [row("live-aug", "2026-08-03")];
    const captured = renderActions(editor(2026, 8), "2026-08-", august);
    expect(captured.current!.promoteScope.promoteBlockedReason).toBeNull();

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).toHaveBeenCalledWith(["live-aug"]);
    expect(mocks.saveSchedulesBatch).toHaveBeenCalledTimes(1);
  });
});

describe("useScenarioActions — 반영 중 서버 거부(고정: 바꾸기 전 코드에서 통과)", () => {
  // 반영은 삭제 → 저장 순서다. 저장이 거부되면 삭제는 이미 끝났으므로, 지금 실제 근무를 다시 읽어 보이지 않는 원본을
  // 되살리고 이 시나리오의 반영을 막는다(복구가 원상복구를 보장하지는 않는다 — 안내가 그렇게 말한다).
  it("저장이 거부되면 원본을 다시 읽어 빠진 원본을 되살리고, 중단으로 표시해 다시 반영하지 않는다", async () => {
    const live = row("live-aug", "2026-08-03");
    mocks.saveSchedulesBatch.mockRejectedValueOnce(new Error("invalid-assignment"));
    const scenario = editor(2026, 8);
    const captured = renderActions(scenario, "2026-08-", [live]);

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).toHaveBeenCalledWith(["live-aug"]);
    // 첫 호출 = 시나리오 근무 저장(거부됨), 둘째 = 조회 시점에 없던 원본 복구.
    expect(mocks.saveSchedulesBatch.mock.calls).toEqual([
      [[expect.objectContaining({ date: "2026-08-03", startTime: "13:00", workerId: "w1" })]],
      [[expect.objectContaining({ date: "2026-08-03", startTime: "09:00", workerId: "w1" })]],
    ]);
    expect(mocks.fetchSchedulesByDateRangeForUser).toHaveBeenCalledTimes(1);
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("원본 1건의 복구를 시도했습니다"), { duration: 10000 });
    expect(scenario.exitScenario).not.toHaveBeenCalled();
    expect(captured.current!.promoteScope.promoteBlockedReason).toContain("반영이 중단되었습니다");

    // 다시 눌러도 아무것도 보내지 않는다.
    await act(async () => { await captured.current!.handleScenarioPromote(); });
    expect(mocks.deleteSchedulesBatch).toHaveBeenCalledTimes(1);
    expect(mocks.saveSchedulesBatch).toHaveBeenCalledTimes(2);
  });

  it("원본을 다시 읽지 못하면 복구를 확인할 수 없다고 알리고 다시 반영하지 말라고 한다", async () => {
    mocks.saveSchedulesBatch.mockRejectedValueOnce(new Error("schedule-overlap"));
    mocks.fetchSchedulesByDateRangeForUser.mockRejectedValueOnce(new Error("permission-denied"));
    const captured = renderActions(editor(2026, 8), "2026-08-", [row("live-aug", "2026-08-03")]);

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.saveSchedulesBatch).toHaveBeenCalledTimes(1);
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("이 시나리오를 다시 반영하지 마세요"), { duration: 10000 });
    expect(captured.current!.promoteScope.promoteBlockedReason).toContain("반영이 중단되었습니다");
  });
});

// 사용자 결정 2026-11-18: 시나리오 편집은 배정할 수 없는 인력의 근무를 경고만 하고 넣는다. 그대로 반영하면 삭제가 끝난 뒤 저장이
// 거부돼 반만 반영된 달이 남으므로, 확인 단계에서 인력별로 보여 주고 보내기 전에 막는다(바꾸기 전 코드에서는 위 '서버 거부' 경로로 갔다).
describe("useScenarioActions — 배정할 수 없는 인력의 근무는 반영 전에 막는다", () => {
  const c1: Client = { id: "c1", name: "대상자", assignedStaffIds: ["w1"], isActive: true, createdAt: "" };
  const workers: Worker[] = [
    { id: "w1", name: "인력", role: "worker", isActive: true, createdAt: "" },
    { id: "w3", name: "인력 3", role: "worker", isActive: true, createdAt: "" },
  ];
  const withSnapshot = (snapshot: ScenarioSchedule[]) => ({ ...editor(2026, 8), workingSnapshot: snapshot }) as ScenarioEditor;

  it("새로 쓸 근무 중 담당이 아닌 인력의 근무를 인력별로 세고, 아무것도 보내지 않는다", async () => {
    const snapshot = [
      { ...row("snap-1", "2026-08-03"), startTime: "13:00", endTime: "16:00", workerId: "w3", workerName: "인력 3" },
      { ...row("snap-2", "2026-08-04"), workerId: "w3", workerName: "인력 3" },
      { ...row("snap-3", "2026-08-05") },
    ] as ScenarioSchedule[];
    const captured = renderActions(withSnapshot(snapshot), "2026-08-", [row("live-aug", "2026-08-03")], { clients: [c1], workers });

    expect(captured.current!.promoteScope.assignmentIssues).toEqual([
      { workerId: "w3", workerName: "인력 3", reason: "not-assigned", count: 2 },
    ]);
    expect(captured.current!.promoteScope.promoteBlockedReason).toBe(
      "배정할 수 없는 지원인력의 근무 2건이 있어 반영하지 않습니다 — 그대로 보내면 서버가 막습니다. "
        + "담당을 먼저 추가하거나(관리 › 대상자) 시나리오에서 다른 지원인력으로 바꾼 뒤 반영하세요.",
    );

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.saveSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("배정할 수 없는 지원인력의 근무 2건"));
  });

  it("그대로 두는(다시 쓰지 않는) 근무의 인력은 보지 않는다 — 서버에 보내지 않으므로 막히지 않는다", async () => {
    const kept = { ...row("live-kept", "2026-08-03"), workerId: "w3", workerName: "인력 3" };
    const snapshot = [{ ...kept, id: "snap-kept" }] as ScenarioSchedule[];
    const captured = renderActions(withSnapshot(snapshot), "2026-08-", [kept], { clients: [c1], workers });

    expect(captured.current!.promoteScope.assignmentIssues).toEqual([]);
    expect(captured.current!.promoteScope.promoteBlockedReason).toBeNull();
  });

  it("지원인력 목록을 아직 못 받았으면 목록에 없다고 하지 않고 기다리라고 한다 — 확인 창에 인력별 목록도 넘기지 않는다", async () => {
    // 목록이 비어 있으면 판정상 모든 인력이 '목록에 없음'이다. 막기는 하되(불러오는 중) 확인 창이 '사용 중지됐거나 목록에 없음'을
    // 늘어놓지 않게 한다 — staff는 인력 요약이 조각이면 다시 만들 때까지(1시간 5회) 목록이 비어 있을 수 있다.
    const snapshot = [
      { ...row("snap-1", "2026-08-03"), startTime: "13:00", endTime: "16:00" },
      { ...row("snap-2", "2026-08-04"), workerId: "w3", workerName: "인력 3" },
    ] as ScenarioSchedule[];
    const captured = renderActions(withSnapshot(snapshot), "2026-08-", [row("live-aug", "2026-08-03")], { clients: [c1], workers: [] });

    expect(captured.current!.promoteScope.assignmentIssues).toEqual([]);
    expect(captured.current!.promoteScope.promoteBlockedReason).toBe("지원인력 목록을 불러오는 중입니다. 잠시 후 다시 시도해주세요.");

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.saveSchedulesBatch).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith("지원인력 목록을 불러오는 중입니다. 잠시 후 다시 시도해주세요.");
  });

  it("지원인력 목록이 비어 있어도 새로 쓸 근무가 공백(미배정)뿐이면 기다리게 하지 않는다", () => {
    // 공백은 인력 판정을 하지 않으므로(서버도 같다) 목록을 기다릴 이유가 없다 — 막는 조건은 이 수정 전과 같다.
    const snapshot = [{ ...row("snap-1", "2026-08-03"), startTime: "13:00", endTime: "16:00", workerId: VACANT_WORKER_ID, workerName: "" }] as ScenarioSchedule[];
    const captured = renderActions(withSnapshot(snapshot), "2026-08-", [row("live-aug", "2026-08-03")], { clients: [c1], workers: [] });

    expect(captured.current!.promoteScope.assignmentIssues).toEqual([]);
    expect(captured.current!.promoteScope.promoteBlockedReason).toBeNull();
  });

  it("담당 인력뿐이면 막지 않고 그대로 반영한다", async () => {
    const snapshot = [{ ...row("snap-1", "2026-08-03"), startTime: "13:00", endTime: "16:00" }] as ScenarioSchedule[];
    const captured = renderActions(withSnapshot(snapshot), "2026-08-", [row("live-aug", "2026-08-03")], { clients: [c1], workers });
    expect(captured.current!.promoteScope.assignmentIssues).toEqual([]);
    expect(captured.current!.promoteScope.promoteBlockedReason).toBeNull();

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.deleteSchedulesBatch).toHaveBeenCalledWith(["live-aug"]);
    expect(mocks.saveSchedulesBatch).toHaveBeenCalledTimes(1);
  });
});

describe("useScenarioActions — 반영 결과를 시나리오에 남긴다 (설계 D4-05)", () => {
  const PROMOTED: ScenarioPromotion = {
    status: "promoted", at: "2026-08-20T05:00:00.000Z", by: "admin-1", byName: "관리자", added: 1, deleted: 1,
  };

  it("반영이 끝나면 '반영됨'과 보낸 건수를 남긴다", async () => {
    const captured = renderActions(editor(2026, 8), "2026-08-", [row("live-aug", "2026-08-03")]);

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.markScenarioPromotion).toHaveBeenCalledWith("scenario-1", "promoted", { added: 1, deleted: 1 });
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("'반영됨'을 남기지 못해도 반영은 끝난 것으로 두고, 다시 반영하지 말라고 알린다", async () => {
    mocks.markScenarioPromotion.mockRejectedValueOnce(new Error("network"));
    const scenario = editor(2026, 8);
    const captured = renderActions(scenario, "2026-08-", [row("live-aug", "2026-08-03")]);

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("'반영됨' 표시를 남기지 못했습니다"), { duration: 10000 });
    expect(scenario.exitScenario).toHaveBeenCalledTimes(1);
    expect(mocks.fetchSchedulesByDateRangeForUser).not.toHaveBeenCalled();
  });

  it("저장이 거부되면 '중단'을 남긴다 — 표시를 남기지 못해도 복구는 그대로 시도한다", async () => {
    mocks.saveSchedulesBatch.mockRejectedValueOnce(new Error("schedule-overlap"));
    mocks.markScenarioPromotion.mockRejectedValueOnce(new Error("network"));
    const captured = renderActions(editor(2026, 8), "2026-08-", [row("live-aug", "2026-08-03")]);

    await act(async () => { await captured.current!.handleScenarioPromote(); });

    expect(mocks.markScenarioPromotion).toHaveBeenCalledWith("scenario-1", "interrupted", { added: 1, deleted: 1 });
    expect(mocks.fetchSchedulesByDateRangeForUser).toHaveBeenCalledTimes(1);
  });

  it("새로 고침 뒤에도 문서의 '중단'이 반영을 막는다", async () => {
    const interrupted: ScenarioPromotion = { ...PROMOTED, status: "interrupted" };
    const captured = renderActions(editor(2026, 8, interrupted), "2026-08-", [row("live-aug", "2026-08-03")]);

    expect(captured.current!.promoteScope.promoteBlockedReason).toContain("반영이 중단되었습니다");
    expect(captured.current!.promoteScope.repromoteReview).toBeNull();
    await act(async () => { await captured.current!.handleScenarioPromote(); });
    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();
  });

  it("이미 반영한 시나리오는 확인에 체크해야 다시 반영한다", async () => {
    const captured = renderActions(editor(2026, 8, PROMOTED), "2026-08-", [row("live-aug", "2026-08-03")]);

    expect(captured.current!.promoteScope.repromoteReview).toMatchObject({ promotion: PROMOTED, confirmed: false });
    expect(captured.current!.promoteScope.promoteBlockedReason).toContain("이미 반영했습니다");
    await act(async () => { await captured.current!.handleScenarioPromote(); });
    expect(mocks.deleteSchedulesBatch).not.toHaveBeenCalled();

    await act(async () => { captured.current!.promoteScope.repromoteReview!.setConfirmed(true); });
    expect(captured.current!.promoteScope.promoteBlockedReason).toBeNull();
    await act(async () => { await captured.current!.handleScenarioPromote(); });
    expect(mocks.deleteSchedulesBatch).toHaveBeenCalledWith(["live-aug"]);
  });
});
