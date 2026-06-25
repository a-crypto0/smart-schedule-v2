"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { ClientList } from "@/components/settings/ClientList";
import { AccountList } from "@/components/settings/AccountList";
import { DataResetPanel } from "@/components/settings/DataResetPanel";
import { PatternList } from "@/components/settings/PatternList";
import { HolidayPanel } from "@/components/settings/HolidayPanel";
import { RateTablePanel } from "@/components/settings/RateTablePanel";
import { AuditLogPanel } from "@/components/settings/AuditLogPanel";
import { StaffAttendancePanel } from "@/components/settings/StaffAttendancePanel";
import { PayrollPanel } from "@/components/settings/PayrollPanel";
import { SelfPayPanel } from "@/components/settings/SelfPayPanel";

const ALL_TABS = [
  { key: "clients",  label: "대상자", icon: "users", adminOnly: false },
  { key: "accounts", label: "계정", icon: "user-cog", adminOnly: true },
  { key: "patterns", label: "패턴", icon: "calendar-clock", adminOnly: false },
  { key: "rates",    label: "단가표", icon: "price-tag", adminOnly: true },
  { key: "attendance", label: "근태", icon: "clipboard", adminOnly: true },
  { key: "payroll",  label: "급여", icon: "receipt", adminOnly: true },
  { key: "selfpay",  label: "자부담", icon: "wallet", adminOnly: true },
  { key: "holidays", label: "공휴일", icon: "calendar-check", adminOnly: true },
  { key: "data",     label: "데이터", icon: "database", adminOnly: true },
  { key: "audit",    label: "감사", icon: "shield", adminOnly: true },
] as const;

type TabKey = typeof ALL_TABS[number]["key"];

const TAB_ICONS: Record<string, React.ReactNode> = {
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
};

export default function SettingsPage() {
  const { user, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("clients");

  // 모바일에서 탭이 잘려 있음을 알리는 우측 페이드 + 활성 탭 자동 노출
  const tabScrollRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<HTMLButtonElement | null>(null);
  const [showRightFade, setShowRightFade] = useState(false);

  const updateFade = useCallback(() => {
    const el = tabScrollRef.current;
    if (!el) return;
    setShowRightFade(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateFade();
    window.addEventListener("resize", updateFade);
    return () => window.removeEventListener("resize", updateFade);
  }, [updateFade]);

  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [tab]);

  const canAccess = isAdmin() || isStaff();

  useEffect(() => {
    if (user && !canAccess) router.replace("/calendar");
  }, [user, canAccess, router]);

  if (!user || !canAccess) return null;

  const tabs = ALL_TABS.filter((t) => !t.adminOnly || isAdmin());

  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-foreground">설정</h1>
          <p className="text-sm text-muted-foreground mt-1">시스템 설정 및 데이터를 관리합니다</p>
        </div>

        {/* Tab Navigation */}
        <div className="relative mb-6">
          <div
            ref={tabScrollRef}
            onScroll={updateFade}
            className="flex gap-1 p-1 bg-white/50 backdrop-blur-md border border-white/60 rounded-2xl overflow-x-auto shadow-glass-sm"
          >
            {tabs.map((t) => (
              <button
                key={t.key}
                ref={tab === t.key ? activeTabRef : undefined}
                onClick={() => setTab(t.key)}
                className={`
                  flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl whitespace-nowrap
                  transition-all duration-200
                  ${tab === t.key
                    ? "bg-white text-primary shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-white/60"
                  }
                `}
              >
                {TAB_ICONS[t.icon]}
                {t.label}
              </button>
            ))}
          </div>
          {showRightFade && (
            <div className="pointer-events-none absolute inset-y-0 right-0 w-10 rounded-r-2xl bg-gradient-to-l from-[#eef2ff] to-transparent md:hidden" />
          )}
        </div>

        {/* Tab Content */}
        <div className="settings-card">
          {tab === "clients"  && <ClientList />}
          {tab === "accounts" && <AccountList />}
          {tab === "patterns" && <PatternList />}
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
  );
}
