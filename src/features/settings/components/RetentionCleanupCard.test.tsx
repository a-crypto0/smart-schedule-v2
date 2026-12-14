// src/features/settings/components/RetentionCleanupCard.test.tsx
// @vitest-environment jsdom
// 관리 › 데이터 '오래된 기록 정리'(설계 D8-06) — 세어 보기(읽기만) 뒤에만 정리하기가 나오고, 정리할 것이 없으면 정리하기를 보이지 않는다.
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RetentionCleanupResponse } from "@/domain/admin/retentionCleanup";

const mocks = vi.hoisted(() => ({
  preview: vi.fn<() => Promise<RetentionCleanupResponse>>(),
  apply: vi.fn<() => Promise<RetentionCleanupResponse>>(),
}));
vi.mock("@/services/retention.service", () => ({
  previewRetentionCleanup: mocks.preview,
  applyRetentionCleanup: mocks.apply,
}));

import { RetentionCleanupCard } from "./RetentionCleanupCard";

const COUNTS = { availabilityMonthsTagged: 3, availabilityMonthsExpired: 2, staleRateLimitBuckets: 40, legacyMonthlyUsageCaches: 1 };
const ZERO = { availabilityMonthsTagged: 0, availabilityMonthsExpired: 0, staleRateLimitBuckets: 0, legacyMonthlyUsageCaches: 0 };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("RetentionCleanupCard", () => {
  it("세어 보기 전에는 정리하기가 없고, 센 뒤 건수와 정리하기를 보이고, 정리하면 결과를 보인다", async () => {
    mocks.preview.mockResolvedValue({ applied: false, counts: COUNTS, bucketsRemaining: false });
    mocks.apply.mockResolvedValue({ applied: true, counts: COUNTS, bucketsRemaining: false });
    render(<RetentionCleanupCard />);
    expect(screen.queryByRole("button", { name: "정리하기" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "세어 보기" }));
    expect((await screen.findByRole("status")).textContent).toContain("40건");
    expect(mocks.apply).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "정리하기" }));
    expect((await screen.findByText("정리했습니다."))).toBeTruthy();
    expect(mocks.apply).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "정리하기" })).toBeNull();
  });

  it("정리할 것이 없으면 그렇게 알리고 정리하기를 보이지 않는다", async () => {
    mocks.preview.mockResolvedValue({ applied: false, counts: ZERO, bucketsRemaining: false });
    render(<RetentionCleanupCard />);
    fireEvent.click(screen.getByRole("button", { name: "세어 보기" }));
    expect((await screen.findByRole("status")).textContent).toBe("정리할 기록이 없습니다.");
    expect(screen.queryByRole("button", { name: "정리하기" })).toBeNull();
  });

  it("호출 제한 기록이 남으면 한 번 더 하라고 알린다", async () => {
    mocks.preview.mockResolvedValue({ applied: false, counts: COUNTS, bucketsRemaining: true });
    mocks.apply.mockResolvedValue({ applied: true, counts: COUNTS, bucketsRemaining: true });
    render(<RetentionCleanupCard />);
    fireEvent.click(screen.getByRole("button", { name: "세어 보기" }));
    await screen.findByText(/정리한 뒤 한 번 더 누르세요/);
    fireEvent.click(screen.getByRole("button", { name: "정리하기" }));
    expect(await screen.findByText(/더 남았습니다/)).toBeTruthy();
  });

  it("실패하면 이유를 보인다", async () => {
    mocks.preview.mockRejectedValue(new Error("admin-required"));
    render(<RetentionCleanupCard />);
    fireEvent.click(screen.getByRole("button", { name: "세어 보기" }));
    expect((await screen.findByRole("alert")).textContent).not.toBe("");
  });
});
