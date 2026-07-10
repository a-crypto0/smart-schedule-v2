// src/types/index.ts

export type DateString = string;   // "YYYY-MM-DD"
export type TimeString = string;   // "HH:MM"
export type ISOTimestamp = string;

// admin = 센터장/팀장, staff = 사회복지사(낮 근무), coach = 주거코치(야간 격일제), worker = 지원인력(대상자 1:1)
export type UserRole = "admin" | "staff" | "coach" | "worker";

export interface AppUser {
  uid: string;
  loginId: string;
  name: string;
  // 대표 역할(표시/하위호환용). roles[0]과 동일하게 유지한다.
  role: UserRole;
  // 보유한 모든 역할. 겸직(예: 주거코치 + 지원인력)을 지원한다.
  // 레거시 문서는 roles가 없을 수 있으며 그 경우 [role]로 해석한다(getUserRoles 참고).
  roles?: UserRole[];
  email: string;     // loginId@center.local (Firebase Auth virtual email)
  isActive: boolean;
  // true면 첫 로그인(또는 관리자 초기화) 후 본인이 비밀번호를 변경할 때까지 강제한다.
  mustChangePassword?: boolean;
  // 자가 회원가입 승인 상태. "pending"이면 Auth 계정도 disabled라 로그인 불가.
  // 관리자 생성 계정·레거시 문서는 필드가 없으며 승인된 것으로 취급한다.
  approvalStatus?: "pending" | "approved";
  approvedAt?: ISOTimestamp;
  approvedBy?: string; // 승인한 관리자 uid
  createdAt: ISOTimestamp;
}

export interface Client {
  id: string;
  name: string;
  assignedStaffIds: string[];  // 담당 인력 uid 목록 (사회복지사 staff + 지원인력 worker 모두 포함)
  isActive: boolean;
  createdAt: ISOTimestamp;
  serviceLimits?: Record<string, number>;  // { "활동지원": 40, "방문요양": 20 }
  활동지원Voucher?: { 복지부?: number; 서울시?: number; 지역구?: number }; // 복지부만 이월, 합계 = serviceLimits["활동지원"]
  주간활동ExtendedHours?: number;  // 주간활동 확장형 이용 시간 — 활동지원 월 한도에서 자동 차감 (미설정 = 확장형 미사용)
  활동지원CarryoverStartMonth?: number;    // 1~12 (복지부 이월 시작월, 미설정 시 1월)
  활동지원InitialCarryover?: number;       // 복지부 초기 이월값 (예: 5.5)
  활동지원명절추가시간?: number;           // 서울시 바우처 명절(설날·추석) 추가 시간. 명절 달 한도에만 더하고 이월 안 됨 (미설정=미사용)
  장기요양Grade?: string;          // "1등급"~"5등급" | "인지지원등급"
  장기요양MonthlyAmount?: number;  // 월 급여 한도 (원)
  돌봄코치AnnualLimit?: number;    // 연간 한도 (기본 240h, 매년 변경 가능)
  시니어SessionLimit?: number;     // 월-금 기준 회차 한도 (기본 20)
  splitBonusAtMidnight?: boolean;  // 활동지원·자부담 가산 일 4h 캡을 자정 기준 날짜별로 분할 정산 (00시에 근무를 끊어 계산하는 대상자 — 달력 카드는 쪼개지 않음, 미설정=종전 시작일 합산)
}

export interface Worker {
  id: string;
  name: string;
  role: UserRole;
  roles?: UserRole[];
  isActive: boolean;
  createdAt: ISOTimestamp;
}

export interface Schedule {
  id: string;
  date: DateString;
  clientId: string;
  clientName: string;
  service: string;
  workerId: string;
  workerName: string;
  startTime: TimeString;
  endTime: TimeString;
  hours: number;           // 실근무 시간 (휴게 공제 후)
  bonusHours?: number;     // 가산 시간
  isOvernightEnd?: boolean; // 익일 종료 여부
  splitBonusAtMidnight?: boolean; // 대상자 설정(Client.splitBonusAtMidnight)을 저장 시 denormalize — 가산 캡을 자정 기준 날짜별로 분할 적용
  hasWarning?: boolean;    // 일일 한도 초과 경고 (소프트 리밋)
  isPublicHolidaySession?: boolean; // true = 공휴일 자동 카운트 (시니어 전용, 근무 기록 없음)
  note: string;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

/**
 * /api/schedules 쓰기 계약 — 서버가 실제로 소비하는 필드만.
 * 이름·시간·가산은 서버가 참조 문서와 계산식으로 재산출하므로 계약에 포함하지 않는다.
 * (서버 validateInput과 클라이언트 saveSchedulesBatch가 이 타입을 공유한다.)
 */
export type ScheduleWriteInput = Pick<Schedule,
  "date" | "clientId" | "service" | "workerId" | "startTime" | "endTime" | "note"
> & {
  id?: string;
  isOvernightEnd?: boolean;
};

export interface Todo {
  id: string;
  date: DateString;
  clientId: string | null;     // null = 일반 센터 업무
  clientName: string;
  content: string;
  isDone: boolean;
  startTime?: TimeString;
  endTime?: TimeString;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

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

// settings/houseCoachConfig 단일 문서 — 프리셋 + 코치별 파라미터.
export interface HouseCoachConfig {
  presets: HouseCoachShiftPreset[];
  coachParams: Record<string, HouseCoachPayParams>; // coachId → 파라미터
  updatedAt?: ISOTimestamp;
}

export interface CoachModalState {
  isOpen: boolean;
  mode: ModalMode;
  date: DateString | null;
  data: HouseCoachShift | null;
}

export type ModalMode = "create" | "edit";

export interface ScheduleModalState {
  isOpen: boolean;
  mode: ModalMode;
  date: DateString | null;
  data: Schedule | null;
  // 추가(create) 시 미리 채울 대상자 — 달력에서 대상자 1명만 선택한 상태로 근무를 추가할 때 사용
  presetClientId?: string;
}

export interface TodoModalState {
  isOpen: boolean;
  mode: ModalMode;
  date: DateString | null;
  data: Todo | null;
  // 추가(create) 시 미리 채울 대상자 — 달력에서 대상자 1명만 선택한 상태로 할 일을 추가할 때 사용
  presetClientId?: string;
}

export interface Pattern {
  id: string;
  clientId: string;
  clientName: string;
  dayOfWeek: number[];  // 0=일, 1=월, ..., 6=토 (복수 선택)
  service: string;
  workerId: string;
  workerName: string;
  startTime: TimeString;
  endTime: TimeString;
  skipHolidays: boolean;
  isOvernightEnd?: boolean;  // 익일 종료 여부
  note: string;
  isActive: boolean;
  createdAt: ISOTimestamp;
  updatedAt?: ISOTimestamp;
}

export interface Holiday {
  date: DateString;
  name: string;
  isManual?: boolean;
}

export interface CalendarLayers {
  schedule: boolean;
  todo: boolean;
  coach: boolean;
}

export interface UnitPrice {
  id: string;
  year: number;
  service: string;       // "방문요양" | "데이케어" | "방문목욕"
  grade: string;         // "1등급"~"5등급" | "인지지원등급" | "공통"
  minMinutes: number;    // 이상(분) — inclusive
  maxMinutes: number;    // 미만(분) — exclusive
  basePrice: number;     // 기본 단가 (원)
  createdAt: ISOTimestamp;
  updatedAt?: ISOTimestamp;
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
  rates: Record<string, number>;    // workerId(급여) 또는 clientId(자부담) → 시급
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
