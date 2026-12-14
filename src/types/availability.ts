// src/types/availability.ts
// 가용성 타입 — "언제 근무할 수 있나"(지원인력)와 "언제 이용할 수 있나"(대상자).
//
// 둘은 **같은 자료구조**(WeeklyWindows)를 쓴다. 자동 배치는 결국 이 둘의 교집합에서
// 근무를 만들기 때문에, 모양이 같아야 판정 로직이 한 벌로 끝난다.
//
// ⚠️ 가장 중요한 규칙: **"미설정"과 "불가"는 다르다.**
//   - 필드 자체가 없으면 = 제약 없음(언제든 가능). 기존 문서 전원이 여기 해당하므로,
//     이 규칙이 없으면 배포 즉시 전원이 "배정 불가"가 된다.
//   - 필드가 있는데 그 요일 키가 없으면 = 그 요일 불가.
//   - 요일 키에 구간 배열이 있으면 = 그 구간 안에서만 가능.
//   (`clientLimits`의 "한도를 모른다 ≠ 한도가 0이다"와 같은 원칙이다.)

import type { DateString, ISOTimestamp, TimeString } from "./common";

/** 하루 안의 시각 구간. endTime은 배타(exclusive)로 다룬다. */
export interface TimeWindow {
  startTime: TimeString;
  endTime: TimeString;
}

/**
 * 요일별 가능 구간. 0=일 … 6=토.
 * 이 객체 **자체가 undefined면 "제약 없음"**이고, 있는데 요일 키가 없으면 그 요일은 불가다.
 */
export type WeeklyWindows = Partial<Record<number, TimeWindow[]>>;

/**
 * 지원인력의 특정 날짜 근무 불가.
 * startTime/endTime이 없으면 **종일 불가**, 있으면 그 구간만 불가다.
 */
export interface UnavailableBlock {
  date: DateString;
  startTime?: TimeString;
  endTime?: TimeString;
  /** 짧은 라벨 권장(개인사정·교육·병원). staff 전원이 읽는 문서라 상세 병력은 넣지 않는다. */
  reason?: string;
}

/** workerAvailability/{YYYY-MM} — 그 달 전체 인력의 근무 불가 일정을 문서 1건에 담는다. */
export interface MonthAvailability {
  id: string; // "YYYY-MM"
  year: number;
  month: number; // 1~12
  byWorker: Record<string, UnavailableBlock[]>;
  /** TTL 정책 필드 — 그 달 끝 + 1년(`availabilityMonthExpireAt`). 서버만 쓰고 GET 응답에는 싣지 않는다. 옛 문서엔 없다. */
  expireAt?: Date;
  updatedBy: string;
  updatedAt: ISOTimestamp;
}

/** workerAvailability/weekly — 인력별 상시 요일 가용 시간대(월과 무관). */
export interface WeeklyAvailabilityDoc {
  byWorker: Record<string, WeeklyWindows>;
  updatedBy: string;
  updatedAt: ISOTimestamp;
}

/**
 * `GET /api/worker-availability/mine` — 지원인력 본인의 그 달 근무 불가(사유 포함)와 상시 시간(설계 D8-08).
 * 문서가 전 인력분이라 서버가 본인 키만 잘라 준다.
 */
export interface MyAvailability {
  /** "YYYY-MM" */
  month: string;
  blocks: UnavailableBlock[];
  /** `null` = 미설정(제약 없음), `{}` = 모든 요일 불가. */
  weekly: WeeklyWindows | null;
}
