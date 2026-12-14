// src/features/dashboard/components/cards.tsx
// DashboardView에서 분리한 카드 소품(대상자/근무/할일/스탯). 순수 표시. 동작 불변.
"use client";
import Link from "next/link";
import { calendarHref } from "@/features/calendar/calendarLaunch";
import { HOUSE_COACH_SHIFT_LABEL, houseCoachDayTypeLabel } from "@/constants";
import { getCalendarDisplayHours, roundHoursToOneDecimal } from "@/domain/schedule/workHoursDisplay";
import { clientServiceNames } from "@/domain/client/assignedClientSummary";
import type React from "react";
import type { Client, HouseCoachShift, Schedule, Todo, Worker } from "@/types";
import { serviceDisplay } from "@/domain/service/serviceRegistry";
import { formatRemainingAmount } from "@/domain/client/remainingAsOfYesterday";
import type { ClientVoucherBalances } from "../useVoucherBalances";

export function ClientCard({ client, todayHours, upcomingCount, balances, compact = false, showActions = false }: {
  /** 지원인력 홈은 서버 요약에서 만든 대상자다 — 한도 대신 서비스 이름(`serviceNames`)만 있다(B5-011). */
  client: Client & { serviceNames?: readonly string[] };
  todayHours: number;
  upcomingCount: number;
  /** 오늘 기준 잔액 — 사회복지사 홈만(설계 D6-11). 없으면(받는 중·다른 홈) 그리지 않는다 */
  balances?: ClientVoucherBalances;
  compact?: boolean;
  /** 사회복지사·관리자 홈 — 카드 아래에 [근무표] [현황]을 둔다. 현황은 근무표에 현황 패널이 열린 채로 간다. */
  showActions?: boolean;
}) {
  const services = clientServiceNames(client);
  const calendarLink = calendarHref({ clients: [client.id] });
  const cardClass = `group block bg-card rounded-xl border border-border shadow-sm hover:shadow-md hover:border-primary/30 transition-shadow duration-200 ${compact ? "p-3" : "p-5"}`;
  const body = (
    <div>
      <div className={`flex items-start justify-between ${compact ? "mb-2" : "mb-3"}`}>
        <h3 className={`font-bold text-foreground truncate flex-1 ${compact ? "text-sm" : "text-lg"}`}>{client.name}</h3>
        <div className="flex items-center gap-1 ml-2">
          <svg className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </div>
      </div>

      {services.length > 0 ? (
        <div className={`flex flex-wrap gap-1 ${compact ? "mb-2" : "mb-4"}`}>
          {services.map((s) => (
            <span
              key={s}
              className={`font-medium shadow-sm ${compact ? "text-[11px] px-1.5 py-0.5 rounded" : "text-xs px-2.5 py-1 rounded-full"} ${serviceDisplay(s).badge}`}
            >
              {s}
            </span>
          ))}
        </div>
      ) : (
        <span className={`text-xs text-muted-foreground block ${compact ? "mb-2" : "mb-4"}`}>서비스 미등록</span>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {todayHours > 0 && (
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span>오늘 {roundHoursToOneDecimal(todayHours)}h</span>
          </div>
        )}
        {upcomingCount > 0 && (
          <div className="flex items-center gap-1">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <span>이번 주 {upcomingCount}건</span>
          </div>
        )}
      </div>
      {balances && <VoucherBalanceLines balances={balances} compact={compact} />}
    </div>
  );

  if (!showActions) return <Link href={calendarLink} className={cardClass}>{body}</Link>;
  return (
    <div className={cardClass}>
      <Link href={calendarLink} className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}</Link>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <Link href={calendarLink} aria-label={`${client.name} 근무표`} className="flex min-h-9 items-center justify-center rounded-lg border border-border text-xs font-semibold text-foreground transition-colors hover:bg-muted">
          근무표
        </Link>
        <Link href={calendarHref({ clients: [client.id], action: "summary" })} aria-label={`${client.name} 현황`} className="flex min-h-9 items-center justify-center rounded-lg bg-secondary text-xs font-semibold text-foreground transition-colors hover:bg-secondary/70">
          현황
        </Link>
      </div>
    </div>
  );
}

/** 담당 대상자 카드의 바우처별 오늘 기준 잔액 — 바우처마다 한 줄, 넘었으면 빨갛게(음수). */
function VoucherBalanceLines({ balances, compact }: { balances: ClientVoucherBalances; compact: boolean }) {
  return (
    <div aria-label="오늘 기준 잔액" className={`space-y-0.5 border-t border-border/60 ${compact ? "mt-2 pt-1.5" : "mt-3 pt-2"}`}>
      <p className="text-[11px] text-muted-foreground">
        오늘 기준 잔액 · 앱에 적힌 근무로 센 값{balances.carryoverExcluded ? " · 이월 빼고" : ""}
      </p>
      {balances.rows.map((row) => (
        <p key={row.key} className="flex items-baseline justify-between gap-2 text-xs">
          <span className="truncate text-muted-foreground">{row.label}</span>
          <span className={`shrink-0 font-medium tabular-nums ${row.remaining < 0 ? "text-destructive" : "text-foreground"}`}>
            {formatRemainingAmount(row.remaining, row.unit)}
          </span>
        </p>
      ))}
    </div>
  );
}

export function QuickScheduleCard({ schedule }: { schedule: Schedule }) {
  const st = serviceDisplay(schedule.service);

  return (
    <div
      className="flex items-center gap-3 p-3 rounded-lg bg-card border border-border/60 hover:border-primary/30 transition-colors"
    >
      <div
        className="w-1 h-10 rounded-full shrink-0"
        style={{ backgroundColor: st.color }}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="font-semibold text-sm text-foreground">{schedule.clientName}</span>
          <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${st.badge}`}>
            {st.abbr}
          </span>
          {schedule.pairSupport && (
            <span className="text-xs px-1.5 py-0.5 rounded font-bold bg-warning text-white" title="2인 동시 지원(예외)">2인</span>
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          {schedule.workerName} · {schedule.startTime}~{schedule.endTime} ({getCalendarDisplayHours(schedule.service, schedule.hours)}h)
        </div>
      </div>
    </div>
  );
}

/** 주거코치 홈의 오늘 내 근무 한 줄. 주휴·연차·교육은 시간 없는 표시라 유형 이름만 보인다. */
export function TodayCoachShiftCard({ shift, todayStr }: { shift: HouseCoachShift; todayStr: string }) {
  const dayType = shift.dayType ?? "work";
  const isWork = dayType === "work";
  const fromYesterday = shift.date < todayStr;
  const endPrefix = shift.isOvernightEnd ? (fromYesterday ? "오늘 " : "내일 ") : "";
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-card border border-border/60">
      <div className="w-1 h-10 rounded-full shrink-0 bg-primary" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="font-semibold text-sm text-foreground">
            {isWork ? HOUSE_COACH_SHIFT_LABEL : houseCoachDayTypeLabel(dayType)}
          </span>
          {shift.shiftCode && (
            <span className="text-xs px-1.5 py-0.5 rounded font-medium bg-secondary text-foreground">{shift.shiftCode}</span>
          )}
        </div>
        {isWork && (
          <div className="text-xs text-muted-foreground">
            {fromYesterday ? "어제 " : ""}{shift.startTime} ~ {endPrefix}{shift.endTime}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 오늘 내 주거코치 근무 — 주거코치 역할이 있으면 겸직이어도 홈에 둔다(설계 D9-03). 주거코치 전용은 대상자·근무·할일을
 * 읽을 수 없는 역할이라(rules) 대상자 칸·'배정 요청' 대신 이것만 그린다(A6-005).
 */
export function TodayCoachShiftsSection({ shifts, todayStr }: { shifts: HouseCoachShift[]; todayStr: string }) {
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          오늘 내 주거코치 근무
        </h2>
        <span className="text-sm text-muted-foreground">{shifts.length}건</span>
      </div>
      {shifts.length > 0 ? (
        <div className="grid gap-2">
          {shifts.map((shift) => <TodayCoachShiftCard key={shift.id} shift={shift} todayStr={todayStr} />)}
        </div>
      ) : (
        <div className="text-center py-10 bg-card rounded-xl border border-border/60">
          <p className="text-sm text-muted-foreground">오늘 예정된 주거코치 근무가 없습니다</p>
        </div>
      )}
      <Link
        href="/calendar"
        className="inline-flex items-center min-h-[44px] px-4 rounded-lg border border-border bg-card text-sm font-semibold text-foreground hover:bg-muted transition-colors"
      >
        근무표에서 이번 달 근무 보기
      </Link>
    </section>
  );
}

export function TodayTodoCard({ todo, onToggle }: { todo: Todo; onToggle?: (id: string, done: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-card border border-border/60 hover:border-amber-300 transition-colors">
      {onToggle && (
        <input
          type="checkbox"
          checked={todo.isDone}
          onChange={(e) => onToggle(todo.id, e.target.checked)}
          className="shrink-0 w-4 h-4 rounded accent-amber-500"
        />
      )}
      <div className="flex-1 min-w-0">
        <p className={`text-sm ${todo.isDone ? "line-through text-muted-foreground" : "text-foreground"}`}>
          {todo.clientName && <span className="text-amber-600 font-medium">[{todo.clientName}] </span>}
          {todo.content}
        </p>
        {todo.startTime && (
          <p className="text-xs text-muted-foreground mt-0.5">{todo.startTime}{todo.endTime ? `~${todo.endTime}` : ""}</p>
        )}
      </div>
    </div>
  );
}

export function AssignedWorkerCard({ worker, onClick }: { worker: Worker; onClick?: () => void }) {
  const inner = (
    <>
      <div className="flex items-center gap-2 mb-1.5">
        <span className="font-semibold text-sm text-foreground truncate">{worker.name}</span>
        {onClick && (
          <svg className="w-3.5 h-3.5 ml-auto text-muted-foreground shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
        )}
      </div>
      {worker.organizations && worker.organizations.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-1.5">
          {worker.organizations.map((org) => (
            <span
              key={org}
              className="text-[11px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-200 font-medium"
            >
              {org}
            </span>
          ))}
        </div>
      )}
      {worker.memo && (
        <p className="text-xs text-amber-700 whitespace-pre-wrap leading-5">📝 {worker.memo}</p>
      )}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="소속·메모 편집"
        className="w-full text-left bg-card rounded-xl border border-border/60 shadow-sm p-3 hover:border-primary/40 transition-colors"
      >
        {inner}
      </button>
    );
  }
  return <div className="bg-card rounded-xl border border-border/60 shadow-sm p-3">{inner}</div>;
}

export function StatCard({ label, value, icon, color }: { label: string; value: string | number; icon: React.ReactNode; color: string }) {
  return (
    <div className="bg-card rounded-xl border border-border shadow-sm p-3 flex items-center gap-4">
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${color}`}>
        {icon}
      </div>
      <div>
        <p className="text-2xl font-bold text-foreground">{value}</p>
        <p className="text-sm text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

