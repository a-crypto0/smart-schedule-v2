// src/features/calendar/components/summary/ManagerSummaryPanel.tsx
// 관리(사회복지사/관리자) 현황 뷰 — 대상자별 한도·바우처 현황. SummaryPanel에서 분리(동작 불변).
"use client";
import { useMemo, useEffect, useState } from "react";
import { SERVICE_COLORS, LTC_RATE_SERVICES } from "@/constants";
import { ltcVisitSurchargeFactor } from "@/domain/schedule/workCalculation";
import { getSeniorHolidayAutoCount, getSeniorSessionCount } from "@/domain/schedule/seniorSessions";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "@/domain/client/carryover";
import { getDayActivityExtendedHours, getSeoulHolidayExtraHours, isMyeongjeolMonth } from "@/domain/client/clientLimits";
import { buildMonthPrefix, getBonusHoursForMonthPrefix, getHoursForMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { getSchedulesForClient, groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import { HelpTip } from "@/components/ui/HelpTip";
import { InfoTip } from "@/components/ui/InfoTip";
import { VoucherTable, WorkerChips, fmt, fmtWon, lookupUnitPrice, PANEL_CLASSES, type ServiceRow, type ClientSummary, type Props } from "./summaryShared";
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

  const summaries = useMemo<ClientSummary[]>(() => {
    return clients
      .map((client) => {
        const cs = getSchedulesForClient(schedulesByClient, client.id);
        if (cs.length === 0) return null;

        const serviceMap = new Map<string, {
          used: number;
          bonus: number;
          cost: number;
          workerBreakdown: Record<string, number>;
          workerBonusBreakdown: Record<string, number>;
          visitCount: number;
        }>();

        cs.forEach((s) => {
          const isHoliday = s.isPublicHolidaySession ?? false;
          if (s.service !== "시니어" || !isHoliday) {
            const prev = serviceMap.get(s.service) ?? {
              used: 0, bonus: 0, cost: 0, workerBreakdown: {}, workerBonusBreakdown: {}, visitCount: 0,
            };
            // 월말 익일 근무는 자정(00시) 기준으로 이번 달 귀속 실근무만 반영한다(월 한도 정합).
            // 가산도 실제 발생 비중으로 분할하고, 건수·방문비용만 시작일 달에 귀속한다.
            const startsThisMonth = s.date.startsWith(monthPrefix);
            const hoursInMonth = getHoursForMonthPrefix(s, monthPrefix);
            const bonus = getBonusHoursForMonthPrefix(s, monthPrefix, holidaySet);
            const durationMin = Math.round((s.hours ?? 0) * 60);
            const visitCost = startsThisMonth
              ? Math.round(
                  lookupUnitPrice(s.service, client.장기요양Grade, durationMin, unitPrices) *
                    ltcVisitSurchargeFactor(s.service, s.date, holidaySet),
                )
              : 0;
            const isLTC = LTC_RATE_SERVICES.includes(s.service as typeof LTC_RATE_SERVICES[number]);

            const wb = { ...prev.workerBreakdown };
            wb[s.workerName] = (wb[s.workerName] ?? 0) + hoursInMonth + bonus;
            const wbBonus = { ...prev.workerBonusBreakdown };
            if (bonus > 0) wbBonus[s.workerName] = (wbBonus[s.workerName] ?? 0) + bonus;

            serviceMap.set(s.service, {
              used: prev.used + hoursInMonth + bonus,
              bonus: prev.bonus + bonus,
              cost: prev.cost + visitCost,
              workerBreakdown: wb,
              workerBonusBreakdown: wbBonus,
              visitCount: prev.visitCount + (isLTC && !isHoliday && startsThisMonth ? 1 : 0),
            });
          }
        });

        const services: ServiceRow[] = Array.from(serviceMap.entries())
          .map(([service, { used, bonus, cost, workerBreakdown, workerBonusBreakdown, visitCount }]) => {
            let limitHours = client.serviceLimits?.[service];

            // 주간활동 확장형: 설정 시간만큼 활동지원 월 한도에서 자동 차감
            let extendedDeduction = 0;
            if (service === "활동지원" && limitHours !== undefined) {
              extendedDeduction = getDayActivityExtendedHours(client);
              if (extendedDeduction > 0) {
                limitHours = Math.max(0, limitHours - extendedDeduction);
              }
            }

            let seniorSessionCount = 0;
            if (service === "시니어") {
              seniorSessionCount = getSeniorSessionCount(client.id, year, month, cs);
              // 평일 공휴일은 근무를 넣지 않아도 회차를 소진한 것으로 보고 배정(한도)에서 차감한다.
              const holidayAutoCount = getSeniorHolidayAutoCount(client.id, year, month, cs, holidaySet);
              limitHours = Math.max(0, (client.시니어SessionLimit ?? 20) - holidayAutoCount);
            }

            let carryoverHours = 0;
            const 복지부Base = service === "활동지원" ? (client.활동지원Voucher?.복지부 ?? 0) : 0;
            if (service === "활동지원" && 복지부Base > 0) {
              carryoverHours = calcActiveSupportCarryover(
                client.id, 복지부Base, client, historicalSchedules, year, month, holidaySet,
              );
            }

            // 서울시 명절 추가 시간: 명절 달에만 활동지원 유효 한도에 더한다(이월 없음).
            const holidayBonusHours = service === "활동지원" && isHolidaySeasonMonth
              ? getSeoulHolidayExtraHours(client)
              : 0;
            const effectiveLimitHours = limitHours !== undefined
              ? limitHours + carryoverHours + holidayBonusHours
              : undefined;

            // 다음달 이월 예상 — 잔여와 동일 기준(used = 실근무 + 가산 포함)으로 소진한다.
            // calcActiveSupportCarryover도 가산을 소진하므로, 이 예상값이 다음달 실제 이월과 일치한다.
            // 단 12월 잔여는 다음 해 1월로 이월되지 않으므로(연도 이월 금지) 예상치를 내지 않는다.
            let nextCarryover = 0;
            if (service === "활동지원" && 복지부Base > 0 && month < 12) {
              const nextBalance = (복지부Base + carryoverHours) - used;
              nextCarryover = nextBalance >= 0.5 ? nextBalance : 0;
            }

            let annualStats: ServiceRow["annualStats"] = undefined;
            if (service === "돌봄코치" && client.돌봄코치AnnualLimit !== undefined) {
              // historicalSchedules(연초~전월)와 중복되지 않도록 시작일이 이번 달인 근무만 전달
              const stats = calcCareCoachAnnualStats(
                client.id, client.돌봄코치AnnualLimit, historicalSchedules, monthStartSchedules, year,
              );
              annualStats = { ...stats, annualLimit: client.돌봄코치AnnualLimit };
            }

            const displayUsedHours = service === "시니어" ? seniorSessionCount : used;
            return {
              service,
              usedHours: displayUsedHours,
              bonusHours: bonus,
              limitHours,
              carryoverHours,
              복지부Base,
              extendedDeduction,
              holidayBonusHours,
              effectiveLimitHours,
              annualStats,
              totalCost: cost,
              workerBreakdown,
              workerBonusBreakdown,
              nextCarryover,
              visitCount,
            };
          })
          .sort((a, b) => b.usedHours - a.usedHours);

        // 건수는 시작일 달 기준, 실근무·가산은 자정 분할 후 이번 달 귀속분 기준
        const startCs = cs.filter((s) => s.date.startsWith(monthPrefix));
        const totalBonus = cs.reduce(
          (sum, s) => sum + getBonusHoursForMonthPrefix(s, monthPrefix, holidaySet),
          0,
        );
        const totalUsed = cs.reduce((sum, s) => sum + getHoursForMonthPrefix(s, monthPrefix), 0) + totalBonus;
        const totalCost = services.reduce((sum, r) => sum + r.totalCost, 0);
        return { client, totalUsed, totalBonus, totalCount: startCs.length, totalCost, services };
      })
      .filter((s): s is ClientSummary => s !== null)
      .sort((a, b) => b.totalUsed - a.totalUsed);
  }, [monthStartSchedules, schedulesByClient, clients, historicalSchedules, year, month, monthPrefix, unitPrices, isHolidaySeasonMonth, holidaySet]);

  // ── 근무자별 실적 집계 ────────────────────────────────────
  // 급여 월 귀속과 동일하게 시작일(문서 date) 기준 — 자정 분할은 대상자 한도에만 적용한다.
  const workerStats = useMemo(() => {
    // workerId 키로 집계(동명이인 방지) + 이번 달 근무한 근무자의 memo를 함께 붙인다.
    const map = new Map<string, { name: string; total: number; byService: Record<string, number> }>();
    monthStartSchedules.forEach((s) => {
      if (s.isPublicHolidaySession) return;
      const hours = (s.hours ?? 0) + (s.bonusHours ?? 0);
      const prev = map.get(s.workerId) ?? { name: s.workerName, total: 0, byService: {} };
      prev.total += hours;
      prev.byService[s.service] = (prev.byService[s.service] ?? 0) + hours;
      map.set(s.workerId, prev);
    });
    return [...map.entries()]
      .map(([id, { name, total, byService }]) => ({ id, name, total, byService, memo: workerMemoById.get(id) }))
      .sort((a, b) => b.total - a.total);
  }, [monthStartSchedules, workerMemoById]);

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
