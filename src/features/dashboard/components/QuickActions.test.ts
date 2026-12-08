// src/features/dashboard/components/QuickActions.test.ts
// 홈 바로 가기는 링크만 만든다 — 도착한 화면이 무엇을 연 채로 시작할지는 주소가 정한다.
import { describe, expect, it } from "vitest";
import { quickActionsFor } from "@/features/dashboard/components/QuickActions";

describe("quickActionsFor", () => {
  it("사회복지사: 근무 추가는 담당 대상자를 고르고 입력 창이 열린 채로 간다", () => {
    const actions = quickActionsFor({ isAdmin: false, isStaffViewer: true, assignedClientIds: ["c1", "c2"] });
    expect(actions.map((action) => [action.label, action.href])).toEqual([
      ["근무 추가", "/calendar?clients=c1,c2&open=add"],
      ["담당 대상자 근무표", "/calendar?clients=c1,c2"],
      ["근무 불가 등록", "/settings/availability"],
      ["다른 팀 근무표", "/calendar?open=worker-schedule"],
    ]);
  });

  it("사회복지사: 담당 대상자를 받기 전에는 대상자가 빠진 근무표 주소를 만들지 않는다", () => {
    // 받기 전에 만든 '/calendar?open=add'로 가면 근무표가 입력 창 대신 '대상자를 고르세요'만 띄운다
    // (홈이 뜨자마자 누르면 — CI e2e '홈 바로 가기 근무 추가'가 이렇게 실패했다).
    const actions = quickActionsFor({ isAdmin: false, isStaffViewer: true, assignedClientIds: null });
    expect(actions.map((action) => [action.label, action.href])).toEqual([
      ["근무 추가", null],
      ["담당 대상자 근무표", null],
      ["근무 불가 등록", "/settings/availability"],
      ["다른 팀 근무표", "/calendar?open=worker-schedule"],
    ]);
  });

  it("사회복지사: 받아 보니 담당이 없으면(빈 목록) 대상자 없는 주소로 간다 — 근무표가 대상자 선택을 안내한다", () => {
    const actions = quickActionsFor({ isAdmin: false, isStaffViewer: true, assignedClientIds: [] });
    expect(actions[0].href).toBe("/calendar?open=add");
  });

  it("관리자: 관리 화면 주소로 곧장 간다", () => {
    const actions = quickActionsFor({ isAdmin: true, isStaffViewer: false, assignedClientIds: [] });
    expect(actions.map((action) => action.href)).toEqual([
      "/settings/accounts", "/settings/clients", "/settings/payroll", "/settings/coach-roster",
    ]);
  });

  it("지원인력·주거코치는 바로 가기가 없다", () => {
    expect(quickActionsFor({ isAdmin: false, isStaffViewer: false, assignedClientIds: ["c1"] })).toEqual([]);
  });
});
