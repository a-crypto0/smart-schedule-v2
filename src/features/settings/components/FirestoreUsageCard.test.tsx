// @vitest-environment jsdom
// src/features/settings/components/FirestoreUsageCard.test.tsx
// "오늘 읽기량" 카드(관리 › 시스템 › 데이터 `/settings/data`) — 한도 대비 표시, 설정 안내, 역할·환경별 숨김.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirestoreUsageResponse } from "@/domain/shared/firestoreQuota";

const authState = { admin: true };
const fetchUsage = vi.fn<() => Promise<FirestoreUsageResponse>>();

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { uid: "u1" }, isAdmin: () => authState.admin }),
}));
vi.mock("@/services/firestore-usage.service", () => ({
  fetchFirestoreUsageToday: () => fetchUsage(),
}));

const { FirestoreUsageCard } = await import("./FirestoreUsageCard");

function okUsage(total: number): FirestoreUsageResponse {
  return {
    status: "ok",
    dayStart: "2026-10-14T07:00:00.000Z",
    nextReset: "2026-10-15T07:00:00.000Z",
    fetchedAt: "2026-10-15T05:00:00.000Z",
    reads: {
      total,
      metric: "firestore.googleapis.com/document/read_ops_count",
      hourly: [
        { start: "2026-10-14T07:00:00.000Z", count: total - 1000 },
        { start: "2026-10-14T08:00:00.000Z", count: 1000 },
      ],
    },
    writes: { total: 812 },
  };
}

beforeEach(() => {
  authState.admin = true;
  fetchUsage.mockReset();
});
afterEach(cleanup);

describe("FirestoreUsageCard", () => {
  it("오늘 읽기·한도 비율·초기화 시각·쓰기를 보여준다", async () => {
    fetchUsage.mockResolvedValue(okUsage(12_345));
    render(<FirestoreUsageCard />);

    expect(await screen.findByText("12,345")).toBeTruthy();
    expect(screen.getByText("/ 50,000 (25%)")).toBeTruthy();
    expect(screen.getByText("여유")).toBeTruthy();
    expect(screen.getByText(/16:00에 초기화\(2시간 0분 뒤\)/)).toBeTruthy();
    expect(screen.getByText(/쓰기 812 \/ 20,000/)).toBeTruthy();
    // 가장 많이 읽은 시간 — 한국 시간 16시(한도 하루의 첫 시간)
    const peak = screen.getByText((_, element) => element?.tagName === "P" && !!element.textContent?.startsWith("가장 많은 시간"));
    expect(peak.textContent).toBe("가장 많은 시간 16시 · 11,345건");
  });

  it("경보선과 한도를 넘으면 색만이 아니라 글자로도 알린다", async () => {
    fetchUsage.mockResolvedValue(okUsage(51_000));
    render(<FirestoreUsageCard />);
    expect(await screen.findByText("한도 초과")).toBeTruthy();
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("50000");
  });

  it("권한이 없으면 역할 추가 안내를 띄운다", async () => {
    fetchUsage.mockResolvedValue({ status: "unavailable", reason: "permission" });
    render(<FirestoreUsageCard />);
    expect(await screen.findByText(/Monitoring 뷰어/)).toBeTruthy();
  });

  it("에뮬레이터처럼 자격증명이 없는 환경에서는 카드를 숨긴다", async () => {
    fetchUsage.mockResolvedValue({ status: "unavailable", reason: "not-configured" });
    const { container } = render(<FirestoreUsageCard />);
    await waitFor(() => expect(container.firstChild).toBeNull());
  });

  it("관리자가 아니면 조회하지 않는다", () => {
    authState.admin = false;
    const { container } = render(<FirestoreUsageCard />);
    expect(container.firstChild).toBeNull();
    expect(fetchUsage).not.toHaveBeenCalled();
  });

  it("진입 때 1회만 받고, 새로고침을 눌러야 다시 받는다(포커스로 재요청하지 않는다)", async () => {
    fetchUsage.mockResolvedValue(okUsage(100));
    render(<FirestoreUsageCard />);
    await screen.findByText("100");
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fetchUsage).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "읽기량 새로고침" }));
    await waitFor(() => expect(fetchUsage).toHaveBeenCalledTimes(2));
  });

  it("조회가 실패하면 다시 시도 안내를 띄운다", async () => {
    fetchUsage.mockRejectedValue(new Error("read-usage-500"));
    render(<FirestoreUsageCard />);
    expect(await screen.findByText(/불러오지 못했습니다/)).toBeTruthy();
  });
});
