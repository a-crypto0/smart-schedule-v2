// src/features/app-shell/navigation.ts
// 왼쪽 메뉴 한 겹 — 홈·근무표 아래에 관리 화면을 하는 일 묶음(사람·근무 기준·정산·시스템)으로
// 바로 늘어놓는다. 관리 화면 목록의 정본은 settings/navigation이고 여기서는 배치만 정한다.
import type { BottomTab } from "@/components/layout/BottomTabBar";
import {
  SETTINGS_TAB_BY_KEY,
  settingsHref,
  visibleSettingsGroups,
  type SettingsTabKey,
} from "@/features/settings/navigation";

export type AppNavigationIcon = "home" | "calendar" | SettingsTabKey;

export interface AppNavigationItem {
  href: string;
  label: string;
  icon: AppNavigationIcon;
}

export interface AppNavigationSection {
  /** 묶음 이름. 맨 위(홈·근무표)는 이름이 없다. */
  label: string | null;
  items: AppNavigationItem[];
}

export const PRIMARY_NAVIGATION: AppNavigationItem[] = [
  { href: "/dashboard", label: "홈", icon: "home" },
  { href: "/calendar", label: "근무표", icon: "calendar" },
];

const PRIMARY_DESCRIPTIONS: Record<string, string> = {
  "/dashboard": "오늘의 운영 현황",
  "/calendar": "근무·일정·사건 기록",
};

/** 관리 화면은 사회복지사·관리자에게만 — 지원인력·주거코치는 홈·근무표 둘뿐이다. */
export function buildNavigation(access: { canManage: boolean; admin: boolean }): AppNavigationSection[] {
  const primary: AppNavigationSection = { label: null, items: PRIMARY_NAVIGATION };
  if (!access.canManage) return [primary];
  return [
    primary,
    ...visibleSettingsGroups(access.admin).map((group) => ({
      label: group.label,
      items: group.items.map((key) => ({ href: settingsHref(key), label: SETTINGS_TAB_BY_KEY[key].label, icon: key })),
    })),
  ];
}

/**
 * 모바일 하단 탭 — 왼쪽 메뉴 맨 위(홈·근무표)에 관리 화면 입구 하나를 더한다.
 * 이름과 주소를 `PRIMARY_NAVIGATION`에서 가져와 데스크톱 메뉴와 한 곳을 두 이름으로 부르지 않는다.
 * 지원인력·주거코치는 2탭 — 글자 크기 설정과 로그아웃은 헤더(모바일)·왼쪽 사이드바(데스크톱)에 있다.
 */
export function buildBottomTabs(access: { canManage: boolean }): BottomTab[] {
  const tabs: BottomTab[] = PRIMARY_NAVIGATION.map(({ href, label }) => ({ href, label }));
  if (access.canManage) tabs.push({ href: "/settings", label: "관리" });
  return tabs;
}

export function isNavigationActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** 모바일 머리줄에 쓰는 지금 화면의 이름과 한 줄 설명. 관리 화면은 묶음 이름이 설명이 된다. */
export function describeCurrentPage(sections: AppNavigationSection[], pathname: string): { label: string; description: string } {
  for (const section of sections) {
    const item = section.items.find((candidate) => isNavigationActive(pathname, candidate.href));
    if (item) return { label: item.label, description: section.label ?? PRIMARY_DESCRIPTIONS[item.href] ?? "" };
  }
  if (isNavigationActive(pathname, "/settings")) return { label: "관리", description: "대상자·정산·시스템" };
  if (isNavigationActive(pathname, "/help")) return { label: "사용 설명서", description: "보면서 따라 해 보기" };
  return { label: "홈", description: PRIMARY_DESCRIPTIONS["/dashboard"] };
}
