// src/features/dashboard/components/NextShiftHero.tsx
// 지원인력 대시보드 상단 "다음 근무" 강조 카드 — 고령 사용자가 가장 먼저 찾는 정보.
// 대시보드 구독 범위(오늘→+7일) 내에서만 탐색하므로 없을 때 문구도 그 범위를 명시한다.
import { format } from "date-fns";
import { ko } from "date-fns/locale";
import type { Schedule } from "@/types";

interface Props {
  shift?: Schedule;
  todayCount: number;
  /** 오늘 근무시간 합계(h). 모바일은 통계 카드를 감추므로 이 줄이 그 자리를 대신한다. */
  todayHours: number;
}

export function NextShiftHero({ shift, todayCount, todayHours }: Props) {
  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3.5">
      <p className="text-sm font-semibold text-primary">오늘 근무 {todayCount}건 · {todayHours}h</p>
      {shift ? (
        <>
          <p className="text-2xl font-bold text-foreground mt-1 leading-snug">
            {format(new Date(shift.date + "T00:00:00"), "M월 d일(E)", { locale: ko })}{" "}
            {shift.startTime}–{shift.endTime}
          </p>
          <p className="text-base text-slate-600 mt-0.5">
            {shift.clientName} · {shift.service}
          </p>
        </>
      ) : (
        <p className="text-base text-muted-foreground mt-1">앞으로 7일 내 예정 근무가 없습니다</p>
      )}
    </div>
  );
}
