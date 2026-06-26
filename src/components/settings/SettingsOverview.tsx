"use client";
import { useEffect, useState } from "react";
import { subscribeClients, subscribeAllUsers } from "@/services/settings.service";
import { subscribePatterns } from "@/services/pattern.service";
import { subscribeHolidays } from "@/services/holiday.service";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import type { AppUser, Client, Holiday, Pattern, UnitPrice } from "@/types";

/**
 * 설정 개요(관리자 진입 랜딩).
 * 영역별 핵심 수치를 한눈에 보여주고 카드 클릭으로 해당 탭으로 이동한다.
 * 가벼운 기존 구독만 사용한다(급여/자부담 등 리포트 API 합계는 올리지 않음 — 바로가기 카드).
 */

interface OverviewCardProps {
  label: string;
  value?: string | number;
  sub?: string;
  hint?: string;
  onClick: () => void;
}

function OverviewCard({ label, value, sub, hint, onClick }: OverviewCardProps) {
  return (
    <button
      onClick={onClick}
      className="group text-left rounded-lg border border-border bg-card p-4 transition-all hover:border-primary/40 hover:shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="settings-label">{label}</span>
        <svg
          className="w-4 h-4 text-muted-foreground/50 group-hover:text-primary transition-colors shrink-0"
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
      </div>
      {value !== undefined ? (
        <p className="mt-1 text-2xl font-bold text-foreground">
          {value}
          {sub && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{sub}</span>}
        </p>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">{hint ?? "관리"}</p>
      )}
    </button>
  );
}

function GroupSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{children}</div>
    </div>
  );
}

export function SettingsOverview({ onNavigate }: { onNavigate: (key: string) => void }) {
  const year = new Date().getFullYear();
  const [clients, setClients] = useState<Client[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [patterns, setPatterns] = useState<Pattern[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [prices, setPrices] = useState<UnitPrice[]>([]);

  useEffect(() => subscribeClients(setClients), []);
  useEffect(() => subscribeAllUsers(setUsers), []);
  useEffect(() => subscribePatterns(setPatterns), []);
  useEffect(() => subscribeHolidays(setHolidays), []);
  useEffect(() => subscribeUnitPricesByYear(year, setPrices), [year]);

  const activeAccounts = users.filter((u) => u.isActive).length;
  const activePatterns = patterns.filter((p) => p.isActive).length;
  const thisYearHolidays = holidays.filter((h) => h.date.startsWith(String(year))).length;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">개요</h3>
        <p className="text-sm text-muted-foreground mt-0.5">
          영역별 현황을 한눈에 확인하고 바로 이동합니다
        </p>
      </div>

      <GroupSection label="운영">
        <OverviewCard
          label="대상자"
          value={clients.length}
          sub="명"
          onClick={() => onNavigate("clients")}
        />
        <OverviewCard
          label="활성 패턴"
          value={activePatterns}
          sub={`/ ${patterns.length}`}
          onClick={() => onNavigate("patterns")}
        />
        <OverviewCard
          label="공휴일"
          value={thisYearHolidays}
          sub={`${year}년`}
          onClick={() => onNavigate("holidays")}
        />
      </GroupSection>

      <GroupSection label="인사">
        <OverviewCard
          label="활성 계정"
          value={activeAccounts}
          sub={`/ ${users.length}`}
          onClick={() => onNavigate("accounts")}
        />
        <OverviewCard label="근태" hint="연차·병가 관리" onClick={() => onNavigate("attendance")} />
      </GroupSection>

      <GroupSection label="정산">
        <OverviewCard label="급여" hint="월 급여명세서" onClick={() => onNavigate("payroll")} />
        <OverviewCard label="자부담" hint="월 자부담 명세서" onClick={() => onNavigate("selfpay")} />
        <OverviewCard
          label="단가표"
          value={prices.length}
          sub={`${year}년 구간`}
          onClick={() => onNavigate("rates")}
        />
      </GroupSection>

      <GroupSection label="시스템">
        <OverviewCard label="데이터" hint="초기화·백업" onClick={() => onNavigate("data")} />
        <OverviewCard label="감사 로그" hint="서버 작업 기록" onClick={() => onNavigate("audit")} />
      </GroupSection>
    </div>
  );
}
