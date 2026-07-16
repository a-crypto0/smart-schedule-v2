import type { ComponentType } from "react";
import { CalendarIcon, HomeIcon, SettingsIcon } from "@/components/layout/NavIcons";

export interface AppNavigationItem {
  href: "/dashboard" | "/calendar" | "/settings";
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  requiresManagement?: boolean;
}

export const APP_NAVIGATION: AppNavigationItem[] = [
  { href: "/dashboard", label: "홈", description: "오늘의 운영 현황", icon: HomeIcon },
  { href: "/calendar", label: "통합 달력", description: "근무·일정·사건 기록", icon: CalendarIcon },
  {
    href: "/settings",
    label: "운영 관리",
    description: "대상자·정산·시스템",
    icon: SettingsIcon,
    requiresManagement: true,
  },
];

export function isNavigationActive(pathname: string, href: AppNavigationItem["href"]): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
