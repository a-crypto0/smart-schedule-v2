// @vitest-environment jsdom
// src/features/calendar/components/summary/ManagerSummaryPanel.test.tsx
// 현황 패널의 이월 표시 — 지난 달 사용량이 없으면 이월이 **부풀어 오른다**(과거 사용량이 0으로 잡혀 월 배정이
// 그대로 누적된다). 불러오기 실패뿐 아니라 이력을 받지 않는 역할(주거코치 겸직, A3-003)도 이월 줄을 숨겨야 하고,
// 그 역할은 늘 이력이 비어 있으므로 줄만 숨겨서는 안 되고 **배정·잔여에서도 이월을 빼야** 한다.
import { cleanup, render, screen, within } from "@testing-library/react";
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

function renderPanel(props: { historicalLoadFailed?: boolean; historicalUnavailable?: boolean; historicalLoading?: boolean }) {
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

/** 바우처 표에서 한 서비스 행의 배정·실근무·가산·사용·잔여 칸. */
function voucherCells(service: string): (string | null)[] {
  const row = screen.getAllByRole("row").find((r) => r.textContent?.startsWith(service));
  if (!row) throw new Error(`${service} 행이 없습니다`);
  return within(row).getAllByRole("cell").slice(1).map((cell) => cell.textContent);
}

describe("ManagerSummaryPanel — 이월 이력이 없을 때", () => {
  afterEach(cleanup);

  it("이력이 있다고 보면(관리자·사회복지사) 이월 줄을 보인다 — 아래 두 경우의 대조군", () => {
    renderPanel({});
    expect(screen.getByText(/이월 200h 포함/)).toBeTruthy();
    // 빈 이력이라 1·2월 사용량이 0으로 잡혀 배정이 300h(복지부 100 + 이월 200)로 부푼다 — 관리자는
    // 실제 이력을 받으므로 이 값이 나오지 않는다. 이력을 받지 않는 역할에서 이 숫자가 나오면 안 된다.
    expect(voucherCells("활동지원")).toEqual(["300h", "3h", "0", "3h", "297h"]);
  });

  it("주거코치 겸직처럼 이력을 받지 않는 역할은 배정에서 이월을 빼고, 이월 줄을 숨기고, 오류가 아닌 안내를 보인다", () => {
    renderPanel({ historicalUnavailable: true });
    // 배정 = 이번 달 기본 배정(100h)만 — 지어낸 이월 200h가 잔여를 297h로 부풀리지 않는다.
    expect(voucherCells("활동지원")).toEqual(["100h", "3h", "0", "3h", "97h"]);
    expect(screen.queryByText(/이월 200h 포함/)).toBeNull();
    expect(screen.queryByText(/다음달 이월 예상/)).toBeNull();
    // 이월 줄을 숨겼으면 각주 제목('활동지원')만 덩그러니 남지 않는다 — 표의 행 이름 하나뿐이다.
    expect(screen.getAllByText("활동지원")).toHaveLength(1);
    expect(screen.getByText(/이월을 빼고/).closest("p")?.textContent).toContain("실제 잔여는 이보다 클 수 있습니다");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("아직 받는 중(서버가 이월 요약을 다시 집계하는 중, A3-004)이면 이월을 빼고 계산하고 '불러오는 중'을 알린다", () => {
    // 이력이 비어 있는 동안 그대로 계산하면 1·2월 사용량이 0으로 잡혀 배정이 300h로 부푼다(대조군).
    // 서버가 상한만큼씩 이어 계산하는 수십 초 동안 그 숫자를 근거로 근무를 넣으면 안 된다.
    renderPanel({ historicalLoading: true });
    expect(voucherCells("활동지원")).toEqual(["100h", "3h", "0", "3h", "97h"]);
    expect(screen.queryByText(/이월 200h 포함/)).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("불러오는 중");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("불러오기 실패는 종전처럼 경고(alert)하고 이월 줄을 숨긴다", () => {
    renderPanel({ historicalLoadFailed: true });
    expect(screen.queryByText(/이월 200h 포함/)).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("이월을 계산할 수 없습니다");
  });
});
