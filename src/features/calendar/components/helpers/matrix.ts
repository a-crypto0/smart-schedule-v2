// src/features/calendar/components/helpers/matrix.ts
// 매트릭스(표) 뷰 데이터 빌더 — 행=사람(지원인력 또는 대상자), 열=날짜.
// 엑셀 근무표의 "한 사람의 한 달을 한 줄로" 보기를 재현한다.
import type { Schedule } from "@/types";
import { daysInMonth } from "@/domain/shared/dateHelpers";
import { round2 } from "@/domain/shared/rounding";

export type MatrixAxis = "worker" | "client";

interface MatrixRow {
  key: string;
  name: string;
  /** date(YYYY-MM-DD) → 그 날 근무 (시작 시각 순) */
  cells: Map<string, Schedule[]>;
  /** 실근무 + 가산 합계 */
  totalHours: number;
  count: number;
}

interface ScheduleMatrix {
  dates: string[]; // 해당 월 1일~말일
  rows: MatrixRow[];
}

const pad = (n: number) => String(n).padStart(2, "0");

export function getMonthDates(year: number, month: number): string[] {
  const last = daysInMonth(year, month);
  const prefix = `${year}-${pad(month)}-`;
  return Array.from({ length: last }, (_, i) => `${prefix}${pad(i + 1)}`);
}

export function buildScheduleMatrix(
  schedules: Schedule[],
  axis: MatrixAxis,
  year: number,
  month: number,
): ScheduleMatrix {
  const dates = getMonthDates(year, month);
  const prefix = `${year}-${pad(month)}-`;
  const rowsByKey = new Map<string, MatrixRow>();

  for (const s of schedules) {
    if (!s.date.startsWith(prefix)) continue;
    const key = axis === "worker" ? s.workerId : s.clientId;
    const name = axis === "worker" ? s.workerName : s.clientName;
    let row = rowsByKey.get(key);
    if (!row) {
      row = { key, name, cells: new Map(), totalHours: 0, count: 0 };
      rowsByKey.set(key, row);
    }
    const bucket = row.cells.get(s.date);
    if (bucket) bucket.push(s);
    else row.cells.set(s.date, [s]);
    row.totalHours += (s.hours ?? 0) + (s.bonusHours ?? 0);
    row.count += 1;
  }

  const rows = [...rowsByKey.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
  for (const row of rows) {
    row.cells.forEach((bucket) => bucket.sort((a, b) => a.startTime.localeCompare(b.startTime)));
    row.totalHours = round2(row.totalHours);
  }
  return { dates, rows };
}

/** 셀 표기용 압축 시간: "09:00-12:00" → "9-12", 30분 단위는 "9:30-12", 익일 종료는 "22-8+" */
export function compactTimeRange(startTime: string, endTime: string, isOvernightEnd?: boolean): string {
  const compact = (t: string) => {
    const [h, m] = t.split(":");
    const hour = String(Number(h));
    return m === "00" ? hour : `${hour}:${m}`;
  };
  return `${compact(startTime)}-${compact(endTime)}${isOvernightEnd ? "+" : ""}`;
}
