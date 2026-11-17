// src/features/app-shell/navigation.test.ts
// 왼쪽 메뉴는 한 겹이다 — 관리 화면이 "운영 관리" 안의 두 번째 메뉴가 아니라 여기 바로 나온다.
import { describe, expect, it } from "vitest";
import { buildBottomTabs, buildNavigation, describeCurrentPage, isNavigationActive } from "@/features/app-shell/navigation";

describe("buildNavigation", () => {
  it("지원인력·주거코치는 홈·근무표 둘뿐이다", () => {
    const sections = buildNavigation({ canManage: false, admin: false });
    expect(sections).toHaveLength(1);
    expect(sections[0].items.map((item) => item.label)).toEqual(["홈", "근무표"]);
  });

  it("사회복지사는 홈·근무표 아래에 관리 화면을 묶음으로 바로 본다", () => {
    const sections = buildNavigation({ canManage: true, admin: false });
    expect(sections.map((section) => [section.label, section.items.map((item) => item.href)])).toEqual([
      [null, ["/dashboard", "/calendar"]],
      ["사람", ["/settings/clients", "/settings/availability"]],
      ["근무 기준", ["/settings/patterns"]],
    ]);
  });

  it("관리자는 정산·시스템 묶음까지 본다", () => {
    const labels = buildNavigation({ canManage: true, admin: true }).flatMap((section) => section.items.map((item) => item.label));
    expect(labels).toEqual([
      "홈", "근무표",
      "대상자", "지원인력·계정", "근무 불가", "근태",
      "반복 패턴", "주거코치 근무표", "공휴일",
      "급여", "자부담", "단가표",
      "관리 개요", "데이터", "변경 이력",
    ]);
  });
});

describe("describeCurrentPage", () => {
  const sections = buildNavigation({ canManage: true, admin: true });

  it("관리 화면은 묶음 이름을 설명으로 쓴다", () => {
    expect(describeCurrentPage(sections, "/settings/payroll")).toEqual({ label: "급여", description: "정산" });
  });

  // 부제는 근무표에 실제로 있는 것의 이름이다 — 예전 '사건 기록'은 어느 기능에도 없었다(A6-080).
  it("근무표는 하위 주소에서도 근무표다", () => {
    expect(describeCurrentPage(sections, "/calendar")).toEqual({ label: "근무표", description: "근무·할 일" });
  });

  it("사용 설명서는 메뉴 밖이어도 이름을 보여준다", () => {
    expect(describeCurrentPage(buildNavigation({ canManage: false, admin: false }), "/help").label).toBe("사용 설명서");
  });

  it("주소를 고르기 전의 /settings는 관리로", () => {
    expect(describeCurrentPage(sections, "/settings").label).toBe("관리");
  });
});

describe("isNavigationActive", () => {
  it("앞부분이 같아도 다른 화면이면 켜지지 않는다", () => {
    expect(isNavigationActive("/settings/payroll", "/settings/payroll")).toBe(true);
    expect(isNavigationActive("/settings/selfpay", "/settings/payroll")).toBe(false);
  });
});

describe("buildBottomTabs", () => {
  it("지원인력·주거코치는 홈·근무표 두 탭이다", () => {
    expect(buildBottomTabs({ canManage: false }).map((tab) => tab.href)).toEqual(["/dashboard", "/calendar"]);
  });

  it("사회복지사·관리자는 관리 탭이 더해진다", () => {
    expect(buildBottomTabs({ canManage: true }).map((tab) => tab.href)).toEqual(["/dashboard", "/calendar", "/settings"]);
  });

  it("왼쪽 메뉴와 같은 이름을 쓴다", () => {
    const desktopLabels = buildNavigation({ canManage: true, admin: false })[0].items.map((item) => item.label);
    expect(buildBottomTabs({ canManage: true }).map((tab) => tab.label)).toEqual([...desktopLabels, "관리"]);
    expect(buildBottomTabs({ canManage: true }).map((tab) => tab.label)).toEqual(["홈", "근무표", "관리"]);
  });
});
