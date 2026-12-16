// src/features/settings/components/client/ClientInlineDetail.tsx
// ClientList에서 분리한 대상자 상세(읽기 전용) 뷰. 동작 불변.
"use client";
import {
  DEFAULT_CARRYOVER_START_MONTH,
  getDayActivityExtendedDeduction,
  getDayActivityExtendedHours,
  getSeoulHolidayExtraHours,
  isDayActivityExtended,
} from "@/domain/client/clientLimits";
import { hasAnnualLimit, LTC_VISIT_SERVICES, serviceUnitLabel } from "@/domain/service/serviceRegistry";
import { reseedsCarryoverEveryYear } from "@/domain/client/carryover";
import { ACTIVITY_SUPPORT_FUND_TABLE, ACTIVITY_SUPPORT_FUNDS, activitySupportFundLabel } from "@/domain/client/activitySupportFunds";
import { fmtHoursNumber, Dot, AssigneeView, type StaffListEntry } from "./clientParts";
import type { Client } from "@/types";

const MONTH_LABEL = (m: number) => `${m}월`;

/**
 * 기준 연도가 없는 옛 문서 중 이월이 해마다 시작월에 시작값으로 다시 시작하는 사람 — 목록에서 바로 눈에 띄게 한다.
 * 편집기 경고와 같은 판정 `reseedsCarryoverEveryYear`(설계 D6-06).
 */
function CarryoverYearWarning({ client }: { client: Client }) {
  if (!reseedsCarryoverEveryYear(client)) return null;
  const month = client.activitySupportCarryoverStartMonth ?? DEFAULT_CARRYOVER_START_MONTH;
  return (
    <p className="ml-3.5 text-warning">
      복지부 이월 시작 연도 미설정 — 매년 {MONTH_LABEL(month)}마다 이월이 시작값 {fmtHoursNumber(client.activitySupportInitialCarryover ?? 0)}h로 다시 시작합니다
    </p>
  );
}

