// src/app/(main)/layout.tsx
"use client";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { HomeIcon, CalendarIcon, SettingsIcon, LogoutIcon } from "@/components/layout/NavIcons";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FontSizeMenu } from "@/components/ui/FontSizeMenu";

const NAV_ITEMS = [
  { href: "/dashboard", label: "홈", icon: HomeIcon },
  { href: "/calendar", label: "달력", icon: CalendarIcon },
];

// 활성 표시는 색만이 아니라 형태(하단 2px 밑줄)+굵기로도 구분 — 색각 의존 방지(접근성).
// 비활성에도 투명 border-b-2를 둬서 활성 전환 시 높이 점프가 없다.
function navItemClass(isActive: boolean) {
  return [
    "flex items-center gap-2 px-3 py-2 rounded-lg rounded-b-none border-b-2 text-sm transition-colors duration-150",
    isActive
      ? "bg-primary/10 text-primary font-semibold border-primary"
      : "text-muted-foreground font-medium border-transparent hover:text-foreground hover:bg-muted",
  ].join(" ");
}

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [confirmLogout, setConfirmLogout] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) { router.replace("/login"); return; }
    if (user.mustChangePassword) router.replace("/change-password");
  }, [user, loading, router]);

  if (loading || !user || user.mustChangePassword) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-muted-foreground text-sm">로딩 중...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Header */}
      <header className="no-print sticky top-0 z-40 bg-card/95 backdrop-blur-sm border-b border-border">
        <div className="max-w-screen-2xl mx-auto px-4 h-14 flex items-center justify-between">
          {/* Logo & Nav */}
          <div className="flex items-center gap-8">
            <Link href="/dashboard" className="flex items-center gap-2 group">
              <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shadow-sm group-hover:shadow-md transition-shadow">
                <svg className="w-5 h-5 text-primary-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
              </div>
              <span className="font-bold text-foreground hidden sm:block">근무표</span>
            </Link>

            {/* 데스크톱 내비 — 모바일은 하단 탭 바가 담당 */}
            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} className={navItemClass(pathname === href)}>
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </Link>
              ))}
              {(isAdmin() || isStaff()) && (
                <Link href="/settings" className={navItemClass(pathname === "/settings")}>
                  <SettingsIcon className="w-4 h-4" />
                  <span>설정</span>
                </Link>
              )}
            </nav>
          </div>

          {/* User Menu */}
          <div className="flex items-center gap-3">
            <FontSizeMenu />
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
                <span className="text-sm font-medium text-muted-foreground">
                  {user.name.charAt(0)}
                </span>
              </div>
              <span className="text-sm font-medium text-foreground hidden sm:block">{user.name}</span>
            </div>
            <button
              onClick={() => setConfirmLogout(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-muted-foreground
                         hover:text-foreground hover:bg-muted transition-colors
                         focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              <LogoutIcon className="w-4 h-4" />
              <span className="hidden sm:inline">로그아웃</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content — 모바일은 하단 탭 바 높이만큼 여백 보정 */}
      <main className="flex-1 overflow-auto pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 print:pb-0">
        {children}
      </main>

      <BottomTabBar />

      <Modal isOpen={confirmLogout} onClose={() => setConfirmLogout(false)} title="로그아웃">
        <p className="text-base text-foreground mb-4">로그아웃 하시겠습니까?</p>
        <div className="flex gap-2">
          <Button variant="secondary" className="h-11 flex-1" onClick={() => setConfirmLogout(false)}>
            취소
          </Button>
          <Button variant="danger" className="h-11 flex-1" onClick={logout}>
            로그아웃
          </Button>
        </div>
      </Modal>
    </div>
  );
}
