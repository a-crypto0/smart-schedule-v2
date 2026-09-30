// @vitest-environment jsdom
// src/features/calendar/components/useScenarioEditor.test.tsx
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

function renderHook() {
  const captured = { current: null as Hook | null };
  function Probe() {
    captured.current = useScenarioEditor({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 테스트 픽스처
      user: USER as any,
      year: 2026,
      month: 8,
      canWrite: true,
      clients: [],
      workers: [],
      holidaySet: new Set<string>(),
    });
    return null;
  }
  const view = render(<Probe />);
  return { captured, view };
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
