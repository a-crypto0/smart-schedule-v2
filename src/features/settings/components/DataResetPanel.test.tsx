// src/features/settings/components/DataResetPanel.test.tsx
// @vitest-environment jsdom
// 관리 › 시스템 › 데이터 `/settings/data` — 오늘 읽기량·근무 다시 계산·계정 점검 카드를 초기화 영역 위에 함께 보여주고,
// 초기화 작업 상태(진행 중·멈춤·실패·완료)를 보인다(설계 D4-03 — 실행 목록 E19).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchDataResetState: vi.fn(),
  resetApplicationData: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/features/settings/components/FirestoreUsageCard", () => ({
  FirestoreUsageCard: () => <section aria-label="오늘 Firestore 읽기" />,
}));
vi.mock("@/features/settings/components/ReadMeterCard", () => ({
  ReadMeterCard: () => <section aria-label="읽기 나눠 보기" />,
}));
vi.mock("@/features/settings/components/ScheduleRecalcCard", () => ({
  ScheduleRecalcCard: () => <section aria-label="근무 다시 계산" />,
}));
vi.mock("@/features/settings/components/AccountCheckCard", () => ({
  AccountCheckCard: () => <section aria-label="계정 점검" />,
}));
vi.mock("@/features/settings/components/RetentionCleanupCard", () => ({
  RetentionCleanupCard: () => <section aria-label="오래된 기록 정리" />,
}));
vi.mock("@/services/account.service", () => ({
  fetchDataResetState: mocks.fetchDataResetState,
  resetApplicationData: mocks.resetApplicationData,
}));
vi.mock("react-hot-toast", () => ({ default: mocks.toast }));

const { DataResetPanel } = await import("./DataResetPanel");

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function typeConfirm() {
  fireEvent.change(screen.getByLabelText(/아래에/), { target: { value: "초기화" } });
}

beforeEach(() => {
  mocks.fetchDataResetState.mockReset().mockResolvedValue(null);
  mocks.resetApplicationData.mockReset().mockResolvedValue(undefined);
  mocks.toast.success.mockReset();
  mocks.toast.error.mockReset();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DataResetPanel", () => {
  it("읽기량 카드 → 읽기 나눠 보기 → 근무 다시 계산 → 계정 점검 → 오래된 기록 정리 → 데이터 초기화 순서로 보여준다(되돌릴 수 없는 초기화가 맨 아래)", () => {
    render(<DataResetPanel />);
    const usage = screen.getByRole("region", { name: "오늘 Firestore 읽기" });
    const meter = screen.getByRole("region", { name: "읽기 나눠 보기" });
    const recalc = screen.getByRole("region", { name: "근무 다시 계산" });
    const accounts = screen.getByRole("region", { name: "계정 점검" });
    const retention = screen.getByRole("region", { name: "오래된 기록 정리" });
    const reset = screen.getByText("데이터 초기화");
    expect(usage.compareDocumentPosition(meter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(meter.compareDocumentPosition(recalc) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(recalc.compareDocumentPosition(accounts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(accounts.compareDocumentPosition(retention) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(retention.compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("무료(Spark) 요금제에서도 쓸 수 있는 백업 명령을 안내한다", () => {
    // 예약 내보내기·PITR은 Blaze 전용이라, 이것만 안내하면 Spark 운영자는 백업 없이 초기화하게 된다(A1-007).
    render(<DataResetPanel />);
    expect(screen.getByText("npm run backup:export -- --yes").tagName).toBe("CODE");
  });
});

describe("DataResetPanel — 초기화 상태(설계 D4-03)", () => {
  it("화면을 열 때 한 번 읽고, 기록이 없으면 아무 표시 없이 '전체 데이터 초기화'", async () => {
    render(<DataResetPanel />);
    await waitFor(() => expect(mocks.fetchDataResetState).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "전체 데이터 초기화" })).toBeTruthy();
  });

  it("진행 중이면 지우는 곳·진행을 보이고 확인 문구를 넣어도 시작 단추를 막는다", async () => {
    mocks.fetchDataResetState.mockResolvedValue({
      status: "running", currentCollection: "clients", currentCollectionIndex: 4,
      deletedCounts: { schedules: 1200 }, updatedAt: minutesAgo(1),
    });
    render(<DataResetPanel />);
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("초기화가 진행 중입니다");
    expect(status.textContent).toContain("'모든 대상자 정보' 지우는 중");
    expect(status.textContent).toContain("1,200건 지움");

    typeConfirm();
    const start = screen.getByRole("button", { name: "전체 데이터 초기화" }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    fireEvent.click(start);
    expect(mocks.resetApplicationData).not.toHaveBeenCalled();
  });

  it("멈춘 running은 '멈췄습니다'와 '이어서 초기화' — 보낸 뒤 상태를 다시 읽는다", async () => {
    mocks.fetchDataResetState
      .mockResolvedValueOnce({ status: "running", currentCollection: "todos", currentCollectionIndex: 2, updatedAt: minutesAgo(30) })
      .mockResolvedValueOnce({ status: "completed", currentCollectionIndex: 17, completedAt: minutesAgo(0), deletedCounts: { todos: 4 } });
    render(<DataResetPanel />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("초기화가 멈췄습니다");
    expect(alert.textContent).toContain("'모든 일정(Todo)'에서 멈춰");
    expect(alert.textContent).toContain("점검 표시는 풀렸고");

    typeConfirm();
    fireEvent.click(screen.getByRole("button", { name: "이어서 초기화" }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("이어서"));
    await waitFor(() => expect(mocks.resetApplicationData).toHaveBeenCalledWith("초기화"));
    expect(await screen.findByText(/마지막 초기화: .* 완료 — 4건 지움/)).toBeTruthy();
    expect(mocks.fetchDataResetState).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "전체 데이터 초기화" })).toBeTruthy();
  });

  it("실패도 '이어서 초기화'로 이어 간다", async () => {
    mocks.fetchDataResetState.mockResolvedValue({
      status: "failed", currentCollection: "clients", currentCollectionIndex: 4, failedAt: minutesAgo(3), updatedAt: minutesAgo(3),
    });
    render(<DataResetPanel />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("초기화가 실패했습니다");
    expect(alert.textContent).not.toContain("점검 표시는 풀렸고");
    expect(screen.getByRole("button", { name: "이어서 초기화" })).toBeTruthy();
  });

  it("다른 관리자가 진행 중이라 서버가 409면 알아듣는 말로 알리고 상태를 다시 읽는다", async () => {
    mocks.resetApplicationData.mockRejectedValue(new Error("data-reset-in-progress"));
    render(<DataResetPanel />);
    await waitFor(() => expect(mocks.fetchDataResetState).toHaveBeenCalledTimes(1));
    typeConfirm();
    fireEvent.click(screen.getByRole("button", { name: "전체 데이터 초기화" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("다른 초기화가 진행 중입니다. 상태를 확인하세요."));
    await waitFor(() => expect(mocks.fetchDataResetState).toHaveBeenCalledTimes(2));
  });

  it("상태를 읽지 못하면 알리고 '다시 시도'가 다시 읽는다 — 시작은 막지 않는다(서버가 판정)", async () => {
    mocks.fetchDataResetState.mockRejectedValueOnce(new Error("data-reset-state-failed"));
    render(<DataResetPanel />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("초기화 상태를 불러오지 못했습니다");
    typeConfirm();
    expect((screen.getByRole("button", { name: "전체 데이터 초기화" }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(mocks.fetchDataResetState).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
