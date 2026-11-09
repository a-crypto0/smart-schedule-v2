// @vitest-environment jsdom
// src/features/calendar/components/summary/ManagerSummaryPanel.test.tsx
// 현황 패널의 이월 표시 — 지난 달 사용량이 없으면 이월이 **부풀어 오른다**(과거 사용량이 0으로 잡혀 월 배정이
// 그대로 누적된다). 불러오기 실패뿐 아니라 이력을 받지 않는 역할(주거코치, A3-003)도 이월 줄을 숨겨야 한다.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Client, Schedule } from "@/types";

vi.mock("@/services/unit-price.service", () => ({ subscribeUnitPricesByYear: () => () => {} }));

import { ManagerSummaryPanel } from "./ManagerSummaryPanel";

const CLIENT = {
  id: "c1", name: "김대상", isActive: true, assignedStaffIds: [],
  serviceLimits: { 활동지원: 100 },
  활동지원Voucher: { 복지부: 100 },
} as unknown as Client;

const SCHEDULE = {
  id: "s1", date: "2026-03-10", clientId: "c1", clientName: "김대상", service: "활동지원",
  workerId: "w1", workerName: "인력", startTime: "09:00", endTime: "12:00", hours: 3, bonusHours: 0,
  note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
} as Schedule;

function renderPanel(props: { historicalLoadFailed?: boolean; historicalUnavailable?: boolean }) {
  render(
    <ManagerSummaryPanel
      schedules={[SCHEDULE]}
      clients={[CLIENT]}
      year={2026}
      month={3}
      historicalSchedules={[]}
      holidays={[]}
      onClose={() => {}}
      {...props}
    />,
  );
}

describe("ManagerSummaryPanel — 이월 이력이 없을 때", () => {
  afterEach(cleanup);

  it("이력이 있다고 보면(관리자·사회복지사) 이월 줄을 보인다 — 아래 두 경우의 대조군", () => {
    renderPanel({});
    expect(screen.getByText(/이월 200h 포함/)).toBeTruthy();
  });

  it("주거코치처럼 이력을 받지 않는 역할은 이월 줄을 숨기고 오류가 아닌 안내를 보인다", () => {
    renderPanel({ historicalUnavailable: true });
    expect(screen.queryByText(/이월 200h 포함/)).toBeNull();
    expect(screen.queryByText(/다음달 이월 예상/)).toBeNull();
    expect(screen.getByText(/이월·연간 누적은 관리자·사회복지사 화면에서 계산합니다/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("불러오기 실패는 종전처럼 경고(alert)하고 이월 줄을 숨긴다", () => {
    renderPanel({ historicalLoadFailed: true });
    expect(screen.queryByText(/이월 200h 포함/)).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("이월을 계산할 수 없습니다");
  });
});
