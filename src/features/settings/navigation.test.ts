// src/features/settings/navigation.test.ts
// 관리 화면은 주소(`/settings/{화면}`)로 연다. 주소가 가리키는 화면을 그대로 믿으면
// 사회복지사가 `/settings/payroll`을 쳐서 관리자 화면을 여는 길이 생기고, 모르는 주소는
// 빈 화면이 된다 — 둘 다 역할의 첫 화면으로 돌려보내는지 고정한다.
import { describe, expect, it } from "vitest";
import {
  resolveSettingsTab,
  SETTINGS_GROUPS,
  SETTINGS_TABS,
  settingsGroupLabel,
  settingsHref,
  visibleSettingsGroups,
} from "@/features/settings/navigation";

describe("resolveSettingsTab", () => {
  it("주소의 화면을 볼 수 있으면 그대로 연다", () => {
    expect(resolveSettingsTab("payroll", true)).toBe("payroll");
    expect(resolveSettingsTab("availability", false)).toBe("availability");
  });

  it("주소가 없거나 모르는 화면이면 역할의 첫 화면으로", () => {
    expect(resolveSettingsTab(undefined, true)).toBe("overview");
    expect(resolveSettingsTab(undefined, false)).toBe("clients");
    expect(resolveSettingsTab("nope", true)).toBe("overview");
  });

  it("사회복지사가 관리자 화면 주소를 열면 대상자 화면으로 돌린다", () => {
    expect(resolveSettingsTab("payroll", false)).toBe("clients");
    expect(resolveSettingsTab("audit", false)).toBe("clients");
  });
});

describe("관리 화면 묶음", () => {
  it("모든 화면이 정확히 한 묶음에 들어 있다", () => {
    const grouped = SETTINGS_GROUPS.flatMap((group) => group.items);
    expect([...grouped].sort()).toEqual(SETTINGS_TABS.map((tab) => tab.key).sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it("사회복지사에게는 대상자·근무 불가·반복 패턴만 보인다", () => {
    expect(visibleSettingsGroups(false)).toEqual([
      { label: "사람", items: ["clients", "availability"] },
      { label: "근무 기준", items: ["patterns"] },
    ]);
  });

  it("관리자에게는 네 묶음이 다 보인다", () => {
    expect(visibleSettingsGroups(true).map((group) => group.label)).toEqual(["사람", "근무 기준", "정산", "시스템"]);
  });

  it("화면 주소와 묶음 이름", () => {
    expect(settingsHref("coach-roster")).toBe("/settings/coach-roster");
    expect(settingsGroupLabel("payroll")).toBe("정산");
  });
});
