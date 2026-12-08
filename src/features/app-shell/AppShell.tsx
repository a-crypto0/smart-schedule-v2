// src/features/app-shell/AppShell.tsx
"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { CalendarIcon, HomeIcon, LogoutIcon } from "@/components/layout/NavIcons";
import { Button } from "@/components/ui/Button";
import { FontSizeControl } from "@/components/ui/FontSizeControl";
import { FontSizeMenu } from "@/components/ui/FontSizeMenu";
import { Modal } from "@/components/ui/Modal";
import { HELP_HREF, PracticeCoach } from "@/features/help/PracticeCoach";
import { buildBottomTabs, buildNavigation, describeCurrentPage, isNavigationActive, type AppNavigationIcon } from "@/features/app-shell/navigation";
import { SettingsIcon } from "@/features/settings/SettingsIcon";
import { preloadFirestore, useAuth, type AuthProfileError } from "@/lib/auth-context";
import type { AppUser } from "@/types";

function BrandMark() {
  return (
    <div className="grid size-10 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_10px_24px_-12px_hsl(var(--primary))]">
      <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
      </svg>
    </div>
  );
}

function HelpBookIcon({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.25C10.5 5 8.5 4.5 6 4.5c-1 0-2 .1-3 .4v13.5c1-.3 2-.4 3-.4 2.5 0 4.5.5 6 1.75m0-13.5c1.5-1.25 3.5-1.75 6-1.75 1 0 2 .1 3 .4v13.5c-1-.3-2-.4-3-.4-2.5 0-4.5.5-6 1.75m0-13.5v13.5" />
    </svg>
  );
}

function NavItemIcon({ icon, className }: { icon: AppNavigationIcon; className: string }) {
  if (icon === "home") return <HomeIcon className={className} />;
  if (icon === "calendar") return <CalendarIcon className={className} />;
  return <SettingsIcon name={icon} className={className} />;
}

/** 왼쪽 메뉴 폭 — 뼈대와 실제 틀이 같은 값을 써야 틀이 그려질 때 폭이 튀지 않는다. */
function shellGridClass(sidebarCollapsed: boolean): string {
  return sidebarCollapsed ? "md:grid-cols-[4.75rem_minmax(0,1fr)]" : "md:grid-cols-[15.5rem_minmax(0,1fr)]";
}

/** 가운데 돌아가는 준비 표시 — 뼈대 본문과 세션 없는 첫 그림이 같이 쓴다. */
function PreparingStatus() {
  return (
    <div role="status" className="flex flex-col items-center gap-4 rounded-3xl border border-border/70 bg-card px-10 py-8 shadow-sm">
      <div className="size-9 animate-spin rounded-full border-[3px] border-primary/20 border-t-primary" />
      <span className="text-sm font-medium text-muted-foreground">업무 공간을 준비하고 있습니다</span>
    </div>
  );
}

/**
 * 로그인 상태(인증 복원 → 사용자 문서 → 역할)를 확정하는 동안의 앱 틀 뼈대(U07 · B4-007). 예전에는 가운데 돌아가는 표시만
 * 있다가 앱 틀이 통째로 나타났다 — 지금은 왼쪽 메뉴·머리줄 자리를 먼저 그리고 그 안에서 기다린다. 세션이 있을 것 같을 때만 보인다
 * (`AppShellPending` — 사용자 결정 2026-11-24).
 * ⚠️ 역할을 모르는 동안이라 **메뉴 항목·이름·하단 탭·화면 본문(children)은 그리지 않는다** — 역할마다 다른 메뉴를 잠깐이라도
 * 보이거나, 권한 밖 화면이 구독을 걸면 안 된다. 서버 그림과 첫 그림이 같도록 접힘 상태는 그린 뒤 읽은 값을 따른다.
 */
