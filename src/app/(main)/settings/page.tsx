"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
// 탭 패널은 활성 탭 1개만 렌더되므로 지연 로드해 /settings 첫 로드 JS를 줄인다.
// 기본 탭(SettingsOverview)만 정적 로드해 첫 화면 깜빡임을 피한다.
const ClientList = dynamic(() => import("@/components/settings/ClientList").then((m) => ({ default: m.ClientList })), { ssr: false });
const AccountList = dynamic(() => import("@/components/settings/AccountList").then((m) => ({ default: m.AccountList })), { ssr: false });
const DataResetPanel = dynamic(() => import("@/components/settings/DataResetPanel").then((m) => ({ default: m.DataResetPanel })), { ssr: false });
const PatternList = dynamic(() => import("@/components/settings/PatternList").then((m) => ({ default: m.PatternList })), { ssr: false });
const HolidayPanel = dynamic(() => import("@/components/settings/HolidayPanel").then((m) => ({ default: m.HolidayPanel })), { ssr: false });
const RateTablePanel = dynamic(() => import("@/components/settings/RateTablePanel").then((m) => ({ default: m.RateTablePanel })), { ssr: false });
const AuditLogPanel = dynamic(() => import("@/components/settings/AuditLogPanel").then((m) => ({ default: m.AuditLogPanel })), { ssr: false });
const StaffAttendancePanel = dynamic(() => import("@/components/settings/StaffAttendancePanel").then((m) => ({ default: m.StaffAttendancePanel })), { ssr: false });
const HouseCoachRosterPanel = dynamic(() => import("@/components/settings/HouseCoachRosterPanel").then((m) => ({ default: m.HouseCoachRosterPanel })), { ssr: false });
const PayrollPanel = dynamic(() => import("@/components/settings/PayrollPanel").then((m) => ({ default: m.PayrollPanel })), { ssr: false });
const SelfPayPanel = dynamic(() => import("@/components/settings/SelfPayPanel").then((m) => ({ default: m.SelfPayPanel })), { ssr: false });
import { SettingsOverview } from "@/components/settings/SettingsOverview";
import { FontSizeControl } from "@/components/ui/FontSizeControl";

const ALL_TABS = [
  { key: "overview", label: "개요", icon: "overview", adminOnly: true },
  { key: "clients",  label: "대상자", icon: "users", adminOnly: false },
  { key: "accounts", label: "계정", icon: "user-cog", adminOnly: true },
  { key: "patterns", label: "패턴", icon: "calendar-clock", adminOnly: false },
  { key: "coach-roster", label: "주거코치 근무표", icon: "moon", adminOnly: false },
  { key: "rates",    label: "단가표", icon: "price-tag", adminOnly: true },
  { key: "attendance", label: "근태", icon: "clipboard", adminOnly: true },
  { key: "payroll",  label: "급여", icon: "receipt", adminOnly: true },
  { key: "selfpay",  label: "자부담", icon: "wallet", adminOnly: true },
  { key: "holidays", label: "공휴일", icon: "calendar-check", adminOnly: true },
  { key: "data",     label: "데이터", icon: "database", adminOnly: true },
  { key: "audit",    label: "감사", icon: "shield", adminOnly: true },
] as const;

type TabKey = typeof ALL_TABS[number]["key"];

const TAB_BY_KEY = Object.fromEntries(ALL_TABS.map((t) => [t.key, t])) as Record<TabKey, typeof ALL_TABS[number]>;

// 카테고리 그룹 — overview는 그룹 밖 최상단 단독 항목
const SETTINGS_GROUPS: { label: string; items: TabKey[] }[] = [
  { label: "운영", items: ["clients", "patterns", "coach-roster", "holidays"] },
  { label: "인사", items: ["accounts", "attendance"] },
  { label: "정산", items: ["payroll", "selfpay", "rates"] },
  { label: "시스템", items: ["data", "audit"] },
];

const TAB_ICONS: Record<string, React.ReactNode> = {
  overview: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
    </svg>
  ),
  users: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197m13.5-9a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z" />
    </svg>
  ),
  "user-cog": (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  ),
  "calendar-clock": (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  ),
  "calendar-check": (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  "price-tag": (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
    </svg>
  ),
  clipboard: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5h6m-7 4h8m-8 4h5m-7 8h12a2 2 0 002-2V7a2 2 0 00-2-2h-2.5a2.5 2.5 0 00-5 0H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  ),
  receipt: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 3h10a2 2 0 012 2v16l-3-2-2 2-2-2-2 2-2-2-3 2V5a2 2 0 012-2zm3 6h4m-4 4h6" />
    </svg>
  ),
  wallet: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M3 10l1-4a2 2 0 012-2h12a2 2 0 012 2l1 4M3 10v8a2 2 0 002 2h14a2 2 0 002-2v-8M16 14h.01" />
    </svg>
  ),
  database: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" />
    </svg>
  ),
  shield: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5-5v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V5l8-3 8 3z" />
    </svg>
  ),
  moon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
    </svg>
  ),
};

