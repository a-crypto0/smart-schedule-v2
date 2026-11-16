// @vitest-environment jsdom
// src/features/settings/components/DataResetPanel.test.tsx
// 관리 › 시스템 › 데이터 `/settings/data` — 오늘 읽기량 카드를 초기화 영역 위에 함께 보여준다.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/settings/components/FirestoreUsageCard", () => ({
  FirestoreUsageCard: () => <section aria-label="오늘 Firestore 읽기" />,
}));
vi.mock("@/services/settings.service", () => ({ resetApplicationData: vi.fn() }));

const { DataResetPanel } = await import("./DataResetPanel");

describe("DataResetPanel", () => {
  it("읽기량 카드를 데이터 초기화보다 먼저 보여준다", () => {
    render(<DataResetPanel />);
    const usage = screen.getByRole("region", { name: "오늘 Firestore 읽기" });
    const reset = screen.getByText("데이터 초기화");
    expect(usage.compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("무료(Spark) 요금제에서도 쓸 수 있는 백업 명령을 안내한다", () => {
    // 예약 내보내기·PITR은 Blaze 전용이라, 이것만 안내하면 Spark 운영자는 백업 없이 초기화하게 된다(A1-007).
    render(<DataResetPanel />);
    expect(screen.getByText("npm run backup:export -- --yes").tagName).toBe("CODE");
  });
});
