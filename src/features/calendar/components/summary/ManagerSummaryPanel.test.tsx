// src/features/calendar/components/summary/ManagerSummaryPanel.test.tsx
// @vitest-environment jsdom
// 현황 패널의 이월 표시 — 지난 달 사용량이 없으면 이월이 **부풀어 오른다**(과거 사용량이 0으로 잡혀 월 배정이
// 그대로 누적된다). 불러오기 실패뿐 아니라 이력을 받지 않는 역할(주거코치, A3-003)도 이월 줄을 숨겨야 하고,
// 그 역할은 늘 이력이 비어 있으므로 줄만 숨겨서는 안 되고 **배정·잔여에서도 이월을 빼야** 한다. 받는 중·실패도 같다(설계 D6-05).
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Client, Schedule } from "@/types";
import { LTC_MONTHLY_LIMIT_SERVICE } from "@/domain/service/ltcMonthlyLimit";

// 단가는 연도별 구독이다 — 요양급여 합산 테스트만 단가를 흘려보낸다.
const unitPriceFeed = vi.hoisted(() => ({ prices: [] as unknown[], years: [] as number[] }));
vi.mock("@/services/unit-price.service", () => ({
  subscribeSharedUnitPricesByYear: (year: number, cb: (prices: unknown[]) => void) => {
    unitPriceFeed.years.push(year);
    cb(unitPriceFeed.prices);
    return () => {};
  },
}));

import { ManagerSummaryPanel } from "./ManagerSummaryPanel";