export default function SettingsPage() {
  const { user, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("clients");
  const [tabReady, setTabReady] = useState(false);

  const canAccess = isAdmin() || isStaff();
  const isVisible = (key: TabKey) => !TAB_BY_KEY[key].adminOnly || isAdmin();

  useEffect(() => {
    if (user && !canAccess) router.replace("/calendar");
  }, [user, canAccess, router]);

  // 진입 시 기본 탭 결정: 저장된 탭(접근 가능 시) > admin은 개요 > 그 외 대상자
  useEffect(() => {
    if (!user || !canAccess || tabReady) return;
    let initial: TabKey = isAdmin() ? "overview" : "clients";
    try {
      const saved = localStorage.getItem("settingsTab") as TabKey | null;
      if (saved && ALL_TABS.some((t) => t.key === saved) && isVisible(saved)) {
        initial = saved;
      }
    } catch { /* storage 불가 환경 무시 */ }
    setTab(initial);
    setTabReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, canAccess, tabReady]);

  const selectTab = (key: TabKey) => {
    setTab(key);
    try { localStorage.setItem("settingsTab", key); } catch { /* storage 불가 환경 무시 */ }
  };

  if (!user || !canAccess) return null;

  const navItemClass = (key: TabKey) =>
    `w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors text-left ${
      tab === key
        ? "bg-card text-foreground shadow-sm"
        : "text-muted-foreground hover:text-foreground hover:bg-card/50"
    }`;

  const showOverview = isVisible("overview");

  return (
    <div className="min-h-screen bg-muted/30">
      <div className="max-w-5xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-foreground">설정</h1>
          <p className="text-sm text-muted-foreground mt-1">시스템 설정 및 데이터를 관리합니다</p>
        </div>

        {/* 화면 글자 크기 — 설정 작업 중에도 조절 가능하게 (대시보드 하단 외 두 번째 도달 지점) */}
        <div className="mb-6 rounded-xl border border-border bg-card p-4">
          <p className="text-sm font-medium text-foreground mb-2">화면 글자 크기</p>
          <div className="max-w-xs">
            <FontSizeControl />
          </div>
        </div>

        {/* Mobile: 그룹 select */}
        <div className="md:hidden mb-4">
          <label htmlFor="settings-tab-select" className="sr-only">설정 메뉴</label>
          <select
            id="settings-tab-select"
            value={tab}
            onChange={(e) => selectTab(e.target.value as TabKey)}
            className="settings-select w-full"
          >
            {showOverview && <option value="overview">개요</option>}
            {SETTINGS_GROUPS.map((group) => {
              const items = group.items.filter(isVisible);
              if (items.length === 0) return null;
              return (
                <optgroup key={group.label} label={group.label}>
                  {items.map((key) => (
                    <option key={key} value={key}>{TAB_BY_KEY[key].label}</option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>

        <div className="flex gap-6">
          {/* Desktop: 그룹 사이드바 */}
          <aside className="hidden md:block w-48 shrink-0">
            <nav className="space-y-5">
              {showOverview && (
                <button onClick={() => selectTab("overview")} className={navItemClass("overview")}>
                  {TAB_ICONS["overview"]}
                  개요
                </button>
              )}
              {SETTINGS_GROUPS.map((group) => {
                const items = group.items.filter(isVisible);
                if (items.length === 0) return null;
                return (
                  <div key={group.label}>
                    <p className="px-3 mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {group.label}
                    </p>
                    <div className="space-y-0.5">
                      {items.map((key) => (
                        <button key={key} onClick={() => selectTab(key)} className={navItemClass(key)}>
                          {TAB_ICONS[TAB_BY_KEY[key].icon]}
                          {TAB_BY_KEY[key].label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </nav>
          </aside>

          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="settings-card">
              {tab === "overview" && showOverview && <SettingsOverview onNavigate={(key) => selectTab(key as TabKey)} />}
              {tab === "clients"  && <ClientList />}
              {tab === "accounts" && <AccountList />}
              {tab === "patterns" && <PatternList />}
              {tab === "coach-roster" && <HouseCoachRosterPanel />}
              {tab === "rates"    && <RateTablePanel />}
              {tab === "attendance" && <StaffAttendancePanel />}
              {tab === "payroll"  && <PayrollPanel />}
              {tab === "selfpay"  && <SelfPayPanel />}
              {tab === "holidays" && <HolidayPanel />}
              {tab === "data"     && <DataResetPanel />}
              {tab === "audit"    && <AuditLogPanel />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
