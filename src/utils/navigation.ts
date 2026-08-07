// src/utils/navigation.ts
// 하단 탭 바 구성 — 역할에 따라 노출할 탭을 결정한다.

import { hasAnyRole } from "@/domain/access/roles";
import type { AppUser } from "@/types";

export interface BottomTab {
  href: string;
  label: string;
}

/**
 * 전 역할 공통 홈/달력 + 설정 접근 권한(admin·staff)이 있으면 설정 탭 추가.
 * worker/coach는 2탭 — 글자 크기 설정과 로그아웃은 헤더(모바일)·왼쪽 사이드바(데스크톱)에 있다.
 */
export function getBottomTabs(user: AppUser | null): BottomTab[] {
  const tabs: BottomTab[] = [
    { href: "/dashboard", label: "홈" },
    { href: "/calendar", label: "달력" },
  ];
  if (user && hasAnyRole(user, ["admin", "staff"])) {
    tabs.push({ href: "/settings", label: "설정" });
  }
  return tabs;
}