const CLIENT = {
  id: "c1", name: "김대상", isActive: true, assigneeIds: [],
  serviceLimits: { 활동지원: 100 },
  activitySupportVoucher: { national: 100 },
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

  it("주거코치처럼 이력을 받지 않는 역할은 배정에서 이월을 빼고, 이월 줄을 숨기고, 오류가 아닌 안내를 보인다", () => {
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

  it("불러오기 실패는 경고(alert)하고 받는 중과 같이 이월을 빼고 계산한다 — 부푼 300h를 보이지 않는다(설계 D6-05)", () => {
    renderPanel({ historicalLoadFailed: true });
    expect(voucherCells("활동지원")).toEqual(["100h", "3h", "0", "3h", "97h"]);
    expect(screen.queryByText(/이월 200h 포함/)).toBeNull();
    const alert = screen.getByRole("alert").textContent;
    expect(alert).toContain("이월을 계산할 수 없습니다");
    expect(alert).toContain("이월이 부풀기 때문에");
    expect(alert).toContain("이월을 뺀 이번 달 기본 배정");
  });
});

// 요양급여는 금액 한도로 본다 — 한도·사용·잔여(초과면 'N원 초과')와 한도 없을 때는 사용만. 단가는 그 해 단가표 구독에서 온다.
describe("ManagerSummaryPanel — 요양급여 합산", () => {
  afterEach(() => {
    cleanup();
    unitPriceFeed.prices = [];
    unitPriceFeed.years = [];
  });

  const LTC_CLIENT = {
    id: "c2", name: "박요양", isActive: true, assigneeIds: [], longTermCareGrade: "3등급",
  } as unknown as Client;
  // 화요일 2시간 방문요양 — 일요일·공휴일 가산 없음.
  const VISIT = { ...SCHEDULE, id: "v1", clientId: "c2", clientName: "박요양", service: "방문요양", date: "2026-03-10", startTime: "09:00", endTime: "11:00", hours: 2 } as Schedule;
  const PRICE = { id: "p1", year: 2026, service: "방문요양", grade: "3등급", minMinutes: 120, maxMinutes: 150, basePrice: 50000, createdAt: "" };
  // 한도는 단가표의 등급별 재가급여 월 한도액(ltcMonthlyLimit)이다.
  const limitRow = (basePrice: number) => ({
    id: "limit3", year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade: "3등급", minMinutes: 0, maxMinutes: 0, basePrice, createdAt: "",
  });

  function renderLtc(client: Client, limit?: number) {
    unitPriceFeed.prices = limit === undefined ? [PRICE] : [PRICE, limitRow(limit)];
    render(
      <ManagerSummaryPanel schedules={[VISIT]} clients={[client]} year={2026} month={3} historicalSchedules={[]} holidays={[]} onClose={() => {}} />,
    );
    const title = screen.getByText("요양급여 합산");
    return title.closest("div")!.parentElement!.textContent;
  }

  it("한도가 있으면 한도·사용·잔여를 보이고, 그 해 단가표를 구독한다", () => {
    const text = renderLtc(LTC_CLIENT, 80000);
    expect(unitPriceFeed.years).toContain(2026);
    expect(text).toContain("한도 80,000원");
    expect(text).not.toContain("데이케어 가산");
    expect(text).toContain("사용 50,000원");
    expect(text).toContain("잔여 30,000원");
  });

  it("데이케어 가산을 체크한 대상자는 한도에 가산(3등급 20%)을 더하고 그렇다고 적는다", () => {
    const text = renderLtc({ ...LTC_CLIENT, longTermCareDaycareBonus: true } as Client, 80000);
    expect(text).toContain("한도 96,000원 (데이케어 가산 20% 포함)");
    expect(text).toContain("잔여 46,000원");
  });

  it("한도를 넘으면 잔여 자리에 'N원 초과'를 보인다", () => {
    const text = renderLtc(LTC_CLIENT, 40000);
    expect(text).toContain("잔여 10,000원 초과");
  });

  it("단가표에 그 등급의 월 한도액이 없으면 사용만 보인다", () => {
    const text = renderLtc(LTC_CLIENT);
    expect(text).toContain("사용 50,000원");
    expect(text).not.toContain("한도");
    expect(text).not.toContain("잔여");
  });
});

describe("ManagerSummaryPanel — 오늘 기준 잔액(설계 D6-11)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  /** '오늘 기준 잔액' 표에서 한 바우처 행의 배정·어제까지·잔액 칸. */
  function remainingCells(label: string): (string | null)[] {
    const section = screen.getByRole("region", { name: "오늘 기준 잔액" });
    const row = within(section).getAllByRole("row").find((r) => r.textContent?.includes(label));
    if (!row) throw new Error(`${label} 행이 없습니다`);
    return within(row).getAllByRole("cell").slice(2).map((cell) => cell.textContent);
  }

  it("보는 달이 이번 달이면 근무자별 실적 아래에 어제까지 쓴 것만 뺀 잔액을 보인다", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 14, 10, 0));
    render(
      <ManagerSummaryPanel
        schedules={[SCHEDULE, { ...SCHEDULE, id: "s2", date: "2026-03-14", hours: 5, startTime: "09:00", endTime: "14:00" }]}
        clients={[CLIENT]} year={2026} month={3} historicalSchedules={[]} holidays={[]} onClose={() => {}}
      />,
    );
    // 배정은 현황 표와 같다(대조군 300h) — 오늘 근무 5h는 빼지 않는다.
    expect(remainingCells("활동지원")).toEqual(["300h", "3h", "297h"]);
    expect(screen.getByText(/앱에 적힌 근무로 센 값입니다/)).toBeTruthy();
    const section = screen.getByRole("region", { name: "오늘 기준 잔액" });
    const workerStats = screen.getByText("근무자별 실적");
    expect(workerStats.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("받는 중이면 숫자 대신 '불러오는 중', 이번 달이 아니면 표를 그리지 않는다", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 14, 10, 0));
    renderPanel({ historicalLoading: true });
    const section = screen.getByRole("region", { name: "오늘 기준 잔액" });
    expect(within(section).getByRole("status").textContent).toContain("불러오는 중");
    expect(within(section).queryByRole("table")).toBeNull();
    cleanup();
    vi.setSystemTime(new Date(2026, 3, 2, 10, 0));
    renderPanel({});
    expect(screen.queryByRole("region", { name: "오늘 기준 잔액" })).toBeNull();
  });
});
