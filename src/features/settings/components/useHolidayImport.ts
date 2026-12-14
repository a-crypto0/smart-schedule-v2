// src/features/settings/components/useHolidayImport.ts
// 공휴일 자동 불러오기 — 한 해를 받아 저장하고, 결과(새로 생긴 날·수동이라 둔 날)를 닫을 때까지 남긴다(설계 D4-06).
// 토스트는 사라지므로 '지운 공휴일이 다시 생겼는지'를 확인할 목록은 패널에 둔다.
"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { fetchAndSaveHolidays, HolidayImportError, type HolidayImportResult } from "@/services/holiday.service";
import type { HolidayApiKeyStatus } from "@/features/settings/components/HolidayApiKeySection";

/**
 * 가산은 근무를 **저장할 때** 그때의 공휴일로 계산해 근무 문서에 넣는다(`/api/schedules`).
 * 그래서 공휴일을 추가·삭제·불러와도 이미 저장된 근무의 가산(현황 표의 사용 시간·달력 표시)은
 * 그대로다 — 예전 화면은 "자동 가산"이라고만 써서 관리자가 다시 저장할 이유를 몰랐다(A6-006).
 * 급여·자부담 정산은 공휴일을 다시 읽어 계산하므로 바로 반영된다. 바뀐 날짜는 패널의 '영향 받는 근무' 알림
 * (`HolidayRecalcNotice` — 설계 E32)이 세고 다시 계산한다. 절차는 `docs/development/operations-scenarios.md` 시나리오 6.
 */
export const RESAVE_HINT = "이미 저장된 근무의 가산은 저절로 바뀌지 않습니다 — 아래 '공휴일이 바뀐 날짜' 칸에서 세어 보고 다시 계산하세요.";
/** 성공 토스트지만 할 일(다시 저장)이 담겨 있어 기본 2초보다 오래 띄운다. */
export const NOTICE_DURATION = 8000;

/** 바뀐 날짜를 3개까지 보여 주고 나머지는 건수로 줄인다 — 첫 불러오기는 전부(≈17건)가 바뀐다. */
function formatDates(dates: string[]): string {
  const sorted = [...dates].sort();
  const shown = sorted.slice(0, 3).join(", ");
  return sorted.length > 3 ? `${shown} 외 ${sorted.length - 3}건` : shown;
}

/** 패널에 남길 결과 — 새로 생긴 날이나 수동이라 둔 날이 있을 때만. */
export interface HolidayImportOutcome {
  year: number;
  created: HolidayImportResult["created"];
  keptManual: HolidayImportResult["keptManual"];
}

function announce(year: number, { count, changedDates }: HolidayImportResult): void {
  if (count === 0) {
    // 12개월이 모두 응답했는데 0건이면 아직 발표 전이거나 응답이 비정상이다. 성공으로 보이면 안 된다.
    toast.error(`${year}년 공휴일을 찾지 못해 아무것도 저장하지 않았습니다. 아직 발표되지 않은 해인지 확인해주세요.`);
  } else if (changedDates.length === 0) {
    toast.success(`${year}년 공휴일 ${count}건을 확인했습니다. 이미 저장된 것과 같아 바뀐 것이 없습니다.`);
  } else {
    toast.success(
      `${year}년 공휴일 ${count}건을 확인하고 ${changedDates.length}건을 새로 저장했습니다(${formatDates(changedDates)}). ${RESAVE_HINT}`,
      { duration: NOTICE_DURATION },
    );
  }
}

function announceFailure(year: number, error: unknown): void {
  if (error instanceof HolidayImportError) {
    const allFailed = error.failedMonths.length === 12;
    toast.error(allFailed
      ? `${year}년 공휴일을 한 달도 불러오지 못해 아무것도 저장하지 않았습니다. API 키가 맞는지 확인해주세요.`
      : `${year}년 ${error.failedMonths.join("·")}월 공휴일을 불러오지 못해 아무것도 저장하지 않았습니다. 잠시 뒤 다시 불러와 주세요.`,
      { duration: NOTICE_DURATION });
  } else {
    toast.error("공휴일을 가져오는 중 오류가 발생했습니다. 아무것도 저장하지 않았습니다.");
  }
}

export function useHolidayImport(
  keyStatus: HolidayApiKeyStatus,
  onImported: (year: number) => void,
  onDatesChanged: (dates: string[]) => void,
) {
  const [fetchYear, setFetchYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<HolidayImportOutcome | null>(null);

  const handleFetch = async () => {
    if (keyStatus === "missing") { toast.error("API 키를 먼저 저장해주세요."); return; }
    setLoading(true);
    setOutcome(null);
    const year = fetchYear;
    try {
      const result = await fetchAndSaveHolidays(year);
      // 불러온 해를 목록에 바로 보여 준다 — 보기 연도가 따로 놀면 다른 해를 불러와도 목록이 그대로라
      // 불러오기가 안 된 것처럼 보였다.
      onImported(year);
      announce(year, result);
      if (result.changedDates.length > 0) onDatesChanged(result.changedDates);
      if (result.created.length > 0 || result.keptManual.length > 0) {
        setOutcome({ year, created: result.created, keptManual: result.keptManual });
      }
    } catch (error) {
      announceFailure(year, error);
    } finally {
      setLoading(false);
    }
  };

  return { fetchYear, setFetchYear, loading, handleFetch, outcome, dismissOutcome: () => setOutcome(null) };
}
