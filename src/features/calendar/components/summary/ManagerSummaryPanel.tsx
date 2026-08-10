// src/features/calendar/components/summary/ManagerSummaryPanel.tsx
// 관리(사회복지사/관리자) 현황 뷰 — 대상자별 한도·바우처 현황. SummaryPanel에서 분리(동작 불변).
"use client";
import { useMemo, useEffect, useState } from "react";
import { SERVICE_COLORS, LTC_RATE_SERVICES } from "@/constants";
import { isMyeongjeolMonth } from "@/domain/client/clientLimits";
import { buildClientMonthSummaries } from "@/domain/client/clientMonthSummary";
import { buildWorkerMonthStats } from "@/domain/schedule/workerMonthStats";
import { buildMonthPrefix, getBonusHoursForMonthPrefix, getHoursForMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import { HelpTip } from "@/components/ui/HelpTip";
import { InfoTip } from "@/components/ui/InfoTip";
import { VoucherTable, WorkerChips, fmt, fmtWon, PANEL_CLASSES, type Props } from "./summaryShared";
import type { UnitPrice } from "@/types";


export function ManagerSummaryPanel({ schedules, clients, year, month, historicalSchedules, holidays, workers, onClose }: Props) {
  const [unitPrices, setUnitPrices] = useState<UnitPrice[]>([]);

  // 지원인력 memo(홈 "담당 지원인력" 카드와 동일한 자유 메모) — workerId로 조회.
  const workerMemoById = useMemo(() => {
    const map = new Map<string, string>();
    (workers ?? []).forEach((w) => {
      const memo = w.memo?.trim();
      if (memo) map.set(w.id, memo);
    });
    return map;
  }, [workers]);

  useEffect(() => {
    const unsub = subscribeUnitPricesByYear(year, setUnitPrices);
    return unsub;
  }, [year]);

  const monthPrefix = buildMonthPrefix(year, month);
  const holidaySet = useMemo(() => new Set(holidays.map((holiday) => holiday.date)), [holidays]);

  // 이번 달이 명절(설날·추석) 달인지 — 서울시 바우처 명절 추가 시간 적용 판정에 사용
  const isHolidaySeasonMonth = useMemo(() => {
    return isMyeongjeolMonth(
      holidays.filter((h) => h.date.startsWith(monthPrefix)).map((h) => h.name),
    );
  }, [holidays, monthPrefix]);

  // 이번 달에 귀속되는 근무 — 시작일이 이번 달이거나, 지난달 말일 시작 자정 넘김 근무의
  // 00시 이후 구간이 이번 달로 넘어온 경우(월말 익일 근무의 월 단위 분할).
  const monthSchedules = useMemo(
    () => schedules.filter(
      (s) => s.date.startsWith(monthPrefix) ||
        getHoursForMonthPrefix(s, monthPrefix) > 0 ||
        getBonusHoursForMonthPrefix(s, monthPrefix, holidaySet) > 0,
    ),
    [schedules, monthPrefix, holidaySet],
  );
  // 시작일이 이번 달인 근무 — 건수·비용·급여용 근무자 실적은 시작일 달에 귀속한다.
  const monthStartSchedules = useMemo(
    () => monthSchedules.filter((s) => s.date.startsWith(monthPrefix)),
    [monthSchedules, monthPrefix],
  );

  // ── 대상자별 집계 ──────────────────────────────────────────
  const schedulesByClient = useMemo(() => groupSchedulesByClient(monthSchedules), [monthSchedules]);

  // 대상자별 배정·사용·잔여 규칙은 domain/client/clientMonthSummary가 결정한다(테스트 있음).
  const summaries = useMemo(
    () => buildClientMonthSummaries({
      clients,
      schedulesByClient,
      monthStartSchedules,
      historicalSchedules,
      year,
      month,
      monthPrefix,
      holidaySet,
      unitPrices,
      isHolidaySeasonMonth,
    }),
    [clients, schedulesByClient, monthStartSchedules, historicalSchedules, year, month, monthPrefix, holidaySet, unitPrices, isHolidaySeasonMonth],
  );

  // ── 근무자별 실적 집계 ────────────────────────────────────
  // 급여 월 귀속과 동일하게 시작일(문서 date) 기준 — 자정 분할은 대상자 한도에만 적용한다.
  const workerStats = useMemo(
    () => buildWorkerMonthStats(monthStartSchedules, workerMemoById),
    [monthStartSchedules, workerMemoById],
  );

  // ── 총합 ─────────────────────────────────────────────────
  const totalHours = summaries.reduce((sum, s) => sum + s.totalUsed, 0);
  const totalCount = summaries.reduce((sum, s) => sum + s.totalCount, 0);
  const grandTotalCost = summaries.reduce((sum, s) => sum + s.totalCost, 0);

  const LTC_KEYS = LTC_RATE_SERVICES as readonly string[];

  return (
    <div className={PANEL_CLASSES}>
      {/* Header */}
      <div className="flex items-center justify-between pl-4 pr-1 py-1 border-b border-border">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-1">
          바우처 현황 — {year}년 {month}월
          <InfoTip termKey="바우처" />
        </h3>
        <button
          onClick={onClose}
          aria-label="현황 패널 닫기"
          className="w-11 h-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors text-lg leading-none"
        >
          ×
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {summaries.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-8">이번 달 근무 기록이 없습니다.</p>
        )}

        {/* ── 대상자별 카드 ── */}
        {summaries.map(({ client, totalUsed, totalCount: clientCount, totalCost: clientCost, services }) => {
          const nonLtc = services.filter((r) => !LTC_KEYS.includes(r.service));
          const ltc    = services.filter((r) =>  LTC_KEYS.includes(r.service));

          return (
            <div key={client.id} className="rounded-lg border border-border bg-card overflow-hidden">
              {/* Client header */}
              <div className="flex items-center justify-between px-3 py-2 bg-muted/50 border-b border-border">
                <span className="text-xs font-semibold text-foreground">{client.name}</span>
                <div className="text-right">
                  <span className="text-xs text-muted-foreground">{fmt(totalUsed)}h · {clientCount}건</span>
                  {clientCost > 0 && (
                    <div className="text-xs text-emerald-600 font-medium">{fmtWon(clientCost)}</div>
                  )}
                </div>
              </div>

              {/* Service rows */}
              <div className="px-3 py-2.5 space-y-3">

                {/* 바우처 표(배정/사용/추가/잔여 + 합계) — 엑셀 현황과 같은 배치.
                    요양급여(방문요양·데이케어·방문목욕)는 시간 배정이 없어 사용시간만 나오고
                    합계에도 잡히지 않는다(금액 한도는 아래 "요양급여 합산"에서 따로 본다). */}
                {services.length > 0 && (
                  <VoucherTable
                    rows={services.map(({ service, usedHours, bonusHours, effectiveLimitHours }) => ({
                      key: service,
                      label: service,
                      color: SERVICE_COLORS[service] ?? "#6B7280",
                      assigned: effectiveLimitHours,
                      used: usedHours,
                      // 잔여는 가산(추가)을 포함한 사용시간 기준 — usedHours에 이미 가산이 들어 있다.
                      bonus: service === "시니어" ? 0 : bonusHours,
                      remaining: effectiveLimitHours !== undefined ? effectiveLimitHours - usedHours : undefined,
                      unit: service === "시니어" ? "회" : "h",
                    }))}
                  />
                )}

                {/* 바우처별 부가 설명(이월·확장형·명절 추가·연간 한도)과 지원인력별 시간 */}
                {nonLtc.map(({
                  service, carryoverHours, 복지부Base, extendedDeduction, holidayBonusHours, annualStats,
                  workerBreakdown, workerBonusBreakdown, nextCarryover,
                }) => {
                  const color = SERVICE_COLORS[service] ?? "#6B7280";
                  return (
                    <div key={service}>
                      <div className="flex items-center gap-1.5 text-xs text-foreground font-medium">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        {service}
                      </div>

                      {/* 활동지원 확장형 차감 */}
                      {service === "활동지원" && extendedDeduction > 0 && (
                        <p className="text-xs text-violet-500 mt-0.5">
                          주간활동 확장형 {fmt(extendedDeduction)}h 차감 반영{" "}
                          <HelpTip label="확장형 도움말" text="주간활동 확장형: 대상자 설정에 입력한 확장형 시간만큼 활동지원 월 한도에서 미리 빼고 계산합니다." />
                        </p>
                      )}

                      {/* 서울시 명절 추가 시간 (명절 달에만, 이월 없음) */}
                      {service === "활동지원" && holidayBonusHours > 0 && (
                        <p className="text-xs text-rose-500 mt-0.5">
                          서울시 명절 추가 +{fmt(holidayBonusHours)}h 포함 (이월 안 됨)
                          <HelpTip label="명절 추가 도움말" text="서울시 바우처 이용자는 명절(설날·추석)이 있는 달에 서울시가 추가로 주는 활동지원 시간을 이 달 한도에 더합니다. 다음 달로 이월되지 않고 이 달 안에 사용해야 합니다." />
                        </p>
                      )}

                      {/* 활동지원 이월 */}
                      {service === "활동지원" && carryoverHours > 0 && (
                        <p className="text-xs text-blue-500 mt-0.5">
                          복지부 {fmt(복지부Base)}h + 이월 {fmt(carryoverHours)}h 포함
                          <InfoTip termKey="이월" className="ml-1" />
                        </p>
                      )}
                      {service === "활동지원" && 복지부Base > 0 && nextCarryover > 0 && (
                        <p className="text-xs text-indigo-400 mt-0.5">
                          다음달 이월 예상: {fmt(nextCarryover)}h
                        </p>
                      )}
                      {service === "활동지원" && 복지부Base > 0 && nextCarryover === 0 && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          다음달 이월 예상: 없음
                        </p>
                      )}

                      {/* 돌봄코치 연간 */}
                      {annualStats !== undefined && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          연간 사용: {fmt(annualStats.usedSoFar)}h / {fmt(annualStats.annualLimit)}h
                          {annualStats.remainingAnnual < 0 && (
                            <span className="text-red-500 ml-1">(초과 {fmt(-annualStats.remainingAnnual)}h)</span>
                          )}
                        </p>
                      )}

                      <WorkerChips breakdown={workerBreakdown} bonus={workerBonusBreakdown} />
                    </div>
                  );
                })}

                {/* LTC 요양급여 그룹 */}
                {ltc.length > 0 && (() => {
                  const ltcTotalCost = ltc.reduce((s, r) => s + r.totalCost, 0);
                  const monthlyLimit = client.장기요양MonthlyAmount;
                  const ltcRemaining = monthlyLimit !== undefined ? monthlyLimit - ltcTotalCost : undefined;
                  const remColor =
                    ltcRemaining === undefined ? "text-muted-foreground"
                    : ltcRemaining > 0 ? "text-green-600"
                    : ltcRemaining === 0 ? "text-muted-foreground"
                    : "text-red-600";

                  return (
                    <div>
                      <div className="flex items-center gap-1 text-xs text-foreground font-semibold">
                        <span>🏥</span>
                        <span>요양급여 합산</span>
                      </div>

                      <div className="mt-0.5 space-y-0.5 text-xs">
                        {monthlyLimit !== undefined ? (
                          <>
                            <div className="text-muted-foreground">
                              한도 <b className="text-foreground">{fmtWon(monthlyLimit)}</b>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2">
                              <span className="text-muted-foreground">
                                사용 <b className="text-foreground">{fmtWon(ltcTotalCost)}</b>
                              </span>
                              <span className="text-muted-foreground">
                                잔여{" "}
                                <b className={remColor}>
                                  {ltcRemaining !== undefined
                                    ? ltcRemaining < 0
                                      ? `${fmtWon(-ltcRemaining)} 초과`
                                      : fmtWon(ltcRemaining)
                                    : "—"}
                                </b>
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="text-muted-foreground">
                            사용 <b className="text-foreground">{fmtWon(ltcTotalCost)}</b>
                          </div>
                        )}
                      </div>

                      <hr className="my-1.5 border-border/60" />

                      {/* 서비스별 시간/횟수 */}
                      {(["방문요양", "데이케어", "방문목욕"] as const).map((svcName) => {
                        const row = ltc.find((r) => r.service === svcName);
                        return (
                          <div key={svcName} className="py-0.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-muted-foreground font-medium">{svcName}</span>
                              {row ? (
                                <span className="text-xs text-muted-foreground">
                                  {row.visitCount}회 · {fmt(row.usedHours)}h
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground/50">—</span>
                              )}
                            </div>
                            {row && <WorkerChips breakdown={row.workerBreakdown} bonus={row.workerBonusBreakdown} />}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}

        {/* ── 근무자별 실적 ── */}
        {workerStats.length > 0 && (
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="px-3 py-2 bg-muted/50 border-b border-border">
              <span className="text-xs font-semibold text-foreground">근무자별 실적</span>
            </div>
            <div className="px-3 py-2 space-y-2">
              {workerStats.map(({ id, name, total, byService, memo }) => {
                const svcEntries = Object.entries(byService).sort((a, b) => b[1] - a[1]);
                return (
                  <div key={id}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-foreground">{name}</span>
                      <span className="text-xs text-muted-foreground">{fmt(total)}h</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {svcEntries.map(([svc, h]) => `${svc} ${fmt(h)}h`).join(" · ")}
                    </p>
                    {memo && (
                      <p className="text-xs text-amber-700 whitespace-pre-wrap leading-5 mt-0.5">📝 {memo}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="border-t px-4 py-2.5 text-xs text-muted-foreground flex justify-between items-center">
        <span>총 {totalCount}건</span>
        <div className="text-right">
          <span className="font-medium text-foreground">{fmt(totalHours)}h</span>
          {grandTotalCost > 0 && (
            <div className="text-xs text-emerald-600 font-medium">{fmtWon(grandTotalCost)}</div>
          )}
        </div>
      </div>
    </div>
  );
}
