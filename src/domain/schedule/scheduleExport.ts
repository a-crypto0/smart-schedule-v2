// src/domain/schedule/scheduleExport.ts
// 근무표 CSV 내보내기 — 화면(현재 월 + 필터)의 근무 데이터를 엑셀에서 열 수 있는
// BOM CSV로 만든다. 엑셀 근무표로 일하던 사회복지사가 데이터를 직접 검증·가공할 수 있게 하는 안전망.
import type { Schedule, HouseCoachShift } from "@/types";

const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"] as const;

export const SCHEDULE_CSV_HEADER = [
  "날짜", "요일", "구분", "대상자", "서비스", "지원인력",
  "시작", "종료", "익일종료", "2인지원", "휴게", "시간", "가산", "메모",
] as const;

function dayName(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : DAY_NAMES[d.getDay()];
}

function quote(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

interface CsvRow {
  date: string;
  startTime: string;
  cells: string[];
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
        // 휴게시간 추가로 적은 구간 — 실근무가 법정 휴게보다 줄어든 이유를 엑셀에서도 보이게.
        s.breakStart && s.breakEnd ? `${s.breakStart}~${s.breakEnd}` : "",
        String(s.hours ?? ""),
        s.bonusHours ? String(s.bonusHours) : "",
        s.note ?? "",
      ],
    })),
    ...coachShifts.map((c) => ({
      date: c.date,
      startTime: c.startTime,
      cells: [
        c.date,
        dayName(c.date),
        "주거코치",
        "",
        "주거코치",
        c.coachName,
        c.startTime,
        c.endTime,
        c.isOvernightEnd ? "예" : "",
        "",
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

  const bom = "﻿"; // 엑셀에서 한글이 깨지지 않도록 UTF-8 BOM
  return (
    bom +
    [SCHEDULE_CSV_HEADER.join(","), ...rows.map((r) => r.cells.map(quote).join(","))].join("\n")
  );
}

export function getScheduleCsvFileName(year: number, month: number): string {
  return `근무표-${year}-${String(month).padStart(2, "0")}.csv`;
}
