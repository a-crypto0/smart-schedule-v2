// src/features/dashboard/components/cards.test.tsx
// @vitest-environment jsdom
// 사회복지사 홈의 담당 대상자 카드 — 여러 근무 시간을 더한 합계라 부동소수점 자릿수가
// 그대로 노출되기 쉽다(예: 0.1 + 0.2 = 0.30000000000000004). 표시는 항상 소수점 1자리다.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClientCard } from "@/features/dashboard/components/cards";
import type { Client } from "@/types";

const client: Client = {
  id: "c1",
  name: "김대상",
  assignedStaffIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("ClientCard — 오늘 시간 표시", () => {
  it("소수점 여러 자리로 떨어져도 1자리로 반올림해 보여준다", () => {
    render(<ClientCard client={client} todayHours={0.1 + 0.2} upcomingCount={0} />);
    expect(screen.getByText("오늘 0.3h")).toBeTruthy();
  });

  it("정수 시간은 소수점 없이 보여준다", () => {
    render(<ClientCard client={client} todayHours={3} upcomingCount={0} />);
    expect(screen.getByText("오늘 3h")).toBeTruthy();
  });

  it("0시간이면 오늘 시간 자체를 표시하지 않는다", () => {
    render(<ClientCard client={client} todayHours={0} upcomingCount={0} />);
    expect(screen.queryByText(/^오늘 /)).toBeNull();
  });
});

describe("ClientCard — 근무표·현황 버튼", () => {
  it("사회복지사·관리자 홈에서는 현황이 현황 패널을 연 채로 근무표에 간다", () => {
    render(<ClientCard client={client} todayHours={0} upcomingCount={0} showActions />);
    expect(screen.getByRole("link", { name: "김대상 근무표" }).getAttribute("href")).toBe("/calendar?clients=c1");
    expect(screen.getByRole("link", { name: "김대상 현황" }).getAttribute("href")).toBe("/calendar?clients=c1&open=summary");
  });

  it("지원인력 홈에서는 카드 전체가 근무표 링크 하나다", () => {
    render(<ClientCard client={client} todayHours={0} upcomingCount={0} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });
});

// B5-011: 지원인력 홈의 대상자는 서버 요약에서 만든다 — 한도(`serviceLimits`) 없이 서비스 이름만 온다.
// 한도 키로만 배지를 그리면 지원인력 화면이 모든 대상자를 '서비스 미등록'으로 보였다.
describe("ClientCard — 서비스 배지", () => {
  it("요약에서 만든 대상자는 받은 서비스 이름으로 배지를 그린다", () => {
    render(<ClientCard client={{ ...client, serviceNames: ["활동지원", "자부담"] }} todayHours={0} upcomingCount={0} />);
    expect(screen.getByText("활동지원")).toBeTruthy();
    expect(screen.getByText("자부담")).toBeTruthy();
    expect(screen.queryByText("서비스 미등록")).toBeNull();
  });

  it("대상자 문서는 종전대로 한도의 키를 쓴다", () => {
    render(<ClientCard client={{ ...client, serviceLimits: { 방문요양: 1_500_000 } }} todayHours={0} upcomingCount={0} />);
    expect(screen.getByText("방문요양")).toBeTruthy();
    expect(screen.queryByText("1500000")).toBeNull();
  });
});

describe("ClientCard — 오늘 기준 잔액(설계 D6-11)", () => {
  it("바우처마다 한 줄, '앱에 적힌 근무로 센 값'을 함께 보이고 넘은 잔액은 음수로 보인다", () => {
    render(
      <ClientCard
        client={client} todayHours={0} upcomingCount={0}
        balances={{
          carryoverExcluded: false,
          rows: [
            { key: "활동지원", label: "활동지원", unit: "h", assigned: 100, usedThroughYesterday: 32.5, remaining: 67.5 },
            { key: "요양급여", label: "요양급여", unit: "원", assigned: 1_000_000, usedThroughYesterday: 1_050_000, remaining: -50_000 },
          ],
        }}
      />,
    );
    const block = screen.getByLabelText("오늘 기준 잔액");
    expect(block.textContent).toContain("앱에 적힌 근무로 센 값");
    expect(block.textContent).not.toContain("이월 빼고");
    expect(screen.getByText("67.5h")).toBeTruthy();
    expect(screen.getByText("-50,000원").className).toContain("text-destructive");
  });

  it("잔액이 없으면(받는 중·다른 홈) 그 칸을 그리지 않는다", () => {
    const { container } = render(<ClientCard client={{ ...client, id: "c2", name: "다른 대상자" }} todayHours={0} upcomingCount={0} />);
    expect(container.querySelector('[aria-label="오늘 기준 잔액"]')).toBeNull();
  });
});