function AppShellSkeleton({ sidebarCollapsed, pending }: { sidebarCollapsed: boolean; pending?: "skeleton" }) {
  const block = "rounded-xl bg-muted/70";
  return (
    <div className={clsx("min-h-screen bg-background md:grid", shellGridClass(sidebarCollapsed))} aria-busy="true" data-session-pending={pending}>
      <aside aria-hidden className="no-print hidden min-h-screen border-r border-border/80 bg-[hsl(var(--sidebar))] md:sticky md:top-0 md:flex md:h-screen md:flex-col">
        <div className={clsx("flex h-16 shrink-0 items-center gap-3", sidebarCollapsed ? "justify-center px-3" : "px-6")}>
          <BrandMark />
          {!sidebarCollapsed && <div className={clsx(block, "h-4 w-28")} />}
        </div>
        <div className={clsx("flex-1 space-y-2 pt-2", sidebarCollapsed ? "px-2" : "px-3")}>
          {Array.from({ length: 6 }, (_, index) => <div key={index} className={clsx(block, "h-9 animate-pulse")} />)}
        </div>
        <div className={clsx(block, "h-24 shrink-0", sidebarCollapsed ? "m-2" : "mx-3 mb-3 mt-1")} />
      </aside>
      <div className="min-w-0">
        <header aria-hidden className="no-print sticky top-0 z-40 flex h-16 items-center gap-2.5 border-b border-border/80 bg-card/90 px-4 md:hidden">
          <BrandMark />
          <div className={clsx(block, "h-4 w-24")} />
        </header>
        <main className="grid min-h-[calc(100dvh-4rem)] place-items-center px-4 md:min-h-screen">
          <PreparingStatus />
        </main>
      </div>
    </div>
  );
}

/**
 * 앱 틀 없이 가운데 준비 표시만(3-d 전의 로딩 화면) — 세션이 없을 것 같은 첫 로드와, 세션이 없다고 확인돼 로그인 화면으로 넘어가는
 * 동안. 로그아웃한 브라우저가 로그인 화면으로 가기 전에 앱 틀을 잠깐 보지 않게 한다(사용자 결정 2026-11-24).
 */
function AppShellPreparing({ pending }: { pending?: "neutral" }) {
  return (
    <div className="grid min-h-screen place-items-center bg-background px-4" aria-busy="true" data-session-pending={pending}>
      <PreparingStatus />
    </div>
  );
}

/**
 * 로그인 상태를 아직 모르는 첫 그림 — 뼈대와 가운데 준비 표시를 **둘 다** 그리고, 이 브라우저의 세션 표시(`<html data-session-hint>`,
 * 루트 레이아웃의 부트 스크립트가 첫 페인트 전에 붙인다)에 따라 CSS가 하나만 보인다(lib/session-hint). 렌더에서 저장소를 읽지 않으므로
 * 서버 HTML과 첫 클라이언트 그림이 같고, 세션이 있는 사람은 첫 페인트부터 뼈대를 본다. 저장소를 못 쓰면 표시가 없어 준비 표시다.
 */
function AppShellPending({ sidebarCollapsed }: { sidebarCollapsed: boolean }) {
  return (
    <>
      <AppShellSkeleton sidebarCollapsed={sidebarCollapsed} pending="skeleton" />
      <AppShellPreparing pending="neutral" />
    </>
  );
}

/**
 * 세션은 있는데 사용자 문서를 못 읽은 상태(A4-001). 로그인 화면으로 보내면 같은 uid의 재로그인에
 * 리스너가 다시 불리지 않아 /login ↔ /dashboard를 오가거나 이유 없이 폼만 보인다 — 그래서 여기서
 * 이유를 말하고 '다시 시도'(같은 세션에서 다시 읽기)와 '로그아웃'(→ 로그인 화면) 두 길을 준다.
 */
