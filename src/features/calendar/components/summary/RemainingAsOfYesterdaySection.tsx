// src/features/calendar/components/summary/RemainingAsOfYesterdaySection.tsx
// 현황 패널의 '오늘 기준 잔액' — 근무자별 실적 아래 별도 표(대상자 표에 열을 늘리지 않는다 — 설계 D6-11).
// 보는 달이 이번 달일 때만, 오늘 = 브라우저 날짜. 규칙의 정본은 `domain/client/remainingAsOfYesterday.ts`.
"use client";
import { useMemo, useState } from "react";
import { format } from "date-fns";
import {
  buildRemainingAsOfYesterday, formatRemainingAmount, type RemainingAsOfYesterdayRow,
} from "@/domain/client/remainingAsOfYesterday";
import { InfoTip } from "@/components/ui/InfoTip";
import type { Client, Schedule, UnitPrice } from "@/types";

/** 표 밑 한 줄 — 앱 밖(종이·전화)으로 바뀐 근무는 모른다(사용자 결정 2026-12-07). */
export const REMAINING_AS_OF_YESTERDAY_NOTE = "앱에 적힌 근무로 센 값입니다 — 어제까지 쓴 것만 뺐고, 오늘과 앞으로 잡힌 근무는 빼지 않았습니다.";

export function RemainingAsOfYesterdaySection({
  clients, schedules, historicalSchedules, historyPending, historyMissing, year, month, holidaySet, unitPrices, isHolidaySeasonMonth,
}: {
  clients: Client[];
  /** 이번 달 귀속 근무(지난달 말일 밤 근무 포함) */
  schedules: Schedule[];
  historicalSchedules: Schedule[];
  /** 지난 달 사용량을 받는 중 — 숫자 대신 '불러오는 중'(설계 D6-05와 같다) */
  historyPending: boolean;
  /** 지난 달 사용량이 없다(받는 중·실패·받지 않는 역할) — 이월을 뺀 배정으로 센다 */
  historyMissing: boolean;
  year: number;
  month: number;
  holidaySet: Set<string>;
  unitPrices: UnitPrice[] | null;
  isHolidaySeasonMonth: boolean;
}) {
  const [today] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const rows = useMemo(() => clients.flatMap((client) => buildRemainingAsOfYesterday({
    client, schedules, historicalSchedules, historicalUnavailable: historyMissing, year, month, today, holidaySet, unitPrices, isHolidaySeasonMonth,
  }).map((row): [Client, RemainingAsOfYesterdayRow] => [client, row])), [
    clients, schedules, historicalSchedules, historyMissing, year, month, today, holidaySet, unitPrices, isHolidaySeasonMonth,
  ]);
  if (rows.length === 0) return null;

  return (
    <section aria-label="오늘 기준 잔액" className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="flex items-center gap-1 px-3 py-2 bg-muted/50 border-b border-border">
        <span className="text-xs font-semibold text-foreground">오늘 기준 잔액</span>
        <InfoTip label="오늘 기준 잔액 도움말" text="배정에서 이달 1일부터 어제까지 쓴 시간(가산 포함)만 뺀 값입니다. 어제 밤에 시작해 오늘 끝난 근무는 어제 몫만 뺍니다. 요양급여는 금액, 시니어는 회, 돌봄코치 연간은 1월 1일부터 어제까지입니다." />
      </div>
      <div className="px-3 py-2 space-y-1.5">
        <p className="text-xs text-muted-foreground">{REMAINING_AS_OF_YESTERDAY_NOTE}</p>
        {historyPending ? (
          <p className="text-xs text-muted-foreground" role="status">지난 달 사용량을 불러오는 중입니다 — 다 불러오면 잔액이 나옵니다.</p>
        ) : (
          <>
            {historyMissing && (
              <p className="text-xs text-muted-foreground">지난 달 사용량이 없어 이월을 뺀 배정으로 셌습니다(실제 잔액은 이보다 클 수 있습니다).</p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[20rem] table-fixed text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="w-[24%] py-1 pr-1 text-left font-medium">대상자</th>
                    <th className="w-[22%] py-1 px-0.5 text-left font-medium">바우처</th>
                    <th className="py-1 px-0.5 text-right font-medium">배정</th>
                    <th className="py-1 px-0.5 text-right font-medium">어제까지</th>
                    <th className="py-1 pl-0.5 text-right font-medium">잔액</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([client, row]) => (
                    <tr key={`${client.id}-${row.key}`} className="border-b border-border/50 last:border-b-0">
                      <td className="py-1 pr-1 text-left text-foreground truncate">{client.name}</td>
                      <td className="py-1 px-0.5 text-left text-foreground truncate">{row.label}</td>
                      <td className="py-1 px-0.5 text-right text-foreground">{formatRemainingAmount(row.assigned, row.unit)}</td>
                      <td className="py-1 px-0.5 text-right text-foreground">{formatRemainingAmount(row.usedThroughYesterday, row.unit)}</td>
                      <td className={`py-1 pl-0.5 text-right font-medium ${row.remaining < 0 ? "text-destructive" : "text-foreground"}`}>
                        {formatRemainingAmount(row.remaining, row.unit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
