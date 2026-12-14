// src/features/settings/components/ReadMeterCard.test.tsx
// @vitest-environment jsdom
// 관리 › 데이터 '읽기 나눠 보기'(설계 D7-03) — 누를 때만 부르고(화면을 열 때 읽지 않는다), 서버 경로·화면 구독을 많은 순으로,
// 못 센 몫을 총량과 함께 보인다. 계측이 꺼진 배포·총량을 못 받은 날·실패를 각각 알린다.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/services/firestore-usage.service", () => ({ fetchReadMeterToday: mocks.fetch }));

const { ReadMeterCard } = await import("./ReadMeterCard");

beforeEach(() => {
  mocks.fetch.mockReset();
});
afterEach(() => {
  cleanup();
});

describe("ReadMeterCard", () => {
  it("화면을 열 때는 부르지 않는다", () => {
    render(<ReadMeterCard />);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "읽기 나눠 보기" })).toBeTruthy();
  });

  it("서버 경로·화면 구독을 많은 순으로, 못 센 몫을 총량과 함께 보인다", async () => {
    mocks.fetch.mockResolvedValue({
      status: "ok",
      date: "2026-12-14",
      metered: { server: 12_400, browser: 8_100 },
      server: [{ key: "GET /api/schedules/by-clients", reads: 7_000 }, { key: "POST /api/schedules", reads: 5_400 }],
      browser: [{ key: "scheduleVersions.byClients", first: 6_000, changes: 2_100, reads: 8_100 }],
      monitoringTotal: 31_000,
      unmetered: 10_500,
    });
    render(<ReadMeterCard />);
    fireEvent.click(screen.getByRole("button", { name: "읽기 나눠 보기" }));
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("10,500 / 총 31,000");
    const items = within(status).getAllByRole("listitem").map((item) => item.textContent);
    expect(items[0]).toContain("GET /api/schedules/by-clients");
    expect(items[0]).toContain("7,000");
    expect(items[2]).toContain("처음 6,000 · 바뀜 2,100");
    expect(screen.getByRole("button", { name: "다시 보기" })).toBeTruthy();
  });

  it("총량을 못 받은 날은 그렇게 말하고, 계측이 꺼진 배포는 세지 않는다고 말한다", async () => {
    mocks.fetch.mockResolvedValueOnce({
      status: "ok", date: "2026-12-14", metered: { server: 0, browser: 0 }, server: [], browser: [], monitoringTotal: null, unmetered: null,
    });
    render(<ReadMeterCard />);
    fireEvent.click(screen.getByRole("button", { name: "읽기 나눠 보기" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("총량을 받지 못함"));
    expect(screen.getByRole("status").textContent).toContain("아직 센 서버 읽기가 없습니다.");

    mocks.fetch.mockResolvedValueOnce({ status: "disabled" });
    fireEvent.click(screen.getByRole("button", { name: "다시 보기" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("이 배포에서는 읽기를 세지 않습니다"));
  });

  it("실패하면 다시 누르라고 알린다", async () => {
    mocks.fetch.mockRejectedValue(new Error("read-meter-500"));
    render(<ReadMeterCard />);
    fireEvent.click(screen.getByRole("button", { name: "읽기 나눠 보기" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("잠시 후 다시 눌러 주세요"));
  });
});
