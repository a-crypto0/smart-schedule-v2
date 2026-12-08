// src/domain/schedule/scheduleExport.ts
// 근무표 CSV 내보내기 — 화면(현재 월 + 필터)의 근무 데이터를 엑셀에서 열 수 있는
// BOM CSV로 만든다. 엑셀 근무표로 일하던 사회복지사가 데이터를 직접 검증·가공할 수 있게 하는 안전망.
// 칸 쓰기는 급여·자부담 명세서와 같은 `csvRow` — 이름·메모가 `=`·`+`·`-`·`@`로 시작하면 `'`를 붙인다(B5-008).
import type { Schedule, HouseCoachShift } from "@/types";
import { HOUSE_COACH_SHIFT_LABEL, WEEKDAY_LABELS } from "@/constants";
import { csvRow } from "@/domain/shared/csv/core";
import { round2 } from "@/domain/shared/rounding";


export const SCHEDULE_CSV_HEADER = [
  "날짜", "요일", "구분", "대상자", "서비스", "지원인력",
  "시작", "종료", "익일종료", "2인지원", "시간", "가산", "메모",
] as const;

function dayName(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : WEEKDAY_LABELS[d.getDay()];
}

/** 시간·가산 칸 — 숫자 칸으로 소수 둘째 자리까지(1.3333… → 1.33, A2-022). 값이 없으면 빈 칸. */
function hoursCell(hours: number | undefined): number | "" {
  return typeof hours === "number" && Number.isFinite(hours) ? round2(hours) : "";
}

interface CsvRow {
  date: string;
  startTime: string;
  cells: Array<string | number>;
}

export function buildScheduleCsv(
  schedules: Schedule[],
  coachShifts: HouseCoachShift[] = [],
): string {
  const rows: CsvRow[] = [
    ...schedules.map((s) => ({
      date: s.date,
      startTime: s.startTime,
      cells: [
        s.date,
        dayName(s.date),
        "근무",
        s.clientName,
        s.service,
        s.workerName,
        s.startTime,
        s.endTime,
        s.isOvernightEnd ? "예" : "",
        s.pairSupport ? "예" : "",
        hoursCell(s.hours),
        s.bonusHours ? hoursCell(s.bonusHours) : "",
        s.note ?? "",
      ],
    })),
    ...coachShifts.map((c) => ({
      date: c.date,
      startTime: c.startTime,
      cells: [
        c.date,
        dayName(c.date),
        HOUSE_COACH_SHIFT_LABEL,
        "",
        HOUSE_COACH_SHIFT_LABEL,
        c.coachName,
        c.startTime,
        c.endTime,
        c.isOvernightEnd ? "예" : "",
        "",
        "",
        "",
        c.note ?? "",
      ],
    })),
  ];

  rows.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    return a.startTime.localeCompare(b.startTime);
  });

  const bom = "\uFEFF"; // 엑셀에서 한글이 깨지지 않도록 UTF-8 BOM
  return bom + [SCHEDULE_CSV_HEADER.join(","), ...rows.map((r) => csvRow(r.cells))].join("\n");
}

export function getScheduleCsvFileName(year: number, month: number): string {
  return `근무표-${year}-${String(month).padStart(2, "0")}.csv`;
}
