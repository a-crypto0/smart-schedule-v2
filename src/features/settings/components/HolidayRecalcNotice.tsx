// src/features/settings/components/HolidayRecalcNotice.tsx
// 공휴일을 추가·삭제·불러온 뒤의 '영향 받는 근무'(설계 E32 — D6-03). 바뀐 날짜에 걸친 근무(전날 밤 시작해 넘어온 근무 포함)의 가산을
// 다시 계산한다. 정산이 끝났을 수 있는 지난 달 날짜는 기본으로 빼고 고르면 넣는다(`splitSettledDates`).
"use client";
import { useState } from "react";
import { format } from "date-fns";
import type { ScheduleRecalcInput } from "@/domain/schedule/scheduleRecalcApi";
import { HOLIDAY_RECALC_SERVICES, MAX_RECALC_DATES, splitSettledDates } from "@/domain/schedule/scheduleRecalcTargets";
import { ScheduleRecalcNotice } from "@/features/settings/components/ScheduleRecalcNotice";

/** 바뀐 날짜를 5개까지 보이고 나머지는 건수로 줄인다. */
function datesText(dates: readonly string[]): string {
  const shown = dates.slice(0, 5).join(", ");
  return dates.length > 5 ? `${shown} 외 ${dates.length - 5}일` : shown;
}

export function HolidayRecalcNotice({ dates, onClose }: { dates: string[]; onClose: () => void }) {
  const [today] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [includePast, setIncludePast] = useState(false);
  const { current, past } = splitSettledDates(dates, today);
  const picked = includePast ? [...past, ...current] : current;
  const tooMany = picked.length > MAX_RECALC_DATES;
  const input: ScheduleRecalcInput | null = picked.length > 0 && !tooMany
    ? { dates: picked, services: [...HOLIDAY_RECALC_SERVICES] }
    : null;

  return (
    <ScheduleRecalcNotice label="공휴일이 바뀐 날짜 — 이미 저장된 근무" input={input} onClose={onClose}>
      <p>바뀐 날짜: {datesText([...past, ...current])}</p>
      <p>이 날짜에 걸친 근무(전날 밤 시작한 근무 포함)의 가산은 저절로 바뀌지 않습니다. 세어 보고 다시 계산하세요.</p>
      {past.length > 0 && (
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={includePast} onChange={(event) => setIncludePast(event.target.checked)} className="size-3.5 rounded" />
          지난 달 날짜 {past.length}일도 다시 계산 — 그 달 정산이 끝났다면 금액이 달라집니다
        </label>
      )}
      {picked.length === 0 && <p>이번 달 이후 바뀐 날짜가 없습니다.</p>}
      {tooMany && <p>날짜가 {picked.length}일이라 한 번에 셀 수 없습니다. 관리 › 데이터 &apos;근무 다시 계산&apos;에서 기간을 나눠 하세요.</p>}
    </ScheduleRecalcNotice>
  );
}
