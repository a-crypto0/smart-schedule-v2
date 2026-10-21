"use client";
import { useEffect, useMemo, useState } from "react";
import { countUsers, subscribeClients, subscribePendingApprovalUsers } from "@/services/settings.service";
import { countPatterns } from "@/services/pattern.service";
import { subscribeHolidaysByYear } from "@/services/holiday.service";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import { subscribeMonthlyRate } from "@/services/monthly-rate.service";
import type { AppUser, Client, Holiday, MonthlyRateSheet, UnitPrice } from "@/types";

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

/** 조건이 충족되지 않은 세팅을 경고 카드로 노출 — "왜 안 되는지"를 개요에서 먼저 알려준다 */
function ActionItem({ text, actionLabel, onClick }: { text: string; actionLabel: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center justify-between gap-3 text-left rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 hover:border-amber-400 transition-colors"
    >
      <span className="text-sm text-amber-900">{text}</span>
      <span className="shrink-0 text-sm font-medium text-amber-700 underline underline-offset-2">{actionLabel} →</span>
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
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const [clients, setClients] = useState<Client[]>([]);
  // 개요는 계정·패턴의 **숫자만** 쓴다. 예전에는 users·patterns 컬렉션을 통째로 구독해
  // 정수 몇 개를 위해 260건 가까이 읽었다 → 집계 쿼리(문서당 과금 없음)로 바꿨다.
  const [userCounts, setUserCounts] = useState<{ total: number; active: number } | null>(null);
  const [patternCounts, setPatternCounts] = useState<{ total: number; active: number } | null>(null);
  const [pendingUsers, setPendingUsers] = useState<AppUser[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [prices, setPrices] = useState<UnitPrice[]>([]);
  const [payrollSheet, setPayrollSheet] = useState<MonthlyRateSheet | null>(null);
  const [loaded, setLoaded] = useState({
    clients: false, counts: false, pending: false, holidays: false, prices: false, payroll: false,
  });

  useEffect(() => subscribeClients((v) => { setClients(v); setLoaded((l) => ({ ...l, clients: true })); }), []);
  useEffect(() => {
    let active = true;
    void Promise.all([countUsers(), countPatterns()])
      .then(([users, patterns]) => {
        if (!active) return;
        setUserCounts(users);
        setPatternCounts(patterns);
      })
      .catch(() => { /* 카드 숫자는 없으면 "-"로 표시한다 */ })
      .finally(() => { if (active) setLoaded((l) => ({ ...l, counts: true })); });
    return () => { active = false; };
  }, []);
  // 승인 대기는 "지금 처리할 일"이라 실시간으로 본다 — 보통 0건이라 구독 비용이 사실상 없다.
  useEffect(() => subscribePendingApprovalUsers((v) => {
    setPendingUsers(v);
    setLoaded((l) => ({ ...l, pending: true }));
  }), []);
  // 개요 카드는 올해 공휴일 건수만 쓰므로 전체 컬렉션 대신 해당 연도만 구독한다.
  useEffect(() => subscribeHolidaysByYear(year, (v) => { setHolidays(v); setLoaded((l) => ({ ...l, holidays: true })); }), [year]);
  useEffect(() => subscribeUnitPricesByYear(year, (v) => { setPrices(v); setLoaded((l) => ({ ...l, prices: true })); }), [year]);
  useEffect(
    () => subscribeMonthlyRate("payroll", year, month, (v) => { setPayrollSheet(v); setLoaded((l) => ({ ...l, payroll: true })); }),
    [year, month],
  );

  const thisYearHolidays = holidays.filter((h) => h.date.startsWith(String(year))).length;

  // "지금 처리할 일" — 첫 스냅샷 전에는 오탐을 피하기 위해 숨긴다
  const actionItems = useMemo(() => {
    const items: { key: string; text: string; actionLabel: string; tab: string }[] = [];
    if (loaded.pending && pendingUsers.length > 0) {
      items.push({
        key: "pending",
        text: `가입 승인 대기 ${pendingUsers.length}명이 있습니다.`,
        actionLabel: "승인하기",
        tab: "accounts",
      });
    }
    if (loaded.clients) {
      const unassigned = clients.filter((c) => c.isActive !== false && (c.assignedStaffIds?.length ?? 0) === 0).length;
      if (unassigned > 0) {
        items.push({
          key: "unassigned",
          text: `담당 인력이 없는 대상자가 ${unassigned}명 있습니다. 지정 전에는 근무 등록이 안 됩니다.`,
          actionLabel: "지정하기",
          tab: "clients",
        });
      }
    }
    if (loaded.holidays && thisYearHolidays === 0) {
      items.push({
        key: "holidays",
        text: `${year}년 공휴일이 등록되지 않았습니다. 휴일 가산이 계산에 빠집니다.`,
        actionLabel: "불러오기",
        tab: "holidays",
      });
    }
    if (loaded.payroll && (!payrollSheet || !payrollSheet.defaultRate)) {
      items.push({
        key: "payroll",
        text: `${month}월 기본 시급이 설정되지 않았습니다. 급여가 0원으로 계산됩니다.`,
        actionLabel: "설정하기",
        tab: "payroll",
      });
    }
    if (loaded.prices && prices.length === 0) {
      items.push({
        key: "prices",
        text: `${year}년 단가표가 비어 있습니다. 장기요양 급여 산정에 필요합니다.`,
        actionLabel: "등록하기",
        tab: "rates",
      });
    }
    return items;
  }, [loaded, pendingUsers.length, clients, thisYearHolidays, payrollSheet, prices.length, year, month]);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">한눈에 보기</h3>
        <p className="text-sm text-muted-foreground mt-0.5">
          영역별 현황을 한눈에 확인하고 바로 이동합니다
        </p>
      </div>

      {actionItems.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-700">지금 처리할 일</p>
          <div className="space-y-2">
            {actionItems.map((item) => (
              <ActionItem
                key={item.key}
                text={item.text}
                actionLabel={item.actionLabel}
                onClick={() => onNavigate(item.tab)}
              />
            ))}
          </div>
        </div>
      )}

      <GroupSection label="사람">
        <OverviewCard
          label="대상자"
          value={clients.length}
          sub="명"
          onClick={() => onNavigate("clients")}
        />
        <OverviewCard
          label="활성 계정"
          value={userCounts?.active ?? "-"}
          sub={userCounts ? `/ ${userCounts.total}` : ""}
          onClick={() => onNavigate("accounts")}
        />
        <OverviewCard label="근태" hint="연차·병가 관리" onClick={() => onNavigate("attendance")} />
      </GroupSection>

      <GroupSection label="근무 기준">
        <OverviewCard
          label="활성 패턴"
          value={patternCounts?.active ?? "-"}
          sub={patternCounts ? `/ ${patternCounts.total}` : ""}
          onClick={() => onNavigate("patterns")}
        />
        <OverviewCard
          label="공휴일"
          value={thisYearHolidays}
          sub={`${year}년`}
          onClick={() => onNavigate("holidays")}
        />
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
        <OverviewCard label="데이터" hint="읽기량·초기화·백업" onClick={() => onNavigate("data")} />
        <OverviewCard label="변경 이력" hint="서버 작업 기록" onClick={() => onNavigate("audit")} />
      </GroupSection>
    </div>
  );
}
