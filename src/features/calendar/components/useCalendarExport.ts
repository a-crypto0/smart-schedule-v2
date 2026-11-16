// src/features/calendar/components/useCalendarExport.ts
// 달력 내보내기 두 가지 — 엑셀(CSV) 저장과 브라우저 네이티브 인쇄.
//
// UnifiedCalendar에서 분리(동작 불변). 둘 다 화면에 **보이는 것**(현재 월 + 필터)만
// 내보내므로 필터링된 목록을 그대로 받는다.
"use client";
import { useCallback } from "react";
import toast from "react-hot-toast";
import type { Holiday, HouseCoachShift, Schedule } from "@/types";

interface Options {
  filteredSchedules: Schedule[];
  filteredCoachShifts: HouseCoachShift[];
  /** 주거코치 레이어가 꺼져 있으면 코치 근무는 내보내지 않는다(화면과 일치). */
  coachLayerOn: boolean;
  monthPrefix: string;
  year: number;
  month: number;
  /** 지원인력 1명만 고른 상태(그 사람의 근무표)면 인쇄 시 이름을 숨기고 시간만 크게 표시한다. */
  printTimeOnly: boolean;
  printTitleName?: string;
  holidaySet: Set<string>;
  holidays: Holiday[];
}

export function useCalendarExport({
  filteredSchedules, filteredCoachShifts, coachLayerOn, monthPrefix, year, month, printTimeOnly,
  printTitleName, holidaySet, holidays,
}: Options) {
  // 근무표 CSV 내보내기 — 화면에 보이는(현재 월+필터) 근무를 엑셀용 CSV로 다운로드
  const handleCsvExport = useCallback(async () => {
    const monthSchedules = filteredSchedules.filter((s) => s.date.startsWith(monthPrefix));
    const monthCoachShifts = coachLayerOn
      ? filteredCoachShifts.filter((c) => c.date.startsWith(monthPrefix))
      : [];
    if (monthSchedules.length === 0 && monthCoachShifts.length === 0) {
      toast.error("내보낼 근무가 없습니다. 대상자 필터를 확인해주세요.");
      return;
    }
    const { buildScheduleCsv, getScheduleCsvFileName } = await import("@/domain/schedule/scheduleExport");
    const csv = buildScheduleCsv(monthSchedules, monthCoachShifts);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = getScheduleCsvFileName(year, month);
    link.click();
    URL.revokeObjectURL(link.href);
    toast.success("근무표 파일을 내려받았습니다. 엑셀에서 열 수 있습니다.");
  }, [filteredSchedules, filteredCoachShifts, coachLayerOn, monthPrefix, year, month]);

  const handlePrintExport = useCallback(async (format: "calendar" | "legacy") => {
    if (format === "legacy" && !filteredSchedules.some((schedule) => schedule.date.startsWith(monthPrefix) && !schedule.isPublicHolidaySession)) {
      toast.error("인쇄할 지원인력 근무가 없습니다. 현재 필터를 확인해주세요.");
      return;
    }
    // window.open must be called synchronously (before any await) to avoid popup blockers
    const printWin = window.open("", "_blank", "width=1280,height=900");
    if (!printWin) {
      toast.error("팝업이 차단되어 있습니다. 브라우저 주소창 옆 팝업 허용 버튼을 클릭해주세요.");
      return;
    }
    const toastId = toast.loading("인쇄 준비 중...");
    try {
      if (format === "legacy") {
        const { buildAndPrintLegacyCalendar } = await import("@/features/calendar/components/helpers/calendar-legacy-print");
        buildAndPrintLegacyCalendar(printWin, filteredSchedules, year, month, printTitleName, holidaySet, holidays);
      } else {
        const { buildAndPrintCalendar } = await import("@/features/calendar/components/helpers/calendar-print");
        await buildAndPrintCalendar(printWin, "calendar-printable", year, month, printTimeOnly);
      }
      toast.success("인쇄 창이 열렸습니다.", { id: toastId });
    } catch (e) {
      console.error(e);
      toast.error("오류가 발생했습니다.", { id: toastId });
      printWin.close();
    }
  }, [year, month, monthPrefix, printTimeOnly, filteredSchedules, printTitleName, holidaySet, holidays]);

  return { handleCsvExport, handlePrintExport };
}
