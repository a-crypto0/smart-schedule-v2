// src/domain/audit/auditLog.types.ts
// 감사 로그의 액션 코드와 리소스별 로그 형태. 빌더는 auditLog.ts에 있다.
// (한 파일에 타입 270줄 + 빌더 500줄이 함께 있어 어느 쪽을 보러 왔든 스크롤해야 했다.)
import type { Pattern } from "@/types";

export type ScheduleAuditAction = "schedule.create" | "schedule.update" | "schedule.delete";
/**
 * 대상자 — `client.delete`는 지움(비활성), 복구·완전 삭제는 따로다(설계 D4-04). 이 구분 전의 기록은 복구가 `client.update`,
 * 완전 삭제가 `client.delete`로 남아 있다.
 */
export type ClientAuditAction = "client.create" | "client.update" | "client.delete" | "client.restore" | "client.hardDelete";
export type TodoAuditAction = "todo.create" | "todo.update" | "todo.delete";
export type HouseCoachShiftAuditAction =
  | "houseCoachShift.create"
  | "houseCoachShift.update"
  | "houseCoachShift.delete";
export type PatternAuditAction = "pattern.create" | "pattern.update" | "pattern.delete";
export type UnitPriceAuditAction = "unitPrice.create" | "unitPrice.update" | "unitPrice.delete";
export type MonthlyRateAuditAction = "monthlyRate.update";
export type StaffAttendanceAuditAction =
  | "staffAttendance.create"
  | "staffAttendance.update"
  | "staffAttendance.delete";
export type HolidayAuditAction = "holiday.upsert" | "holiday.delete";
export type AiParseAuditAction = "ai.parseAvailability" | "ai.parseRoster";
export type WorkerAvailabilityAuditAction =
  | "workerAvailability.month.update"
  | "workerAvailability.weekly.update";
export type SettingsAuditAction =
  | "settings.holidayApiKey.update"
  | "settings.houseCoachConfig.update"
  | "settings.teamConfig.update"
  | "settings.staffLeaveEntitlement.update";
export type UserAdminAuditAction =
  | "admin.account.create"
  | "admin.account.update"
  | "admin.user.active.update"
  | "admin.password.reset"
  | "account.password.change"
  | "user.signup.request"
  | "admin.signup.approve"
  | "admin.signup.reject";
export type SystemAdminAuditAction = "admin.data.reset" | "admin.data.reset.failed" | "admin.schedule.recalc" | "admin.retention.cleanup";
/** 운영 스크립트(마이그레이션·백필)가 문서를 한꺼번에 고친 실행 1회 — B5-021 · A7-011 */
export type MigrationAuditAction = "system.migration.run";
export type ScenarioAuditAction = "scenario.create" | "scenario.update" | "scenario.delete";
export type AuditAction =
  | ScheduleAuditAction
  | ClientAuditAction
  | TodoAuditAction
  | HouseCoachShiftAuditAction
  | PatternAuditAction
  | UnitPriceAuditAction
  | MonthlyRateAuditAction
  | StaffAttendanceAuditAction
  | HolidayAuditAction
  | WorkerAvailabilityAuditAction
  | AiParseAuditAction
  | SettingsAuditAction
  | UserAdminAuditAction
  | SystemAdminAuditAction
  | MigrationAuditAction
  | ScenarioAuditAction;

export interface AuditActor {
  uid: string;
  name: string;
  role: string;
}

/** 감사 로그 보존 기간(일). Firestore TTL 정책의 `expireAt` 필드 계산에 사용. */
const AUDIT_LOG_RETENTION_DAYS = 730;

/**
 * 감사 로그 만료 시각(timestamp + 보존기간). Admin SDK가 Firestore Timestamp로 저장하며,
 * `expireAt`에 TTL 정책을 걸면 보존기간 경과 로그가 자동 삭제된다(저장 1 GiB 한도 대비).
 * 보존 기간/정책 적용 여부는 운영(법적 보존요건)에 맞춰 결정한다.
 */
