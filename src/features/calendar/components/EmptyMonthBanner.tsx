// src/features/calendar/components/EmptyMonthBanner.tsx
// 빈 달 안내 — 고른 대상자의 이달 근무가 비어 있으면 달력 바로 위에 채우기 버튼을 낸다.
//
// 버튼은 "이달 채우기" 메뉴와 같은 동작을 연다. 다만 일부 대상자만 비어 있으면 먼저 대상자
// 선택을 **빈 대상자로 좁힌다** — 지난달 복사·패턴 적용은 선택한 대상자 전부를 대상으로
// 하므로, 이미 채운 대상자에게 근무가 한 벌 더 들어가는 것을 막는다. 언제 알리는지는
// `emptyMonthNoticeClients`(전부 비었거나, 담당 규모 이하에서 일부 비었을 때).
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { FillMenuActions } from "@/features/calendar/components/CalendarCommandMenus";
import { emptyMonthNoticeClients } from "@/features/calendar/components/helpers/emptyMonthClients";
import type { Schedule } from "@/types";

export function EmptyMonthBanner({
  enabled,
  clients,
  selectedClientIds,
  schedules,
  monthPrefix,
  month,
  actions,
  onNarrowClients,
}: {
  /** 월 보기·쓰기 권한·로드 완료·시나리오 아님 — 하나라도 아니면 그리지 않는다. */
  enabled: boolean;
  clients: { id: string; name: string }[];
  selectedClientIds: string[];
  schedules: Schedule[];
  monthPrefix: string;
  month: number;
  actions: FillMenuActions;
  onNarrowClients: (ids: string[]) => void;
}) {
  // 닫으면 그 달 동안만 닫힌다 — 다른 달로 가면 다시 판정한다.
  const [dismissedMonth, setDismissedMonth] = useState<string | null>(null);
  const emptyIds = useMemo(
    () => (enabled ? emptyMonthNoticeClients(selectedClientIds, schedules, monthPrefix) : []),
    [enabled, monthPrefix, schedules, selectedClientIds],
  );
  // 대상자를 바꾼 직후 한두 번은 이전 대상자의 근무로 그려진다(구독이 렌더 뒤에 바뀐다).
  // 그 사이에 안내가 깜빡이지 않게, 판정이 잠시 그대로일 때만 보인다.
  const emptyKey = `${monthPrefix}|${emptyIds.join(",")}`;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettledKey(emptyKey), 600);
    return () => clearTimeout(timer);
  }, [emptyKey]);
  if (!enabled || emptyIds.length === 0 || dismissedMonth === monthPrefix || settledKey !== emptyKey) return null;

  const firstName = clients.find((client) => client.id === emptyIds[0])?.name ?? "선택한 대상자";
  const who = emptyIds.length === 1 ? `${firstName} 님` : `${firstName} 님 외 ${emptyIds.length - 1}명`;
  const partial = emptyIds.length < selectedClientIds.length;
  const fill = (action: () => void) => () => {
    if (partial) onNarrowClients(emptyIds);
    action();
  };

  return (
    // 모바일에서는 감춘다 — 여러 건을 만드는 작업은 데스크톱에서만 한다(CalendarCommandBar와 같은 원칙).
    <div className="no-print mx-3 mt-2 hidden flex-wrap items-center gap-2 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-2.5 md:mx-5 md:flex" role="status">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-semibold text-foreground">{who}의 {month}월 근무가 아직 없습니다.</p>
        {partial && <p className="text-xs text-muted-foreground">버튼을 누르면 비어 있는 대상자만 골라서 엽니다.</p>}
      </div>
      <Button variant="primary" size="sm" onClick={fill(actions.onMonthCopy)}>지난달에서 복사</Button>
      <Button variant="outline" size="sm" onClick={fill(actions.onPattern)}>패턴으로 채우기</Button>
      <Button variant="outline" size="sm" onClick={fill(actions.onAutoRoster)}>자동 생성</Button>
      <Button variant="ghost" size="icon" aria-label="빈 달 안내 닫기" onClick={() => setDismissedMonth(monthPrefix)}>
        <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
        </svg>
      </Button>
    </div>
  );
}
