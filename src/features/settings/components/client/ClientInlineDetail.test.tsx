// src/features/settings/components/client/ClientInlineDetail.test.tsx
// @vitest-environment jsdom
// 대상자 상세의 확장형 줄 — 확장형은 입력한 이용 시간이 아니라 그 해 정해진 시간(2026년 20h)을 활동지원
// **복지부**에서 뺀다(업무 결정 2026-11-10, A2-002). 이용 시간을 '차감'으로 보이면 현황 표(20h)와 숫자가
// 어긋나 운영자가 어느 쪽이 맞는지 알 수 없다. 현황 ①과 같은 값을 보이는지 고정한다.
// 기준 연도 없는 옛 대상자 경고는 `reseedsCarryoverEveryYear` 하나로 — 시작월만 1월이 아닌 사람도 경고한다(설계 D6-06).
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "@/types";
import { ClientInlineDetail } from "./ClientInlineDetail";

function client(overrides: Partial<Client>): Client {
  return {
    id: "c1", name: "김대상", isActive: true, assigneeIds: [], createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as Client;
}

function extendedLine(): string | null {
  return screen.queryByText(/주간활동 확장형/)?.textContent ?? null;
}

describe("ClientInlineDetail — 주간활동 확장형 줄", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-10T09:00:00+09:00"));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("입력한 이용 시간(6h)이 아니라 그 해 차감 시간(20h)을 복지부에서 뺀다고 보인다", () => {
    render(<ClientInlineDetail
      client={client({ serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 }, dayActivityExtendedHours: 6 })}
      staffList={[]}
    />);
    const line = extendedLine();
    expect(line).toContain("복지부에서 20h 차감(2026년 기준)");
    // 이용 시간은 남기되 차감으로 읽히지 않게 따로 이름을 붙인다.
    expect(line).toContain("이용 시간 6h는 차감과 별개");
    expect(line).not.toContain("6h 차감");
  });

  it("이용 시간을 0으로 둔 체크 대상자도 20h를 빼므로 줄을 보인다", () => {
    render(<ClientInlineDetail
      client={client({ serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 }, dayActivityExtendedHours: 0 })}
      staffList={[]}
    />);
    expect(extendedLine()).toContain("복지부에서 20h 차감");
    expect(extendedLine()).not.toContain("이용 시간");
  });

  it("혼합 재원에서 복지부가 차감보다 작으면 복지부까지만 뺀다고 보인다(서울시·지역구는 그대로)", () => {
    render(<ClientInlineDetail
      client={client({
        serviceLimits: { 활동지원: 60 }, activitySupportVoucher: { national: 12, metro: 30, district: 18 }, dayActivityExtendedHours: 6,
      })}
      staffList={[]}
    />);
    expect(extendedLine()).toContain("복지부에서 12h 차감");
  });

  it("체크하지 않은 대상자에게는 줄이 없다", () => {
    render(<ClientInlineDetail
      client={client({ serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 } })}
      staffList={[]}
    />);
    expect(extendedLine()).toBeNull();
  });
});

describe("ClientInlineDetail — 이월 기준 연도 없는 옛 대상자 경고 (설계 D6-06)", () => {
  afterEach(cleanup);
  const warning = () => screen.queryByText(/복지부 이월 시작 연도 미설정/)?.textContent ?? null;
  const base = { serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 } } as const;

  it("시작값이 0이어도 시작월이 1월이 아니면 해마다 0으로 다시 시작한다고 경고한다", () => {
    render(<ClientInlineDetail client={client({ ...base, activitySupportCarryoverStartMonth: 3 })} staffList={[]} />);
    expect(warning()).toContain("매년 3월마다 이월이 시작값 0h로 다시 시작합니다");
  });

  it("시작값이 있으면 그 값으로 다시 시작한다고 경고한다", () => {
    render(<ClientInlineDetail client={client({ ...base, activitySupportInitialCarryover: 12 })} staffList={[]} />);
    expect(warning()).toContain("매년 1월마다 이월이 시작값 12h로 다시 시작합니다");
  });

  it("기준 연도가 있거나 이월 설정이 기본값이면 경고하지 않는다", () => {
    render(<ClientInlineDetail
      client={client({ ...base, activitySupportCarryoverStartMonth: 3, activitySupportCarryoverStartYear: 2026, activitySupportInitialCarryover: 12 })}
      staffList={[]}
    />);
    expect(warning()).toBeNull();
    cleanup();
    render(<ClientInlineDetail client={client({ ...base })} staffList={[]} />);
    expect(warning()).toBeNull();
  });
});
