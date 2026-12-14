// src/types/payroll.ts
// 단가표·월별 시급 스냅샷·직원 근태 타입 (급여·정산 도메인).

import type { DateString, ISOTimestamp } from "./common";

export interface UnitPrice {
  id: string;
  year: number;
  service: string;       // "방문요양" | "데이케어" | "방문목욕"
  grade: string;         // "1등급"~"5등급" | "인지지원등급" | "공통"
  minMinutes: number;    // 이상(분) — inclusive
  maxMinutes: number;    // 미만(분) — exclusive
  basePrice: number;     // 기본 단가 (원)
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

// 월별 시급(단가) 스냅샷 — 급여(직원별)·자부담(대상자별)
// 월 단위로 기록을 고정해, 이후 시급을 바꿔도 과거 월의 명세는 변하지 않는다.
export type MonthlyRateScope = "payroll" | "selfPay";

export interface MonthlyRateSheet {
  id: string;                       // `${scope}-${year}-${MM}`
  scope: MonthlyRateScope;
  year: number;
  month: number;
  defaultRate: number;              // 기본 시급 (개별 미설정 시 적용), 0 = 미설정
  /**
   * 키 → 시급. 급여는 `{workerId}/{급여 종류}`(설계 D6-09 — `payRateKey`) 또는 옛 키 `workerId`(모든 종류의 기본값),
   * 자부담은 clientId.
   */
  rates: Record<string, number>;
  createdAt: ISOTimestamp;
  updatedAt?: ISOTimestamp;
}

export type StaffAttendanceType = "annual" | "halfAnnual" | "sick" | "official";

export interface StaffAttendance {
  id: string;
  staffId: string;
  staffName: string;
  date: DateString;
  type: StaffAttendanceType;
  note: string;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}
