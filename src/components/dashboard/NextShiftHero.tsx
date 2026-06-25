// src/components/dashboard/NextShiftHero.tsx
// 지원인력 대시보드 상단 "다음 근무" 강조 카드 — 고령 사용자가 가장 먼저 찾는 정보.
// 대시보드 구독 범위(오늘→+7일) 내에서만 탐색하므로 없을 때 문구도 그 범위를 명시한다.
import { format } from "date-fns";
import { ko } from "date-fns/locale";
import type { Schedule } from "@/types";

interface Props {
  shift?: Schedule;
  todayCount: number;
}

export function NextShiftHero({ shift, todayCount }: Props) {
  return (
    <div className="rounded-2xl border border-primary/25 bg-primary/10 backdrop-blur-sm px-5 py-4 relative overflow-hidden shadow-glass-sm">
      <div className="absolute -right-6 -top-6 w-28 h-28 rounded-full bg-primary/20 blur-2xl pointer-events-none" />
      <p className="text-sm font-semibold text-primary relative">오늘 근무 {todayCount}건</p>
      {shift ? (
        <>
          <p className="text-2xl font-display font-bold text-foreground mt-1 leading-snug relative">
            {format(new Date(shift.date + "T00:00:00"), "M월 d일 EEEE", { locale: ko })}{" "}
            {shift.startTime}–{shift.endTime}
          </p>
          <p className="text-base text-slate-600 mt-0.5 relative">
            {shift.clientName} · {shift.service}
          </p>
        </>
      ) : (
        <p className="text-base text-muted-foreground mt-1 relative">앞으로 7일 내 예정 근무가 없습니다</p>
      )}
    </div>
  );
}
