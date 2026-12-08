// src/features/calendar/components/useScenarioEditor.test.tsx
// @vitest-environment jsdom
// 시나리오 편집기의 "조용한 데이터 유실" 회귀 방지.
// 700ms 디바운스 저장은 화면을 떠나는 순간이 가장 위험한데, 그 경로를 지키는 유일한 테스트다.
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleScenario, ScenarioSchedule } from "@/types";

const saveScenario = vi.hoisted(() =>
  vi.fn(async (_input: { id?: string; name: string; year: number; month: number; snapshot: unknown[] }) => "scenario-1"));
const deleteScenario = vi.hoisted(() => vi.fn(async (_id: string) => {}));
const subscribed = vi.hoisted(() => ({ cb: null as ((rows: ScheduleScenario[]) => void) | null }));

vi.mock("@/services/scenario.service", () => ({
  saveScenario,
  deleteScenario,
  subscribeScenariosByMonth: (
    _year: number,
    _month: number,
    _user: unknown,
    cb: (rows: ScheduleScenario[]) => void,
  ) => {
    subscribed.cb = cb;
    return () => { subscribed.cb = null; };
  },
}));

vi.mock("react-hot-toast", () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import toast from "react-hot-toast";
import { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";

const USER = { uid: "staff-1", name: "복지사", role: "staff", roles: ["staff"], isActive: true };

const SNAPSHOT_ROW = {
  id: "row-1",
  date: "2026-08-03",
  clientId: "c1",
  clientName: "대상자",
  service: "활동지원",
  workerId: "w1",
  workerName: "인력",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
} as ScenarioSchedule;

const SCENARIO = {
  id: "scenario-1",
  name: "8월안",
  year: 2026,
  month: 8,
  snapshot: [SNAPSHOT_ROW],
  ownerId: "staff-1",
  createdBy: "staff-1",
  updatedBy: "staff-1",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
} as ScheduleScenario;

type Hook = ReturnType<typeof useScenarioEditor>;

const HOLIDAYS = new Set<string>();

function renderHook(initial = { year: 2026, month: 8 }) {
  const captured = { current: null as Hook | null };
  function Probe({ year, month }: { year: number; month: number }) {
    captured.current = useScenarioEditor({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 테스트 픽스처
      user: USER as any,
      year,
      month,
      canWrite: true,
      clients: [],
      workers: [],
      holidaySet: HOLIDAYS,
    });
    return null;
  }
  const view = render(<Probe {...initial} />);
  // 화면의 달 이동 — 근무표의 이전/다음 달 단추와 같다.
  const goToMonth = (year: number, month: number) => view.rerender(<Probe year={year} month={month} />);
  return { captured, view, goToMonth };
}

/** 시나리오를 열고 편집 1건을 넣어 디바운스 대기 상태로 만든다. */
async function openAndEdit(captured: { current: Hook | null }) {
  await act(async () => { subscribed.cb?.([SCENARIO]); });
  await act(async () => { captured.current!.openScenario("scenario-1"); });
  await act(async () => {
    await captured.current!.editorApi.saveSchedule(
      {
        date: "2026-08-04",
        clientId: "c1",
        service: "활동지원",
        workerId: "w1",
        startTime: "13:00",
        endTime: "15:00",
        note: "",
      },
      "row-1",
    );
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  saveScenario.mockClear();
  deleteScenario.mockClear();
  subscribed.cb = null;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useScenarioEditor — 디바운스 저장 유실 방지", () => {
  it("새 창에서 열 시나리오는 원본 창을 편집 모드로 바꾸지 않고 복제 범위를 기록한다", async () => {
    const { captured, view } = renderHook();
    await act(async () => {
      await captured.current!.createScenario("새 창 시나리오", [{
        ...SNAPSHOT_ROW, id: "live-1", updatedAt: "2026-08-01T00:00:00.000Z",
      }], false, ["c1"]);
    });
    expect(captured.current!.isActive).toBe(false);
    expect(saveScenario.mock.calls[0][0]).toMatchObject({
      baseline: [{ id: "live-1", clientId: "c1", updatedAt: "2026-08-01T00:00:00.000Z" }],
      scopeClientIds: ["c1"],
    });
    view.unmount();
  });

  it("근무가 없는 대상자도 새 창에서 편집할 수 있도록 선택 범위를 저장한다", async () => {
    const { captured, view } = renderHook();
    await act(async () => {
      await captured.current!.createScenario("빈 달", [], false, ["c-empty"]);
    });
    expect(captured.current!.isActive).toBe(false);
    expect(saveScenario.mock.calls[0][0]).toMatchObject({
      snapshot: [], baseline: [], scopeClientIds: ["c-empty"],
    });
    view.unmount();
  });

  it("디바운스가 끝나기 전에 언마운트되면 대기 중인 편집을 저장한다", async () => {
    const { captured, view } = renderHook();
    await openAndEdit(captured);

    // 아직 700ms가 지나지 않아 저장 전이다.
    expect(saveScenario).not.toHaveBeenCalled();

    // 화면 이동 = 언마운트. 예전에는 타이머와 함께 마지막 편집이 조용히 사라졌다.
    await act(async () => { view.unmount(); });

    expect(saveScenario).toHaveBeenCalledTimes(1);
    expect(saveScenario.mock.calls[0][0]).toMatchObject({ id: "scenario-1", year: 2026, month: 8 });
  });

  it("디바운스가 정상적으로 끝나면 한 번만 저장한다", async () => {
    const { captured, view } = renderHook();
    await openAndEdit(captured);

    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(saveScenario).toHaveBeenCalledTimes(1);

    // 이미 비운 대기열을 언마운트가 다시 저장하지 않아야 한다.
    await act(async () => { view.unmount(); });
    expect(saveScenario).toHaveBeenCalledTimes(1);
  });

  it("저장이 실패하면 편집을 버리지 않고 확인을 받는다", async () => {
    saveScenario.mockRejectedValueOnce(new Error("request-too-large"));
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);

    const { captured } = renderHook();
    await openAndEdit(captured);

    await act(async () => { await captured.current!.exitScenario(); });

    // 사용자가 "아니오"를 골랐으므로 세션이 유지된다(편집이 사라지지 않는다).
    expect(confirmSpy).toHaveBeenCalled();
    expect(captured.current!.isActive).toBe(true);

    confirmSpy.mockRestore();
  });
});

// 로그인 만료(401 `invalid-token`·`missing-token`)는 입력 형식 오류가 아니다 — 예전에는 `invalid-` 묶음으로 "입력 형식 오류"가 떴다.
describe("useScenarioEditor — 저장 실패 안내", () => {
  it.each(["invalid-token", "missing-token"])("%s → 다시 로그인하라고 알린다", async (code) => {
    saveScenario.mockRejectedValueOnce(new Error(code));
    const toastError = vi.mocked(toast.error);
    toastError.mockClear();
    const { captured } = renderHook();
    await openAndEdit(captured);

    await act(async () => { await vi.advanceTimersByTimeAsync(800); });

    expect(toastError).toHaveBeenCalledWith("로그인이 만료되었습니다. 다시 로그인해 주세요.");
  });

  it("invalid-scenario는 오류 코드표 문구로 무엇을 다시 볼지 알린다", async () => {
    saveScenario.mockRejectedValueOnce(new Error("invalid-scenario"));
    const toastError = vi.mocked(toast.error);
    toastError.mockClear();
    const { captured } = renderHook();
    await openAndEdit(captured);

    await act(async () => { await vi.advanceTimersByTimeAsync(800); });

    expect(toastError).toHaveBeenCalledWith("시나리오 입력값이 올바르지 않습니다. 이름과 달을 다시 확인해 주세요.");
  });
});

// 시나리오는 특정 달 소속이다. 달을 넘긴 순간의 대기 저장이 새 달로 쓰이면 시나리오가 다른 달로
// 옮겨지고, 그 달에서 반영하면 실제 근무 전부가 삭제 후보가 된다.
describe("useScenarioEditor — 달 전환 때 시나리오의 달로 저장", () => {
  it("편집 직후(디바운스 안) 다음 달로 넘기면 원래 달로 한 번만 저장한다", async () => {
    const { captured, view, goToMonth } = renderHook();
    await openAndEdit(captured);
    expect(saveScenario).not.toHaveBeenCalled();

    await act(async () => { goToMonth(2026, 9); });

    expect(saveScenario).toHaveBeenCalledTimes(1);
    expect(saveScenario.mock.calls[0][0]).toMatchObject({ id: "scenario-1", year: 2026, month: 8 });
    expect(captured.current!.isActive).toBe(false);

    // 남은 타이머·언마운트가 새 달로 다시 저장하지 않는다.
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    await act(async () => { view.unmount(); });
    expect(saveScenario).toHaveBeenCalledTimes(1);
  });

  it("자동 저장이 실패한 뒤 달을 넘기면 재시도도 원래 달로 저장한다", async () => {
    saveScenario.mockRejectedValueOnce(new Error("network"));
    const { captured, goToMonth } = renderHook({ year: 2026, month: 12 });
    await act(async () => { subscribed.cb?.([{ ...SCENARIO, year: 2026, month: 12 }]); });
    await act(async () => { captured.current!.openScenario("scenario-1"); });
    await act(async () => {
      await captured.current!.editorApi.saveSchedule(
        { date: "2026-12-04", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "13:00", endTime: "15:00", note: "" },
        "row-1",
      );
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(saveScenario).toHaveBeenCalledTimes(1);
    expect(captured.current!.status).toBe("error");

    // 해가 바뀌는 달 이동 — 연도도 시나리오의 것이어야 한다.
    await act(async () => { goToMonth(2027, 1); });

    expect(saveScenario).toHaveBeenCalledTimes(2);
    expect(saveScenario.mock.calls[1][0]).toMatchObject({ id: "scenario-1", year: 2026, month: 12 });
  });

  it("열 때 시나리오 문서의 달을 세션에 담는다 — 화면의 달과 달라도 그 달로 저장한다", async () => {
    // 달 전환 직후엔 목록 구독이 아직 이전 달 것을 들고 있다.
    const { captured } = renderHook({ year: 2026, month: 9 });
    await openAndEdit(captured);
    expect(captured.current!).toMatchObject({ activeYear: 2026, activeMonth: 8 });

    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(saveScenario).toHaveBeenCalledTimes(1);
    expect(saveScenario.mock.calls[0][0]).toMatchObject({ year: 2026, month: 8 });
  });

  it("열지 않은 시나리오의 이름을 바꿀 때도 시나리오 문서의 달로 저장한다", async () => {
    const { captured } = renderHook({ year: 2026, month: 9 });
    await act(async () => { subscribed.cb?.([SCENARIO]); });

    await act(async () => { captured.current!.renameScenario("scenario-1", "8월안 수정"); });

    expect(saveScenario).toHaveBeenCalledTimes(1);
    expect(saveScenario.mock.calls[0][0]).toMatchObject({ id: "scenario-1", name: "8월안 수정", year: 2026, month: 8 });
  });
});

// 시나리오 편집은 배정할 수 없는 인력의 근무도 경고와 함께 받는다(사용자 결정 2026-11-18) — 근무 창·끌기는 이 표시로 안다.
describe("useScenarioEditor — 스냅샷 쓰기 api", () => {
  it("쓰기 대상이 시나리오라고 표시한다", () => {
    const { captured, view } = renderHook();
    expect(captured.current!.editorApi.target).toBe("scenario");
    view.unmount();
  });

  it("목록에 없는 인력의 근무를 이름 없이 다시 저장해도 스냅샷에 있던 이름을 지킨다(빈칸으로 바꾸지 않는다)", async () => {
    const { captured, view } = renderHook();
    await act(async () => { subscribed.cb?.([SCENARIO]); });
    await act(async () => { captured.current!.openScenario("scenario-1"); });
    await act(async () => {
      // 근무 창은 목록에 없는 인력의 이름을 ""로 보낸다(목록에서 찾지 못했다).
      await captured.current!.editorApi.saveSchedule({
        date: "2026-08-05", clientId: "c1", service: "활동지원", workerId: "w1", workerName: "",
        startTime: "13:00", endTime: "15:00", note: "",
      }, "row-1");
    });
    expect(captured.current!.workingSnapshot).toEqual([
      expect.objectContaining({ id: "row-1", date: "2026-08-05", workerId: "w1", workerName: "인력" }),
    ]);
    view.unmount();
  });
});