export function auditLogExpireAt(timestamp: string): Date {
  return new Date(new Date(timestamp).getTime() + AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

interface AuditLogBase {
  action: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  resource: string;
  resourceId: string;
  timestamp: string;
  expireAt?: Date;
  /** 액션별 요약 — 하위 타입마다 모양이 다르다. 메모·비밀번호·사유·API 키는 넣지 않는다(할 일은 내용 원문). */
  summary: Record<string, unknown>;
}

export interface ScheduleAuditLog extends AuditLogBase {
  action: ScheduleAuditAction;
  resource: "schedules";
  summary: {
    date: string;
    clientId: string;
    clientName: string;
    service: string;
    workerId: string;
    workerName: string;
    startTime: string;
    endTime: string;
    hours: number;
    /** 2인 동시 지원(예외)으로 저장됐는가 — 누가 예외를 켰는지 변경 이력에 남긴다. */
    pairSupport?: true;
    /** 방금 지우거나 고친 근무를 되돌린 저장(설계 D4-04 — 이 표시 전의 기록은 '새 근무'·'수정'과 구분되지 않는다). */
    undo?: true;
  };
}

export interface ClientAuditLog extends AuditLogBase {
  action: ClientAuditAction;
  resource: "clients";
  summary: {
    name: string;
    assigneeCount: number;
    /** 옛 기록(설계 U38 전)의 같은 값 — 새 기록은 `assigneeCount`만 쓴다. 지난 기록은 남으므로 화면이 둘 다 읽는다. */
    assignedStaffCount?: number;
    isActive: boolean;
    serviceLimitKeys: string[];
  };
}

export interface TodoAuditLog extends AuditLogBase {
  action: TodoAuditAction;
  resource: "todos";
  summary: {
    date: string;
    clientId: string | null;
    clientName: string;
    content: string;
    isDone: boolean;
    /** 담당 지원인력에게도 보이는가(B5-013). 필드가 없던 할 일은 false로 남는다. */
    visibleToWorkers: boolean;
  };
}

export interface HouseCoachShiftAuditLog extends AuditLogBase {
  action: HouseCoachShiftAuditAction;
  resource: "houseCoachShifts";
  summary: {
    coachId: string;
    coachName: string;
    date: string;
    dayType?: string;    // work 외 마커(주휴/연차/교육·회의)만 기록
    shiftCode?: string;
    startTime: string;
    endTime: string;
    isOvernightEnd: boolean;
    breakMinutes?: number;
    nightBreakMinutes?: number;
    educationMinutes?: number;
  };
}

export interface PatternAuditLog extends AuditLogBase {
  action: PatternAuditAction;
  resource: "patterns";
  summary: {
    clientId: string;
    clientName: string;
    dayOfWeek: number[];
    service: string;
    workerId: string;
    workerName: string;
    startTime: string;
    endTime: string;
    /** 옛 기록에만 있다 — 지금 기록은 `holidayPolicy`만 싣는다(설계 D1-03). */
    skipHolidays?: boolean;
    holidayPolicy?: Pattern["holidayPolicy"];
    isActive: boolean;
  };
}

export interface UnitPriceAuditLog extends AuditLogBase {
  action: UnitPriceAuditAction;
  resource: "unitPrices";
  summary: {
    year: number;
    service: string;
    grade: string;
    minMinutes: number;
    maxMinutes: number;
    basePrice: number;
  };
}

export interface MonthlyRateAuditLog extends AuditLogBase {
  action: MonthlyRateAuditAction;
  resource: "monthlyRates";
  summary: {
    scope: string;
    year: number;
    month: number;
    defaultRate: number;
    entryCount: number;
  };
}

export interface StaffAttendanceAuditLog extends AuditLogBase {
  action: StaffAttendanceAuditAction;
  resource: "staffAttendance";
  summary: {
    staffId: string;
    staffName: string;
    date: string;
    type: string;
  };
}

export interface HolidayAuditLog extends AuditLogBase {
  action: HolidayAuditAction;
  resource: "holidays";
  summary: {
    date: string;
    name: string;
    isManual?: boolean;
    /** 불러오기가 채운 근로자의날(설계 D4-06) */
    isAutoAdded?: boolean;
  };
}

// 지원인력 가용성 변경. ⚠️ 불가 사유(reason)는 남기지 않는다 — 감사 로그는 admin이 읽는
// 장기 보관 기록이라, 건강 관련 사유가 그대로 쌓이면 안 된다. 몇 건이 되었는지만 남긴다.
export interface WorkerAvailabilityAuditLog extends AuditLogBase {
  action: WorkerAvailabilityAuditAction;
  resource: "workerAvailability";
  summary: {
    workerId: string;
    /** 월별 갱신일 때만. "YYYY-MM" */
    monthKey?: string;
    /** 저장 후 남은 근무 불가 건수 (월별) */
    blockCount?: number;
    /** 저장 후 설정된 요일 수 (상시) */
    weekdayCount?: number;
    /** 상시를 미설정(제약 없음)으로 되돌렸을 때만. 0개 요일(= 모든 요일 불가)과 구분한다. */
    weeklyUnset?: true;
  };
}

// 자연어 근무 불가 해석 호출. ⚠️ **본문·이름·사유를 남기지 않는다** — 감사 로그는 2년
// 보관에 admin 열람이라, 건강 관련 사유가 그대로 쌓이면 안 된다. 규모만 남긴다.
export interface AiParseAuditLog extends AuditLogBase {
  action: "ai.parseAvailability";
  resource: "ai";
  summary: {
    /** 보낸 글자 수 (본문은 저장하지 않는다) */
    inputLength: number;
    /** 해석된 항목 수 */
    entryCount: number;
  };
}

// 근무표 조정 요청 해석(`/api/ai/parse-roster`). 같은 이유로 요청 문장·대상자·인력 이름을 남기지 않는다.
// 예전에는 라우트가 빌더 없이 `ai-roster-parse`로 직접 써서 변경 이력에 "해석 undefined건"이 나왔다(A3-020).
export interface AiRosterParseAuditLog extends AuditLogBase {
  action: "ai.parseRoster";
  resource: "ai";
  summary: {
    /** 보낸 글자 수 (본문은 저장하지 않는다) */
    inputLength: number;
    /** 해석된 조정 지시 수 */
    instructionCount: number;
  };
}

export interface SettingsAuditLog extends AuditLogBase {
  action: SettingsAuditAction;
  resource: "settings";
  summary: {
    key: "holidayApiKey" | "houseCoachConfig" | "teamConfig" | "staffLeaveEntitlement";
    presetCount?: number;
    coachParamCount?: number;
    teamCount?: number;
    staffId?: string;
    days?: number;
    /** 연차 부여일수를 비웠다(키 삭제). */
    cleared?: true;
  };
}

export interface UserAdminAuditLog extends AuditLogBase {
  action: UserAdminAuditAction;
  resource: "users";
  summary: {
    loginId?: string;
    name?: string;
    role?: string;
    email?: string;
    isActive?: boolean;
    /** 역할을 바꾼 계정 수정만 — 전·후 역할 목록(설계 D4-04). 이 표시 전의 기록은 대표 역할(`role`)만 있다. */
    rolesBefore?: string[];
    rolesAfter?: string[];
  };
}

export interface DataResetAuditLog extends AuditLogBase {
  action: "admin.data.reset";
  resource: "system";
  resourceId: "data-reset";
  summary: {
    deletedCounts: Record<string, number>;
    totalDeleted: number;
  };
}

export interface DataResetFailureAuditLog extends AuditLogBase {
  action: "admin.data.reset.failed";
  resource: "system";
  resourceId: "data-reset";
  summary: {
    operationId: string;
    currentCollection?: string;
    error: string;
  };
}

/**
 * 관리 › 데이터의 '근무 다시 계산' 1회(설계 E32). 근무마다의 값은 남기지 않고 범위·서비스·건수만 — 근무 문서의 `updatedBy`가 실행한 관리자다.
 * 커밋한 근무가 있을 때만 남는다. `incomplete`는 도중에 실패해 일부만 고쳤다는 뜻이다(다시 실행하면 나머지를 고친다 — 멱등).
 */
export interface ScheduleRecalcAuditLog extends AuditLogBase {
  action: "admin.schedule.recalc";
  resource: "system";
  resourceId: "schedule-recalc";
  summary: {
    /** 고친 날짜 범위(YYYY-MM-DD, 양 끝 포함) — 날짜 목록으로 고쳤으면 첫 날과 마지막 날 */
    from: string;
    to: string;
    /** 공휴일 변경 뒤 바뀐 날짜만 고쳤을 때 그 날짜들 */
    dates?: string[];
    /** 자정 분할 변경 뒤 대상자 한 명만 고쳤을 때 */
    clientId?: string;
    clientName?: string;
    services: string[];
    changedCount: number;
    /** 그 사이 누가 근무를 고쳐 쓰지 않은 근무 */
    skippedCount: number;
    incomplete?: true;
  };
}

/**
 * 관리 › 데이터의 '오래된 기록 정리' 1회(설계 D8-06 · 실행 목록 E59). 문서마다의 값은 남기지 않고 종류별 건수만 — 지운 문서는 보존
 * 기간이 지난 것(근무 불가 사유 포함)이라 사본을 남기지 않는다. 바꾼 문서가 있을 때만 남는다. 모양은 `RetentionCleanupCounts`
 * (`src/domain/admin/retentionCleanup.ts`)와 같다 — audit는 바닥 층이라 그 타입을 가져오지 않는다.
 */
export interface RetentionCleanupAuditLog extends AuditLogBase {
  action: "admin.retention.cleanup";
  resource: "system";
  resourceId: "retention-cleanup";
  summary: {
    availabilityMonthsTagged: number;
    availabilityMonthsExpired: number;
    staleRateLimitBuckets: number;
    legacyMonthlyUsageCaches: number;
    /** 도중에 실패해 일부만 정리했다 — 다시 누르면 나머지를 정리한다 */
    incomplete?: true;
  };
}

/**
 * 운영 스크립트 실행 1회의 요약. 문서마다의 변경 전 값은 스크립트를 돌린 PC의 기록 파일(`changeLogFile`,
 * backups/migrations/ — 만든 사람만 읽음)에 있고, 여기에는 규모와 고친 필드 이름만 싣는다.
 */
export interface MigrationAuditLog extends AuditLogBase {
  action: MigrationAuditAction;
  resource: "system";
  /** 스크립트 이름(예: migrate:recalc-surcharge-break) */
  resourceId: string;
  summary: {
    changedCount: number;
    fields: string[];
    changeLogFile: string | null;
  };
}

export interface ScenarioAuditLog extends AuditLogBase {
  action: ScenarioAuditAction;
  resource: "scheduleScenarios";
  summary: {
    name: string;
    year: number;
    month: number;
    scheduleCount: number;
  };
}

export type AuditLog =
  | ScheduleAuditLog
  | ClientAuditLog
  | TodoAuditLog
  | HouseCoachShiftAuditLog
  | PatternAuditLog
  | UnitPriceAuditLog
  | MonthlyRateAuditLog
  | StaffAttendanceAuditLog
  | HolidayAuditLog
  | WorkerAvailabilityAuditLog
  | AiParseAuditLog
  | AiRosterParseAuditLog
  | SettingsAuditLog
  | UserAdminAuditLog
  | DataResetAuditLog
  | DataResetFailureAuditLog
  | ScheduleRecalcAuditLog
  | RetentionCleanupAuditLog
  | MigrationAuditLog
  | ScenarioAuditLog;