/** 펼쳤을 때 보이는 담당자(역할별) + 한도 상세 — 읽기 전용(편집 권한 없는 대상자용) */
export function ClientInlineDetail({ client, staffList }: { client: Client; staffList: StaffListEntry[] }) {
  const voucher = client.activitySupportVoucher;
  const voucherEntries = voucher
    ? ACTIVITY_SUPPORT_FUNDS.filter((k) => typeof voucher[k] === "number" && (voucher[k] as number) > 0)
    : [];
  // 확장형 차감은 입력한 이용 시간이 아니라 그 해 정해진 시간을 복지부에서 뺀 값이다(A2-002) — 현황 표 ①과
  // 같은 함수로 올해 값을 보인다. 이용 시간을 '차감'으로 보이면 현황(20h)과 숫자가 어긋나고, 0h를 입력한
  // 체크 대상자는 줄이 사라진다.
  const extendedYear = new Date().getFullYear();
  const extended = isDayActivityExtended(client);
  const extendedDeduction = getDayActivityExtendedDeduction(client, extendedYear);
  const extendedUsage = getDayActivityExtendedHours(client);
  const holidayExtra = getSeoulHolidayExtraHours(client);
  const carryStartMonth = client.activitySupportCarryoverStartMonth;
  const carryStartYear = client.activitySupportCarryoverStartYear;
  const carryInitial = client.activitySupportInitialCarryover;
  const hasCarryover = (carryStartMonth ?? DEFAULT_CARRYOVER_START_MONTH) !== DEFAULT_CARRYOVER_START_MONTH || (carryInitial !== undefined && carryInitial > 0);

  const activityTotal = client.serviceLimits?.["활동지원"];
  const dayActivity = client.serviceLimits?.["주간활동"];

  const ltcRows: { s: string; v: number }[] = [];
  for (const s of LTC_VISIT_SERVICES) {
    const v = client.serviceLimits?.[s];
    if (typeof v === "number") ltcRows.push({ s, v });
  }
  const hasLtc = !!client.longTermCareGrade || client.longTermCareMonthlyAmount !== undefined || ltcRows.length > 0;

  const otherRows: { s: string; v: number }[] = [];
  for (const s of ["시니어", "돌봄코치", "일용근로", "자부담"] as const) {
    const v = client.serviceLimits?.[s];
    if (typeof v === "number" && v > 0) otherRows.push({ s, v });
  }

  const hasAnyLimit =
    activityTotal !== undefined || dayActivity !== undefined || hasLtc || otherRows.length > 0;

  return (
    <div className="mt-3 pt-3 border-t border-border space-y-3 text-xs">
      <AssigneeView client={client} staffList={staffList} />

      <div>
        <p className="font-medium text-muted-foreground mb-1">서비스·한도</p>
        {!hasAnyLimit ? (
          <p className="text-muted-foreground/70">한도 미설정</p>
        ) : (
          <div className="space-y-1.5">
            {/* 활동지원 */}
            {activityTotal !== undefined && (
              <div>
                <div className="flex items-center gap-1.5">
                  <Dot service="활동지원" />
                  <span className="text-foreground">활동지원</span>
                  <span className="ml-auto font-medium text-foreground">{fmtHoursNumber(activityTotal)}h</span>
                </div>
                {voucherEntries.length > 0 && (
                  <p className="ml-3.5 text-muted-foreground">
                    {voucherEntries.map((k) => `${activitySupportFundLabel(k)} ${fmtHoursNumber(voucher![k] as number)}h${ACTIVITY_SUPPORT_FUND_TABLE[k].carriesOver ? " ↺" : ""}`).join(" · ")}
                  </p>
                )}
                {hasCarryover && (
                  <p className="ml-3.5 text-blue-500">
                    복지부 이월 {carryStartMonth !== undefined
                      ? `${carryStartYear !== undefined ? `${carryStartYear}년 ` : ""}${MONTH_LABEL(carryStartMonth)} 시작`
                      : ""}
                    {carryInitial !== undefined && carryInitial > 0 ? ` · 시작값 ${fmtHoursNumber(carryInitial)}h` : ""}
                  </p>
                )}
                <CarryoverYearWarning client={client} />
                {extended && (
                  <p className="ml-3.5 text-violet-500">
                    {/* 재원 구분이 없는 레거시 문서는 활동지원 한도 전체에서 뺀다(getDayActivityExtendedDeduction). */}
                    주간활동 확장형 — {voucher ? activitySupportFundLabel("national") : "활동지원"}에서 {fmtHoursNumber(extendedDeduction)}h 차감({extendedYear}년 기준)
                    {extendedUsage > 0 ? ` · 이용 시간 ${fmtHoursNumber(extendedUsage)}h는 차감과 별개` : ""}
                  </p>
                )}
                {holidayExtra > 0 && (
                  <p className="ml-3.5 text-rose-500">서울시 명절 추가 +{fmtHoursNumber(holidayExtra)}h (명절 달, 이월 없음)</p>
                )}
              </div>
            )}

            {/* 주간활동 */}
            {dayActivity !== undefined && (
              <div className="flex items-center gap-1.5">
                <Dot service="주간활동" />
                <span className="text-foreground">주간활동</span>
                <span className="ml-auto font-medium text-foreground">{fmtHoursNumber(dayActivity)}h</span>
              </div>
            )}

            {/* 장기요양 */}
            {hasLtc && (
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full shrink-0 bg-emerald-500" />
                  <span className="text-foreground">장기요양</span>
                  {(client.longTermCareGrade || client.longTermCareMonthlyAmount !== undefined) && (
                    <span className="ml-auto text-muted-foreground">
                      {[
                        client.longTermCareGrade || null,
                        client.longTermCareMonthlyAmount !== undefined ? `${client.longTermCareMonthlyAmount.toLocaleString()}원` : null,
                      ].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
                {ltcRows.map((r) => (
                  <p key={r.s} className="ml-3.5 flex items-center gap-1.5 text-muted-foreground">
                    <Dot service={r.s} />
                    {r.s} {fmtHoursNumber(r.v)}h
                  </p>
                ))}
              </div>
            )}

            {/* 기타 */}
            {otherRows.map((r) => (
              <div key={r.s} className="flex items-center gap-1.5">
                <Dot service={r.s} />
                <span className="text-foreground">{r.s}</span>
                <span className="ml-auto font-medium text-foreground">
                  {fmtHoursNumber(r.v)}{serviceUnitLabel(r.s)}
                </span>
                {hasAnnualLimit(r.s) && client.careCoachAnnualLimit !== undefined && (
                  <span className="text-muted-foreground">(연간 {fmtHoursNumber(client.careCoachAnnualLimit)}h)</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
