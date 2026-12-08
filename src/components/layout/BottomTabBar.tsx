// src/components/layout/BottomTabBar.tsx
// 모바일 하단 탭 바 — 아이콘+라벨 상시 표시, PWA standalone 하단 safe-area 보정.
// 데스크톱(md 이상)에서는 앱 틀(AppShell)의 왼쪽 메뉴가 대신 표시된다.
// 어떤 탭을 보일지는 앱 틀(features/app-shell/navigation의 `buildBottomTabs`)이 정해 넘긴다.
"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HomeIcon, CalendarIcon, ManageIcon } from "./NavIcons";

export interface BottomTab {
  href: string;
  label: string;
}

const TAB_ICONS: Record<string, (props: { className?: string }) => React.JSX.Element> = {
  "/dashboard": HomeIcon,
  "/calendar": CalendarIcon,
  "/settings": ManageIcon,
};

export function BottomTabBar({ tabs }: { tabs: BottomTab[] }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="주 메뉴"
      className="no-print fixed bottom-0 inset-x-0 z-40 md:hidden border-t border-border bg-card/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex h-16">
        {tabs.map(({ href, label }) => {
          const Icon = TAB_ICONS[href] ?? HomeIcon;
          // 관리 화면은 `/settings/{화면}`이라 앞부분 일치로 판정한다.
          const isActive = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex-1 flex flex-col items-center justify-center gap-1 min-h-[56px] transition-colors duration-150 ${
                isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {/* 활성 표시는 색만이 아니라 상단 3px 바+굵기로도 구분(색각 의존 방지) */}
              {isActive && (
                <span aria-hidden className="absolute top-0 inset-x-4 h-[3px] rounded-b-full bg-primary" />
              )}
              <Icon className="w-6 h-6" />
              <span className={`text-sm ${isActive ? "font-semibold" : "font-medium"}`}>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
