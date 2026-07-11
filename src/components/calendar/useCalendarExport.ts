// src/components/calendar/useCalendarExport.ts
// UnifiedCalendar의 내보내기(엑셀 CSV 저장 · 네이티브 인쇄) 오케스트레이션을 분리한 훅.
// 실제 CSV 생성/인쇄 로직은 utils/scheduleExport·utils/calendar-print에 있고, 여기서는
// 화면(현재 월+필터) 데이터 선별·다운로드/팝업·토스트만 담당한다. 동작 불변 이동.
"use client";
import { useCallback } from "react";
import toast from "react-hot-toast";
import type { HouseCoachShift, Schedule } from "@/types";

export interface CalendarExport {
  handleCsvExport: () => Promise<void>;
  handlePrintExport: () => Promise<void>;
}

export function useCalendarExport(
  { filteredSchedules, filteredCoachShifts, coachLayerOn, monthPrefix, year, month }: {
    filteredSchedules: Schedule[];
    filteredCoachShifts: HouseCoachShift[];
    coachLayerOn: boolean;
    monthPrefix: string;
    year: number;
    month: number;
  },
): CalendarExport {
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
    const { buildScheduleCsv, getScheduleCsvFileName } = await import("@/utils/scheduleExport");
    const csv = buildScheduleCsv(monthSchedules, monthCoachShifts);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = getScheduleCsvFileName(year, month);
    link.click();
    URL.revokeObjectURL(link.href);
    toast.success("근무표 파일을 내려받았습니다. 엑셀에서 열 수 있습니다.");
  }, [filteredSchedules, filteredCoachShifts, coachLayerOn, monthPrefix, year, month]);

  const handlePrintExport = useCallback(async () => {
    // window.open must be called synchronously (before any await) to avoid popup blockers
    const printWin = window.open("", "_blank", "width=1280,height=900");
    if (!printWin) {
      toast.error("팝업이 차단되어 있습니다. 브라우저 주소창 옆 팝업 허용 버튼을 클릭해주세요.");
      return;
    }
    const toastId = toast.loading("인쇄 준비 중...");
    try {
      const { buildAndPrintCalendar } = await import("@/utils/calendar-print");
      await buildAndPrintCalendar(printWin, "calendar-printable", year, month);
      toast.success("인쇄 창이 열렸습니다.", { id: toastId });
    } catch (e) {
      console.error(e);
      toast.error("오류가 발생했습니다.", { id: toastId });
      printWin.close();
    }
  }, [year, month]);

  return { handleCsvExport, handlePrintExport };
}
