// src/types/schedule.ts
// 근무 일정·할일·반복 패턴과 각 모달 상태 타입 (스케줄링 도메인).

import type { DateString, TimeString, ISOTimestamp, ModalMode } from "./common";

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
  pairSupport?: boolean;   // 2인 동시 지원(예외) — 같은 대상자·같은 시간에 표시된 근무와 겹쳐도 된다(domain/schedule/pairSupport)
  note?: string;           // 서버는 늘 쓴다(빈 값 ""). 옛 문서와 주거코치 응답(`toCoachViewSchedule`)에는 없다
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
  pairSupport?: boolean;
  /**
   * 되돌림 표시 — 방금 지우거나 고친 근무를 되돌리는 저장이다(근무 창·이달 삭제의 '되돌리기'·실행 취소). 변경 이력에만 싣고
   * 근무 문서에는 쓰지 않는다(설계 D4-04).
   */
  undo?: true;
  /**
   * 실행 취소의 전제 — 지금 문서의 사람이 적는 칸이 이 키(`scheduleContentKey`)와 같을 때만 저장한다. 다르면 409
   * `schedule-changed-since-edit`(그 사이 누가 고쳤다). `undo`·`id`와 함께만 받는다(`domain/schedule/undoPrecondition.ts`).
   */
  ifCurrent?: string;
};

/**
 * 근무 한 건에서 **인력 축 판정에 필요한 것만** 남긴 모양
 * (`/api/schedules/by-workers` 응답). 겹침·주 52시간·가용성 판정용이다.
 *
 * ⚠️ 대상자 식별자·이름이 **의도적으로 빠져 있다.** 사회복지사는 담당 밖 대상자를 볼 수
 * 없는데 인력 축 조회는 그 경계를 가로지르므로, 서버가 대상자를 식별할 수 없는 형태로만
 * 돌려준다. 필드를 늘릴 때는 이 근거가 유지되는지 다시 봐야 한다.
 */
export interface WorkerAxisShift {
  id: string;
  date: DateString;
  workerId: string;
  startTime: TimeString;
  endTime: TimeString;
  isOvernightEnd?: boolean;
  service: string;
  hours: number;
}

/** 지원인력 근무표 열람의 대상자별 현황 — 서비스 한 줄. amount는 요양급여 단가 서비스만. */
export interface WorkerMonthServiceRow {
  service: string;
  hours: number;   // 실근무
  bonus: number;   // 가산
  count: number;
  amount?: number; // 장기요양 금액(원)
}

/**
 * 대상자 한 명의 집계. 열람자가 볼 수 없는 대상자(담당·팀 밖)는 visible=false이고
 * name은 "다른 팀 대상자 A" 같은 익명 라벨이다 — 대상자 id도 싣지 않는다.
 */
export interface WorkerMonthClientRow {
  key: string;
  name: string;
  visible: boolean;
  hours: number;
  bonus: number;
  count: number;
  amount?: number;
  services: WorkerMonthServiceRow[];
  /** 이 대상자 근무의 문서 id — 열람 달력이 근무를 대상자별 색으로 칠하는 데 쓴다.
   *  by-workers가 이미 돌려주는 id라 새로 드러나는 정보가 아니다. */
  shiftIds: string[];
}

export interface WorkerMonthSummary {
  clients: WorkerMonthClientRow[];
  totalHours: number;
  totalBonus: number;
  totalCount: number;
  totalAmount?: number;
  /** 요양급여 근무가 있는데 단가가 매칭되지 않아 0원으로 잡힌 건이 있다. */
  missingUnitPrice: boolean;
}

export interface ScheduleModalState {
  isOpen: boolean;
  mode: ModalMode;
  date: DateString | null;
  data: Schedule | null;
  // 추가(create) 시 미리 채울 대상자 — 달력에서 대상자 1명만 선택한 상태로 근무를 추가할 때 사용
  presetClientId?: string;
}

export interface Todo {
  id: string;
  date: DateString;
  clientId: string | null;     // null = 일반 센터 업무
  clientName: string;
  content: string;
  isDone: boolean;
  startTime?: TimeString;
  endTime?: TimeString;
  /**
   * 담당 지원인력에게도 보이는가(B5-013). **없거나 false면 사회복지사만** 본다 — 기존 할 일에는 필드가 없고,
   * 상담·내부 메모가 지원인력에게 새지 않게 기본을 닫아 둔다. 센터 공통(clientId null) 할 일은 늘 false다.
   * 쓰기는 `/api/todos`만 하고, rules의 worker 분기가 이 값을 본다(지원인력 목록 쿼리는 `== true`를 함께 건다).
   */
  visibleToWorkers?: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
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
  /** (옛) 공휴일 제외 — 읽기 폴백만이다. 새로 쓰지 않는다(정본은 `holidayPolicy` — 설계 D1-03, 남은 문서는 `npm run check:legacy`가 센다). */
  skipHolidays?: boolean;
  /** 반복 요일과 공휴일의 관계. 옛 문서에 없으면 skipHolidays로 해석한다(`resolvePatternHolidayPolicy`). */
  holidayPolicy?: "include" | "exclude" | "only";
  isOvernightEnd?: boolean;  // 익일 종료 여부
  note: string;
  isActive: boolean;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}