function AppShellAuthError({ reason, onRetry, onLogout }: {
  reason: AuthProfileError;
  onRetry: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [retrying, setRetrying] = useState(false);
  const missing = reason === "profile-missing";
  const retry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div role="alert" className="w-full max-w-sm rounded-3xl border border-border/70 bg-card px-6 py-7 text-center shadow-sm">
        <h1 className="text-lg font-bold text-foreground">
          {missing ? "계정 정보를 찾을 수 없습니다" : "계정 정보를 불러오지 못했습니다"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {missing
            ? "로그인은 됐지만 이 계정의 사용자 정보가 없습니다. 센터 관리자에게 문의해 주세요."
            : "인터넷 연결을 확인한 뒤 다시 시도해 주세요. 계속 안 되면 로그아웃했다가 다시 로그인해 주세요."}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Button className="h-11" onClick={() => void retry()} disabled={retrying}>
            {retrying ? "다시 불러오는 중…" : "다시 시도"}
          </Button>
          <Button variant="secondary" className="h-11" onClick={() => void onLogout()}>
            로그아웃하고 다시 로그인
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * 앱 틀을 아직 그릴 수 없을 때의 화면 — 로그인 상태 확인 중, 세션 없음(로그인 화면으로 넘어가는 중), 사용자 문서를 못 읽은 세션,
 * 임시 비밀번호(비밀번호 변경 화면으로 넘어가는 중). 어느 쪽도 역할에 기대는 것(메뉴 항목·이름·하단 탭·본문)을 그리지 않는다.
 */
function AppShellGate({ loading, user, authError, onRetry, onLogout, sidebarCollapsed }: {
  loading: boolean;
  user: AppUser | null;
  authError: AuthProfileError | null;
  onRetry: () => Promise<void>;
  onLogout: () => Promise<void>;
  sidebarCollapsed: boolean;
}) {
  if (!loading && !user && authError) return <AppShellAuthError reason={authError} onRetry={onRetry} onLogout={onLogout} />;
  // 로그인 상태를 모른다 — 세션이 있을 것 같으면 뼈대, 아니면 가운데 준비 표시(사용자 결정 2026-11-24).
  if (loading) return <AppShellPending sidebarCollapsed={sidebarCollapsed} />;
  // 세션이 없다고 확인됐다 — 로그인 화면으로 넘어가는 동안 앱 틀을 그리지 않는다(표시가 남아 있었어도).
  if (!user) return <AppShellPreparing />;
  return <AppShellSkeleton sidebarCollapsed={sidebarCollapsed} />;
}

const SIDEBAR_COLLAPSED_KEY = "smart-schedule:sidebar-collapsed";

/** 왼쪽 메뉴 접힘 — 브라우저에 기억한다. 저장값은 그린 뒤 읽는다(서버 그림과 어긋나지 않게). */
function useSidebarCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true");
  }, []);
  const toggle = () => {
    setCollapsed((current) => {
      const next = !current;
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      return next;
    });
  };
  return [collapsed, toggle];
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, authError, logout, retryProfile, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [sidebarCollapsed, toggleSidebar] = useSidebarCollapsed();
  const canManage = isAdmin() || isStaff();
  // 사용자 문서를 읽을 Firestore를 인증 복원(Auth 왕복)과 겹쳐 받아 둔다(U01) — 서비스가 이미 실은 화면에서는 새로 받지 않는다.
  useEffect(preloadFirestore, []);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      // 사용자 문서를 못 읽은 세션은 로그인 화면으로 보내지 않는다 — 아래 오류 화면이 길을 준다(A4-001).
      if (!authError) router.replace("/login");
      return;
    }
    if (user.mustChangePassword) router.replace("/change-password");
  }, [authError, loading, router, user]);

  if (loading || !user || user.mustChangePassword) {
    return <AppShellGate loading={loading} user={user} authError={authError} onRetry={retryProfile} onLogout={logout} sidebarCollapsed={sidebarCollapsed} />;
  }

  const navigation = buildNavigation({ canManage, admin: isAdmin() });
  const current = describeCurrentPage(navigation, pathname);

  return (
    <div
      className={clsx("min-h-screen bg-background md:grid md:transition-[grid-template-columns] md:duration-200", shellGridClass(sidebarCollapsed))}
    >
      <aside className="no-print relative hidden min-h-screen overflow-visible border-r border-border/80 bg-[hsl(var(--sidebar))] md:sticky md:top-0 md:flex md:h-screen md:flex-col">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? "왼쪽 메뉴 펼치기" : "왼쪽 메뉴 접기"}
          aria-expanded={!sidebarCollapsed}
          className="absolute -right-3 top-8 z-20 grid size-7 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title={sidebarCollapsed ? "메뉴 펼치기" : "메뉴 접기"}
        >
          <svg className={clsx("size-4 transition-transform", sidebarCollapsed && "rotate-180")} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        <div className={clsx("flex h-16 shrink-0 items-center gap-3 overflow-hidden", sidebarCollapsed ? "justify-center px-3" : "px-6")}>
          <BrandMark />
          <div className={clsx("min-w-0 whitespace-nowrap transition-opacity", sidebarCollapsed && "pointer-events-none w-0 opacity-0")}>
            <p className="font-bold tracking-[-0.02em] text-foreground">스마트 근무표</p>
            <p className="text-xs text-muted-foreground">센터 운영 워크스페이스</p>
          </div>
        </div>

        {/* 한 겹 메뉴 — 관리 화면까지 여기서 바로 간다. 관리자는 항목이 많아 낮은 화면에서는
            이 영역만 세로로 스크롤되고, 아래 이름 카드는 그대로 보인다. */}
        {/* scroll-shadow-y — 낮은 화면에서 아래에 메뉴가 더 있다는 것을 그림자로 알린다. */}
        <nav className={clsx("scroll-shadow-y min-h-0 flex-1 overflow-y-auto pb-2 custom-scrollbar", sidebarCollapsed ? "px-2" : "px-3")} aria-label="주 메뉴">
          {navigation.map((section, sectionIndex) => (
            <div key={section.label ?? "primary"} className={clsx(sectionIndex > 0 && (sidebarCollapsed ? "mt-2 border-t border-border/80 pt-2" : "mt-2.5"))}>
              {section.label && !sidebarCollapsed && (
                <p className="px-3 pb-0.5 text-xs font-bold tracking-[0.08em] text-muted-foreground">{section.label}</p>
              )}
              <div className="space-y-0.5">
                {section.items.map(({ href, label, icon }) => {
                  const active = isNavigationActive(pathname, href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? "page" : undefined}
                      aria-label={sidebarCollapsed ? label : undefined}
                      title={sidebarCollapsed ? label : undefined}
                      className={clsx(
                        "flex items-center rounded-xl text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        section.label === null ? "min-h-11" : "min-h-9",
                        sidebarCollapsed ? "justify-center px-0" : "gap-3 px-3",
                        active
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:bg-card hover:text-foreground",
                      )}
                    >
                      <NavItemIcon icon={icon} className={section.label === null ? "size-5 shrink-0" : "size-[1.125rem] shrink-0"} />
                      <span className={clsx("min-w-0 truncate", sidebarCollapsed && "sr-only")}>{label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* 사용 설명서 — 메뉴 묶음과 달리 모든 역할이 쓰므로 이름 카드 바로 위에 따로 둔다. */}
        <div className={clsx("shrink-0", sidebarCollapsed ? "px-2" : "px-3")}>
          <Link
            href={HELP_HREF}
            aria-current={isNavigationActive(pathname, HELP_HREF) ? "page" : undefined}
            aria-label={sidebarCollapsed ? "사용 설명서" : undefined}
            title={sidebarCollapsed ? "사용 설명서" : undefined}
            className={clsx(
              "flex min-h-10 items-center rounded-xl border border-dashed text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              sidebarCollapsed ? "justify-center px-0" : "gap-3 px-3",
              isNavigationActive(pathname, HELP_HREF)
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:bg-card hover:text-foreground",
            )}
          >
            <HelpBookIcon className="size-[1.125rem] shrink-0" />
            <span className={clsx("min-w-0 truncate", sidebarCollapsed && "sr-only")}>사용 설명서 · 연습</span>
          </Link>
        </div>

        {/* 이름·글자 크기·로그아웃을 카드 하나로 — 메뉴가 길어진 만큼 아래 공간을 아낀다.
            글자 크기는 팝오버(FontSizeMenu)로 두면 사이드바 최하단에서 화면 밖으로 잘려
            인라인 컨트롤을 그대로 노출한다. */}
        <div className={clsx("shrink-0 rounded-2xl border border-border/80 bg-card shadow-sm", sidebarCollapsed ? "m-2 p-2" : "mx-3 mb-3 mt-1 p-3")}>
          <div className={clsx("flex items-center", sidebarCollapsed ? "flex-col gap-2" : "gap-3")}>
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent font-bold text-accent-foreground">
              {user.name.charAt(0)}
            </div>
            <div className={clsx("min-w-0 flex-1", sidebarCollapsed && "hidden")}>
              <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
              <p className="truncate text-xs text-muted-foreground">{current.label} 이용 중</p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              aria-label="로그아웃"
              title="로그아웃"
              className="grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogoutIcon className="size-5" />
            </button>
          </div>
          <div className={clsx("mt-2.5", !sidebarCollapsed && "flex items-center gap-2")}>
            {!sidebarCollapsed && <p className="shrink-0 text-xs font-semibold text-muted-foreground">글자 크기</p>}
            <div className="min-w-0 flex-1"><FontSizeControl vertical={sidebarCollapsed} compact /></div>
          </div>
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
            <Link
              href={HELP_HREF}
              aria-label="사용 설명서"
              className="grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <HelpBookIcon className="size-5" />
            </Link>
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

        {/* 모바일에서는 위의 sticky 헤더(h-16)가 흐름에 남아 있다 — 여기서 100dvh를 다 쓰면
            화면이 딱 그만큼(64px) 세로로 밀려 스크롤되고, 스크롤하면 달력 상단 줄이 헤더
            뒤로 숨는다. 헤더 높이를 빼서 페이지가 정확히 한 화면에 들어가게 한다. */}
        <main className="min-h-[calc(100dvh-4rem)] min-w-0 pb-[calc(4rem+env(safe-area-inset-bottom))] md:min-h-screen md:pb-0 print:pb-0">
          {children}
        </main>
      </div>

      <BottomTabBar tabs={buildBottomTabs({ canManage })} />

      {/* 설명서에서 시작한 연습 — 어느 화면으로 가도 단계 목록이 떠 있다. */}
      <PracticeCoach />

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
