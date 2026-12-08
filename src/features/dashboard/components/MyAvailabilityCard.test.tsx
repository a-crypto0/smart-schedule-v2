// src/features/dashboard/components/MyAvailabilityCard.test.tsx
// @vitest-environment jsdom
// 지원인력 홈 '내 근무 불가'(설계 D8-08) — 열 때만 읽고(읽기 예산), 읽기만 하며, 미설정과 '모든 요일 불가'를 다른 말로 그린다.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MyAvailability, UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  user: null as null | { uid: string; role: UserRole; roles: UserRole[] },
  fetchMyAvailability: vi.fn(),
}));

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/services/worker-availability.service", () => ({ fetchMyAvailability: mocks.fetchMyAvailability }));

import { MyAvailabilityCard, weeklyLines } from "./MyAvailabilityCard";

const asRoles = (roles: UserRole[]) => ({ uid: "w1", role: roles[0], roles });
const serve = (byMonth: Record<string, Omit<MyAvailability, "month">>) => {
  mocks.fetchMyAvailability.mockImplementation(async (month: string) => ({ month, ...(byMonth[month] ?? { blocks: [], weekly: null }) }));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-03-15T00:00:00.000Z"));
  mocks.user = asRoles(["worker"]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MyAvailabilityCard", () => {
  it("지원인력 역할이 없으면 그리지 않는다", () => {
    mocks.user = asRoles(["coach"]);
    const { container } = render(<MyAvailabilityCard />);
    expect(container.textContent).toBe("");
  });

  it("창을 열기 전에는 읽지 않는다 — 홈을 열 때마다 읽기를 더하지 않게", () => {
    render(<MyAvailabilityCard />);
    expect(screen.getByRole("button", { name: "내 근무 불가 보기" })).toBeTruthy();
    expect(mocks.fetchMyAvailability).not.toHaveBeenCalled();
  });

  it("열면 이번 달의 날짜·시간·사유를 날짜순으로, 매주 시간을 요일마다 보이고 고치는 단추는 없다", async () => {
    serve({ "2026-03": {
      blocks: [
        { date: "2026-03-12", startTime: "14:00", endTime: "18:00" },
        { date: "2026-03-10", reason: "병원" },
      ],
      weekly: { 1: [{ startTime: "09:00", endTime: "18:00" }] },
    } });
    render(<MyAvailabilityCard />);
    fireEvent.click(screen.getByRole("button", { name: "내 근무 불가 보기" }));

    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("3월 근무 불가");
    expect(mocks.fetchMyAvailability).toHaveBeenCalledWith("2026-03");
    const items = within(dialog).getAllByRole("listitem").map((item) => item.textContent);
    expect(items.slice(0, 2)).toEqual(["10일(화) · 종일 · 병원", "12일(목) · 14:00–18:00 · 사유 없음"]);
    expect(items).toContain("월 09:00–18:00");
    expect(items).toContain("화 근무 불가");
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /지우기|저장/ })).toBeNull();
  });

  it("달을 넘기면 그 달을 다시 읽는다", async () => {
    serve({ "2026-04": { blocks: [{ date: "2026-04-02", reason: "교육" }], weekly: null } });
    render(<MyAvailabilityCard />);
    fireEvent.click(screen.getByRole("button", { name: "내 근무 불가 보기" }));
    await screen.findByText("3월에 적힌 근무 불가가 없어요.");

    fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    await waitFor(() => expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toContain("2일(목) · 종일 · 교육"));
    expect(mocks.fetchMyAvailability).toHaveBeenLastCalledWith("2026-04");
  });

  it("불러오지 못하면 알리고 다시 시도한다", async () => {
    serve({});
    mocks.fetchMyAvailability.mockRejectedValueOnce(new Error("network"));
    render(<MyAvailabilityCard />);
    fireEvent.click(screen.getByRole("button", { name: "내 근무 불가 보기" }));

    const alert = await screen.findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    await screen.findByText("3월에 적힌 근무 불가가 없어요.");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});

describe("weeklyLines — 미설정과 '모든 요일 불가'는 정반대다(A6-003)", () => {
  it("null은 언제든 가능, `{}`는 모든 요일 불가", () => {
    expect(weeklyLines(null)[0]).toContain("언제든 근무할 수 있는 것으로");
    expect(weeklyLines({})).toEqual(["모든 요일 근무 불가로 적혀 있어요."]);
  });

  it("요일마다 시간, 키가 없는 요일은 근무 불가 — 일요일부터", () => {
    const lines = weeklyLines({ 0: [{ startTime: "10:00", endTime: "12:00" }, { startTime: "14:00", endTime: "16:00" }] });
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe("일 10:00–12:00, 14:00–16:00");
    expect(lines[6]).toBe("토 근무 불가");
  });
});
