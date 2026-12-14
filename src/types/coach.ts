// src/types/coach.ts
// 주거코치(야간 격일제) 근무표·근무 코드 프리셋·급여 파라미터·설정 타입.

import type { DateString, TimeString, ISOTimestamp, ModalMode } from "./common";

// 주거코치 근무표의 하루 유형. 격일제(예: 20:00~익9:00)는 요일 기반 주휴가 성립하지
// 않아 근무표에 주휴/연차를 명시적으로 배치한다. 필드가 없는 레거시 문서 = "work".
export type HouseCoachDayType = "work" | "weeklyRest" | "annualLeave" | "education";

export interface HouseCoachShift {
  id: string;
  coachId: string;
  coachName: string;
  date: DateString;
  // work 외 유형(주휴/연차/교육·회의)은 시간이 없는 마커다. Firestore orderBy(startTime)
  // 쿼리에서 빠지지 않도록 마커도 startTime/endTime을 "00:00"으로 저장한다.
  dayType?: HouseCoachDayType;
  shiftCode?: string;       // 적용한 근무 코드 프리셋 이름 (표시용, 예: "N10")
  startTime: TimeString;
  endTime: TimeString;
  isOvernightEnd: boolean;  // true = 익일 종료 (예: 09:00 다음날)
  breakMinutes?: number;    // 실제 휴게시간 (분 단위, 직접 입력)
  // 휴게 중 야간대(22:00~06:00)에 배치된 분. 야간근로시간 = 야간대 겹침 − 이 값.
  // 예: N10(20:00~익9:00, 휴게 3h 야간대) → 야간 5h, M10(휴게 주간대) → 야간 8h.
  nightBreakMinutes?: number;
  educationMinutes?: number; // dayType === "education" 전용 — 교육·회의 시간(분)
  note: string;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

// 근무 코드 프리셋 — 시설·팀별로 관리자가 정의(예: N10, M10, D8, N11.5).
// 공휴일 변형(공N10)은 별도 코드가 아니라 근무 시작일의 공휴일 여부로 자동 파생된다.
export interface HouseCoachShiftPreset {
  code: string;
  startTime: TimeString;
  endTime: TimeString;
  isOvernightEnd: boolean;
  breakMinutes: number;
  nightBreakMinutes: number;
}

// 코치별 급여 파라미터. 1일 소정근로시간은 시설/개인별로 다르다(예: 7 / 7.5 / 8h).
// weeklyRestEligible=false(주 15시간 미만 대체 인력 등)면 주휴수당·유급휴일수당 미지급.
export interface HouseCoachPayParams {
  dailyContractHours: number;
  weeklyRestEligible: boolean;
  // 조(팀) 식별자 — 연차 자동배치에서 "같은 조 안에서만" 대체 근무를 허용하기 위한 그룹.
  // (예: 주택A-1조). 미설정 코치는 대체 풀에서 제외한다. 급여 계산에는 영향 없음.
  teamId?: string;
}

// settings/houseCoachConfig — 근무 코드 프리셋. 근무표를 그리는 관리자·사회복지사·주거코치가 읽는다.
export interface HouseCoachConfig {
  presets: HouseCoachShiftPreset[];
  /**
   * 옛 위치의 코치별 급여 파라미터 — 새로 쓰지 않는다. 관리자가 설정을 한 번 저장하면 `settings/houseCoachPayroll`로
   * 옮겨지고 이 필드는 지워진다(사회복지사·주거코치가 읽는 문서라 — 설계 D3-06).
   */
  coachParams?: Record<string, HouseCoachPayParams>;
  updatedAt?: ISOTimestamp;
}

// settings/houseCoachPayroll — 코치별 급여 파라미터(관리자만 읽는다 — 설계 D3-06). 쓰기는 `/api/house-coach-config`가 프리셋과 함께.
export interface HouseCoachPayroll {
  coachParams: Record<string, HouseCoachPayParams>; // coachId → 파라미터
  updatedAt?: ISOTimestamp;
}

/** `PUT /api/house-coach-config` 본문 — 한 요청이 두 문서(프리셋·급여 파라미터)를 함께 쓴다. */
export interface HouseCoachConfigInput {
  presets: HouseCoachShiftPreset[];
  coachParams: Record<string, HouseCoachPayParams>;
}

export interface CoachModalState {
  isOpen: boolean;
  mode: ModalMode;
  date: DateString | null;
  data: HouseCoachShift | null;
}
