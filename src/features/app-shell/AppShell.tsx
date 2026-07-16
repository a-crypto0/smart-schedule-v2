"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { LogoutIcon } from "@/components/layout/NavIcons";
import { Button } from "@/components/ui/Button";
import { FontSizeMenu } from "@/components/ui/FontSizeMenu";
import { Modal } from "@/components/ui/Modal";
import { APP_NAVIGATION, isNavigationActive } from "@/features/app-shell/navigation";
import { useAuth } from "@/lib/auth-context";

function BrandMark() {
  return (
    <div className="grid size-10 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_10px_24px_-12px_hsl(var(--primary))]">
      <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
      </svg>
    </div>
  );
}

function AppShellLoading() {
  return (
    <div className="grid min-h-screen place-items-center bg-background">
      <div className="flex flex-col items-center gap-4 rounded-3xl border border-border/70 bg-card px-10 py-8 shadow-sm">
        <div className="size-9 animate-spin rounded-full border-[3px] border-primary/20 border-t-primary" />
        <span className="text-sm font-medium text-muted-foreground">업무 공간을 준비하고 있습니다</span>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const canManage = isAdmin() || isStaff();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (user.mustChangePassword) router.replace("/change-password");
  }, [loading, router, user]);

  if (loading || !user || user.mustChangePassword) return <AppShellLoading />;

  const navigation = APP_NAVIGATION.filter((item) => !item.requiresManagement || canManage);
  const current = navigation.find((item) => isNavigationActive(pathname, item.href)) ?? navigation[0];

  return (
    <div className="min-h-screen bg-background md:grid md:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="no-print hidden min-h-screen border-r border-border/80 bg-[hsl(var(--sidebar))] md:sticky md:top-0 md:flex md:h-screen md:flex-col">
        <div className="flex h-24 items-center gap-3 px-6">
          <BrandMark />
          <div>
            <p className="font-bold tracking-[-0.02em] text-foreground">스마트 근무표</p>
            <p className="text-xs text-muted-foreground">센터 운영 워크스페이스</p>
          </div>
        </div>

        <nav className="flex-1 space-y-2 px-3" aria-label="주 메뉴">
          {navigation.map(({ href, label, description, icon: Icon }) => {
            const active = isNavigationActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "group flex min-h-[4.25rem] items-center gap-3 rounded-2xl border px-3.5 transition-colors",
                  active
                    ? "border-primary/15 bg-primary text-primary-foreground shadow-sm"
                    : "border-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground",
                )}
              >
                <span className={clsx("grid size-9 place-items-center rounded-xl", active ? "bg-white/15" : "bg-muted group-hover:bg-background")}>
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{label}</span>
                  <span className={clsx("block truncate text-xs", active ? "text-primary-foreground/75" : "text-muted-foreground")}>{description}</span>
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="m-3 rounded-2xl border border-border/80 bg-card p-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent font-bold text-accent-foreground">
              {user.name.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
              <p className="truncate text-xs text-muted-foreground">{current.label} 이용 중</p>
            </div>
            <FontSizeMenu />
          </div>
          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogoutIcon className="size-4" />
            로그아웃
          </button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="no-print sticky top-0 z-40 flex h-16 items-center justify-between border-b border-border/80 bg-card/90 px-4 backdrop-blur-xl md:hidden">
          <Link href="/dashboard" className="flex items-center gap-2.5" aria-label="홈으로 이동">
            <BrandMark />
            <div>
              <p className="text-sm font-bold text-foreground">{current.label}</p>
              <p className="text-xs text-muted-foreground">{current.description}</p>
            </div>
          </Link>
          <div className="flex items-center gap-1">
            <FontSizeMenu />
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              aria-label="로그아웃"
              className="grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogoutIcon className="size-5" />
            </button>
          </div>
        </header>

        <main className="min-h-screen min-w-0 pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 print:pb-0">
          {children}
        </main>
      </div>

      <BottomTabBar />

      <Modal isOpen={confirmLogout} onClose={() => setConfirmLogout(false)} title="로그아웃">
        <p className="mb-5 text-base text-foreground">현재 기기에서 로그아웃하시겠습니까?</p>
        <div className="flex gap-2">
          <Button variant="secondary" className="h-11 flex-1" onClick={() => setConfirmLogout(false)}>취소</Button>
          <Button variant="danger" className="h-11 flex-1" onClick={logout}>로그아웃</Button>
        </div>
      </Modal>
    </div>
  );
}
